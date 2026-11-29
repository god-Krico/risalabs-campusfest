// Local AI Growth Analyst (no external LLM).
// It is NOT a canned-response bot: every answer is produced by (1) parsing the question into an intent + entities,
// (2) calling the same database tools the LLM would use, and (3) composing the answer from the returned numbers.
// Context (focus campaigns, last recommendations) is carried between turns for follow-up questions.
import { executeTool } from './tools.js';
import { all, get } from '../db.js';

const fmtN = (n) => (n == null ? 'n/a' : Number(n).toLocaleString('en-IN'));
const fmtR = (n) => (n == null ? 'n/a' : 'Rs ' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 1 }));
const pct = (x, d = 1) => (x == null ? 'n/a' : (x * 100).toFixed(d) + '%');
const has = (q, re) => re.test(q);

// ---------------------------------------------------------------- entity extraction
const ALIASES = [
  [/squad|club|college partner|partnership|college/, ['college_partners']],
  [/referr|refer\b|invite|friend/, ['referrals']],
  [/ambassador|\bca\b/, ['ambassadors']],
  [/paid|social|\bads?\b|retarget|meta|instagram ads/, ['paid_social']],
  [/creator|influencer/, ['creators', 'paid_social']],
  [/organic|search|seo/, ['organic']],
  [/communit/, ['community', 'organic']],
  [/show[- ]?up engine|reminder|whatsapp|no[- ]?show engine|crm/, ['crm_whatsapp']],
];

function detectEdition(q, uiEdition, ctx) {
  if (/\b(2025|last year|historical|history|original|previous edition|past edition|campusfest 2025|cf25|old data|dataset)\b/.test(q)) return 'CF25';
  if (/\b(2027|ahmedabad|amdavad|live plan|this year|current plan|amd27)\b/.test(q)) return 'AMD27';
  if (/\bc0\d\b/.test(q)) return 'CF25';
  if (/\bl0\d\b|\bu\d+/.test(q)) return 'AMD27';
  return uiEdition || ctx.edition || 'AMD27';
}

function matchCampaigns(q, ed) {
  const camps = all('SELECT id, name, channel, owner_id, edition_id FROM campaigns WHERE edition_id=?', [ed]);
  const ids = [...q.matchAll(/\b([clu]\d{2,3})\b/gi)].map((m) => m[1].toUpperCase());
  const byId = camps.filter((c) => ids.includes(c.id));
  if (byId.length) return byId;
  const scored = camps.map((c) => {
    let s = 0;
    const words = c.name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !['campaign', 'loop', 'engine', 'only', 'attendee', 'attendees', 'verified', 'attendance', 'growth', 'plus'].includes(w));
    for (const w of words) if (q.includes(w)) s += 2;
    for (const [re, chans] of ALIASES) if (re.test(q) && chans.includes(c.channel)) s += 1;
    if (q.includes(c.name.toLowerCase())) s += 5;
    return { c, s };
  }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  if (!scored.length) return [];
  const top = scored[0].s;
  // keep near-ties only when the question compares several campaigns
  return scored.filter((x) => x.s >= top || (/\b(vs|versus|compare|and)\b/.test(q) && x.s >= 2)).map((x) => x.c);
}

