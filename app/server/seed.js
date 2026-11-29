// Builds data/growth.db from db/schema.sql + db/seed/*.json.
//   npm run seed          -> rebuild from scratch (wipes app-created changes)
// The server calls ensureSeeded() on start and only seeds when no DB file exists.
import fs from 'node:fs';
import path from 'node:path';
import { openDb, exec, run, get, all, save, APP_ROOT, DB_PATH, now } from './db.js';

const SEED_DIR = path.join(APP_ROOT, 'db', 'seed');

function insertMany(table, cols, rows, conflict = 'OR IGNORE') {
  let ok = 0;
  const sql = `INSERT ${conflict} INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`;
  for (const r of rows) ok += run(sql, cols.map((c) => (r[c] === undefined ? null : r[c]))).changes;
  return ok;
}

function logImport(table, total, imported) {
  run('INSERT OR REPLACE INTO import_log VALUES (?,?,?,?,?)', [table, total, imported, total - imported, now()]);
}

export function seedAll() {
  exec(fs.readFileSync(path.join(APP_ROOT, 'db', 'schema.sql'), 'utf8'));
  const O = JSON.parse(fs.readFileSync(path.join(SEED_DIR, 'original_2025.json'), 'utf8'));
  const S = JSON.parse(fs.readFileSync(path.join(SEED_DIR, 'simulated_2027.json'), 'utf8'));
  const ts = now();
  exec('BEGIN');

  // ---------------- team
  for (const t of S.team) {
    const src = ['T03', 'T04', 'T05', 'T06'].includes(t.id) ? 'original' : 'original_sponsor_dataset';
    run('INSERT INTO team_members (id,name,role,source) VALUES (?,?,?,?)', [t.id, t.name, t.role, src]);
  }

  // ---------------- 2025 original edition
  const ev = O['Event'][0];
  run('INSERT INTO editions VALUES (?,?,?,?,?,?,?,?,?)', ['CF25', `${ev.event_name} (original dataset)`, 'Unspecified (fictional)',
    ev.event_starts_at, ev.event_ends_at, '2025-01-15', ev.history_end, 0, 'original']);
  for (const t of O['Targets']) {
    run(`INSERT INTO targets (edition_id,effective_at,target_version,attendee_goal,registration_goal,identified_goal,budget_inr,source)
         VALUES (?,?,?,?,?,?,?, 'original')`, ['CF25', t.effective_at, t.target_version, t.unique_external_visitors_goal,
      t.registration_goal, t.identified_external_people_goal, t.marketing_budget_inr]);
  }
  for (const c of O['Campaigns']) {
    run(`INSERT INTO campaigns (id,edition_id,name,channel,target_audience,objective,owner_id,status,planned_start,planned_end,source,created_at,updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, [c.campaign_id, 'CF25', c.campaign_name, c.channel, c.target_audience, c.objective,
      c.owner_id, 'completed', c.planned_start_at, c.planned_end_at, 'original', c.created_at, c.created_at]);
  }
  logImport('campaigns', O['Campaigns'].length, O['Campaigns'].length);
  const dm = O['Daily Marketing'].map((r) => ({ activity_id: r.activity_id, campaign_id: r.campaign_id, date: r.activity_date,
    impressions: r.impressions, clicks: r.clicks, reach: r.reported_reach, sessions: r.landing_page_sessions,
    reg_starts: r.registration_starts, spend_inr: r.marketing_spend_inr, platform: r.platform, source: 'original' }));
  logImport('campaign_daily_metrics', dm.length, insertMany('campaign_daily_metrics',
    ['activity_id', 'campaign_id', 'date', 'impressions', 'clicks', 'reach', 'sessions', 'reg_starts', 'spend_inr', 'platform', 'source'], dm));
  const map = [
    ['people', 'People', ['person_id', 'person_name', 'person_type', 'first_seen_at', 'first_touch_source', 'first_campaign_id', 'owner_id'], (r) => r],
    ['interactions', 'Interest and Engagement', ['interaction_id', 'person_id', 'campaign_id', 'owner_id', 'occurred_at', 'event_type', 'detail'], (r) => r],
    ['registrations', 'Registrations', ['registration_id', 'person_id', 'campaign_id', 'owner_id', 'registered_at'], (r) => r],
    ['registration_history', 'Registration History', ['history_id', 'registration_id', 'person_id', 'campaign_id', 'effective_at', 'status'], (r) => r],
    ['checkins', 'Check-ins', ['event_id', 'person_id', 'registration_id', 'campaign_id', 'owner_id', 'occurred_at', 'result', 'verification', 'scan_source'],
      (r) => ({ ...r, scan_source: r.source })],
  ];
  for (const [table, sheet, cols, fx] of map) {
    const rows = O[sheet].map(fx);
    logImport(table, rows.length, insertMany(table, cols, rows));
  }

  // pacing curve from 2025 external registrations
  const startMs = Date.parse('2025-01-20T00:00:00Z');
  const endMs = Date.parse('2025-04-12T00:00:00Z');
  const regs = all(`SELECT r.registered_at FROM registrations r JOIN people p USING(person_id) WHERE p.person_type='external'`)
    .map((r) => Date.parse(r.registered_at + 'Z'));
  for (let pct = 0; pct <= 100; pct++) {
    const cut = startMs + ((endMs - startMs) * pct) / 100;
    run('INSERT INTO pacing_curve VALUES (?,?)', [pct, regs.filter((t) => t <= cut).length / regs.length]);
  }

  // ---------------- 2027 simulated live edition
  const e = S.edition;
  run('INSERT INTO editions VALUES (?,?,?,?,?,?,?,?,?)', [e.id, e.name, e.city, e.event_start, e.event_end, e.campaign_start, e.data_through, 1, 'simulated']);
  for (const t of S.targets) {
    run(`INSERT INTO targets (edition_id,effective_at,target_version,attendee_goal,stretch_attendee_goal,registration_goal,identified_goal,budget_inr,capacity_unique,daily_entry_cap,source)
         VALUES (?,?,?,?,?,?,?,?,?,?, 'simulated')`, [e.id, t.effective_at, t.target_version, t.attendee_goal, t.stretch_attendee_goal,
      t.registration_goal, t.identified_goal, t.budget_inr, t.capacity_unique, t.daily_entry_cap]);
  }
  for (const s of S.strategies) {
    const cols = Object.keys(s);
    run(`INSERT INTO strategies (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, cols.map((k) => s[k]));
  }
  for (const c of S.campaigns) {
    run(`INSERT INTO campaigns (id,edition_id,name,channel,strategy_id,target_audience,objective,owner_id,status,budget_inr,planned_start,planned_end,
         target_registrations,target_attendees,expected_show_rate,source,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [c.code, e.id, c.name, c.channel, c.strategy_id === 'BASE' ? null : c.strategy_id, c.target_audience, c.objective, c.owner_id, c.status,
      c.budget_inr, c.planned_start, c.planned_end, c.target_registrations, c.target_attendees, c.expected_show_rate, 'simulated',
      '2026-11-01T09:00:00', '2026-11-01T09:00:00']);
  }
  for (const m of S.metrics) {
    run(`INSERT INTO campaign_daily_metrics (campaign_id,date,impressions,clicks,reach,sessions,reg_starts,registrations,attendees,spend_inr,source)
         VALUES (?,?,?,?,?,?,?,?,?,?, 'simulated')`, [m.campaign_code, m.date, m.impressions, m.clicks, m.reach, m.sessions, m.reg_starts,
      m.registrations, m.attendees, m.spend_inr]);
  }
  for (const t of S.tasks) {
    run(`INSERT INTO tasks (campaign_id,title,owner_id,priority,status,due_date,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)`,
      [t.campaign_code, t.title, t.owner_id, t.priority, t.status, t.due_date, 'simulated', '2026-11-03T10:00:00', '2026-11-03T10:00:00']);
  }
  run(`INSERT INTO activity_log (at,actor,entity,entity_id,action,detail) VALUES (?,?,?,?,?,?)`, [ts, 'system', 'database', null, 'seeded',
    'Original 2025 dataset imported (deduplicated by stable IDs) and simulated Ahmedabad 2027 plan loaded']);
  exec('COMMIT');
  save();
}

export async function ensureSeeded({ force = false } = {}) {
  if (force && fs.existsSync(DB_PATH)) fs.unlinkSync(DB_PATH);
  const exists = fs.existsSync(DB_PATH);
  await openDb({ fresh: !exists });
  if (!exists) {
    seedAll();
    console.log('[seed] database created at', DB_PATH);
  }
  return get('SELECT COUNT(*) AS n FROM campaigns').n;
}

if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
  ensureSeeded({ force: true }).then((n) => {
    console.log(`[seed] done: ${n} campaigns`);
    console.table(all('SELECT * FROM import_log'));
  });
}
