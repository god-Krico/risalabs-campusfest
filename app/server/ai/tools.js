// Tools the AI Growth Analyst can call. Each tool queries the live database through analytics.js,
// so every answer reflects the current data (including edits made in the app a second ago).
import * as A from '../analytics.js';
import { all, get, run, now, tx, log } from '../db.js';

const ED = { type: 'string', enum: ['AMD27', 'CF25'], description: "AMD27 = live Ahmedabad 2027 plan (simulated data). CF25 = CampusFest 2025 original dataset (historical)." };

export const TOOL_DEFS = [
  { name: 'get_overview', description: 'Targets, totals, funnel totals, progress vs goal, budget used, projections, days to event and task counts for an edition.',
    parameters: { type: 'object', properties: { edition: ED, as_of: { type: 'string', description: 'Optional YYYY-MM-DD snapshot date (end of day IST).' } }, required: ['edition'] } },
  { name: 'get_campaign_metrics', description: 'Per-campaign metrics: spend, budget, impressions, clicks, sessions, registration starts, identified people, registrations, confirmed, verified attendees, conversion rates, cost per registration/attendee, pacing vs 2025 curve, projections and health verdict with reasons. Omit campaign_id for all campaigns.',
    parameters: { type: 'object', properties: { edition: ED, campaign_id: { type: 'string' }, as_of: { type: 'string' } }, required: ['edition'] } },
  { name: 'get_funnel', description: 'Funnel stages with stage-to-stage conversion for an edition or one campaign.',
    parameters: { type: 'object', properties: { edition: ED, campaign_id: { type: 'string' }, as_of: { type: 'string' } }, required: ['edition'] } },
  { name: 'get_trend', description: 'Time series (week or day) of impressions, clicks, sessions, spend, registrations, cost per registration, cumulative registrations.',
    parameters: { type: 'object', properties: { edition: ED, campaign_id: { type: 'string' }, granularity: { type: 'string', enum: ['week', 'day'] } }, required: ['edition'] } },
  { name: 'get_budget', description: 'Budget vs spend overall and per campaign, unallocated contingency.',
    parameters: { type: 'object', properties: { edition: ED }, required: ['edition'] } },
  { name: 'get_tasks', description: 'Tasks with owner, priority, status, due date, overdue flag. Filters optional.',
    parameters: { type: 'object', properties: { edition: ED, campaign_id: { type: 'string' }, owner_id: { type: 'string' }, status: { type: 'string', enum: ['todo', 'in_progress', 'blocked', 'done'] }, open: { type: 'boolean' }, overdue: { type: 'boolean' } } } },
  { name: 'get_team', description: 'Team members with campaigns owned, open and overdue tasks for an edition.',
    parameters: { type: 'object', properties: { edition: ED }, required: ['edition'] } },
  { name: 'get_strategies', description: 'The five ranked growth strategies (S1-S5) with decision, scale/change/stop thresholds, leading indicators, budgets and expected incremental attendees.',
    parameters: { type: 'object', properties: {} } },
  { name: 'get_attendance_detail', description: 'CF25 only: unique verified external visitors, one-day vs both-day visitors, per-day visitors, excluded check-in records (denied/pending/internal/staff/test), confirmed no-shows.',
    parameters: { type: 'object', properties: {} } },
  { name: 'simulate_reallocation', description: 'Estimate the effect of moving budget from one campaign to another using each campaign\'s marginal cost per registration and expected show rate. Returns assumptions explicitly.',
    parameters: { type: 'object', properties: { edition: ED, from_campaign_id: { type: 'string' }, to_campaign_id: { type: 'string' }, amount_inr: { type: 'number' } }, required: ['edition', 'from_campaign_id', 'to_campaign_id', 'amount_inr'] } },
  { name: 'get_recent_changes', description: 'Recent changes made in the app (campaign edits, metric updates, tasks) from the activity log.',
    parameters: { type: 'object', properties: { limit: { type: 'number' } } } },
  { name: 'run_readonly_sql', description: 'Run a read-only SELECT on the SQLite database for questions the other tools do not cover. Tables: campaigns, campaign_daily_metrics, people, interactions, registrations, registration_history, checkins, tasks, team_members, targets, strategies, editions, activity_log. Max 200 rows.',
    parameters: { type: 'object', properties: { sql: { type: 'string' } }, required: ['sql'] } },
  { name: 'propose_task', description: 'Propose a task for the campaign management tool. This does NOT create it: the user must approve the proposal in the UI. Use after recommending an intervention.',
    parameters: { type: 'object', properties: {
      campaign_id: { type: 'string' }, title: { type: 'string' }, description: { type: 'string' }, owner_id: { type: 'string', description: 'Team member id T01-T06; default the campaign owner' },
      priority: { type: 'string', enum: ['low', 'medium', 'high', 'critical'] }, due_date: { type: 'string', description: 'YYYY-MM-DD' },
      rationale: { type: 'string', description: 'Evidence (metrics) behind the task' }, expected_impact: { type: 'string' } }, required: ['campaign_id', 'title', 'rationale'] } },
];