function matchOwner(q) {
  return all('SELECT * FROM team_members').find((m) => m.name.toLowerCase().split(' ').some((p) => p.length > 2 && new RegExp(`\\b${p}\\b`).test(q)));
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
function parseDate(q, ed) {
  const iso = q.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (iso) return iso[1];
  const m = q.match(/\b(?:as of|on|by|until|till|through|snapshot)\s+(\d{1,2})?\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*(\d{1,2})?(?:,?\s*(20\d{2}))?/);
  if (!m) return null;
  const day = Number(m[1] || m[3]);
  if (!day) return null;
  const mon = MONTHS[m[2]];
  const year = m[4] ? Number(m[4]) : ed === 'CF25' ? 2025 : mon >= 8 ? 2026 : 2027;
  return `${year}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// metric vocabulary: key -> [regex, label, formula]
const METRICS = [
  ['cost_per_attendee', /cost per (verified )?(attendee|visitor|head|person who (came|attended))|\bcpa\b|cost per actual|acquisition cost/, 'cost per verified attendee', 'spend / verified attendees'],
  ['cost_per_reg', /cost per (registration|registrant|sign[- ]?up|reg)\b|\bcpr\b|cost per lead/, 'cost per registration', 'spend / registrations'],
  ['show_rate', /show[- ]?(up )?rate|turn ?out|attendance rate|no[- ]?show|showed up|show up/, 'show rate (registration -> verified attendance)', 'verified attendees / registrations'],
  ['ctr', /\bctr\b|click[- ]?through/, 'CTR', 'clicks / impressions'],
  ['identified_to_reg', /registration rate|identified.{0,20}regist|lead.{0,10}regist/, 'identified -> registration rate', 'registrations / identified people'],
  ['budget_used_pct', /budget (used|utili[sz]ation|burn)|burn rate/, 'budget used', 'spend / budget'],
  ['pace_index', /pace|pacing|ahead of|behind plan/, 'pace vs 2025 curve', 'registrations / expected-to-date'],
  ['projected_attendees', /projected attend|forecast|projection|expected attend/, 'projected attendees', 'projected registrations x expected show rate'],
  ['spend_inr', /\bspend\b|\bspent\b|how much (did we|have we) (spend|spent)|\bcost\b/, 'spend', 'sum of net posted spend'],
  ['budget_inr', /\bbudget\b/, 'budget', 'campaign budget'],
  ['attendees', /attendee|visitor|attended|footfall|turned up|came to|attendance/, 'verified attendees', 'distinct external admitted+verified'],
  ['registrations', /registration|registered|registrant|sign[- ]?ups?\b|signups/, 'registrations', 'distinct external registrants'],
  ['confirmed', /confirm/, 'confirmed registrations (latest status)', 'latest status = confirmed'],
  ['cancelled', /cancel/, 'cancelled registrations', 'latest status = cancelled'],
  ['waitlisted', /waitlist/, 'waitlisted registrations', 'latest status = waitlisted'],
  ['identified', /identified|\bleads?\b|interested people|people reached/, 'identified people', 'distinct external people first touched by campaign'],
  ['impressions', /impression/, 'impressions', 'sum (anonymous events)'],
  ['clicks', /\bclicks?\b/, 'clicks', 'sum (anonymous events)'],
  ['sessions', /session|traffic|landing/, 'landing sessions', 'sum (anonymous)'],
  ['reg_starts', /registration start|form start|started registration/, 'registration starts', 'sum (anonymous events)'],
  ['opt_outs', /opt(ed)?[- ]?outs?|unsubscrib/, 'opt-outs', 'distinct people who opted out'],
  ['questions', /question/, 'event questions submitted', 'distinct people'],
  ['brochure_downloads', /brochure|programme download/, 'brochure downloads', 'distinct people'],
  ['reach_reported_sum', /\breach\b/, 'reported reach (summed daily, not unique people)', 'sum of daily platform reach'],
];
function detectMetric(q) {
  for (const [k, re, label, formula] of METRICS) if (re.test(q)) return { key: k, label, formula };
  return null;
}

const STAGES = [
  ['impressions', /impression/], ['clicks', /\bclicks?\b/], ['sessions', /session|landing|visit/], ['reg_starts', /registration start|form start|start/],
  ['identified', /identified|lead|interest/], ['registrations', /registration|registered|sign[- ]?up/], ['confirmed', /confirm/],
  ['attendees', /attend|visitor|show|check[- ]?in|came/],
];
function detectStagePair(q) {
  if (!/\bto\b|->|→|into/.test(q)) return null;
  const hits = [];
  for (const [k, re] of STAGES) for (const m of q.matchAll(new RegExp(re.source, 'g'))) hits.push({ k, i: m.index, end: m.index + m[0].length });
  // a "registration" hit inside a "registration start" phrase belongs to reg_starts
  const starts = hits.filter((h) => h.k === 'reg_starts');
  const clean = hits.filter((h) => !(h.k === 'registrations' && starts.some((s) => h.i >= s.i && h.i < s.end + 1 && q.slice(h.i, h.i + 20).includes('start'))))
    .filter((h) => !(h.k === 'reg_starts' && !/start/.test(q.slice(h.i, h.end))));
  clean.sort((a, b) => a.i - b.i);
  const first = clean[0];
  const last = [...clean].reverse().find((h) => h.k !== first?.k);
  return first && last ? [first.k, last.k] : null;
}

// ---------------------------------------------------------------- data gaps
const UNSUPPORTED = [
  [/gender|\bmale\b|female|\bage\b|\bages\b|\bhow old\b|demograph|year of study/, 'attendee demographics (gender, age, year of study, course)', 'People are stored only with an id, display name, type, first-touch source and campaign.'],
  [/which colleges?|college names?|from which college|what college|top colleges/, 'which college each person studies at', 'The dataset has no college field for people, so college-level results cannot be computed.'],
  [/weather|rain|temperature/, 'weather', 'No weather data is stored.'],
  [/revenue|ticket (price|sales)|profit|\broi\b(?! in attendees)|income/, 'revenue, ticket sales or profit', 'Entry is modelled as free registration; no ticket price or revenue table exists. I can give cost per registration/attendee instead.'],
  [/sponsor/, 'sponsorship data', 'This Growth Center is built for Challenge A (attendees). The sponsor dataset is not imported.'],
  [/followers|instagram account|subscriber count/, 'social follower counts', 'Only campaign-level impressions, clicks, reach and sessions are stored.'],
  [/competitor|mood indigo|malhar|other fest/, 'competitor performance', 'No competitor data is stored (the strategy deck cites public footfall claims separately).'],
  [/\bnps\b|satisfaction|\bratings?\b|feedback|enjoy/, 'attendee satisfaction / feedback', 'No survey or feedback table exists.'],
  [/artist|performer|line-?up|headliner|\bfood\b|\bstalls?\b|merch sales/, 'programme, artists, food or merchandise', 'Only acquisition, registration and check-in data are stored.'],
  [/email address|phone number|contact details/, 'personal contact details', 'The dataset contains no contact details (and I would not expose them).'],
  [/\btime of day\b|hour of (check|arrival)|peak hour/, null, null],
];

// ---------------------------------------------------------------- explanations library (hypotheses, never stated as facts)
const HYPOTHESES = {
  paid_social: ['Audience/creative fatigue: retargeting pools are small, so frequency rises and cost per registration climbs.', 'Lower-intent registrants (2025 paid registrants showed up only 50% of the time).', 'Festive-season CPM inflation in Nov.'],
  creators: ['Creator audiences are broad and not commute-qualified for the venue.', 'Engagement without intent: views do not translate to registration.'],
  ambassadors: ['A long tail of inactive ambassadors (activity per ambassador is not tracked in the database).', 'Ambassadors placed in colleges where squads already operate (overlap).'],
  referrals: ['Referral CTA is not visible at the moment of highest intent (post-registration).', 'Reward is not attractive enough or unlocks too late.'],
  college_partners: ['Club leaders lose momentum after sign-up; exam calendars.'],
  organic: ['Search demand is seasonal and rises closer to the event.'],
  community: ['Community groups opt out when over-contacted (track opt-outs).'],
  crm_whatsapp: ['Template approval or delivery issues.'],
};

// ---------------------------------------------------------------- recommendations
function buildRecommendations(ed, T) {
  const cm = T('get_campaign_metrics', { edition: ed });
  const strategies = Object.fromEntries(all('SELECT * FROM strategies').map((s) => [s.id, s]));
  const C = cm.campaigns;
  const recs = [];
  if (!cm.event_started) {
    const scale = C.filter((c) => c.health.verdict === 'scale' && c.budget_inr != null).sort((a, b) => (a.projected_cost_per_attendee ?? 1e9) - (b.projected_cost_per_attendee ?? 1e9));
    for (const c of C.filter((x) => x.health.verdict === 'stop' && !['stopped', 'paused', 'completed'].includes(x.status))) {
      const to = scale[0];
      const sim = to ? T('simulate_reallocation', { edition: ed, from_campaign_id: c.id, to_campaign_id: to.id, amount_inr: c.budget_remaining }) : null;
      recs.push({ type: 'stop', campaign: c, to, sim,
        action: to ? `Stop ${c.name} (${c.id}) and move its remaining ${fmtR(c.budget_remaining)} to ${to.name} (${to.id})` : `Pause ${c.name} (${c.id})`,
        evidence: c.health.reasons, rule: strategies[c.strategy_id]?.stop,
        impact: sim && !sim.error ? `${sim.attendees.net >= 0 ? '+' : ''}${fmtN(sim.attendees.net)} projected attendees if ${to.id} scales to spend it (${fmtN(sim.attendees.gained)} gained in ${to.id} - ${fmtN(sim.attendees.lost)} lost in ${c.id}), +${fmtN(sim.registrations.net)} registrations; only ${sim.at_current_pace.net_attendees >= 0 ? '+' : ''}${fmtN(sim.at_current_pace.net_attendees)} at ${to.id}'s current pace - so pair the move with ${to.id}'s scale action` : 'n/a',
        task: { campaign_id: c.id, title: `Stop ${c.name} spend; reallocate ${fmtR(c.budget_remaining)} to ${to ? to.name : 'best-performing campaign'}`, owner_id: c.owner_id, priority: 'critical', days: 2 } });
    }
    for (const c of C.filter((x) => x.health.verdict === 'change')) {
      const s = strategies[c.strategy_id];
      const gapRegs = c.target_registrations ? Math.max(0, c.target_registrations - (c.projected_registrations || 0)) : 0;
      const gapAtt = c.expected_show_rate ? Math.round(gapRegs * c.expected_show_rate) : null;
      recs.push({ type: 'change', campaign: c, action: s?.change ? `${c.name}: ${s.change}` : `${c.name}: diagnose and fix the weakest funnel stage`,
        evidence: c.health.reasons, rule: s ? `Success: ${s.success}. Failure: ${s.failure}.` : null,
        impact: gapAtt ? `Closing the projection gap (${fmtN(c.target_registrations)} target - ${fmtN(c.projected_registrations)} projected = ${fmtN(gapRegs)} regs) is worth ~${fmtN(gapAtt)} attendees at the planned ${pct(c.expected_show_rate)} show rate` : `Brings ${c.id} back inside its threshold (k-factor/cost gate) - size depends on the fix`,
        task: { campaign_id: c.id, title: s?.change ? s.change.replace(/^[^:]*:\s*/, '').slice(0, 120) : `Fix weakest funnel stage in ${c.name}`, owner_id: c.owner_id, priority: 'high', days: 5 } });
    }
    for (const c of scale) {
      const s = strategies[c.strategy_id];
      recs.push({ type: 'scale', campaign: c, action: s?.scale ? `${c.name}: ${s.scale}` : `Scale ${c.name}`, evidence: c.health.reasons,
        impact: `Marginal cost ${fmtR(c.marginal_cost_per_reg)}/reg x ${pct(c.expected_show_rate)} show => ~${c.marginal_cost_per_reg && c.expected_show_rate ? fmtN(Math.round(100000 / c.marginal_cost_per_reg * c.expected_show_rate)) : 'n/a'} attendees per extra Rs 1 lakh`,
        task: { campaign_id: c.id, title: s?.scale ? s.scale.slice(0, 120) : `Scale ${c.name}`, owner_id: c.owner_id, priority: 'high', days: 7 } });
    }
  } else {
    // post-event edition: lessons for the next edition (compare cost per verified attendee)
    const sorted = [...C].filter((c) => c.cost_per_attendee != null).sort((a, b) => a.cost_per_attendee - b.cost_per_attendee);
    for (const c of C) {
      const v = c.health.verdict;
      if (v === 'on_track') continue;
      const type = v === 'stop' ? 'stop' : v === 'scale' ? 'scale' : 'change';
      const best = sorted[0];
      recs.push({ type, campaign: c,
        action: type === 'stop' ? `Next edition: cut ${c.name} to a capped test; its ${fmtR(c.spend_inr)} would have bought ~${fmtN(Math.round(c.spend_inr / best.cost_per_attendee))} attendees at ${best.name}'s ${fmtR(best.cost_per_attendee)}/attendee`
          : type === 'scale' ? `Next edition: scale ${c.name} (cheapest verified attendees)` : `Next edition: fix ${c.name} show rate before adding budget`,
        evidence: c.health.reasons, impact: type === 'stop' ? `+${fmtN(Math.round(c.spend_inr / best.cost_per_attendee) - c.attendees)} attendees for the same money (if ${best.name}'s cost held at scale - assumption)` : null,
        task: { campaign_id: c.id, title: type === 'stop' ? `Post-mortem: document why ${c.name} cost ${fmtR(c.cost_per_attendee)}/attendee and cap it next edition` : `Post-mortem: playbook for scaling ${c.name}`, owner_id: c.owner_id, priority: 'medium', days: 7 } });
    }
  }
  const order = { stop: 0, change: 1, scale: 2 };
  recs.sort((a, b) => order[a.type] - order[b.type]);
  return { recs, cm };
}

