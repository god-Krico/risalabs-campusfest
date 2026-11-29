// All dashboard and AI numbers are computed here, on demand, from the database (no cached aggregates).
//
// Metric definitions (follow the dataset's own rules):
//  - identified people   : distinct EXTERNAL people whose first_campaign_id is the campaign, first seen <= as-of
//  - registrations       : distinct EXTERNAL people with a registration <= as-of  (+ logged aggregate registrations)
//  - confirmed/cancelled : latest registration_history version at or before as-of
//  - verified attendees  : distinct EXTERNAL people with an admitted + verified check-in <= as-of (+ logged attendees)
//                          attributed through the registration's campaign; walk-ins are unattributed
//  - spend               : net posted ledger (debits - credits) <= as-of, exact duplicate import rows removed at import
import { all, get } from './db.js';

const DAY = 86400000;
const r1 = (x) => (x == null || !isFinite(x) ? null : Math.round(x * 10) / 10);
const r4 = (x) => (x == null || !isFinite(x) ? null : Math.round(x * 10000) / 10000);
const div = (a, b) => (b ? a / b : null);
const endOfDay = (d) => (d.length > 10 ? d : d + 'T23:59:59');
export const todayISO = () => new Date().toISOString().slice(0, 10);

// Strategy guardrails from Slide 3 (model/growth_model.py). Cost thresholds in INR per registration.
export const THRESHOLDS = {
  S1: { metric: 'cost_per_reg', success: 90, failure: 120, label: 'College Club Squads' },
  S2: { metric: 'k_factor', success: 0.14, failure: 0.08, stopBelow: 0.05, stopAfterSpend: 25000, label: 'Referral loop' },
  S3: { metric: 'cost_per_reg', success: 105, failure: 150, label: 'Ambassadors' },
  S4: { metric: 'reconfirm_rate', success: 0.7, failure: 0.5, label: 'Show-Up Engine' },
  S5: { metric: 'cost_per_reg', success: 135, failure: 180, stopAfterSpend: 30000, label: 'Paid retargeting' },
};

export function editions() {
  return all('SELECT * FROM editions ORDER BY is_live DESC');
}

export function editionAsOf(edId) {
  const ed = get('SELECT * FROM editions WHERE id=?', [edId]);
  if (!ed) throw new Error(`Unknown edition ${edId}`);
  const m = get(`SELECT MAX(date) AS d FROM campaign_daily_metrics m JOIN campaigns c ON c.id=m.campaign_id
                 WHERE c.edition_id=? AND m.source!='original'`, [edId]);
  let asOf = ed.data_through;
  if (m && m.d && m.d > asOf) asOf = m.d;
  return { ed, asOf };
}

export function activeTarget(edId, asOf) {
  return get(`SELECT * FROM targets WHERE edition_id=? AND effective_at<=? ORDER BY effective_at DESC LIMIT 1`, [edId, endOfDay(asOf)])
    || get(`SELECT * FROM targets WHERE edition_id=? ORDER BY effective_at LIMIT 1`, [edId]);
}

function curveAt(pct) {
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  return get('SELECT cum_share FROM pacing_curve WHERE pct_elapsed=?', [p])?.cum_share ?? null;
}

