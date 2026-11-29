// AI Growth Analyst orchestrator.
//  - LLM mode (ANTHROPIC_API_KEY or GEMINI_API_KEY set): the model plans, calls tools against the live DB, and writes the answer.
//  - Local mode (no key / LLM_PROVIDER=local / LLM error): a deterministic analyst (local.js) that uses the SAME tools.
// Both modes are clearly labelled in the UI and in every response (`mode`).
import { all, run, now, get } from '../db.js';
import { TOOL_DEFS, executeTool } from './tools.js';
import { localAnalyst } from './local.js';

const MAX_STEPS = 6;
// Latency guards: each LLM call and the whole answer have a time limit; on timeout the local analyst answers instead.
const CALL_TIMEOUT_MS = Number(process.env.LLM_CALL_TIMEOUT_MS) || 12000;
const TOTAL_TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS) || 30000;
function timedFetch(url, opts, deadline) {
  const ms = Math.max(1000, Math.min(CALL_TIMEOUT_MS, deadline - Date.now()));
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  return fetch(url, { ...opts, signal: ac.signal })
    .catch((e) => { throw e.name === 'AbortError' ? new Error(`LLM call timed out after ${Math.round(ms / 1000)} s`) : e; })
    .finally(() => clearTimeout(t));
}
// Smaller tool payloads = fewer tokens = faster answers: drop nulls/empty values.
function compact(out) {
  return JSON.stringify(out, (k, v) => (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length) ? undefined : v));
}

