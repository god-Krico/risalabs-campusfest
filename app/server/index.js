import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { all, get, run, tx, now, log, APP_ROOT } from './db.js';
import { ensureSeeded } from './seed.js';
import * as A from './analytics.js';
import { chat, conversation, providerInfo, diagnoseLLM } from './ai/agent.js';
import { decideProposal } from './ai/tools.js';

const app = express();
app.use(express.json({ limit: '1mb' }));

const wrap = (fn) => async (req, res) => {
  try {
    const out = await fn(req, res);
    if (!res.headersSent) res.json(out);
  } catch (e) {
    res.status(e.status || 400).json({ error: e.message });
  }
};
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });
const ED = (req) => {
  const e = req.query.edition || req.body?.edition || 'AMD27';
  if (!get('SELECT id FROM editions WHERE id=?', [e])) throw bad(`Unknown edition ${e}`);
  return e;
};
const STATUSES = ['planned', 'active', 'paused', 'completed', 'stopped'];
const TASK_STATUSES = ['todo', 'in_progress', 'blocked', 'done'];
const PRIORITIES = ['low', 'medium', 'high', 'critical'];
const isDate = (s) => s == null || s === '' || /^\d{4}-\d{2}-\d{2}/.test(s);
const num = (v, name, { min = 0, max = 1e12, int = true, nullable = true } = {}) => {
  if (v === '' || v == null) { if (nullable) return null; throw bad(`${name} is required`); }
  const n = Number(v);
  if (!isFinite(n) || n < min || n > max) throw bad(`${name} must be a number between ${min} and ${max}`);
  return int ? Math.round(n) : n;
};

// ---------------------------------------------------------------- read APIs
app.get('/api/health', wrap(() => ({ ok: true, ai: providerInfo(), time: now() })));
app.get('/api/editions', wrap(() => A.editions().map((e) => ({ ...e, as_of: A.editionAsOf(e.id).asOf }))));
app.get('/api/overview', wrap((req) => A.overview(ED(req), { asOf: req.query.as_of || undefined })));
app.get('/api/funnel', wrap((req) => A.funnel(ED(req), { asOf: req.query.as_of || undefined, campaignId: req.query.campaign_id || undefined })));
app.get('/api/trend', wrap((req) => A.trend(ED(req), { campaignId: req.query.campaign_id || undefined, granularity: req.query.granularity || 'week', asOf: req.query.as_of || undefined })));
app.get('/api/budget', wrap((req) => A.budget(ED(req))));
app.get('/api/team', wrap((req) => A.teamWorkload(ED(req))));
app.get('/api/strategies', wrap(() => all('SELECT * FROM strategies ORDER BY rank')));
app.get('/api/activity', wrap((req) => A.recentChanges(Number(req.query.limit) || 30)));
app.get('/api/import-log', wrap(() => all('SELECT * FROM import_log')));
app.get('/api/attendance-detail', wrap(() => A.attendanceDetail()));
app.get('/api/campaigns', wrap((req) => A.campaignMetrics(ED(req), { asOf: req.query.as_of || undefined })));

app.get('/api/campaigns/:id', wrap((req) => {
  const c = get('SELECT * FROM campaigns WHERE id=?', [req.params.id]);
  if (!c) throw bad('Campaign not found', 404);
  const m = A.campaignMetrics(c.edition_id, { campaignId: c.id });
  return {
    campaign: c, metrics: m.campaigns[0], as_of: m.as_of, event_started: m.event_started,
    daily: all('SELECT * FROM campaign_daily_metrics WHERE campaign_id=? ORDER BY date DESC, id DESC', [c.id]),
    tasks: A.tasks({ campaign_id: c.id }),
    funnel: A.funnel(c.edition_id, { campaignId: c.id }),
    trend: A.trend(c.edition_id, { campaignId: c.id, granularity: 'week' }).series,
    activity: all("SELECT * FROM activity_log WHERE (entity='campaign' AND entity_id=?) OR (entity IN ('metric','task') AND detail LIKE ?) ORDER BY id DESC LIMIT 20", [c.id, `%${c.id}%`]),
  };
}));

