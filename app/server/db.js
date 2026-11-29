// SQLite persistence via sql.js (pure WebAssembly - no native build, runs identically on Windows/macOS/Linux).
// The whole DB lives in memory and is flushed to DB_PATH after every write, so changes survive restarts.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import initSqlJs from 'sql.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const APP_ROOT = path.resolve(__dirname, '..');
export const DB_PATH = path.resolve(APP_ROOT, process.env.DB_PATH || 'data/growth.db');

let SQL, db;

export async function openDb({ fresh = false } = {}) {
  SQL = SQL || (await initSqlJs());
  if (!fresh && fs.existsSync(DB_PATH)) {
    db = new SQL.Database(fs.readFileSync(DB_PATH));
  } else {
    db = new SQL.Database();
  }
  db.run('PRAGMA foreign_keys = ON;');
  return db;
}

export function save() {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const data = db.export();
  const tmp = DB_PATH + '.tmp';
  fs.writeFileSync(tmp, Buffer.from(data));
  fs.renameSync(tmp, DB_PATH);
  db.run('PRAGMA foreign_keys = ON;');
}

export function all(sql, params = []) {
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    return rows;
  } finally {
    stmt.free();
  }
}

export function get(sql, params = []) {
  return all(sql, params)[0];
}

export function run(sql, params = []) {
  db.run(sql, params);
  return { changes: db.getRowsModified(), lastId: get('SELECT last_insert_rowid() AS id').id };
}

export function exec(sql) {
  db.exec(sql);
}

// Run fn inside a transaction, then persist once.
export function tx(fn) {
  db.run('BEGIN');
  try {
    const out = fn();
    db.run('COMMIT');
    save();
    return out;
  } catch (e) {
    try { db.run('ROLLBACK'); } catch {}
    throw e;
  }
}

export const now = () => new Date().toISOString().slice(0, 19);

export function log(actor, entity, entityId, action, detail) {
  run('INSERT INTO activity_log (at, actor, entity, entity_id, action, detail) VALUES (?,?,?,?,?,?)',
    [now(), actor, entity, entityId == null ? null : String(entityId), action, typeof detail === 'string' ? detail : JSON.stringify(detail)]);
}
