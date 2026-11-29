// AI Growth Analyst orchestrator.
//  - LLM mode (ANTHROPIC_API_KEY or GEMINI_API_KEY set): the model plans, calls tools against the live DB, and writes the answer.
//  - Local mode (no key / LLM_PROVIDER=local / LLM error): a deterministic analyst (local.js) that uses the SAME tools.
// Both modes are clearly labelled in the UI and in every response (`mode`).
import { all, run, now, get } from '../db.js';
import { TOOL_DEFS, executeTool } from './tools.js';
import { localAnalyst } from './local.js';

const MAX_STEPS = 8;

export function providerInfo() {
  const p = (process.env.LLM_PROVIDER || '').toLowerCase();
  if (p === 'local') return { provider: 'local', model: 'rule-based analyst' };
  if ((p === 'anthropic' || !p) && process.env.ANTHROPIC_API_KEY) return { provider: 'anthropic', model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5' };
  if ((p === 'gemini' || !p) && process.env.GEMINI_API_KEY) return { provider: 'gemini', model: geminiModelName() };
  return { provider: 'local', model: 'rule-based analyst' };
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
8. Be concise: short paragraphs or bullets, INR as Rs with Indian digit grouping.`;
}

// ---------------- Anthropic Messages API (tool use)
async function anthropicLoop(history, edition, ctx) {
  const tools = TOOL_DEFS.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }));
  const messages = history.map((m) => ({ role: m.role, content: m.content }));
  const calls = [];
  for (let step = 0; step < MAX_STEPS; step++) {
    const res = await fetch(`${process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com'}/v1/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: providerInfo().model, max_tokens: 1500, system: systemPrompt(edition), tools, messages }),
    });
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
      return { type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(out).slice(0, 60000) };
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
export function geminiModelName() { return geminiModel || process.env.GEMINI_MODEL || 'gemini-2.5-flash'; }
export function pickGeminiModel(models) {
  const ok = (models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent')).map((m) => m.name.replace(/^models\//, ''));
  const score = (n) => {
    const v = parseFloat((n.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || 0);
    return v * 100 + (/flash/.test(n) ? 20 : 0) + (/lite|preview|exp|tts|image|live|audio|thinking/.test(n) ? -30 : 0) + (/latest/.test(n) ? 5 : 0);
  };
  return ok.filter((n) => /^gemini/.test(n)).sort((a, b) => score(b) - score(a))[0] || null;
}
async function discoverGeminiModel() {
  const res = await fetch(`${GEMINI_BASE()}/v1beta/models?pageSize=200`, { headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY } });
  if (!res.ok) throw new Error(`Gemini ListModels ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const pick = pickGeminiModel((await res.json()).models);
  if (!pick) throw new Error('Gemini: no model with generateContent is available for this API key');
  geminiModel = pick;
  console.log(`[ai] Gemini model "${process.env.GEMINI_MODEL || 'gemini-2.5-flash'}" unavailable; using "${pick}"`);
  return pick;
}
const geminiTools = () => [{ functionDeclarations: TOOL_DEFS.map((t) => (Object.keys(t.parameters.properties || {}).length
  ? { name: t.name, description: t.description, parameters: t.parameters } : { name: t.name, description: t.description })) }];

async function geminiLoop(history, edition, ctx) {
  const contents = history.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  const calls = [];
  let retried = false;
  for (let step = 0; step < MAX_STEPS; step++) {
    const res = await fetch(`${GEMINI_BASE()}/v1beta/models/${geminiModelName()}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: systemPrompt(edition) }] }, contents, tools: geminiTools(), generationConfig: { temperature: 0.2 } }),
    });
    if (res.status === 404 && !retried) { retried = true; await discoverGeminiModel(); step--; continue; }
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
      const str = JSON.stringify(out);
      const result = str.length > 60000 ? { truncated: true, preview: str.slice(0, 50000) } : out;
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
      const history = [...prior.map((m) => ({ role: m.role, content: m.content })), { role: 'user', content: message }];
      const r = info.provider === 'anthropic' ? await anthropicLoop(history, edition, ctx) : await geminiLoop(history, edition, ctx);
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