function personLevel(edId, cut) {
  // returns maps campaign_id -> counts (only CF25 has person-level rows, but query is generic)
  const by = {};
  const bump = (cid, k, n) => { if (!cid) return; (by[cid] ||= {})[k] = n; };
  for (const r of all(`SELECT first_campaign_id cid, COUNT(*) n FROM people WHERE person_type='external' AND first_seen_at<=?
        AND first_campaign_id IN (SELECT id FROM campaigns WHERE edition_id=?) GROUP BY 1`, [cut, edId])) bump(r.cid, 'identified', r.n);
  for (const r of all(`SELECT r.campaign_id cid, COUNT(DISTINCT r.person_id) n FROM registrations r JOIN people p USING(person_id)
        WHERE p.person_type='external' AND r.registered_at<=? AND r.campaign_id IN (SELECT id FROM campaigns WHERE edition_id=?) GROUP BY 1`, [cut, edId])) bump(r.cid, 'registrations', r.n);
  const st = all(`WITH v AS (SELECT h.registration_id, h.campaign_id, h.status,
          ROW_NUMBER() OVER (PARTITION BY h.registration_id ORDER BY h.effective_at DESC, h.history_id DESC) rn
        FROM registration_history h JOIN people p USING(person_id) WHERE p.person_type='external' AND h.effective_at<=?
          AND h.campaign_id IN (SELECT id FROM campaigns WHERE edition_id=?))
        SELECT campaign_id cid, status, COUNT(*) n FROM v WHERE rn=1 GROUP BY 1,2`, [cut, edId]);
  for (const r of st) bump(r.cid, r.status, r.n);
  for (const r of all(`SELECT r.campaign_id cid, COUNT(DISTINCT c.person_id) n FROM checkins c JOIN people p USING(person_id)
        JOIN registrations r ON r.registration_id=c.registration_id
        WHERE p.person_type='external' AND c.result='admitted' AND c.verification='verified' AND c.occurred_at<=?
          AND r.campaign_id IN (SELECT id FROM campaigns WHERE edition_id=?) GROUP BY 1`, [cut, edId])) bump(r.cid, 'attendees', r.n);
  for (const r of all(`SELECT campaign_id cid, event_type, COUNT(DISTINCT person_id) n FROM interactions WHERE occurred_at<=?
        AND campaign_id IN (SELECT id FROM campaigns WHERE edition_id=?) GROUP BY 1,2`, [cut, edId])) bump(r.cid, 'int_' + r.event_type, r.n);
  return by;
}

function cf25WalkinRatio() {
  const w = unattributedVisitors('CF25', '9999-12-31');
  const a = get(`SELECT COUNT(DISTINCT c.person_id) n FROM checkins c JOIN people p USING(person_id) JOIN registrations r ON r.registration_id=c.registration_id
      WHERE p.person_type='external' AND c.result='admitted' AND c.verification='verified'`).n;
  return a ? w / a : 0;
}

function unattributedVisitors(edId, cut) {
  // verified external visitors without a registration (walk-ins). Only meaningful for CF25.
  if (edId !== 'CF25') return 0;
  return get(`SELECT COUNT(DISTINCT c.person_id) n FROM checkins c JOIN people p USING(person_id)
      WHERE p.person_type='external' AND c.result='admitted' AND c.verification='verified' AND c.occurred_at<=?
        AND c.person_id NOT IN (SELECT person_id FROM registrations)`, [cut]).n;
}