export function simulateReallocation({ edition, from_campaign_id, to_campaign_id, amount_inr }) {
  const cm = A.campaignMetrics(edition).campaigns;
  const f = cm.find((c) => c.id === from_campaign_id);
  const t = cm.find((c) => c.id === to_campaign_id);
  if (!f || !t) return { error: `Campaign not found: ${!f ? from_campaign_id : to_campaign_id}` };
  const avail = f.budget_remaining ?? 0;
  const amount = Math.min(amount_inr, Math.max(0, avail));
  const fc = f.marginal_cost_per_reg || f.cost_per_reg;
  const tcBase = t.marginal_cost_per_reg || t.cost_per_reg;
  if (!fc || !tcBase) return { error: 'Not enough spend/registration data on one of the campaigns to estimate marginal cost.' };
  const DIMINISH = 1.15;
  const tc = tcBase * DIMINISH;
  const fs = f.expected_show_rate ?? f.show_rate ?? null;
  const ts = t.expected_show_rate ?? t.show_rate ?? null;
  const fromFuture = f.projected_registrations != null ? Math.max(0, f.projected_registrations - f.registrations) : null;
  const lostRegs = Math.round(Math.min(amount / fc, fromFuture ?? Infinity)), gainRegs = Math.round(amount / tc);
  const lostAtt = fs != null ? Math.round(lostRegs * fs) : null;
  const gainAtt = ts != null ? Math.round(gainRegs * ts) : null;
  // How much of the extra budget the receiving campaign can absorb at its CURRENT pace (what the dashboard projection will show
  // immediately). Anything above that requires scaling activity (e.g. more clubs) - which is what the follow-up task is for.
  const absorbable = t.pace_projection_regs != null ? Math.max(0, t.pace_projection_regs - (t.projected_registrations || 0)) : gainRegs;
  const gainAtPace = Math.min(gainRegs, absorbable);
  const gainAttPace = ts != null ? Math.round(gainAtPace * ts) : null;
  return {
    from: { id: f.id, name: f.name, budget_remaining: avail, marginal_cost_per_reg: fc, show_rate_used: fs },
    to: { id: t.id, name: t.name, marginal_cost_per_reg: t.marginal_cost_per_reg, assumed_cost_after_scaling: Math.round(tc * 10) / 10, show_rate_used: ts },
    amount_moved: amount, capped_to_remaining_budget: amount < amount_inr,
    registrations: { lost: lostRegs, gained: gainRegs, net: gainRegs - lostRegs },
    attendees: { lost: lostAtt, gained: gainAtt, net: lostAtt != null && gainAtt != null ? gainAtt - lostAtt : null },
    at_current_pace: { registrations_absorbable: absorbable, attendees_gained: gainAttPace, net_attendees: lostAtt != null && gainAttPace != null ? gainAttPace - lostAtt : null },
    assumptions: [
      `Marginal cost/reg = max(last-14-day cost/reg, cumulative cost/reg) from the database.`,
      `Receiving campaign's cost/reg rises ${Math.round((DIMINISH - 1) * 100)}% when scaled (ASSUMPTION: diminishing returns).`,
      `Show rates are the planned rates per channel (from 2025 actuals) - attendance is not yet observed for 2027.`,
      `Full impact assumes the receiving campaign scales activity to spend the money; at its current pace it can absorb only ${absorbable} more registrations (the dashboard projection reflects this until new results are logged).`,
    ],
  };
}

function readonlySql(sql) {
  const s = String(sql || '').trim().replace(/;+\s*$/, '');
  if (!/^(select|with)\b/i.test(s) || /;|\b(insert|update|delete|drop|alter|create|replace|attach|pragma|vacuum)\b/i.test(s)) {
    return { error: 'Only a single read-only SELECT statement is allowed.' };
  }
  try {
    const rows = all(`SELECT * FROM (${s}) LIMIT 200`);
    return { row_count: rows.length, rows };
  } catch (e) {
    return { error: e.message };
  }
}

