// End-to-end tests: starts the real server on a temporary database, exercises the HTTP API and the AI analyst,
// restarts the server to prove persistence, and checks numbers against independently computed expectations
// (pandas results from model/growth_model.py on the original workbook).
//   npm test
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DB = path.join(os.tmpdir(), `growth-test-${Date.now()}.db`);
const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}`;
let server, pass = 0, fail = 0;
const results = [];

function start() {
  return new Promise((resolve, reject) => {
    server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_PATH: DB, LLM_PROVIDER: 'local' } });
    server.stdout.on('data', (d) => { if (String(d).includes('running')) resolve(); });
    server.stderr.on('data', (d) => process.stderr.write(d));
    server.on('exit', (c) => c && reject(new Error('server exited ' + c)));
  });
}
const stop = () => new Promise((r) => { server.on('exit', r); server.kill(); });
const call = async (method, url, body) => {
  const res = await fetch(BASE + url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json() };
};
const GET = (u) => call('GET', u).then((r) => r.body);
function check(name, cond, detail = '') {
  if (cond) pass++; else fail++;
  results.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}
let conv = 'test-' + Date.now();
const ask = async (message, edition = 'AMD27') => (await call('POST', '/api/ai/chat', { message, conversation_id: conv, edition })).body;

await start();
try {
  // 1-3: app starts, dashboard data, funnel math on the ORIGINAL dataset
  const h = await GET('/api/health');
  check('1. server starts and responds', h.ok === true);
  const o = await GET('/api/overview?edition=CF25');
  check('2. 2025 dashboard loads', !!o.totals);
  check('3a. unique verified external visitors = 2,050', o.totals.attendees === 2050, String(o.totals.attendees));
  check('3b. registrations (external) = 2,800', o.totals.registrations === 2800, String(o.totals.registrations));
  check('3c. identified external people = 3,625', o.totals.identified === 3625);
  check('3d. net spend = Rs 2,74,000 (dupes removed, credits netted)', o.totals.spend_inr === 274000, String(o.totals.spend_inr));
  check('3e. confirmed (latest status) = 2,500', o.totals.confirmed === 2500);
  check('3f. walk-ins = 125, attributed visitors = 1,925', o.totals.walk_ins === 125 && o.totals.attendees_attributed === 1925);
  check('3g. cost per verified visitor = 133.7', o.totals.cost_per_attendee === 133.7);
  const c02 = o.campaigns.find((c) => c.id === 'C02');
  check('3h. Paid Social: 680 regs, 340 attendees, Rs 273.5/attendee', c02.registrations === 680 && c02.attendees === 340 && c02.cost_per_attendee === 273.5);
  const snap = await GET('/api/overview?edition=CF25&as_of=2025-03-01');
  check('3i. snapshot uses launch-plan target before 15 Mar', snap.target.target_version === 'Attendee launch plan' && snap.totals.attendees === null);
  const f = await GET('/api/funnel?edition=CF25');
  const fr = Object.fromEntries(f.stages.map((s) => [s.key, s]));
  check('3j. funnel identified->registration = 80%', fr.registrations.conv_from_prev === 0.8);
  check('15. original dataset records accessible (import log)', (await GET('/api/import-log')).find((r) => r.table_name === 'checkins').duplicates_skipped === 20);

  // 4: campaigns create/edit (+ validation)
  const bad = await call('POST', '/api/campaigns', { edition: 'AMD27', name: '' });
  check('4a. validation rejects empty campaign name', bad.status === 400);
  const before = await GET('/api/overview?edition=AMD27');
  const nc = (await call('POST', '/api/campaigns', { edition: 'AMD27', name: 'Station Pop-up Test', channel: 'offline', owner_id: 'T02', budget_inr: 20000, planned_start: '2026-11-20', planned_end: '2027-02-14', target_registrations: 200, expected_show_rate: 0.7, status: 'active' })).body;
  check('4b. campaign created', nc.id && nc.id.startsWith('U'), nc.id);
  const ed = (await call('PUT', `/api/campaigns/${nc.id}`, { budget_inr: 25000, owner_id: 'T06' })).body;
  check('4c. campaign edited (budget, owner)', ed.budget_inr === 25000 && ed.owner_id === 'T06');
  check('4d. deadline before start is rejected', (await call('PUT', `/api/campaigns/${nc.id}`, { planned_end: '2026-01-01' })).status === 400);
  check('4e. original campaigns cannot be deleted', (await call('DELETE', '/api/campaigns/C01')).status === 403);

  // 7: dashboard updates after data change
  await call('POST', `/api/campaigns/${nc.id}/metrics`, { date: '2026-11-28', impressions: 5000, clicks: 200, sessions: 150, reg_starts: 60, registrations: 40, spend_inr: 3000 });
  const after = await GET('/api/overview?edition=AMD27');
  check('7a. registrations total increases by 40', after.totals.registrations === before.totals.registrations + 40, `${before.totals.registrations} -> ${after.totals.registrations}`);
  check('7b. spend increases by 3,000', after.totals.spend_inr === before.totals.spend_inr + 3000);
  check('7c. allocated budget includes new campaign', after.totals.budget_allocated_to_campaigns === before.totals.budget_allocated_to_campaigns + 25000);
  const ncm = (await GET(`/api/campaigns/${nc.id}`)).metrics;
  check('7d. derived cost/reg for new campaign = 75', ncm.cost_per_reg === 75);

  // 5: tasks
  const t = (await call('POST', '/api/tasks', { title: 'Test task', campaign_id: nc.id, owner_id: 'T02', priority: 'high', due_date: '2026-12-05' })).body;
  check('5a. task created', !!t.id);
  const tu = (await call('PUT', `/api/tasks/${t.id}`, { status: 'in_progress', owner_id: 'T03', priority: 'critical' })).body;
  check('5b. task status/assignee/priority updated', tu.status === 'in_progress' && tu.owner_id === 'T03' && tu.priority === 'critical');
  check('5c. invalid task status rejected', (await call('PUT', `/api/tasks/${t.id}`, { status: 'whatever' })).status === 400);

  // 8-14: AI analyst
  let r = await ask('Which campaign is underperforming?');
  check('10. AI identifies the underperforming campaign (L05)', /Retargeting Paid Social/.test(r.answer.split('\n')[0]) && r.tool_calls.length > 0, r.answer.split('\n')[0]);
  check('8. AI answer cites live metrics', /204\.7/.test(r.answer) && /34,800/.test(r.answer));
  r = await ask('Why?');
  check('13a. follow-up "why" keeps context and separates evidence/hypotheses', /L05/.test(r.answer) && /Evidence/.test(r.answer) && /Hypotheses/.test(r.answer));
  r = await ask('What should we do about it?');
  check('11. AI recommends a specific intervention with impact', /STOP/.test(r.answer) && /Expected impact/.test(r.answer));
  r = await ask('What is the expected impact?');
  check('13b. follow-up on impact', /projected attendees/.test(r.answer));
  r = await ask('Create a task for that');
  check('12a. AI drafts a task proposal (not yet created)', r.proposals.length === 1 && r.proposals[0].status === 'pending_user_approval');
  const tasksBefore = (await GET('/api/tasks?created_by=ai')).length;
  const appr = (await call('POST', `/api/ai/proposals/${r.proposals[0].proposal_id}/approve`)).body;
  const tasksAfter = await GET('/api/tasks?created_by=ai');
  check('12b. approval creates the task in campaign management', appr.status === 'approved' && tasksAfter.length === tasksBefore + 1 && tasksAfter.some((x) => x.campaign_id === 'L05'));
  check('12c. double approval rejected', (await call('POST', `/api/ai/proposals/${r.proposals[0].proposal_id}/approve`)).status === 409);
  const ovAfterTask = await GET('/api/overview?edition=AMD27');
  check('12d. dashboard task counter reflects AI task', ovAfterTask.tasks.ai >= 1);

  r = await ask('What is the cost per registration for L03?');
  check('9a. AI calculation: L03 cost/reg = Rs 128.3 (15,400 / 120)', /128\.3/.test(r.answer) && /15,400/.test(r.answer));
  r = await ask('What was the show rate of Paid Social in 2025?', 'CF25');
  check('9b. AI 2025 calculation: Paid Social show rate 50.0% (340/680)', /50\.0%/.test(r.answer) && /340/.test(r.answer));
  r = await ask('How many unique verified visitors came in 2025?', 'CF25');
  check('9c. AI 2025 total visitors 2,050 incl. walk-ins', /2,050/.test(r.answer));
  r = await ask('What is the conversion from registrations to attendees for referrals in 2025?', 'CF25');
  check('9d. AI stage-to-stage conversion (C05 275/350 = 78.6%)', /78\.6%/.test(r.answer));
  r = await ask('Which colleges did attendees come from?', 'CF25');
  check('14a. AI acknowledges data it does not have (colleges)', /can't answer|cannot/i.test(r.answer) && /college/i.test(r.answer));
  r = await ask('How many people actually attended the Ahmedabad 2027 fest?');
  check('14b. AI refuses to invent future actuals, gives projection', /doesn't exist yet|not happened|No check-ins/i.test(r.answer));
  r = await ask('What is the gender split of registrants?');
  check('14c. AI acknowledges missing demographics', /can't answer/i.test(r.answer));
  r = await ask('Which tasks are overdue?');
  check('AI task query works', /task/.test(r.answer));

  // changed data -> AI answer changes
  const l03 = await GET('/api/campaigns/L03');
  await call('POST', '/api/campaigns/L03/metrics', { date: '2026-11-28', registrations: 120, spend_inr: 0, note: 'test: ambassador surge' });
  r = await ask('What is the cost per registration for L03?');
  check('Changed data: AI recomputes L03 cost/reg = 64.2 (15,400 / 240)', /64\.2/.test(r.answer), r.answer.split('\n')[0]);
  const ov2 = await GET('/api/overview?edition=AMD27');
  check('Changed data: dashboard projection moves', ov2.totals.projected_attendees !== ovAfterTask.totals.projected_attendees, `${ovAfterTask.totals.projected_attendees} -> ${ov2.totals.projected_attendees}`);

  // 6: persistence after restart
  await stop();
  await start();
  const per = await GET(`/api/campaigns/${nc.id}`);
  check('6. changes persist after server restart', per.campaign.budget_inr === 25000 && per.tasks.some((x) => x.title === 'Test task'));
  check('6b. AI-created task persists', (await GET('/api/tasks?created_by=ai')).length === tasksAfter.length);
  check('6c. conversation persists', (await GET(`/api/ai/conversations/${conv}`)).messages.length >= 20);
  await call('DELETE', `/api/campaigns/${nc.id}`);
  check('4f. user campaign deleted', (await call('GET', `/api/campaigns/${nc.id}`)).status === 404);
} catch (e) {
  fail++; results.push('FAIL  exception: ' + e.stack);
} finally {
  await stop();
  try { fs.unlinkSync(DB); } catch {}
}
console.log(results.join('\n'));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