export function campaignMetrics(edId, { asOf, campaignId } = {}) {
  const { ed, asOf: defAsOf } = editionAsOf(edId);
  asOf = asOf || defAsOf;
  const cut = endOfDay(asOf);
  const pl = personLevel(edId, cut);
  const eventStarted = cut >= ed.event_start;
  const camps = all(`SELECT c.*, t.name AS owner_name, s.name AS strategy_name FROM campaigns c
      LEFT JOIN team_members t ON t.id=c.owner_id LEFT JOIN strategies s ON s.id=c.strategy_id
      WHERE c.edition_id=? ${campaignId ? 'AND c.id=?' : ''} ORDER BY c.id`, campaignId ? [edId, campaignId] : [edId]);
  const agg = {};
  for (const r of all(`SELECT campaign_id, SUM(impressions) impressions, SUM(clicks) clicks, SUM(reach) reach, SUM(sessions) sessions,
        SUM(reg_starts) reg_starts, SUM(COALESCE(registrations,0)) logged_regs, SUM(COALESCE(attendees,0)) logged_att,
        SUM(spend_inr) spend, COUNT(*) days, MIN(date) first_date, MAX(date) last_date
      FROM campaign_daily_metrics WHERE date<=? AND campaign_id IN (SELECT id FROM campaigns WHERE edition_id=?) GROUP BY 1`, [asOf, edId])) agg[r.campaign_id] = r;
  // last-14-day vs prior-14-day cost per registration (trend detection)
  const recent = {};
  const d14 = new Date(Date.parse(asOf) - 13 * DAY).toISOString().slice(0, 10);
  const d28 = new Date(Date.parse(asOf) - 27 * DAY).toISOString().slice(0, 10);
  for (const r of all(`SELECT campaign_id, SUM(CASE WHEN date>=? THEN spend_inr END) s14, SUM(CASE WHEN date>=? THEN COALESCE(registrations,0) END) g14,
        SUM(CASE WHEN date<? AND date>=? THEN spend_inr END) sp, SUM(CASE WHEN date<? AND date>=? THEN COALESCE(registrations,0) END) gp
      FROM campaign_daily_metrics WHERE date<=? GROUP BY 1`, [d14, d14, d14, d28, d14, d28, asOf])) recent[r.campaign_id] = r;

  const out = camps.map((c) => {
    const a = agg[c.id] || {};
    const p = pl[c.id] || {};
    const regs = (p.registrations || 0) + (a.logged_regs || 0);
    const attendees = (p.attendees || 0) + (a.logged_att || 0);
    const spend = a.spend || 0;
    const startMs = Date.parse((c.planned_start || ed.campaign_start).slice(0, 10));
    const evMs = Date.parse(ed.event_start.slice(0, 10));
    const nowMs = Date.parse(asOf) + DAY;
    const pctElapsed = Math.max(0, Math.min(100, ((nowMs - startMs) / (evMs - startMs)) * 100));
    const cs = curveAt(pctElapsed);
    const expectedToDate = c.target_registrations ? Math.round(c.target_registrations * cs) : null;
    const showRate = eventStarted ? div(attendees, regs) : null;
    const usedShow = eventStarted ? showRate : c.expected_show_rate;
    // Projection = 2025 pacing-curve extrapolation, capped by what the remaining budget can buy at the recent cost/reg.
    let projectedRegs = regs, paceProjection = null, budgetCap = null;
    const rc0 = recent[c.id] || {};
    const marginalCpr = Math.max(div(rc0.s14, rc0.g14) || 0, div(spend, regs) || 0) || null;
    if (!eventStarted && c.status !== 'stopped' && c.status !== 'completed' && c.status !== 'paused' && cs && cs > 0.03) {
      paceProjection = Math.round(regs / cs);
      if (c.budget_inr != null && marginalCpr) budgetCap = Math.round(regs + Math.max(0, c.budget_inr - spend) / marginalCpr);
      projectedRegs = budgetCap != null ? Math.min(paceProjection, budgetCap) : paceProjection;
    }
    const projectedAttendees = eventStarted ? attendees : (usedShow != null ? Math.round(projectedRegs * usedShow) : null);
    const rc = recent[c.id] || {};
    const m = {
      id: c.id, edition_id: c.edition_id, name: c.name, channel: c.channel, strategy_id: c.strategy_id, strategy_name: c.strategy_name,
      owner_id: c.owner_id, owner_name: c.owner_name, status: c.status, source: c.source,
      planned_start: c.planned_start, planned_end: c.planned_end, budget_inr: c.budget_inr,
      target_registrations: c.target_registrations, target_attendees: c.target_attendees, expected_show_rate: c.expected_show_rate,
      impressions: a.impressions || 0, clicks: a.clicks || 0, reach_reported_sum: a.reach || 0, sessions: a.sessions || 0,
      reg_starts: a.reg_starts || 0, identified: p.identified ?? null, registrations: regs,
      confirmed: p.confirmed ?? null, cancelled: p.cancelled ?? null, waitlisted: p.waitlisted ?? null, interested: p.interested ?? null,
      attendees: eventStarted ? attendees : null, opt_outs: p.int_opted_out ?? null, questions: p.int_event_question_submitted ?? null,
      brochure_downloads: p.int_brochure_download ?? null, spend_inr: spend, active_days: a.days || 0,
      ctr: r4(div(a.clicks, a.impressions)), click_to_session: r4(div(a.sessions, a.clicks)),
      session_to_reg_start: r4(div(a.reg_starts, a.sessions)), identified_to_reg: r4(div(regs, p.identified)),
      reg_start_to_reg: r4(div(regs, a.reg_starts)), show_rate: r4(showRate),
      cost_per_reg: r1(div(spend, regs)), cost_per_attendee: eventStarted ? r1(div(spend, attendees)) : null,
      projected_cost_per_attendee: !eventStarted ? r1(div(spend, regs * (usedShow || 0))) : null,
      budget_used_pct: c.budget_inr ? r4(spend / c.budget_inr) : null,
      budget_remaining: c.budget_inr != null ? c.budget_inr - spend : null,
      pct_window_elapsed: r1(pctElapsed), expected_regs_to_date: expectedToDate,
      pace_index: expectedToDate ? r4(regs / expectedToDate) : null,
      projected_registrations: projectedRegs, projected_attendees: projectedAttendees,
      pace_projection_regs: paceProjection, budget_capped_regs: budgetCap, marginal_cost_per_reg: r1(marginalCpr),
      projection_method: eventStarted ? 'actual' : paceProjection == null ? 'none (not running or too early)' : (budgetCap != null && budgetCap < paceProjection ? 'budget-capped' : 'pace (2025 curve)'),
      registration_progress: c.target_registrations ? r4(regs / c.target_registrations) : null,
      cost_per_reg_last14: r1(div(rc.s14, rc.g14)), cost_per_reg_prior14: r1(div(rc.sp, rc.gp)),
      regs_last14: rc.g14 ?? null, regs_prior14: rc.gp ?? null,
    };
    return m;
  });
  // k-factor for referral strategy (edition-level)
  const ref = out.filter((x) => x.strategy_id === 'S2' || x.channel === 'referrals');
  const nonRef = out.filter((x) => !(x.strategy_id === 'S2' || x.channel === 'referrals') && x.registrations);
  const kFactor = r4(div(ref.reduce((s, x) => s + x.registrations, 0), nonRef.reduce((s, x) => s + x.registrations, 0)));
  for (const m of out) m.health = health(m, kFactor, eventStarted, out);
  return { edition: ed, as_of: asOf, event_started: eventStarted, k_factor: kFactor, campaigns: out };
}