function recsMarkdown(recs, ed) {
  if (!recs.length) return 'Every campaign is inside its thresholds right now - no scale/change/stop action is triggered.';
  const label = { stop: 'STOP', change: 'CHANGE', scale: 'SCALE' };
  return recs.map((r, i) => `**${i + 1}. ${label[r.type]} - ${r.action}**\n- Evidence: ${r.evidence.join('; ')}${r.rule ? `\n- Rule (Slide 3): ${r.rule}` : ''}${r.impact ? `\n- Expected impact: ${r.impact}` : ''}`).join('\n\n');
}

// ---------------------------------------------------------------- main
export function localAnalyst({ message, edition, ctx = {}, conversationId }) {
  const raw = String(message || '').trim();
  const q = raw.toLowerCase();
  const calls = [];
  const T = (name, args) => { calls.push({ tool: name, args }); return executeTool(name, args, { conversationId }); };
  const ed = detectEdition(q, edition, ctx);
  // context from another edition is not reusable (different campaigns)
  if (ctx.edition && ctx.edition !== ed) ctx = {};
  let camps = matchCampaigns(q, ed);
  const explicitCamps = camps.length > 0;
  const pronoun = /\b(it|its|this|that|them|they|those|this campaign|that campaign|that one|the same)\b/.test(q);
  if (!camps.length && pronoun && ctx.focus?.length && (ctx.edition || ed) === ed) camps = ctx.focus.map((id) => get('SELECT id,name,channel,owner_id,edition_id FROM campaigns WHERE id=?', [id])).filter(Boolean);
  const asOf = parseDate(q, ed);
  let metric = detectMetric(q);
  // "cheapest/most expensive/efficient attendees" asks for a unit cost, not a volume
  if (metric && /cheap|expensive|efficien|costl/.test(q)) {
    if (metric.key === 'attendees') metric = { key: 'cost_per_attendee', label: 'cost per verified attendee', formula: 'spend / verified attendees' };
    else if (metric.key === 'registrations') metric = { key: 'cost_per_reg', label: 'cost per registration', formula: 'spend / registrations' };
  }
  const edName = ed === 'CF25' ? 'CampusFest 2025 (original dataset)' : 'Ahmedabad 2027 live plan (simulated data)';
  const out = (answer, extra = {}) => ({ answer: answer + `\n\n_Source: ${edName}${asOf ? `, snapshot ${asOf}` : ''}. Mode: local analyst (no LLM key) - numbers come from live database queries._`,
    tool_calls: calls, proposals: extra.proposals || [], context: { edition: ed, focus: (extra.focus || camps.map((c) => c.id)), recs: extra.recs ?? ctx.recs ?? null, last: extra.intent } });

  // 1. data the database cannot provide
  for (const [re, what, why] of UNSUPPORTED) {
    if (what && re.test(q)) {
      const o = T('get_overview', { edition: ed });
      return out(`**I can't answer that from the data.** The database has no information on ${what}. ${why}\n\nWhat I *can* tell you for ${edName}: ${fmtN(o.totals.registrations)} registrations, ${o.event_started ? `${fmtN(o.totals.attendees)} verified attendees` : `${fmtN(o.totals.projected_attendees)} projected attendees`}, ${fmtR(o.totals.spend_inr)} spent. To answer your question we would need to start capturing ${what} (e.g. as fields on the registration form).`, { intent: 'unsupported' });
    }
  }
  if (ed === 'AMD27' && /\b(actual(ly)?|how many) .*(attend|visitor|came|showed)/.test(q) && !/project|expect|forecast|plan/.test(q)) {
    const o = T('get_overview', { edition: ed });
    return out(`**Actual attendance for Ahmedabad 2027 doesn't exist yet**: the event is on 20-21 Feb 2027 (${o.progress.days_to_event} days after the data date ${o.as_of}). No check-ins are recorded.\n\nThe best available estimate is the **projection: ${fmtN(o.totals.projected_attendees)} attendees** vs the goal of ${fmtN(o.target.attendee_goal)} (${pct(o.progress.attendees_vs_goal)}). It is built from ${fmtN(o.totals.registrations)} registrations so far, extrapolated with the 2025 pacing curve, capped by remaining budget, then multiplied by each channel's planned show rate (an assumption from 2025 actuals) plus +${fmtN(o.totals.projected_show_up_uplift)} planned Show-Up Engine uplift and ${pct(o.totals.walkin_ratio_assumed)} walk-ins.`, { intent: 'unsupported' });
  }

  // 2. turn recommendations into tasks (requires user approval in UI)
  const wantsTask = /(create|make|add|open|log|raise|turn).{0,40}\btasks?\b|\b(go ahead|do it|approve|yes|sounds good|let'?s do|ok do|please do|assign it)\b/.test(q);
  if (wantsTask && !/how many tasks|list|show (me )?(the )?tasks|which tasks|open tasks|overdue/.test(q)) {
    let recs = ctx.recs;
    const explicit = raw.match(/task (?:to|for|:)\s*(.+?)(?:\s+for\s+(?:campaign\s+)?([CLU]\d{2,3}))?$/i);
    const proposals = [];
    const pronounOnly = explicit && /^(that|this|it|these|them|those|the (first|top|last)( one)?|all( of them)?|each|every one|the recommendation)\b/i.test(explicit[1].trim());
    if (explicit && !pronounOnly && (explicitCamps || explicit[2])) {
      const cid = explicit[2]?.toUpperCase() || camps[0].id;
      const c = get('SELECT * FROM campaigns WHERE id=?', [cid]);
      const owner = matchOwner(q);
      const p = T('propose_task', { campaign_id: cid, title: explicit[1].replace(/\s+for\s+.*$/i, '').slice(0, 140), owner_id: owner?.id || c.owner_id, priority: /urgent|critical|asap/.test(q) ? 'critical' : 'high', rationale: 'Requested directly by the user in the AI analyst chat.' });
      if (!p.error) proposals.push(p);
    } else {
      if (!recs || !recs.length) {
        const b = buildRecommendations(ed, T);
        recs = b.recs.map(slimRec);
      }
      let chosen = recs;
      if (explicitCamps) chosen = recs.filter((r) => camps.some((c) => c.id === r.campaign_id));
      else if (/\b(first|top|that|it|this)\b/.test(q) && !/\ball\b/.test(q)) chosen = recs.slice(0, 1);
      if (/\ball\b|each|every/.test(q)) chosen = recs;
      for (const r of chosen.slice(0, 5)) {
        const due = new Date(Date.now() + r.task.days * 86400000).toISOString().slice(0, 10);
        const p = T('propose_task', { campaign_id: r.task.campaign_id, title: r.task.title, owner_id: r.task.owner_id, priority: r.task.priority, due_date: due,
          description: r.action, rationale: r.evidence.join('; '), expected_impact: r.impact || '' });
        if (!p.error) proposals.push(p);
      }
    }
    if (!proposals.length) return out('There is no recommendation in this conversation to convert yet and I could not identify a campaign. Ask me "what should we do?" first, or say e.g. "create a task to refresh creatives for L05".', { intent: 'task' });
    return out(`I've drafted **${proposals.length} task proposal${proposals.length > 1 ? 's' : ''}**. Nothing is created until you click **Approve** on the card${proposals.length > 1 ? 's' : ''} below; then ${proposals.length > 1 ? 'they appear' : 'it appears'} in Campaigns -> Tasks with the evidence attached.\n\n${proposals.map((p) => `- **${p.title}** - ${p.campaign_name} (${p.campaign_id}), owner ${p.owner_name}, ${p.priority}, due ${p.due_date}`).join('\n')}`, { proposals, intent: 'task', recs, focus: proposals.map((p) => p.campaign_id) });
  }

  // 3. help
  if (/^(hi|hello|hey|help|what can you do|\?)\b/.test(q) || q.length < 3) {
    return out(`I'm the Growth Analyst. I query the live campaign database, so try:\n- "Which campaign is underperforming?"\n- "Why?" / "What should we do about it?" / "What's the expected impact?"\n- "Create a task for that"\n- "Compare cost per registration across campaigns"\n- "What was the show rate of Paid Social in 2025?"\n- "Where is the funnel bottleneck?"\n- "Are we on track for the attendee goal?"\n- "Which tasks are overdue?"`, { intent: 'help' });
  }

  // 4. recent changes
  if (/what changed|recent change|recently (changed|updated|edited)|activity log|who (changed|edited|updated)/.test(q)) {
    const ch = T('get_recent_changes', { limit: 10 });
    return out(`**Latest changes in the app**\n\n${ch.map((c) => `- ${c.at.replace('T', ' ')} - ${c.actor} ${c.action} ${c.entity}${c.entity_id ? ' ' + c.entity_id : ''}: ${String(c.detail || '').slice(0, 140)}`).join('\n')}`, { intent: 'changes' });
  }

  // 5. tasks / owners
  if (/\btasks?\b|to-?do|overdue|assigned|workload|who owns|who owned|owner|responsible|deadline|\bdue\b|working on|who (ran|runs|managed|manages)|busiest|who has the most/.test(q)) {
    const owner = matchOwner(q);
    if (/who owns|who owned|owner of|responsible for|who (runs|ran|managed|manages)|who is running/.test(q) && camps.length) {
      const cm = T('get_campaign_metrics', { edition: ed });
      return out(camps.map((c) => { const m = cm.campaigns.find((x) => x.id === c.id); return `- **${m.name} (${m.id})** is owned by **${m.owner_name}** (status ${m.status}${m.planned_end ? `, planned end ${m.planned_end.slice(0, 10)}` : ''}).`; }).join('\n'), { intent: 'owner' });
    }
    if (/workload|who has|busiest|team/.test(q) && !camps.length && !owner) {
      const team = T('get_team', { edition: ed });
      return out(`**Team workload (${edName})**\n\n| Owner | Campaigns | Open tasks | Overdue |\n|---|---|---|---|\n${team.map((m) => `| ${m.name} | ${m.campaigns} | ${m.open_tasks} | ${m.overdue_tasks} |`).join('\n')}`, { intent: 'team' });
    }
    const f = { edition: ed };
    if (camps.length === 1) f.campaign_id = camps[0].id;
    if (owner) f.owner_id = owner.id;
    if (/overdue|late|missed/.test(q)) f.overdue = true; else if (/open|pending|not done|outstanding|remaining/.test(q)) f.open = true;
    if (/blocked/.test(q)) f.status = 'blocked';
    if (/\bai\b|created by (the )?(ai|you)/.test(q)) f.created_by = 'ai';
    const t = T('get_tasks', f);
    if (!t.length) return out(`No tasks match (${Object.entries(f).map(([k, v]) => `${k}=${v}`).join(', ')}).`, { intent: 'tasks' });
    return out(`**${t.length} task${t.length > 1 ? 's' : ''}** (${Object.entries(f).filter(([k]) => k !== 'edition').map(([k, v]) => `${k}=${v}`).join(', ') || 'all'}):\n\n| Task | Campaign | Owner | Priority | Status | Due |\n|---|---|---|---|---|---|\n${t.slice(0, 25).map((x) => `| ${x.title}${x.created_by === 'ai' ? ' (AI)' : ''} | ${x.campaign_id || '-'} | ${x.owner_name || '-'} | ${x.priority} | ${x.status}${x.overdue ? ' (overdue)' : ''} | ${x.due_date || '-'} |`).join('\n')}`, { intent: 'tasks', focus: camps.map((c) => c.id) });
  }

  // 6. "what if" reallocation with explicit amount
  const amt = q.match(/(?:rs\.?|₹|inr)?\s*(\d[\d,]*(?:\.\d+)?)\s*(k|l|lakh|lac)?\b/);
  if (/what if|move|shift|realloc|transfer/.test(q) && camps.length >= 2) {
    let amount = amt ? Number(amt[1].replace(/,/g, '')) * (amt[2] === 'k' ? 1000 : amt[2] && amt[2] !== 'k' ? 100000 : 1) : null;
    // order: "from A to B" -> first mentioned is source
    const ordered = [...camps].sort((a, b) => q.indexOf(firstToken(a, q)) - q.indexOf(firstToken(b, q)));
    const [from, to] = /\bto\b.*\bfrom\b/.test(q) ? [ordered[1], ordered[0]] : [ordered[0], ordered[1]];
    const cm = T('get_campaign_metrics', { edition: ed, campaign_id: from.id }).campaigns[0];
    if (!amount || amount < 100) amount = cm.budget_remaining;
    const sim = T('simulate_reallocation', { edition: ed, from_campaign_id: from.id, to_campaign_id: to.id, amount_inr: amount });
    if (sim.error) return out(`I can't simulate that: ${sim.error}`, { intent: 'whatif' });
    return out(simMarkdown(sim), { intent: 'whatif', focus: [from.id, to.id] });
  }

  // 7. recommendations
  if (/recommend|should (we|i)|what (to|should|can) (we )?do|next step|action|double down|where (to|should).*(invest|spend|put)|realloc|shift budget|move budget|prioriti|scale|stop|kill|\bcut\b|improve|fix|optimi[sz]e/.test(q)) {
    const { recs } = buildRecommendations(ed, T);
    let rs = recs;
    if (camps.length) rs = recs.filter((r) => camps.some((c) => c.id === r.campaign.id));
    else if (/\bscale|double down|invest more|put more|grow\b/.test(q) && !/\b(stop|cut|kill|pause|change|fix|improve)\b/.test(q)) rs = recs.filter((r) => r.type === 'scale');
    else if (/\b(stop|cut|kill|pause)\b/.test(q) && !/scale/.test(q)) rs = recs.filter((r) => r.type === 'stop');
    if (camps.length && !rs.length) {
      const cm = T('get_campaign_metrics', { edition: ed, campaign_id: camps[0].id }).campaigns[0];
      return out(`**${cm.name} (${cm.id}) is ${cm.health.verdict.replace('_', ' ')}** - no scale/change/stop threshold is triggered.\n- ${cm.health.reasons.join('\n- ')}\n\nRecommendation: keep it running at plan and re-check weekly.`, { intent: 'recommend', recs: [] });
    }
    const slim = rs.map(slimRec);
    const head = ed === 'AMD27' ? `**Recommendations for ${edName}** (thresholds from the strategy's Slide 3; ranked stop -> change -> scale):` : `**Lessons from 2025 for the next edition** (the 2025 event is over; ranked by cost per verified attendee):`;
    return out(`${head}\n\n${recsMarkdown(rs, ed)}\n\nSay **"create tasks for these"** (or "create a task for the first one") and I'll draft them for your approval.`, { intent: 'recommend', recs: slim, focus: rs.map((r) => r.campaign.id) });
  }

  // 8. expected impact follow-up
  if (/impact|how (much|many) (more|extra|would)|what would (that|it|this) (do|mean|give)|result in|upside|benefit/.test(q)) {
    let recs = ctx.recs;
    if (!recs || !recs.length) recs = buildRecommendations(ed, T).recs.map(slimRec);
    if (camps.length) recs = recs.filter((r) => camps.some((c) => c.id === r.campaign_id));
    if (!recs.length) return out('There is no active recommendation to size. Ask "what should we do?" first.', { intent: 'impact' });
    return out(`**Expected impact (estimates - they rely on assumptions listed below):**\n\n${recs.map((r) => `- **${r.action}**: ${r.impact || 'not quantifiable from current data'}`).join('\n')}\n\n**How it's calculated:** moved budget / marginal cost per registration (max of last-14-day and cumulative cost/reg, from the database) x planned show rate (2025 channel actuals). The receiving campaign is assumed to get 15% more expensive as it scales. These are projections, not observed outcomes; attendance can only be verified at check-in.`, { intent: 'impact', recs });
  }

  // 9. diagnosis: underperformance
  if (!/^why\b/.test(q) && /under ?perform|worst|weak|struggl|problem|issue|behind|lagging|failing|\bbad\b|concern|attention|red flag|wrong|not working|poor/.test(q)) {
    const cm = T('get_campaign_metrics', { edition: ed });
    const sev = { stop: 0, change: 1, insufficient_data: 3, not_started: 4, on_track: 5, scale: 6 };
    let list = cm.campaigns.filter((c) => ['stop', 'change'].includes(c.health.verdict));
    if (camps.length) list = cm.campaigns.filter((c) => camps.some((x) => x.id === c.id));
    list.sort((a, b) => sev[a.health.verdict] - sev[b.health.verdict] || (b.cost_per_reg || 0) - (a.cost_per_reg || 0));
    if (!list.length) return out(`No campaign in ${edName} breaches a threshold right now.\n\n${cm.campaigns.map((c) => `- ${c.name}: ${c.health.verdict}`).join('\n')}`, { intent: 'diagnose', focus: [] });
    const top = list[0];
    const body = list.map((c) => `**${c.name} (${c.id}) - ${c.health.verdict.toUpperCase()}**\n- ${c.health.reasons.join('\n- ')}${ed === 'AMD27' && c.projected_cost_per_attendee ? `\n- Projected cost per attendee ${fmtR(c.projected_cost_per_attendee)} (= ${fmtR(c.spend_inr)} / (${fmtN(c.registrations)} regs x ${pct(c.expected_show_rate)} planned show))` : ''}${c.cost_per_attendee ? `\n- Cost per verified attendee ${fmtR(c.cost_per_attendee)} = ${fmtR(c.spend_inr)} / ${fmtN(c.attendees)}` : ''}`).join('\n\n');
    const healthy = cm.campaigns.filter((c) => ['scale', 'on_track'].includes(c.health.verdict)).map((c) => `${c.name} (${c.health.verdict.replace('_', ' ')}${c.cost_per_reg ? `, ${fmtR(c.cost_per_reg)}/reg` : ''})`);
    return out(`**${top.name} is the most urgent underperformer.**\n\n${body}\n\nFor comparison, healthy: ${healthy.join('; ') || 'none'}.\n\nAsk "why?" for evidence vs hypotheses, or "what should we do?" for actions.`, { intent: 'diagnose', focus: list.map((c) => c.id) });
  }

  // 10. why / explain (follow-up)
  if (/^why|\bwhy\b|reason|explain|cause|driv(er|ing)|root cause/.test(q)) {
    const targets = camps.length ? camps : (ctx.focus || []).map((id) => get('SELECT id FROM campaigns WHERE id=?', [id])).filter(Boolean);
    if (!targets.length) return out('Which campaign should I explain? Name it (e.g. "why is L05 expensive?") or ask "which campaign is underperforming?" first.', { intent: 'why' });
    const c = T('get_campaign_metrics', { edition: ed, campaign_id: targets[0].id }).campaigns[0];
    if (!c) return out(`Campaign ${targets[0].id} is not in ${edName}.`, { intent: 'why' });
    const all2 = T('get_campaign_metrics', { edition: ed }).campaigns;
    const med = (k) => { const v = all2.map((x) => x[k]).filter((x) => x != null).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
    const ev = [];
    if (c.cost_per_reg != null) ev.push(`Cost/registration ${fmtR(c.cost_per_reg)} vs edition median ${fmtR(med('cost_per_reg'))} (= ${fmtR(c.spend_inr)} / ${fmtN(c.registrations)})`);
    if (c.cost_per_reg_last14 != null && c.cost_per_reg_prior14 != null) ev.push(`Cost/registration last 14 days ${fmtR(c.cost_per_reg_last14)} vs prior 14 days ${fmtR(c.cost_per_reg_prior14)} (${c.cost_per_reg_last14 > c.cost_per_reg_prior14 ? '+' : ''}${pct(c.cost_per_reg_last14 / c.cost_per_reg_prior14 - 1)})`);
    if (c.ctr != null) ev.push(`CTR ${pct(c.ctr, 2)} vs median ${pct(med('ctr'), 2)}`);
    if (c.session_to_reg_start != null) ev.push(`Session -> registration start ${pct(c.session_to_reg_start)} vs median ${pct(med('session_to_reg_start'))}`);
    if (c.reg_start_to_reg != null && ed === 'AMD27') ev.push(`Registration start -> completed ${pct(c.reg_start_to_reg)} vs median ${pct(med('reg_start_to_reg'))}`);
    if (c.identified_to_reg != null) ev.push(`Identified -> registered ${pct(c.identified_to_reg)} vs median ${pct(med('identified_to_reg'))}`);
    if (c.show_rate != null) ev.push(`Show rate ${pct(c.show_rate)} vs median ${pct(med('show_rate'))} (${fmtN(c.attendees)} of ${fmtN(c.registrations)})`);
    if (c.opt_outs != null) ev.push(`Opt-outs: ${fmtN(c.opt_outs)} people (${pct(c.opt_outs / (c.identified || 1))} of identified)`);
    if (c.budget_used_pct != null) ev.push(`Budget used ${pct(c.budget_used_pct)} at ${c.pct_window_elapsed}% of the campaign window`);
    if (c.pace_index != null) ev.push(`Registrations ${fmtN(c.registrations)} vs ${fmtN(c.expected_regs_to_date)} expected by now on the 2025 pacing curve (${pct(c.pace_index, 0)})`);
    const hyp = HYPOTHESES[c.channel] || ['No channel-specific hypothesis on file.'];
    return out(`**Why ${c.name} (${c.id}) looks the way it does**\n\n**Evidence (from the database):**\n- ${ev.join('\n- ')}\n\n**Hypotheses (possible causes - NOT provable with current data):**\n- ${hyp.join('\n- ')}\n\n**What would confirm it:** ${c.channel === 'paid_social' ? 'ad-set level frequency and CPM by audience' : c.channel === 'ambassadors' ? 'registrations per ambassador code' : 'a field or event that captures the step directly'} - this is not stored yet, so treat the hypotheses as things to test, not facts.`, { intent: 'why', focus: [c.id] });
  }

  // 11. funnel / bottleneck
  if (/bottleneck|funnel|drop[- ]?off|leak|where .*(lose|losing|lost)|conversion (rate )?(by|per|at each) stage/.test(q)) {
    const cid = camps.length === 1 ? camps[0].id : undefined;
    const f = T('get_funnel', { edition: ed, campaign_id: cid, as_of: asOf });
    const st = f.stages;
    const rows = st.map((s, i) => `| ${s.label} | ${fmtN(s.value)} | ${i ? pct(s.conv_from_prev) : '-'} | ${s.kind} |`).join('\n');
    const personStages = st.filter((s, i) => i > 0 && s.kind !== 'anonymous' && st[i - 1].kind !== 'anonymous');
    const worst = [...personStages].sort((a, b) => (a.conv_from_prev ?? 1) - (b.conv_from_prev ?? 1))[0];
    let extra = '';
    if (!cid) {
      const cm = T('get_campaign_metrics', { edition: ed, as_of: asOf }).campaigns;
      const key = f.stages.some((s) => s.key === 'attendees') ? 'show_rate' : 'reg_start_to_reg';
      const ranked = cm.filter((c) => c[key] != null).sort((a, b) => a[key] - b[key]);
      if (ranked.length) extra = `\n\nBy campaign, the weakest ${key === 'show_rate' ? 'registration -> attendance' : 'registration start -> completion'} rates: ${ranked.slice(0, 3).map((c) => `${c.name} ${pct(c[key])}`).join(', ')}; best: ${ranked.slice(-2).map((c) => `${c.name} ${pct(c[key])}`).join(', ')}.`;
      if (f.walk_ins_unattributed) extra += `\n\nPlus ${fmtN(f.walk_ins_unattributed)} unattributed walk-in visitors (no registration) - total verified visitors = ${fmtN(st[st.length - 1].value + f.walk_ins_unattributed)}.`;
    }
    return out(`**Funnel - ${cid ? camps[0].name : edName}${f.as_of ? ` (as of ${f.as_of})` : ''}**\n\n| Stage | Count | Conv. from previous | Type |\n|---|---|---|---|\n${rows}\n\n${worst ? `**Biggest person-level drop:** ${worst.label} (${pct(worst.conv_from_prev)} of the previous stage).` : ''} Anonymous stages (impressions, clicks, sessions) are event counts, not unique people, so their ratios are indicative only.${extra}`, { intent: 'funnel' });
  }

  // 12. trends & anomalies
  if (/trend|over time|weekly|week over week|wow|daily|spike|anomal|unusual|outlier|momentum|recent|last (14|two|2) weeks|accelerat|slow(ing)? down|trajectory|growth rate/.test(q)) {
    const cid = camps.length === 1 ? camps[0].id : undefined;
    const tr = T('get_trend', { edition: ed, campaign_id: cid, granularity: 'week' });
    const s = tr.series.filter((x) => x.registrations > 0);
    const day = T('get_trend', { edition: ed, campaign_id: cid, granularity: 'day' }).series.filter((x) => x.registrations);
    const vals = day.map((d) => d.registrations);
    const mean = vals.reduce((a, b) => a + b, 0) / (vals.length || 1);
    const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / (vals.length || 1));
    const spikes = day.filter((d) => d.registrations > mean + 2.5 * sd);
    const last = s[s.length - 1], prev = s[s.length - 2];
    const cmFull = T('get_campaign_metrics', { edition: ed });
    const cm = cmFull.event_started ? [] : cmFull.campaigns;
    const drift = cm.filter((c) => c.cost_per_reg_last14 && c.cost_per_reg_prior14).map((c) => ({ c, d: c.cost_per_reg_last14 / c.cost_per_reg_prior14 - 1 })).sort((a, b) => b.d - a.d);
    return out(`**Weekly trend - ${cid ? camps[0].name : edName}**\n\n| Week | Registrations | Spend | Cost/reg | Cumulative regs |\n|---|---|---|---|---|\n${s.slice(-8).map((x) => `| ${x.period} | ${fmtN(x.registrations)} | ${fmtR(x.spend)} | ${fmtR(x.cost_per_reg)} | ${fmtN(x.cum_registrations)} |`).join('\n')}\n\n${last && prev ? `Latest full week vs previous: registrations ${prev.registrations ? pct(last.registrations / prev.registrations - 1) : 'n/a'}, cost/reg ${fmtR(prev.cost_per_reg)} -> ${fmtR(last.cost_per_reg)}. (The latest week may be partial.)` : ''}\n\n**Unusual days** (registrations > mean + 2.5 SD = ${mean.toFixed(1)} + 2.5 x ${sd.toFixed(1)}): ${spikes.length ? spikes.map((d) => `${d.period} (${d.registrations})`).join(', ') : 'none'}.\n\n**Cost drift (last 14 days vs prior 14):** ${cmFull.event_started ? 'n/a - campaigns have ended' : drift.length ? drift.slice(0, 4).map((x) => `${x.c.name} ${x.d > 0 ? '+' : ''}${pct(x.d)}`).join(', ') : 'not enough data'}.${drift[0] && drift[0].d > 0.1 ? ` ${drift[0].c.name} is getting more expensive - evidence of saturation; cause is a hypothesis until ad-set data is available.` : ''}`, { intent: 'trend' });
  }

  // 13. conversion between two named stages
  const pair = detectStagePair(q);
  if (pair && /conver|rate|ratio|percent|%|how many .* (became|turned)|from/.test(q)) {
    const cm = T('get_campaign_metrics', { edition: ed, as_of: asOf });
    const set = (camps.length ? cm.campaigns.filter((c) => camps.some((x) => x.id === c.id)) : cm.campaigns).filter((c) => c[pair[0]]);
    const [a, b] = pair;
    const avail = (k) => set.some((c) => c[k] != null && (k !== 'attendees' || cm.event_started));
    if (!avail(a) || !avail(b)) return out(`That conversion can't be computed for ${edName}: ${!avail(a) ? a : b} is not recorded${b === 'attendees' && !cm.event_started ? ' (the event has not happened yet)' : ''}.`, { intent: 'conversion' });
    const A1 = set.reduce((s, c) => s + (c[a] || 0), 0), B1 = set.reduce((s, c) => s + (c[b] || 0), 0);
    const per = set.length > 1 ? `\n\n| Campaign | ${a} | ${b} | rate |\n|---|---|---|---|\n${set.map((c) => `| ${c.name} | ${fmtN(c[a])} | ${fmtN(c[b])} | ${pct(c[a] ? c[b] / c[a] : null)} |`).join('\n')}` : '';
    const total = B1 / A1;
    return out(`**${a} -> ${b}${camps.length === 1 ? ` for ${set[0].name}` : ''}: ${pct(total)}** (= ${fmtN(B1)} / ${fmtN(A1)})${per}${['impressions', 'clicks', 'sessions', 'reg_starts'].includes(a) ? '\n\nNote: the first stage is an anonymous event count, not unique people.' : ''}`, { intent: 'conversion' });
  }

  // 14. attendance detail (2025)
  if (ed === 'CF25' && /both days|each day|per day|day ?1|day ?2|walk[- ]?in|denied|pending|staff|test record|internal|duplicate|import|unverified|scanner|manual/.test(q)) {
    const d = T('get_attendance_detail', {});
    const imp = all('SELECT * FROM import_log');
    return out(`**2025 attendance detail**\n- Unique verified external visitors: **${fmtN(d.unique_verified_external_visitors)}** (${fmtN(d.one_day)} came one day, ${fmtN(d.both_days)} came both days)\n- By day: ${d.by_day.map((x) => `${x.day}: ${fmtN(x.visitors)}`).join(', ')}\n- Admissions by source: ${d.admissions_by_source.map((x) => `${x.scan_source} ${fmtN(x.admissions)}`).join(', ')}\n- Excluded check-in records: ${d.excluded_records.map((x) => `${x.person_type}/${x.result}/${x.verification}: ${x.records}`).join('; ')}\n- Confirmed registrants who never had a verified admission: ${fmtN(d.no_show_confirmed)}\n- Walk-ins (verified visitors without registration): ${fmtN(get("SELECT COUNT(DISTINCT c.person_id) n FROM checkins c JOIN people p USING(person_id) WHERE p.person_type='external' AND c.result='admitted' AND c.verification='verified' AND c.person_id NOT IN (SELECT person_id FROM registrations)").n)}\n- Import de-duplication: ${imp.filter((x) => x.duplicates_skipped).map((x) => `${x.table_name} ${x.duplicates_skipped} duplicate rows skipped`).join(', ')}`, { intent: 'attendance' });
  }

  // 15. strategies
  if (/strateg|\bs[1-5]\b|threshold|guardrail|plan b|the five|bets?\b|rice/.test(q)) {
    const s = T('get_strategies', {});
    return out(`**The five bets (ranked by attendee-RICE)**\n\n| # | Strategy | Decision | Budget | +Attendees (base) | Scale / change / stop |\n|---|---|---|---|---|---|\n${s.map((x) => `| ${x.id} | ${x.name} | ${x.decision} | ${fmtR(x.budget)} | ${fmtN(x.incremental_attendees)} | ${x.scale} / ${x.change} / ${x.stop} |`).join('\n')}`, { intent: 'strategies' });
  }

  // 16. comparisons / rankings
  if (/compare|comparison|\bvs\.?\b|versus|best|top|rank|highest|lowest|most|least|which campaign|cheapest|efficient|better|worse/.test(q)) {
    const m = metric || { key: ed === 'CF25' ? 'cost_per_attendee' : 'cost_per_reg', label: ed === 'CF25' ? 'cost per verified attendee' : 'cost per registration' };
    const cm = T('get_campaign_metrics', { edition: ed, as_of: asOf });
    let set = camps.length >= 2 ? cm.campaigns.filter((c) => camps.some((x) => x.id === c.id)) : cm.campaigns;
    let key = m.key;
    if (key === 'cost_per_attendee' && !cm.event_started) key = 'projected_cost_per_attendee';
    if (key === 'attendees' && !cm.event_started) key = 'projected_attendees';
    if (key === 'show_rate' && !cm.event_started) key = 'expected_show_rate';
    set = set.filter((c) => c[key] != null);
    if (!set.length) return out(`${m.label} is not available for ${edName}.`, { intent: 'compare' });
    const lowerBetter = /cost|cpa|cpr/.test(key);
    const sorted = [...set].sort((a, b) => (lowerBetter ? a[key] - b[key] : b[key] - a[key]));
    const fmt = (v) => (/rate|ctr|pct|index|share/.test(key) ? pct(v) : /cost|spend|budget/.test(key) ? fmtR(v) : fmtN(v));
    const note = key !== m.key ? `\n\nNote: the event hasn't happened, so I used **${key.replace(/_/g, ' ')}** (a projection/assumption) instead of the actual.` : '';
    return out(`**${m.label} - ${lowerBetter ? 'lowest' : 'highest'} first (${edName})**\n\n| # | Campaign | ${key.replace(/_/g, ' ')} | Spend | Registrations | ${cm.event_started ? 'Verified attendees' : 'Projected attendees'} |\n|---|---|---|---|---|---|\n${sorted.map((c, i) => `| ${i + 1} | ${c.name} (${c.id}) | ${fmt(c[key])} | ${fmtR(c.spend_inr)} | ${fmtN(c.registrations)} | ${fmtN(cm.event_started ? c.attendees : c.projected_attendees)} |`).join('\n')}\n\nBest: **${sorted[0].name}**; worst: **${sorted[sorted.length - 1].name}**${sorted.length > 1 && sorted[0][key] && sorted[sorted.length - 1][key] ? ` (${(Math.max(sorted[0][key], sorted[sorted.length - 1][key]) / Math.min(sorted[0][key], sorted[sorted.length - 1][key])).toFixed(1)}x gap)` : ''}.${note}`, { intent: 'compare', focus: [sorted[sorted.length - 1].id] });
  }

  // 17. targets / progress
  if (/target|goal|on track|progress|will we|\bhit\b|reach the|capacity|how far|gap|overall|summary|status|how are we doing|kpi|headline/.test(q) && !explicitCamps) {
    const o = T('get_overview', { edition: ed, as_of: asOf });
    const t = o.target, x = o.totals;
    if (o.event_started) {
      return out(`**${edName} - results vs ${t.target_version}** (as of ${o.as_of})\n- Verified external visitors: **${fmtN(x.attendees)}** vs goal ${fmtN(t.attendee_goal)} (${pct(o.progress.attendees_vs_goal)}) - ${fmtN(x.attendees_attributed)} attributed to campaigns + ${fmtN(x.walk_ins)} walk-ins\n- Registrations: ${fmtN(x.registrations)} vs ${fmtN(t.registration_goal)} (${pct(o.progress.registrations_vs_goal)})\n- Identified external people: ${fmtN(x.identified)} vs ${fmtN(t.identified_goal)} (${pct(o.progress.identified_vs_goal)})\n- Spend ${fmtR(x.spend_inr)} of ${fmtR(t.budget_inr)} (${pct(o.progress.budget_used)}); cost per verified visitor ${fmtR(x.cost_per_attendee)} = ${fmtR(x.spend_inr)} / ${fmtN(x.attendees)}\n- Registration -> attendance: ${pct(x.show_rate)} (${fmtN(x.attendees_attributed)} / ${fmtN(x.registrations)})`, { intent: 'overview' });
    }
    if (o.totals.projected_attendees == null) {
      return out(`**${edName} as of ${o.as_of}** (before the event, goal version: ${t.target_version})\n- Registrations so far: ${fmtN(x.registrations)} vs goal ${fmtN(t.registration_goal)} (${pct(o.progress.registrations_vs_goal)})\n- Identified people: ${fmtN(x.identified)} vs ${fmtN(t.identified_goal)}\n- Spend ${fmtR(x.spend_inr)} of ${fmtR(t.budget_inr)}\n- No attendance projection: this historical snapshot has no planned show rates (using 2025's actual show rate would leak a later outcome into an earlier snapshot).`, { intent: 'overview' });
    }
    const gap = t.attendee_goal - x.projected_attendees;
    return out(`**${edName} - are we on track?** (data through ${o.as_of}, ${o.progress.days_to_event} days to the event)\n- **Projected attendees: ${fmtN(x.projected_attendees)}** vs base goal ${fmtN(t.attendee_goal)} (${pct(o.progress.attendees_vs_goal)}) and stretch ${fmtN(t.stretch_attendee_goal)}. ${gap > 0 ? `Gap: **${fmtN(gap)}**.` : `Ahead by ${fmtN(-gap)}.`}\n- Registrations: ${fmtN(x.registrations)} now; projected ${fmtN(x.projected_registrations)} vs goal ${fmtN(t.registration_goal)} (${pct(o.progress.projected_registrations_vs_goal)})\n- Spend ${fmtR(x.spend_inr)} of ${fmtR(t.budget_inr)} (${pct(o.progress.budget_used)}); blended cost/reg ${fmtR(x.cost_per_reg)}; unallocated contingency ${fmtR(x.unallocated_budget)}\n- Capacity: ${fmtN(t.capacity_unique)} unique visitors (${fmtN(t.daily_entry_cap)}/day cap) -> headroom ${fmtN(o.progress.capacity_headroom)}\n- Open tasks ${o.tasks.open || 0}, overdue ${o.tasks.overdue || 0}\n\n**How the projection works:** per campaign, registrations / 2025 cumulative pacing share at the same % of the window, capped by remaining budget / marginal cost per reg, x planned show rate; + Show-Up Engine uplift ${fmtN(x.projected_show_up_uplift)} (planned, unmeasured) + walk-ins ${pct(x.walkin_ratio_assumed)} (2025 ratio). Early in a campaign this is uncertain.`, { intent: 'overview' });
  }

  // 18. budget
  if (/budget|spend|spent|remaining|contingency|burn|allocation|money/.test(q) && !camps.length) {
    const b = T('get_budget', { edition: ed });
    return out(`**Budget - ${edName}**\n- Total ${fmtR(b.total_budget)}, spent ${fmtR(b.total_spend)} (${pct(b.total_spend / b.total_budget)}), allocated to campaigns ${fmtR(b.allocated_to_campaigns)}, unallocated ${fmtR(b.unallocated)}${b.note ? `\n- Note: ${b.note}` : ''}\n\n| Campaign | Budget | Spend | Used | Remaining | Window elapsed |\n|---|---|---|---|---|---|\n${b.campaigns.map((c) => `| ${c.name} | ${fmtR(c.budget)} | ${fmtR(c.spend)} | ${pct(c.used_pct)} | ${fmtR(c.remaining)} | ${c.pct_window_elapsed ?? '-'}% |`).join('\n')}`, { intent: 'budget' });
  }

  // 19. single metric retrieval (campaign or edition)
  if (metric || camps.length) {
    const cm = T('get_campaign_metrics', { edition: ed, as_of: asOf });
    const set = camps.length ? cm.campaigns.filter((c) => camps.some((x) => x.id === c.id)) : null;
    if (!metric && set) {
      return out(set.map((c) => campaignCard(c, cm.event_started)).join('\n\n'), { intent: 'campaign' });
    }
    const k = metric.key;
    const notYet = !cm.event_started && ['attendees', 'show_rate', 'cost_per_attendee', 'confirmed', 'cancelled', 'waitlisted'].includes(k);
    if (notYet) {
      const alt = k === 'show_rate' ? 'expected_show_rate' : k === 'cost_per_attendee' ? 'projected_cost_per_attendee' : 'projected_attendees';
      const src = set || cm.campaigns;
      return out(`**${metric.label} isn't observable yet** for ${edName} - the event is on 20-21 Feb 2027${['confirmed', 'cancelled', 'waitlisted'].includes(k) ? ' and registration status history is not tracked for aggregate campaigns' : ''}.\n\nClosest available figure (${alt.replace(/_/g, ' ')}, a projection based on planned 2025 show rates):\n${src.filter((c) => c[alt] != null).map((c) => `- ${c.name}: ${alt.includes('rate') ? pct(c[alt]) : alt.includes('cost') ? fmtR(c[alt]) : fmtN(c[alt])}`).join('\n')}`, { intent: 'metric' });
    }
    const isRate = /rate|ctr|pct|index|identified_to_reg/.test(k);
    const fmt = (v) => (isRate ? pct(v) : /cost|spend|budget/.test(k) ? fmtR(v) : fmtN(v));
    const parts = (c) => {
      const p = { cost_per_reg: `${fmtR(c.spend_inr)} / ${fmtN(c.registrations)}`, cost_per_attendee: `${fmtR(c.spend_inr)} / ${fmtN(c.attendees)}`, show_rate: `${fmtN(c.attendees)} / ${fmtN(c.registrations)}`,
        ctr: `${fmtN(c.clicks)} / ${fmtN(c.impressions)}`, identified_to_reg: `${fmtN(c.registrations)} / ${fmtN(c.identified)}`, budget_used_pct: `${fmtR(c.spend_inr)} / ${fmtR(c.budget_inr)}`,
        pace_index: `${fmtN(c.registrations)} / ${fmtN(c.expected_regs_to_date)} expected`, projected_attendees: `${fmtN(c.projected_registrations)} projected regs x ${pct(c.expected_show_rate)}` };
      return p[k] ? ` (= ${p[k]})` : '';
    };
    if (set) {
      const missing = set.filter((c) => c[k] == null);
      const lines = set.filter((c) => c[k] != null).map((c) => `- **${c.name} (${c.id})** ${metric.label}: **${fmt(c[k])}**${parts(c)}`);
      const miss = missing.map((c) => `- ${c.name}: ${metric.label} is not available${k === 'budget_inr' && ed === 'CF25' ? ' (the 2025 dataset has only a total budget, no per-campaign budgets)' : k === 'identified' && ed === 'AMD27' ? ' (identified people are not tracked for aggregate 2027 campaigns)' : ''}.`);
      const additive = ['spend_inr', 'registrations', 'attendees', 'impressions', 'clicks', 'sessions', 'reg_starts', 'identified', 'confirmed', 'cancelled', 'waitlisted', 'opt_outs', 'questions', 'brochure_downloads', 'budget_inr'].includes(k);
      const withVal = set.filter((c) => c[k] != null);
      if (additive && withVal.length > 1) lines.push(`\n**Combined: ${fmt(withVal.reduce((a, c) => a + c[k], 0))}** (${withVal.map((c) => fmt(c[k])).join(' + ')})`);
      return out([...lines, ...miss].join('\n'), { intent: 'metric' });
    }
    // edition-level
    const o = T('get_overview', { edition: ed, as_of: asOf });
    const tot = { ...o.totals };
    const sumK = cm.campaigns.filter((c) => c[k] != null);
    const edVal = tot[k] !== undefined && tot[k] !== null ? tot[k]
      : (['opt_outs', 'questions', 'brochure_downloads', 'budget_inr', 'reach_reported_sum', 'cancelled', 'waitlisted'].includes(k) && sumK.length ? sumK.reduce((a, c) => a + c[k], 0) : null);
    const tbl = cm.campaigns.filter((c) => c[k] != null).map((c) => `| ${c.name} | ${fmt(c[k])} |`).join('\n');
    if (edVal == null && !tbl) return out(`${metric.label} is not recorded for ${edName}.`, { intent: 'metric' });
    const totFormula = { cost_per_reg: `${fmtR(tot.spend_inr)} / ${fmtN(tot.registrations)}`, cost_per_attendee: `${fmtR(tot.spend_inr)} / ${fmtN(tot.attendees)} (incl. ${fmtN(tot.walk_ins)} walk-ins)`, show_rate: `${fmtN(tot.attendees_attributed)} attributed attendees / ${fmtN(tot.registrations)} registrations` }[k];
    return out(`${edVal != null ? `**Total ${metric.label}: ${fmt(edVal)}**${totFormula ? ` (= ${totFormula})` : ''}\n\n` : ''}| Campaign | ${metric.label} |\n|---|---|\n${tbl}${k === 'attendees' && tot.walk_ins ? `\n\nCampaign rows sum to ${fmtN(tot.attendees_attributed)}; ${fmtN(tot.walk_ins)} walk-ins have no campaign. Excluded: internal/staff/test people, denied and pending/unverified check-ins, duplicate import rows.` : ''}${k === 'reach_reported_sum' ? '\n\nCaution: daily reach is summed, so the same person can be counted many times.' : ''}`, { intent: 'metric' });
  }

  // 20. fallback: be explicit that this could not be mapped to data
  return out(`I couldn't map that question to the data I have, so I won't guess.\n\nThe database covers, per campaign: impressions, clicks, reported reach, sessions, registration starts, spend, budgets, owners, deadlines and tasks; for 2025 also person-level identified people, registrations, status history (confirmed/cancelled/waitlisted) and verified check-ins. Try rephrasing with a campaign and a metric, e.g. "cost per registration for L03" or "show rate of referrals in 2025".`, { intent: 'fallback' });
}

function firstToken(c, q) {
  const words = c.name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
  const idx = words.map((w) => q.indexOf(w)).filter((i) => i >= 0);
  const idIdx = q.indexOf(c.id.toLowerCase());
  const all3 = [...idx, ...(idIdx >= 0 ? [idIdx] : [])];
  return all3.length ? q.slice(Math.min(...all3), Math.min(...all3) + 3) : '~~~';
}

function slimRec(r) {
  return { type: r.type, campaign_id: r.campaign.id, action: r.action, evidence: r.evidence, impact: r.impact, task: r.task };
}

function simMarkdown(sim) {
  return `**What-if: move ${fmtR(sim.amount_moved)} from ${sim.from.name} to ${sim.to.name}**${sim.capped_to_remaining_budget ? ' (capped to the remaining budget)' : ''}\n- Registrations: -${fmtN(sim.registrations.lost)} (at ${fmtR(sim.from.marginal_cost_per_reg)}/reg) +${fmtN(sim.registrations.gained)} (at ${fmtR(sim.to.assumed_cost_after_scaling)}/reg) = **${sim.registrations.net >= 0 ? '+' : ''}${fmtN(sim.registrations.net)}**\n- Attendees: -${fmtN(sim.attendees.lost)} (x ${pct(sim.from.show_rate_used)}) +${fmtN(sim.attendees.gained)} (x ${pct(sim.to.show_rate_used)}) = **${sim.attendees.net >= 0 ? '+' : ''}${fmtN(sim.attendees.net)}** if ${sim.to.name} scales activity to use the money
- At ${sim.to.name}'s current pace it can absorb only ${fmtN(sim.at_current_pace.registrations_absorbable)} more registrations -> net **${sim.at_current_pace.net_attendees >= 0 ? '+' : ''}${fmtN(sim.at_current_pace.net_attendees)}** attendees (what the dashboard projection will show until new results arrive)\n\nAssumptions:\n- ${sim.assumptions.join('\n- ')}`;
}

function campaignCard(c, started) {
  const L = [`**${c.name} (${c.id})** - ${c.status}, owner ${c.owner_name}, health **${c.health.verdict.replace('_', ' ')}**`];
  L.push(`- Spend ${fmtR(c.spend_inr)}${c.budget_inr != null ? ` of ${fmtR(c.budget_inr)} (${pct(c.budget_used_pct)})` : ' (no campaign budget in the 2025 dataset)'}`);
  L.push(`- Impressions ${fmtN(c.impressions)}, clicks ${fmtN(c.clicks)} (CTR ${pct(c.ctr, 2)}), sessions ${fmtN(c.sessions)}, reg starts ${fmtN(c.reg_starts)}`);
  if (c.identified != null) L.push(`- Identified people ${fmtN(c.identified)} -> registrations ${fmtN(c.registrations)} (${pct(c.identified_to_reg)})`);
  else L.push(`- Registrations ${fmtN(c.registrations)}${c.target_registrations ? ` of ${fmtN(c.target_registrations)} target (${pct(c.registration_progress)}); expected by now ${fmtN(c.expected_regs_to_date)} -> pace ${pct(c.pace_index, 0)}` : ''}`);
  if (started) L.push(`- Confirmed ${fmtN(c.confirmed)}, cancelled ${fmtN(c.cancelled)}, waitlisted ${fmtN(c.waitlisted)}; verified attendees **${fmtN(c.attendees)}** (show rate ${pct(c.show_rate)})`);
  L.push(`- Cost/reg ${fmtR(c.cost_per_reg)}${started ? `, cost per verified attendee **${fmtR(c.cost_per_attendee)}**` : `, projected cost/attendee ${fmtR(c.projected_cost_per_attendee)}; projected ${fmtN(c.projected_registrations)} regs -> ${fmtN(c.projected_attendees)} attendees (${c.projection_method})`}`);
  L.push(`- Health reasons: ${c.health.reasons.join('; ')}`);
  return L.join('\n');
}
