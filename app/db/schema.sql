-- Growth Center relational schema (SQLite)
-- Every business row carries `source`: 'original' (verbatim from the assignment dataset),
-- 'simulated' (generated for the Ahmedabad 2027 plan), or 'user' / 'ai' (created inside the app).

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS editions (
  id TEXT PRIMARY KEY,              -- 'CF25' (original dataset) | 'AMD27' (live plan)
  name TEXT NOT NULL,
  city TEXT,
  event_start TEXT NOT NULL,
  event_end TEXT NOT NULL,
  campaign_start TEXT NOT NULL,
  data_through TEXT,                -- last day covered by data
  is_live INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS team_members (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT,
  source TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS targets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  edition_id TEXT NOT NULL REFERENCES editions(id),
  effective_at TEXT NOT NULL,
  target_version TEXT NOT NULL,
  attendee_goal INTEGER NOT NULL,          -- distinct verified external visitors
  stretch_attendee_goal INTEGER,
  registration_goal INTEGER,
  identified_goal INTEGER,
  budget_inr INTEGER NOT NULL,
  capacity_unique INTEGER,
  daily_entry_cap INTEGER,
  source TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS strategies (
  id TEXT PRIMARY KEY,               -- S1..S5 (from model/model.json)
  name TEXT NOT NULL, rank INTEGER, decision TEXT, concept TEXT, why TEXT, owner TEXT, timeline TEXT,
  test TEXT, kpis TEXT, variables TEXT, risks TEXT, leading TEXT, success TEXT, failure TEXT,
  scale TEXT, change TEXT, stop TEXT, action TEXT,
  incremental_attendees INTEGER, incremental_attendees_stretch INTEGER, budget INTEGER,
  confidence REAL, effort INTEGER, score INTEGER
);

CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,               -- C01..C07 original, L01.. simulated, U.. user created
  edition_id TEXT NOT NULL REFERENCES editions(id),
  name TEXT NOT NULL,
  channel TEXT,
  strategy_id TEXT REFERENCES strategies(id),
  target_audience TEXT,
  objective TEXT,
  owner_id TEXT REFERENCES team_members(id),
  status TEXT NOT NULL DEFAULT 'active',   -- planned | active | paused | completed | stopped
  budget_inr INTEGER,                      -- NULL for 2025 campaigns (dataset has no per-campaign budget)
  planned_start TEXT,
  planned_end TEXT,
  target_registrations INTEGER,
  target_attendees INTEGER,
  expected_show_rate REAL,                 -- used for projections before the event
  notes TEXT,
  source TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Aggregate daily activity. For 2025 this is the original "Daily Marketing" sheet (registrations/attendees NULL
-- because those come from person-level tables). For live/user campaigns registrations & attendees are logged here.
CREATE TABLE IF NOT EXISTS campaign_daily_metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  activity_id TEXT UNIQUE,                 -- original stable ID (dedupe key), NULL for app rows
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  impressions INTEGER DEFAULT 0,
  clicks INTEGER DEFAULT 0,
  reach INTEGER DEFAULT 0,
  sessions INTEGER DEFAULT 0,
  reg_starts INTEGER DEFAULT 0,
  registrations INTEGER,
  attendees INTEGER,
  spend_inr INTEGER DEFAULT 0,
  platform TEXT,
  note TEXT,
  source TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cdm_campaign ON campaign_daily_metrics(campaign_id, date);

-- ---------- Original 2025 person-level tables (verbatim columns, de-duplicated by stable ID) ----------
CREATE TABLE IF NOT EXISTS people (
  person_id TEXT PRIMARY KEY, person_name TEXT, person_type TEXT, first_seen_at TEXT,
  first_touch_source TEXT, first_campaign_id TEXT, owner_id TEXT, source TEXT NOT NULL DEFAULT 'original'
);
CREATE TABLE IF NOT EXISTS interactions (
  interaction_id TEXT PRIMARY KEY, person_id TEXT, campaign_id TEXT, owner_id TEXT, occurred_at TEXT,
  event_type TEXT, detail TEXT, source TEXT NOT NULL DEFAULT 'original'
);
CREATE INDEX IF NOT EXISTS idx_int_c ON interactions(campaign_id, event_type);
CREATE TABLE IF NOT EXISTS registrations (
  registration_id TEXT PRIMARY KEY, person_id TEXT, campaign_id TEXT, owner_id TEXT, registered_at TEXT,
  source TEXT NOT NULL DEFAULT 'original'
);
CREATE TABLE IF NOT EXISTS registration_history (
  history_id TEXT PRIMARY KEY, registration_id TEXT, person_id TEXT, campaign_id TEXT, effective_at TEXT,
  status TEXT, source TEXT NOT NULL DEFAULT 'original'
);
CREATE INDEX IF NOT EXISTS idx_rh ON registration_history(registration_id, effective_at);
CREATE TABLE IF NOT EXISTS checkins (
  event_id TEXT PRIMARY KEY, person_id TEXT, registration_id TEXT, campaign_id TEXT, owner_id TEXT,
  occurred_at TEXT, result TEXT, verification TEXT, scan_source TEXT, source TEXT NOT NULL DEFAULT 'original'
);

-- ---------- Execution ----------
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id TEXT REFERENCES campaigns(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  owner_id TEXT REFERENCES team_members(id),
  priority TEXT NOT NULL DEFAULT 'medium',  -- low | medium | high | critical
  status TEXT NOT NULL DEFAULT 'todo',      -- todo | in_progress | blocked | done
  due_date TEXT,
  created_by TEXT NOT NULL DEFAULT 'user',  -- user | ai | simulated
  rationale TEXT,                           -- evidence behind an AI-created task
  expected_impact TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_proposals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT,
  kind TEXT NOT NULL,                       -- create_task | update_campaign
  payload TEXT NOT NULL,                    -- JSON
  status TEXT NOT NULL DEFAULT 'pending',   -- pending | approved | rejected
  result_ref TEXT,
  created_at TEXT NOT NULL,
  decided_at TEXT
);

CREATE TABLE IF NOT EXISTS ai_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  meta TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activity_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  actor TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT,
  action TEXT NOT NULL,
  detail TEXT
);

CREATE TABLE IF NOT EXISTS import_log (
  table_name TEXT PRIMARY KEY,
  rows_in_source INTEGER,
  rows_imported INTEGER,
  duplicates_skipped INTEGER,
  imported_at TEXT
);

-- Registration pacing curve derived from the 2025 original data (cumulative share of registrations by % of
-- campaign window elapsed). Used to compute "expected to date" and pace-based projections for live campaigns.
CREATE TABLE IF NOT EXISTS pacing_curve (
  pct_elapsed INTEGER PRIMARY KEY,
  cum_share REAL NOT NULL
);