function health(m, kFactor, eventStarted, peers) {
  const reasons = [];
  let verdict = 'on_track';
  const th = THRESHOLDS[m.strategy_id];
  if (m.status === 'planned' && !m.registrations && m.strategy_id !== 'S4') return { verdict: 'not_started', reasons: ['Campaign not started'] };
  if (!eventStarted && (m.status === 'stopped' || m.status === 'paused')) {
    return { verdict: m.status, reasons: [`Campaign is ${m.status}: no further registrations are projected (final ${m.registrations} regs, ${m.cost_per_reg != null ? 'Rs ' + m.cost_per_reg + '/reg' : 'no spend'}); unspent budget Rs ${Math.max(0, (m.budget_inr || 0) - m.spend_inr).toLocaleString('en-IN')} can be reallocated.`] };
  }
  if (m.strategy_id === 'S4') {
    return { verdict: 'insufficient_data', reasons: ['Re-confirm rate and holdout lift are not tracked yet (runs Feb 13-21); spend so far is setup cost.'] };
  }
  if (eventStarted) {
    // post-event (2025): compare cost per attendee and show rate with edition medians
    const cpas = peers.map((p) => p.cost_per_attendee).filter((x) => x != null).sort((a, b) => a - b);
    const med = cpas[Math.floor(cpas.length / 2)];
    if (m.cost_per_attendee != null && med) {
      if (m.cost_per_attendee > 2 * med) { verdict = 'stop'; reasons.push(`Cost per verified attendee Rs ${m.cost_per_attendee} is >2x the median Rs ${med}`); }
      else if (m.cost_per_attendee > 1.3 * med) { verdict = 'change'; reasons.push(`Cost per verified attendee Rs ${m.cost_per_attendee} is >1.3x the median Rs ${med}`); }
      else if (m.cost_per_attendee <= 0.8 * med) { verdict = 'scale'; reasons.push(`Cost per verified attendee Rs ${m.cost_per_attendee} is <=0.8x the median Rs ${med}`); }
      else reasons.push(`Cost per verified attendee Rs ${m.cost_per_attendee} vs median Rs ${med}`);
    }
    if (m.show_rate != null && m.show_rate < 0.6) { if (verdict !== 'stop') verdict = 'change'; reasons.push(`Show rate ${(m.show_rate * 100).toFixed(1)}% (registration -> verified attendance) is below 60%`); }
    return { verdict, reasons };
  }
  if (th && th.metric === 'cost_per_reg' && m.cost_per_reg != null) {
    if (m.cost_per_reg > th.failure) {
      verdict = th.stopAfterSpend && m.spend_inr >= th.stopAfterSpend ? 'stop' : 'change';
      reasons.push(`Cost/registration Rs ${m.cost_per_reg} > failure threshold Rs ${th.failure}` + (verdict === 'stop' ? ` after Rs ${m.spend_inr.toLocaleString('en-IN')} spent (stop rule: >= Rs ${th.stopAfterSpend.toLocaleString('en-IN')})` : ''));
    } else if (m.cost_per_reg <= th.success && (m.pace_index == null || m.pace_index >= 1)) {
      verdict = 'scale'; reasons.push(`Cost/registration Rs ${m.cost_per_reg} <= success threshold Rs ${th.success}`);
    } else if (m.cost_per_reg > th.success) {
      verdict = 'change'; reasons.push(`Cost/registration Rs ${m.cost_per_reg} is between success Rs ${th.success} and failure Rs ${th.failure}`);
    } else reasons.push(`Cost/registration Rs ${m.cost_per_reg} within threshold Rs ${th.success}`);
  }
  if (th && th.metric === 'k_factor' && kFactor != null) {
    if (kFactor < (th.stopBelow ?? 0) && m.spend_inr >= th.stopAfterSpend) { verdict = 'stop'; reasons.push(`k-factor ${kFactor} < ${th.stopBelow} after Rs ${m.spend_inr}`); }
    else if (kFactor < th.failure) { verdict = 'change'; reasons.push(`k-factor ${kFactor} (referred regs / non-referral regs) < failure threshold ${th.failure}`); }
    else if (kFactor < th.success) { verdict = 'change'; reasons.push(`k-factor ${kFactor} is between failure ${th.failure} and success ${th.success}`); }
    else { verdict = 'scale'; reasons.push(`k-factor ${kFactor} >= success threshold ${th.success}`); }
  }
  if (m.pace_index != null) {
    if (m.pace_index < 0.8) { if (verdict === 'on_track' || verdict === 'scale') verdict = 'change'; reasons.push(`Registrations ${m.registrations} are ${Math.round(m.pace_index * 100)}% of expected-to-date ${m.expected_regs_to_date} (2025 pacing curve)`); }
    else reasons.push(`Pace ${Math.round(m.pace_index * 100)}% of expected-to-date (${m.registrations} vs ${m.expected_regs_to_date})`);
  }
  if (m.budget_used_pct != null && m.pct_window_elapsed && m.budget_used_pct > (m.pct_window_elapsed / 100) * 1.4 && m.budget_used_pct > 0.2) {
    reasons.push(`Budget burn ${Math.round(m.budget_used_pct * 100)}% used at ${Math.round(m.pct_window_elapsed)}% of the window`);
    if (verdict === 'on_track' || verdict === 'scale') verdict = 'change';
  }
  if (!th && m.cost_per_reg != null) {
    const med = median(peers.map((p) => p.cost_per_reg).filter((x) => x != null));
    if (med && m.cost_per_reg > 1.5 * med) { verdict = 'change'; reasons.push(`Cost/registration Rs ${m.cost_per_reg} > 1.5x edition median Rs ${r1(med)}`); }
  }
  return { verdict, reasons };
}