export function providerInfo() {
  const p = (process.env.LLM_PROVIDER || '').toLowerCase();
  if (p === 'local') return { provider: 'local', model: 'rule-based analyst' };
  if ((p === 'anthropic' || !p) && process.env.ANTHROPIC_API_KEY) return { provider: 'anthropic', model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5' };
  if ((p === 'gemini' || !p) && process.env.GEMINI_API_KEY) return { provider: 'gemini', model: geminiModelName() };
  return { provider: 'local', model: 'rule-based analyst' };
}

// A compact, freshly computed snapshot of the edition being viewed (recomputed on every message, so it reflects edits made a
// second ago). It lets the model answer common questions in ONE call; tools remain available for anything deeper.
import * as A from '../analytics.js';
function snapshot(edition) {
  try {
    const o = A.overview(edition);
    const t = o.totals;
    const camps = o.campaigns.map((c) => [c.id, c.name, c.status, c.owner_name, 'spend ' + c.spend_inr, c.budget_inr != null ? 'budget ' + c.budget_inr : '', 'regs ' + c.registrations,
      c.attendees != null ? 'attendees ' + c.attendees : (c.projected_attendees != null ? 'proj_att ' + c.projected_attendees : ''), c.cost_per_reg != null ? 'cpr ' + c.cost_per_reg : '',
      c.pace_index != null ? 'pace ' + c.pace_index : '', 'health ' + c.health.verdict + ' (' + c.health.reasons.join('; ') + ')'].filter(Boolean).join(' | ')).join('\n');
    return `\nLIVE SNAPSHOT of ${edition} as of ${o.as_of} (computed now from the database):
goal attendees ${o.target.attendee_goal}${o.target.stretch_attendee_goal ? ' (stretch ' + o.target.stretch_attendee_goal + ')' : ''}, registrations goal ${o.target.registration_goal}, budget ${o.target.budget_inr};
registrations ${t.registrations}, ${o.event_started ? 'verified attendees ' + t.attendees + ' (walk-ins ' + t.walk_ins + ')' : 'projected attendees ' + t.projected_attendees}, spend ${t.spend_inr}, cost/reg ${t.cost_per_reg};
open tasks ${o.tasks.open || 0}, overdue ${o.tasks.overdue || 0}.
Campaigns:\n${camps}
Use this snapshot for quick answers and cite it; call tools for details (tasks list, trends, funnel, 2025 person-level data, simulations, proposals).`;
  } catch (e) { return ''; }
}

function systemPrompt(edition) {
  return `You are the embedded AI Growth Analyst of the CampusFest Growth Center (Challenge A: attendee growth).
Today is ${new Date().toISOString().slice(0, 10)}. The user is currently viewing edition ${edition}.
Editions: AMD27 = CampusFest Ahmedabad 2027 live plan (SIMULATED campaign data, event 20-21 Feb 2027, pre-event so attendance is projected);
CF25 = CampusFest 2025 ORIGINAL assignment dataset (historical, event 12-13 Apr 2025, actual verified attendance).
Rules:
1. Answer ONLY from tool results. Always call tools before stating any number; never invent data or use outside knowledge as data.
2. Cite the metrics you used inline (e.g. "cost/reg Rs 204.7 = Rs 34,800 / 170 regs"). Show the arithmetic for derived numbers.
3. Separate **Evidence** (from data) from **Hypotheses** (possible explanations) and **Assumptions** (planning inputs).
4. If the database cannot answer (e.g. demographics, colleges of attendees, revenue, weather, sponsor money), say so plainly and say what data would be needed.
5. Definitions: attendees = distinct external people with admitted+verified check-in; registrations = distinct external registrants; impressions/clicks/sessions are anonymous counts, not people.
6. For recommendations say what to scale / change / stop, reference the strategy thresholds (get_strategies), and quantify expected impact (simulate_reallocation when moving budget).
7. When the user asks to act, or agrees to a recommendation, call propose_task. Tasks are only created after the user clicks Approve in the UI - tell them that.
8. Be concise: short paragraphs or bullets, INR as Rs with Indian digit grouping.` + snapshot(edition);
}

// ---------------- Anthropic Messages API (tool use)
async function anthropicLoop(history, edition, ctx, deadline) {
  const tools = TOOL_DEFS.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }));
  const messages = history.map((m) => ({ role: m.role, content: m.content }));
  const calls = [];
  for (let step = 0; step < MAX_STEPS; step++) {
    if (Date.now() > deadline) throw new Error(`LLM took longer than ${TOTAL_TIMEOUT_MS / 1000} s`);
    const res = await timedFetch(`${process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com'}/v1/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: providerInfo().model, max_tokens: 1500, system: systemPrompt(edition), tools, messages }),
    }, deadline);
    if (!res.ok) throw new Error(`Anthropic API ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = await res.json();
    messages.push({ role: 'assistant', content: data.content });
    const uses = data.content.filter((b) => b.type === 'tool_use');
    if (!uses.length || data.stop_reason !== 'tool_use') {
      return { text: data.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n'), calls };
    }
    const results = uses.map((u) => {
      const out = safeExec(u.name, u.input, ctx);
      calls.push({ tool: u.name, args: u.input, result: out });
      return { type: 'tool_result', tool_use_id: u.id, content: compact(out).slice(0, 40000) };
    });
    messages.push({ role: 'user', content: results });
  }
  return { text: 'I stopped after too many tool calls. Please narrow the question.', calls };
}

// ---------------- Gemini generateContent (function calling)
// Google retires model names over time. If the configured model returns 404, ask the API which models this key can use
// (ListModels) and switch to the newest "flash" model that supports generateContent. The choice is cached for the process.
const GEMINI_BASE = () => process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com';
let geminiModel = null;
let geminiCandidates = null;              // ranked model names from ListModels
const cooldown = new Map();               // model -> time until which it is skipped (overloaded / rate-limited)
export function geminiModelName() { return geminiModel || process.env.GEMINI_MODEL || 'gemini-2.5-flash'; }
const geminiScore = (n) => {
  const v = /latest/.test(n) ? 2.4 : parseFloat((n.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || 0);
  // prefer stable 'flash' models (fast, free-tier friendly); non-flash / pro / codename models often have no free quota
  return v * 100 + (/flash/.test(n) ? 0 : -1000) + (/pro/.test(n) ? -500 : 0) + (/lite/.test(n) ? -15 : 0) + (/preview|exp|tts|image|live|audio|thinking|embedding|robotics|omni|transcribe|computer|customtools/.test(n) ? -600 : 0);
};
export function rankGeminiModels(models) {
  return (models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent')).map((m) => m.name.replace(/^models\//, ''))
    .filter((n) => /^gemini/.test(n) && !/tts|image|embedding|live|audio|robotics/.test(n)).sort((a, b) => geminiScore(b) - geminiScore(a));
}
export function pickGeminiModel(models) { return rankGeminiModels(models)[0] || null; }
async function loadGeminiCandidates() {
  if (geminiCandidates) return geminiCandidates;
  const res = await timedFetch(`${GEMINI_BASE()}/v1beta/models?pageSize=200`, { headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY } }, Date.now() + 8000);
  if (!res.ok) throw new Error(`Gemini ListModels ${res.status}: ${(await res.text()).slice(0, 200)}`);
  geminiCandidates = rankGeminiModels((await res.json()).models);
  if (!geminiCandidates.length) throw new Error('Gemini: no model with generateContent is available for this API key');
  return geminiCandidates;
}
async function discoverGeminiModel() {
  const list = await loadGeminiCandidates();
  geminiModel = list.find((m) => !(cooldown.get(m) > Date.now())) || list[0];
  console.log(`[ai] Gemini model "${process.env.GEMINI_MODEL || 'gemini-2.5-flash'}" unavailable; using "${geminiModel}"`);
  return geminiModel;
}
// Failover when a model is overloaded (503), out of free quota (429), erroring (500) or hanging: skip it for 5 minutes,
// then PROBE the remaining candidates with a tiny request and switch to the first one that actually answers (HTTP 200).
// Free-tier quotas differ per model, so probing is the only reliable way to find one this key may use right now.
async function probeGemini(model) {
  try {
    const r = await timedFetch(`${GEMINI_BASE()}/v1beta/models/${model}:generateContent`, { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Reply OK' }] }], generationConfig: { maxOutputTokens: 5 } }) }, Date.now() + 6000);
    return r.status;
  } catch { return 'timeout'; }
}
async function failoverGeminiModel(bad) {
  if (bad) cooldown.set(bad, Date.now() + 5 * 60000);
  let list;
  try { list = await loadGeminiCandidates(); } catch { return null; }
  for (const m of list) {
    if (m === bad || cooldown.get(m) > Date.now()) continue;
    const st = await probeGemini(m);
    if (st === 200) { console.log(`[ai] Gemini "${bad}" unavailable; switched to "${m}" (probe OK)`); geminiModel = m; return m; }
    cooldown.set(m, Date.now() + 5 * 60000);
    console.log(`[ai] probe ${m}: ${st}`);
  }
  return null;
}
const geminiTools = () => [{ functionDeclarations: TOOL_DEFS.map((t) => (Object.keys(t.parameters.properties || {}).length
  ? { name: t.name, description: t.description, parameters: t.parameters } : { name: t.name, description: t.description })) }];

// Gemini 2.5+/3.x "think" before answering by default, which adds many seconds per tool round. Keep thinking minimal;
// if a model rejects the setting, retry once without it.
// thinking settings tried in order; if a model rejects one (HTTP 400 mentioning thinking) the next is used and remembered.
const THINK_CHAIN = { g3: [{ thinkingLevel: 'minimal' }, { thinkingLevel: 'low' }, null], g25: [{ thinkingBudget: 0 }, null] };
let thinkIdx = 0;
function geminiThinkingConfig(model) {
  const chain = /gemini-[3-9]/.test(model) ? THINK_CHAIN.g3 : /gemini-2\.5-flash/.test(model) ? THINK_CHAIN.g25 : [null];
  return chain[Math.min(thinkIdx, chain.length - 1)];
}
function geminiGenConfig(model) {
  const thinkingConfig = geminiThinkingConfig(model);
  // Google advises keeping Gemini 3+ at its default temperature (lower values can cause looping); older models get 0.2.
  return { ...(/gemini-[3-9]/.test(model) ? {} : { temperature: 0.2 }), maxOutputTokens: 1200, ...(thinkingConfig ? { thinkingConfig } : {}) };
}

async function geminiLoop(history, edition, ctx, deadline) {
  const contents = history.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  const calls = [];
  let retried = false, switches = 0;
  for (let step = 0; step < MAX_STEPS; step++) {
    if (Date.now() > deadline) throw new Error(`LLM took longer than ${TOTAL_TIMEOUT_MS / 1000} s`);
    const model = geminiModelName();
    const gen = geminiGenConfig(model);
    let res;
    try {
      res = await timedFetch(`${GEMINI_BASE()}/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: systemPrompt(edition) }] }, contents, tools: geminiTools(), generationConfig: gen }),
      }, deadline);
    } catch (e) {
      // a model that hangs is treated like an overloaded one: try the next model if time allows
      if (/timed out/.test(e.message) && switches < 2 && Date.now() < deadline - 4000) {
        const next = await failoverGeminiModel(model);
        if (next) { switches++; step--; continue; }
      }
      throw new Error(`${e.message} (${model})`);
    }
    if (res.status === 404 && !retried) { retried = true; await discoverGeminiModel(); step--; continue; }
    if (res.status === 400 && gen.thinkingConfig) {
      const txt = await res.text();
      if (/thinking/i.test(txt)) { thinkIdx++; step--; continue; }
      throw new Error(`Gemini API 400 (${model}): ${txt.slice(0, 300)}`);
    }
    if ([429, 500, 503].includes(res.status) && switches < 2 && Date.now() < deadline - 3000) {
      const next = await failoverGeminiModel(model);
      if (next) { switches++; step--; continue; }
    }
    if (res.status === 429) throw new Error(`Gemini rate limit (429) on ${model}: free-tier quota reached, try again in a minute or set GEMINI_MODEL to a lighter model`);
    if (res.status === 503) throw new Error(`Gemini overloaded (503) on ${model} and no other model was free; try again shortly`);
    if (!res.ok) throw new Error(`Gemini API ${res.status} (${geminiModelName()}): ${(await res.text()).slice(0, 300)}`);
    const data = await res.json();
    const parts = data.candidates?.[0]?.content?.parts || [];
    if (!parts.length) throw new Error(`Gemini returned no content (${data.candidates?.[0]?.finishReason || data.promptFeedback?.blockReason || 'unknown'})`);
    contents.push({ role: 'model', parts });
    const fcs = parts.filter((p) => p.functionCall);
    if (!fcs.length) return { text: parts.map((p) => p.text || '').join('\n'), calls };
    contents.push({ role: 'user', parts: fcs.map((p) => {
      const out = safeExec(p.functionCall.name, p.functionCall.args || {}, ctx);
      calls.push({ tool: p.functionCall.name, args: p.functionCall.args, result: out });
      const str = compact(out);
      const result = str.length > 40000 ? { truncated: true, preview: str.slice(0, 40000) } : JSON.parse(str);
      return { functionResponse: { name: p.functionCall.name, response: { result } } };
    }) });
  }
  return { text: 'I stopped after too many tool calls. Please narrow the question.', calls };
}

function safeExec(name, args, ctx) {
  try { return executeTool(name, args, ctx); } catch (e) { return { error: e.message }; }
}

function loadHistory(conversationId, limit = 12) {
  return all('SELECT role, content, meta FROM ai_messages WHERE conversation_id=? ORDER BY id DESC LIMIT ?', [conversationId, limit]).reverse();
}

export async function chat({ conversationId, message, edition = 'AMD27' }) {
  conversationId = conversationId || `c_${Date.now().toString(36)}`;
  const prior = loadHistory(conversationId);
  const lastCtx = [...prior].reverse().find((m) => m.role === 'assistant' && m.meta)?.meta;
  run('INSERT INTO ai_messages (conversation_id, role, content, created_at) VALUES (?,?,?,?)', [conversationId, 'user', message, now()]);
  const info = providerInfo();
  const ctx = { conversationId, edition };
  let out, mode = info.provider, fallbackReason = null;
  if (info.provider !== 'local') {
    try {
      const history = [...prior.slice(-6).map((m) => ({ role: m.role, content: m.content.slice(0, 1500) })), { role: 'user', content: message }];
      const deadline = Date.now() + TOTAL_TIMEOUT_MS;
      const r = info.provider === 'anthropic' ? await anthropicLoop(history, edition, ctx, deadline) : await geminiLoop(history, edition, ctx, deadline);
      out = { answer: r.text, tool_calls: r.calls.map((c) => ({ tool: c.tool, args: c.args })),
        proposals: r.calls.filter((c) => c.tool === 'propose_task' && c.result?.proposal_id).map((c) => c.result), context: null };
    } catch (e) {
      fallbackReason = e.message;
      mode = 'local';
    }
  }
  if (!out) {
    const parsedCtx = lastCtx ? safeParse(lastCtx) : {};
    out = localAnalyst({ message, edition, ctx: parsedCtx?.context || {}, conversationId });
  }
  const meta = JSON.stringify({ mode, model: mode === 'local' ? 'rule-based analyst' : providerInfo().model, tool_calls: out.tool_calls, context: out.context || null, fallbackReason,
    proposal_ids: (out.proposals || []).map((p) => p.proposal_id) });
  run('INSERT INTO ai_messages (conversation_id, role, content, meta, created_at) VALUES (?,?,?,?,?)', [conversationId, 'assistant', out.answer, meta, now()]);
  // persist chat history
  const { save } = await import('../db.js');
  save();
  return { conversation_id: conversationId, mode, model: mode === 'local' ? 'rule-based analyst' : providerInfo().model, fallback_reason: fallbackReason,
    answer: out.answer, tool_calls: out.tool_calls, proposals: out.proposals || [], citations: out.citations || [] };
}

function safeParse(s) { try { return JSON.parse(s); } catch { return null; } }

export function conversation(conversationId) {
  const msgs = all('SELECT id, role, content, meta, created_at FROM ai_messages WHERE conversation_id=? ORDER BY id', [conversationId]);
  const props = all('SELECT * FROM ai_proposals WHERE conversation_id=? ORDER BY id', [conversationId]).map((p) => ({ ...p, payload: JSON.parse(p.payload) }));
  return { conversation_id: conversationId, messages: msgs.map((m) => ({ ...m, meta: safeParse(m.meta) })), proposals: props };
}


// GET /api/ai/diagnose : measures the LLM path step by step (no secrets returned)
export async function diagnoseLLM() {
  const info = providerInfo();
  const out = { provider: info.provider, model: info.model, key_present: !!(process.env.GEMINI_API_KEY || process.env.ANTHROPIC_API_KEY), timeouts_ms: { call: CALL_TIMEOUT_MS, total: TOTAL_TIMEOUT_MS } };
  if (info.provider !== 'gemini') return { ...out, note: 'Diagnostics implemented for Gemini; provider is ' + info.provider };
  const H = { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY };
  let t = Date.now();
  try {
    const r = await timedFetch(`${GEMINI_BASE()}/v1beta/models?pageSize=200`, { headers: H }, Date.now() + 10000);
    const j = await r.json();
    out.list_models = { status: r.status, ms: Date.now() - t, available: (j.models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent')).map((m) => m.name.replace('models/', '')).filter((n) => /^gemini/.test(n)), auto_pick: pickGeminiModel(j.models) };
  } catch (e) { out.list_models = { error: e.message, ms: Date.now() - t }; }
  for (const [name, body] of [
    ['ping', { contents: [{ role: 'user', parts: [{ text: 'Reply with the word OK.' }] }], generationConfig: geminiGenConfig(geminiModelName()) }],
    ['tool_round', { systemInstruction: { parts: [{ text: systemPrompt('AMD27') }] }, contents: [{ role: 'user', parts: [{ text: 'Which tasks are overdue?' }] }], tools: geminiTools(), generationConfig: geminiGenConfig(geminiModelName()) }],
  ]) {
    t = Date.now();
    try {
      const r = await timedFetch(`${GEMINI_BASE()}/v1beta/models/${geminiModelName()}:generateContent`, { method: 'POST', headers: H, body: JSON.stringify(body) }, Date.now() + CALL_TIMEOUT_MS);
      const txt = await r.text();
      let summary = txt.slice(0, 240);
      try { const j = JSON.parse(txt); const p = j.candidates?.[0]?.content?.parts || []; summary = p.map((x) => x.text ? 'text: ' + x.text.slice(0, 80) : x.functionCall ? 'functionCall: ' + x.functionCall.name : '').join(' / ') || summary; } catch {}
      out[name] = { status: r.status, ms: Date.now() - t, model: geminiModelName(), result: summary };
    } catch (e) { out[name] = { error: e.message, ms: Date.now() - t }; }
  }
  // probe every flash candidate once so you can see which models this key may use right now
  try {
    const list = await loadGeminiCandidates();
    out.probe = {};
    for (const m of list.slice(0, 10)) out.probe[m] = await probeGemini(m);
    out.recommended = Object.keys(out.probe).find((m) => out.probe[m] === 200) || null;
  } catch (e) { out.probe = { error: e.message }; }
  return out;
}