export function createProposal(conversationId, p) {
  const camp = get('SELECT id, owner_id, name, edition_id FROM campaigns WHERE id=?', [p.campaign_id]);
  if (!camp) return { error: `Unknown campaign ${p.campaign_id}` };
  const owner = p.owner_id && get('SELECT id FROM team_members WHERE id=?', [p.owner_id]) ? p.owner_id : camp.owner_id;
  const payload = {
    campaign_id: camp.id, campaign_name: camp.name, edition_id: camp.edition_id, title: String(p.title).slice(0, 200),
    description: p.description || '', owner_id: owner, owner_name: get('SELECT name FROM team_members WHERE id=?', [owner])?.name,
    priority: ['low', 'medium', 'high', 'critical'].includes(p.priority) ? p.priority : 'high',
    due_date: /^\d{4}-\d{2}-\d{2}$/.test(p.due_date || '') ? p.due_date : new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10),
    rationale: p.rationale || '', expected_impact: p.expected_impact || '',
  };
  const id = tx(() => {
    const r = run('INSERT INTO ai_proposals (conversation_id, kind, payload, status, created_at) VALUES (?,?,?,?,?)',
      [conversationId, 'create_task', JSON.stringify(payload), 'pending', now()]);
    return r.lastId;
  });
  return { proposal_id: id, status: 'pending_user_approval', ...payload };
}

export function decideProposal(id, decision, edits = {}) {
  const p = get('SELECT * FROM ai_proposals WHERE id=?', [id]);
  if (!p) throw Object.assign(new Error('Proposal not found'), { status: 404 });
  if (p.status !== 'pending') throw Object.assign(new Error(`Proposal already ${p.status}`), { status: 409 });
  const payload = { ...JSON.parse(p.payload), ...edits };
  return tx(() => {
    if (decision === 'reject') {
      run('UPDATE ai_proposals SET status=?, decided_at=? WHERE id=?', ['rejected', now(), id]);
      log('user', 'ai_proposal', id, 'rejected', payload.title);
      return { id, status: 'rejected' };
    }
    const ts = now();
    const r = run(`INSERT INTO tasks (campaign_id,title,description,owner_id,priority,status,due_date,created_by,rationale,expected_impact,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, [payload.campaign_id, payload.title, payload.description, payload.owner_id, payload.priority, 'todo',
      payload.due_date, 'ai', payload.rationale, payload.expected_impact, ts, ts]);
    run('UPDATE ai_proposals SET status=?, decided_at=?, result_ref=?, payload=? WHERE id=?', ['approved', ts, String(r.lastId), JSON.stringify(payload), id]);
    log('user', 'task', r.lastId, 'created_from_ai_proposal', { proposal: id, title: payload.title, campaign: payload.campaign_id });
    return { id, status: 'approved', task_id: r.lastId, task: get('SELECT * FROM tasks WHERE id=?', [r.lastId]) };
  });
}

export function executeTool(name, args = {}, ctx = {}) {
  switch (name) {
    case 'get_overview': { const o = A.overview(args.edition || 'AMD27', { asOf: args.as_of }); delete o.campaigns; return o; }
    case 'get_campaign_metrics': return A.campaignMetrics(args.edition || 'AMD27', { asOf: args.as_of, campaignId: args.campaign_id });
    case 'get_funnel': return A.funnel(args.edition || 'AMD27', { asOf: args.as_of, campaignId: args.campaign_id });
    case 'get_trend': return A.trend(args.edition || 'AMD27', { campaignId: args.campaign_id, granularity: args.granularity || 'week' });
    case 'get_budget': return A.budget(args.edition || 'AMD27');
    case 'get_tasks': return A.tasks(args);
    case 'get_team': return A.teamWorkload(args.edition || 'AMD27');
    case 'get_strategies': return all('SELECT * FROM strategies ORDER BY rank');
    case 'get_attendance_detail': return A.attendanceDetail();
    case 'simulate_reallocation': return simulateReallocation(args);
    case 'get_recent_changes': return A.recentChanges(args.limit || 15);
    case 'run_readonly_sql': return readonlySql(args.sql);
    case 'propose_task': return createProposal(ctx.conversationId, args);
    default: return { error: `Unknown tool ${name}` };
  }
}