function median(a) { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; }

export function overview(edId, { asOf } = {}) {
  const cm = campaignMetrics(edId, { asOf });
  const { edition: ed, as_of: at, event_started: started } = cm;
  const cut = endOfDay(at);
  const target = activeTarget(edId, at);
  const C = cm.campaigns;
  const sum = (k) => C.reduce((s, x) => s + (x[k] || 0), 0);
  const walkins = unattributedVisitors(edId, cut);
  const regs = sum('registrations');
  const spend = edId === 'CF25'
    ? get('SELECT COALESCE(SUM(spend_inr),0) s FROM campaign_daily_metrics m JOIN campaigns c ON c.id=m.campaign_id WHERE c.edition_id=? AND date<=?', [edId, at]).s
    : sum('spend_inr');
  const identified = edId === 'CF25' ? get(`SELECT COUNT(*) n FROM people WHERE person_type='external' AND first_seen_at<=?`, [cut]).n : null;
  // walk-in ratio for projections = 2025 unattributed walk-ins / 2025 attributed verified visitors (computed live from CF25)
  const walkinRatio = edId === 'CF25' ? null : cf25WalkinRatio();
  let attendees = null, projected = null, projRegs = null, s4 = 0;
  if (started) {
    attendees = sum('attendees') + walkins;
    projected = attendees; projRegs = regs;
  } else {
    projRegs = C.reduce((s, x) => s + (x.projected_registrations || 0), 0);
    const core = C.reduce((s, x) => s + (x.projected_attendees || 0), 0);
    const s4c = C.find((x) => x.strategy_id === 'S4' && x.status !== 'stopped');
    s4 = s4c && target.registration_goal ? Math.round((s4c.target_attendees || 0) * Math.min(1.5, projRegs / target.registration_goal)) : 0;
    const anyProj = C.some((x) => x.projected_attendees != null);
    projected = anyProj ? Math.round((core + s4) * (1 + (walkinRatio || 0))) : null;
  }
  const budgetAllocated = C.reduce((s, x) => s + (x.budget_inr || 0), 0);
  const daysToEvent = Math.ceil((Date.parse(ed.event_start.slice(0, 10)) - Date.parse(at) - DAY) / DAY);
  const tasks = get(`SELECT COUNT(*) total, SUM(t.status!='done') open, SUM(t.status!='done' AND t.due_date<?) overdue, SUM(t.created_by='ai') ai
      FROM tasks t JOIN campaigns c ON c.id=t.campaign_id WHERE c.edition_id=?`, [todayISO(), edId]);
  return {
    edition: ed, as_of: at, event_started: started, target,
    totals: {
      impressions: sum('impressions'), clicks: sum('clicks'), sessions: sum('sessions'), reg_starts: sum('reg_starts'),
      identified, registrations: regs, confirmed: started ? sum('confirmed') : null,
      attendees, attendees_attributed: started ? sum('attendees') : null, walk_ins: started ? walkins : null,
      spend_inr: spend, budget_inr: target.budget_inr, budget_allocated_to_campaigns: budgetAllocated,
      unallocated_budget: target.budget_inr - budgetAllocated,
      cost_per_reg: r1(div(spend, regs)), cost_per_attendee: started ? r1(div(spend, attendees)) : null,
      show_rate: started ? r4(div(sum('attendees'), regs)) : null,
      projected_registrations: projRegs, projected_attendees: projected, projected_show_up_uplift: started ? null : s4,
      walkin_ratio_assumed: started ? null : r4(walkinRatio),
      k_factor: cm.k_factor,
    },
    progress: {
      attendees_vs_goal: r4(div(started ? attendees : projected, target.attendee_goal)),
      registrations_vs_goal: r4(div(regs, target.registration_goal)),
      projected_registrations_vs_goal: r4(div(projRegs, target.registration_goal)),
      identified_vs_goal: identified != null ? r4(div(identified, target.identified_goal)) : null,
      budget_used: r4(div(spend, target.budget_inr)),
      capacity_headroom: target.capacity_unique ? target.capacity_unique - projected : null,
      days_to_event: daysToEvent,
    },
    tasks,
    campaigns: C,
  };
}