// ---------------------------------------------------------------- campaigns CRUD
function campaignFields(b, partial) {
  const f = {};
  if (!partial || 'name' in b) { if (!b.name || !String(b.name).trim()) throw bad('Campaign name is required'); f.name = String(b.name).trim().slice(0, 120); }
  for (const k of ['channel', 'target_audience', 'objective', 'notes']) if (k in b) f[k] = b[k] == null ? null : String(b[k]).slice(0, 500);
  if ('strategy_id' in b) { if (b.strategy_id && !get('SELECT id FROM strategies WHERE id=?', [b.strategy_id])) throw bad('Unknown strategy'); f.strategy_id = b.strategy_id || null; }
  if ('owner_id' in b) { if (b.owner_id && !get('SELECT id FROM team_members WHERE id=?', [b.owner_id])) throw bad('Unknown owner'); f.owner_id = b.owner_id || null; }
  if ('status' in b) { if (!STATUSES.includes(b.status)) throw bad(`Status must be one of ${STATUSES.join(', ')}`); f.status = b.status; }
  if ('budget_inr' in b) f.budget_inr = num(b.budget_inr, 'Budget', { max: 1e9 });
  if ('target_registrations' in b) f.target_registrations = num(b.target_registrations, 'Target registrations', { max: 1e7 });
  if ('target_attendees' in b) f.target_attendees = num(b.target_attendees, 'Target attendees', { max: 1e7 });
  if ('expected_show_rate' in b) f.expected_show_rate = num(b.expected_show_rate, 'Expected show rate', { max: 1, int: false });
  for (const k of ['planned_start', 'planned_end']) if (k in b) { if (!isDate(b[k])) throw bad(`${k} must be YYYY-MM-DD`); f[k] = b[k] || null; }
  if (f.planned_start && f.planned_end && f.planned_end < f.planned_start) throw bad('Deadline (planned end) must be after the start date');
  return f;
}