export function funnel(edId, { asOf, campaignId } = {}) {
  const o = overview(edId, { asOf });
  const C = campaignId ? o.campaigns.filter((c) => c.id === campaignId) : o.campaigns;
  if (campaignId && !C.length) throw new Error(`Campaign ${campaignId} not found in ${edId}`);
  const s = (k) => C.reduce((a, x) => a + (x[k] || 0), 0);
  const stages = [
    { key: 'impressions', label: 'Impressions', value: s('impressions'), kind: 'anonymous' },
    { key: 'clicks', label: 'Clicks', value: s('clicks'), kind: 'anonymous' },
    { key: 'sessions', label: 'Landing sessions', value: s('sessions'), kind: 'anonymous' },
  ];
  if (edId === 'CF25') {
    stages.push({ key: 'identified', label: 'Identified people', value: campaignId ? s('identified') : o.campaigns.reduce((a, x) => a + (x.identified || 0), 0), kind: 'person' });
  } else stages.push({ key: 'reg_starts', label: 'Registration starts', value: s('reg_starts'), kind: 'anonymous' });
  stages.push({ key: 'registrations', label: 'Registrations', value: s('registrations'), kind: 'person' });
  if (o.event_started) {
    if (edId === 'CF25') stages.push({ key: 'confirmed', label: 'Confirmed (latest status)', value: s('confirmed'), kind: 'person' });
    stages.push({ key: 'attendees', label: campaignId ? 'Verified attendees' : 'Verified attendees (attributed)', value: s('attendees'), kind: 'person' });
  } else {
    stages.push({ key: 'projected_attendees', label: 'Projected attendees', value: C.reduce((a, x) => a + (x.projected_attendees || 0), 0), kind: 'projection' });
  }
  for (let i = 1; i < stages.length; i++) stages[i].conv_from_prev = stages[i].kind === 'projection' ? null : r4(div(stages[i].value, stages[i - 1].value));
  return { edition: edId, as_of: o.as_of, campaign_id: campaignId || null, stages,
    note: 'Impressions/clicks/sessions are anonymous event counts (not people). Person stages are distinct external people.',
    walk_ins_unattributed: !campaignId && o.event_started ? o.totals.walk_ins : null };
}

export function trend(edId, { campaignId, granularity = 'week', asOf } = {}) {
  const { asOf: def } = editionAsOf(edId);
  asOf = asOf || def;
  const fmt = granularity === 'day' ? '%Y-%m-%d' : '%Y-W%W';
  const params = [asOf, edId];
  let cond = '';
  if (campaignId) { cond = 'AND m.campaign_id=?'; params.push(campaignId); }
  const rows = all(`SELECT strftime('${fmt}', m.date) period, MIN(m.date) start, SUM(impressions) impressions, SUM(clicks) clicks,
      SUM(sessions) sessions, SUM(spend_inr) spend, SUM(COALESCE(registrations,0)) logged_regs
      FROM campaign_daily_metrics m JOIN campaigns c ON c.id=m.campaign_id WHERE m.date<=? AND c.edition_id=? ${cond}
      GROUP BY 1 ORDER BY 1`, params);
  const pr = {};
  const p2 = [endOfDay(asOf), edId];
  if (campaignId) p2.push(campaignId);
  for (const r of all(`SELECT strftime('${fmt}', substr(r.registered_at,1,10)) period, COUNT(*) n FROM registrations r JOIN people p USING(person_id)
      JOIN campaigns c ON c.id=r.campaign_id WHERE p.person_type='external' AND r.registered_at<=? AND c.edition_id=? ${campaignId ? 'AND r.campaign_id=?' : ''} GROUP BY 1`, p2)) pr[r.period] = r.n;
  const out = rows.map((r) => {
    const regs = r.logged_regs + (pr[r.period] || 0);
    delete pr[r.period];
    return { period: r.period, start: r.start, impressions: r.impressions, clicks: r.clicks, sessions: r.sessions, spend: r.spend, registrations: regs, cost_per_reg: r1(div(r.spend, regs)) };
  });
  for (const [period, n] of Object.entries(pr)) out.push({ period, start: null, impressions: 0, clicks: 0, sessions: 0, spend: 0, registrations: n, cost_per_reg: null });
  out.sort((a, b) => (a.period < b.period ? -1 : 1));
  let cum = 0;
  for (const r of out) { cum += r.registrations; r.cum_registrations = cum; }
  return { edition: edId, campaign_id: campaignId || null, granularity, as_of: asOf, series: out };
}

export function budget(edId, opts = {}) {
  const o = overview(edId, opts);
  return {
    edition: edId, as_of: o.as_of, total_budget: o.target.budget_inr, total_spend: o.totals.spend_inr,
    allocated_to_campaigns: o.totals.budget_allocated_to_campaigns, unallocated: o.totals.unallocated_budget,
    note: edId === 'CF25' ? 'The 2025 dataset only provides a total approved budget, not per-campaign budgets.' : null,
    campaigns: o.campaigns.map((c) => ({ id: c.id, name: c.name, budget: c.budget_inr, spend: c.spend_inr, used_pct: c.budget_used_pct,
      remaining: c.budget_remaining, pct_window_elapsed: c.pct_window_elapsed })),
  };
}