app.post('/api/campaigns', wrap((req) => {
  const ed = ED(req);
  const f = campaignFields(req.body, false);
  return tx(() => {
    const n = (get("SELECT COUNT(*) n FROM campaigns WHERE id LIKE 'U%'").n || 0) + 1;
    let id = `U${String(n).padStart(2, '0')}`;
    while (get('SELECT id FROM campaigns WHERE id=?', [id])) id = `U${String(Number(id.slice(1)) + 1).padStart(2, '0')}`;
    const ts = now();
    const row = { id, edition_id: ed, status: 'planned', source: 'user', created_at: ts, updated_at: ts, ...f };
    const cols = Object.keys(row);
    run(`INSERT INTO campaigns (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, cols.map((k) => row[k]));
    log('user', 'campaign', id, 'created', row);
    return get('SELECT * FROM campaigns WHERE id=?', [id]);
  });
}));

app.put('/api/campaigns/:id', wrap((req) => {
  const c = get('SELECT * FROM campaigns WHERE id=?', [req.params.id]);
  if (!c) throw bad('Campaign not found', 404);
  const f = campaignFields(req.body, true);
  if (f.planned_end && !f.planned_start && c.planned_start && f.planned_end < c.planned_start.slice(0, 10)) throw bad('Deadline must be after the start date');
  if (!Object.keys(f).length) throw bad('Nothing to update');
  return tx(() => {
    const changes = Object.fromEntries(Object.entries(f).filter(([k, v]) => c[k] !== v).map(([k, v]) => [k, { from: c[k], to: v }]));
    run(`UPDATE campaigns SET ${Object.keys(f).map((k) => `${k}=?`).join(',')}, updated_at=? WHERE id=?`, [...Object.values(f), now(), c.id]);
    log('user', 'campaign', c.id, 'updated', changes);
    return get('SELECT * FROM campaigns WHERE id=?', [c.id]);
  });
}));

app.delete('/api/campaigns/:id', wrap((req) => {
  const c = get('SELECT * FROM campaigns WHERE id=?', [req.params.id]);
  if (!c) throw bad('Campaign not found', 404);
  if (c.source === 'original') throw bad('Original dataset campaigns cannot be deleted (they are needed for historical analysis). Set status to "stopped" instead.', 403);
  return tx(() => {
    run('DELETE FROM campaign_daily_metrics WHERE campaign_id=?', [c.id]);
    run('UPDATE tasks SET campaign_id=NULL WHERE campaign_id=?', [c.id]);
    run('DELETE FROM campaigns WHERE id=?', [c.id]);
    log('user', 'campaign', c.id, 'deleted', c.name);
    return { deleted: c.id };
  });
}));

// ---------------------------------------------------------------- metrics
function metricFields(b) {
  const f = {};
  for (const k of ['impressions', 'clicks', 'reach', 'sessions', 'reg_starts', 'registrations', 'attendees']) if (k in b) f[k] = num(b[k], k, { max: 1e9 });
  if ('spend_inr' in b) f.spend_inr = num(b.spend_inr, 'Spend', { min: -1e8, max: 1e9 });
  if ('date' in b) { if (!b.date || !isDate(b.date)) throw bad('Date must be YYYY-MM-DD'); f.date = b.date.slice(0, 10); }
  if ('note' in b) f.note = b.note ? String(b.note).slice(0, 300) : null;
  if (f.clicks != null && f.impressions != null && f.clicks > f.impressions && f.impressions > 0) throw bad('Clicks cannot exceed impressions');
  return f;
}

app.post('/api/campaigns/:id/metrics', wrap((req) => {
  const c = get('SELECT * FROM campaigns WHERE id=?', [req.params.id]);
  if (!c) throw bad('Campaign not found', 404);
  const f = metricFields(req.body);
  if (!f.date) throw bad('Date is required');
  if (c.edition_id === 'CF25' && (f.attendees || f.registrations)) {
    // allowed, but flagged: 2025 people-level tables remain the source of truth
  }
  return tx(() => {
    const row = { impressions: 0, clicks: 0, reach: 0, sessions: 0, reg_starts: 0, registrations: 0, attendees: 0, spend_inr: 0, ...f, campaign_id: c.id, source: 'user' };
    const cols = Object.keys(row);
    const r = run(`INSERT INTO campaign_daily_metrics (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, cols.map((k) => row[k]));
    if (c.status === 'planned' && (row.spend_inr || row.registrations)) run("UPDATE campaigns SET status='active', updated_at=? WHERE id=?", [now(), c.id]);
    log('user', 'metric', r.lastId, 'added', { campaign: c.id, ...f });
    return get('SELECT * FROM campaign_daily_metrics WHERE id=?', [r.lastId]);
  });
}));

app.put('/api/metrics/:id', wrap((req) => {
  const m = get('SELECT * FROM campaign_daily_metrics WHERE id=?', [req.params.id]);
  if (!m) throw bad('Metric row not found', 404);
  const f = metricFields(req.body);
  if (!Object.keys(f).length) throw bad('Nothing to update');
  return tx(() => {
    const changes = Object.fromEntries(Object.entries(f).filter(([k, v]) => m[k] !== v).map(([k, v]) => [k, { from: m[k], to: v }]));
    const src = m.source === 'original' ? 'original_edited' : m.source;
    run(`UPDATE campaign_daily_metrics SET ${Object.keys(f).map((k) => `${k}=?`).join(',')}, source=? WHERE id=?`, [...Object.values(f), src, m.id]);
    log('user', 'metric', m.id, 'updated', { campaign: m.campaign_id, date: m.date, changes });
    return get('SELECT * FROM campaign_daily_metrics WHERE id=?', [m.id]);
  });
}));

app.delete('/api/metrics/:id', wrap((req) => {
  const m = get('SELECT * FROM campaign_daily_metrics WHERE id=?', [req.params.id]);
  if (!m) throw bad('Metric row not found', 404);
  if (m.source.startsWith('original')) throw bad('Original dataset rows cannot be deleted; edit the values instead (the change is logged).', 403);
  return tx(() => { run('DELETE FROM campaign_daily_metrics WHERE id=?', [m.id]); log('user', 'metric', m.id, 'deleted', { campaign: m.campaign_id, date: m.date }); return { deleted: m.id }; });
}));

// ---------------------------------------------------------------- tasks
function taskFields(b, partial) {
  const f = {};
  if (!partial || 'title' in b) { if (!b.title || !String(b.title).trim()) throw bad('Task title is required'); f.title = String(b.title).trim().slice(0, 200); }
  if ('description' in b) f.description = b.description ? String(b.description).slice(0, 2000) : null;
  if ('campaign_id' in b) { if (b.campaign_id && !get('SELECT id FROM campaigns WHERE id=?', [b.campaign_id])) throw bad('Unknown campaign'); f.campaign_id = b.campaign_id || null; }
  if ('owner_id' in b) { if (b.owner_id && !get('SELECT id FROM team_members WHERE id=?', [b.owner_id])) throw bad('Unknown owner'); f.owner_id = b.owner_id || null; }
  if ('priority' in b) { if (!PRIORITIES.includes(b.priority)) throw bad(`Priority must be one of ${PRIORITIES.join(', ')}`); f.priority = b.priority; }
  if ('status' in b) { if (!TASK_STATUSES.includes(b.status)) throw bad(`Status must be one of ${TASK_STATUSES.join(', ')}`); f.status = b.status; }
  if ('due_date' in b) { if (!isDate(b.due_date)) throw bad('Due date must be YYYY-MM-DD'); f.due_date = b.due_date || null; }
  return f;
}
app.get('/api/tasks', wrap((req) => A.tasks({ edition: req.query.edition, campaign_id: req.query.campaign_id, owner_id: req.query.owner_id, status: req.query.status,
  open: req.query.open === '1', overdue: req.query.overdue === '1', created_by: req.query.created_by })));
app.post('/api/tasks', wrap((req) => {
  const f = taskFields(req.body, false);
  return tx(() => {
    const ts = now();
    const row = { priority: 'medium', status: 'todo', created_by: 'user', created_at: ts, updated_at: ts, ...f };
    const cols = Object.keys(row);
    const r = run(`INSERT INTO tasks (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, cols.map((k) => row[k]));
    log('user', 'task', r.lastId, 'created', { title: f.title, campaign: f.campaign_id });
    return get('SELECT * FROM tasks WHERE id=?', [r.lastId]);
  });
}));
app.put('/api/tasks/:id', wrap((req) => {
  const t = get('SELECT * FROM tasks WHERE id=?', [req.params.id]);
  if (!t) throw bad('Task not found', 404);
  const f = taskFields(req.body, true);
  if (!Object.keys(f).length) throw bad('Nothing to update');
  return tx(() => {
    run(`UPDATE tasks SET ${Object.keys(f).map((k) => `${k}=?`).join(',')}, updated_at=? WHERE id=?`, [...Object.values(f), now(), t.id]);
    log('user', 'task', t.id, 'updated', { campaign: t.campaign_id, ...Object.fromEntries(Object.entries(f).map(([k, v]) => [k, { from: t[k], to: v }])) });
    return get('SELECT * FROM tasks WHERE id=?', [t.id]);
  });
}));
app.delete('/api/tasks/:id', wrap((req) => {
  const t = get('SELECT * FROM tasks WHERE id=?', [req.params.id]);
  if (!t) throw bad('Task not found', 404);
  return tx(() => { run('DELETE FROM tasks WHERE id=?', [t.id]); log('user', 'task', t.id, 'deleted', { title: t.title, campaign: t.campaign_id }); return { deleted: t.id }; });
}));

// ---------------------------------------------------------------- AI
app.get('/api/ai/status', wrap(() => providerInfo()));
app.get('/api/ai/diagnose', wrap(() => diagnoseLLM()));
app.post('/api/ai/chat', wrap(async (req) => {
  const { message, conversation_id, edition } = req.body || {};
  if (!message || !String(message).trim()) throw bad('Message is required');
  return chat({ conversationId: conversation_id, message: String(message).slice(0, 2000), edition: edition || 'AMD27' });
}));
app.get('/api/ai/conversations/:id', wrap((req) => conversation(req.params.id)));
app.post('/api/ai/proposals/:id/:decision', wrap((req) => {
  const d = req.params.decision;
  if (!['approve', 'reject'].includes(d)) throw bad('Decision must be approve or reject');
  const edits = {};
  for (const k of ['title', 'owner_id', 'priority', 'due_date']) if (req.body?.[k]) edits[k] = req.body[k];
  return decideProposal(Number(req.params.id), d, edits);
}));

// ---------------------------------------------------------------- admin
app.post('/api/admin/reset', wrap(async () => {
  if (process.env.ALLOW_RESET === 'false') throw bad('Reset disabled', 403);
  await ensureSeeded({ force: true });
  return { ok: true };
}));

// ---------------------------------------------------------------- routes for the front end
// "/"      -> FOOTFALL LAB interactive dossier (front page, with the embedded AI analyst)
// "/app/"  -> Growth Center (dashboard, campaigns, tasks, AI panel)
const dossier = path.join(APP_ROOT, '..', 'dossier');
const dist = path.join(APP_ROOT, 'client', 'dist');
if (fs.existsSync(dist)) {
  app.use('/app', express.static(dist));
  app.get(/^\/app(\/.*)?$/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
}
if (fs.existsSync(dossier)) {
  app.use('/dossier', express.static(dossier));
  app.use('/', express.static(dossier));
} else if (fs.existsSync(dist)) {
  app.get('/', (req, res) => res.redirect('/app/'));
}

const PORT = Number(process.env.PORT) || 3000;
await ensureSeeded();
app.listen(PORT, () => {
  const ai = providerInfo();
  console.log(`Growth Center running on http://localhost:${PORT}  (AI: ${ai.provider} / ${ai.model})`);
});