export function tasks(filters = {}) {
  const w = [];
  const p = [];
  if (filters.edition) { w.push('c.edition_id=?'); p.push(filters.edition); }
  if (filters.campaign_id) { w.push('t.campaign_id=?'); p.push(filters.campaign_id); }
  if (filters.owner_id) { w.push('t.owner_id=?'); p.push(filters.owner_id); }
  if (filters.status) { w.push('t.status=?'); p.push(filters.status); }
  if (filters.open) w.push("t.status!='done'");
  if (filters.overdue) { w.push("t.status!='done' AND t.due_date<?"); p.push(todayISO()); }
  if (filters.created_by) { w.push('t.created_by=?'); p.push(filters.created_by); }
  return all(`SELECT t.*, c.name campaign_name, c.edition_id, m.name owner_name,
      CASE WHEN t.status!='done' AND t.due_date<'${todayISO()}' THEN 1 ELSE 0 END overdue
      FROM tasks t LEFT JOIN campaigns c ON c.id=t.campaign_id LEFT JOIN team_members m ON m.id=t.owner_id
      ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY CASE t.status WHEN 'done' THEN 1 ELSE 0 END,
      CASE t.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, t.due_date`, p);
}

export function teamWorkload(edId) {
  return all(`SELECT m.id, m.name, m.role,
      (SELECT COUNT(*) FROM campaigns c WHERE c.owner_id=m.id AND c.edition_id=?) campaigns,
      (SELECT COUNT(*) FROM tasks t JOIN campaigns c ON c.id=t.campaign_id WHERE t.owner_id=m.id AND c.edition_id=? AND t.status!='done') open_tasks,
      (SELECT COUNT(*) FROM tasks t JOIN campaigns c ON c.id=t.campaign_id WHERE t.owner_id=m.id AND c.edition_id=? AND t.status!='done' AND t.due_date<?) overdue_tasks
      FROM team_members m ORDER BY m.id`, [edId, edId, edId, todayISO()]);
}

// Statistic for "what happened at the event" (2025 only)
export function attendanceDetail() {
  const v = all(`SELECT c.person_id, COUNT(DISTINCT substr(c.occurred_at,1,10)) days FROM checkins c JOIN people p USING(person_id)
      WHERE p.person_type='external' AND c.result='admitted' AND c.verification='verified' GROUP BY 1`);
  const byDay = all(`SELECT substr(c.occurred_at,1,10) day, COUNT(DISTINCT c.person_id) visitors FROM checkins c JOIN people p USING(person_id)
      WHERE p.person_type='external' AND c.result='admitted' AND c.verification='verified' GROUP BY 1`);
  const excluded = all(`SELECT COALESCE(p.person_type,'unknown') person_type, c.result, c.verification, COUNT(*) records, COUNT(DISTINCT c.person_id) people
      FROM checkins c LEFT JOIN people p USING(person_id) WHERE NOT (p.person_type='external' AND c.result='admitted' AND c.verification='verified') GROUP BY 1,2,3`);
  const sourceSplit = all(`SELECT c.scan_source, COUNT(*) admissions FROM checkins c JOIN people p USING(person_id)
      WHERE p.person_type='external' AND c.result='admitted' AND c.verification='verified' GROUP BY 1`);
  return { unique_verified_external_visitors: v.length, both_days: v.filter((x) => x.days === 2).length,
    one_day: v.filter((x) => x.days === 1).length, by_day: byDay, excluded_records: excluded, admissions_by_source: sourceSplit,
    no_show_confirmed: get(`WITH v AS (SELECT registration_id, status, ROW_NUMBER() OVER (PARTITION BY registration_id ORDER BY effective_at DESC, history_id DESC) rn FROM registration_history)
      SELECT COUNT(*) n FROM v JOIN registrations r USING(registration_id) JOIN people p ON p.person_id=r.person_id
      WHERE rn=1 AND status='confirmed' AND p.person_type='external' AND r.person_id NOT IN
        (SELECT person_id FROM checkins WHERE result='admitted' AND verification='verified')`).n };
}

export function recentChanges(limit = 15) {
  return all('SELECT * FROM activity_log ORDER BY id DESC LIMIT ?', [limit]);
}
