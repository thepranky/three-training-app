// Applies every migration and the seed to an in-memory Postgres (PGlite) with a stand-in
// for Supabase's auth schema, then checks the data model's rules. No Docker needed.
// Run with `npm run test:db`.
import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const db = new PGlite();
const run = (p) => db.exec(readFileSync(p, 'utf8'));
await run(join(root, 'tests/auth-stub.sql'));
for (const f of readdirSync(join(root, 'migrations')).filter((f) => f.endsWith('.sql')).sort()) {
  await run(join(root, 'migrations', f));
}
await run(join(root, 'seed.sql'));

let failures = 0;
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` — got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`}`);
};
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const DEV = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';

const counts = await one(`select
  (select count(*)::int from race) race, (select count(*)::int from phase) phase,
  (select count(*)::int from activity_type) activity_type, (select count(*)::int from monthly_goal) goal,
  (select count(*)::int from session) session,
  (select count(*)::int from session_change where what = 'created' and by = 'app') created`);
check('seed counts', counts, { race: 1, phase: 6, activity_type: 8, goal: 1, session: 31, created: 31 });

const days = (await db.query(`select to_char(s.date, 'DD') d, a.code, s.load::float load, s.is_anchor
  from session s join activity_type a on a.id = s.activity_type_id
  where s.date between '2026-11-30' and '2026-12-06' order by s.date`)).rows;
check('first week codes (1 Dec is a Tuesday)', days.map((r) => r.code), ['BRY', 'SPN', 'RUN', 'REST', 'SWM', 'BKE']);
check('loads match src/lib/load.ts', days.map((r) => r.load), [40, 36, 26.4, 0, 23.4, 39]);
check('anchors: both swims and the long ride', days.filter((r) => r.is_anchor).map((r) => r.code), ['SWM', 'BKE']);
check('Mondays in December are swims', (await db.query(
  `select distinct a.code from session s join activity_type a on a.id = s.activity_type_id where extract(isodow from s.date) = 1`)).rows, [{ code: 'SWM' }]);

// Row-level security, as the signed-in user and as someone else.
const asUser = async (sub, sql) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${sub}', false);`);
  try { return await db.query(sql); } finally { await db.exec('reset role;'); }
};
check('owner sees their sessions', (await asUser(DEV, 'select count(*)::int n from session')).rows[0].n, 31);
check('another user sees none', (await asUser(OTHER, 'select count(*)::int n from session')).rows[0].n, 0);
let blocked = false;
try { await asUser(OTHER, `insert into race (user_id, name, date, swim_m, bike_km, run_km) values ('${DEV}', 'x', '2027-01-01', 1, 1, 1)`); }
catch { blocked = true; }
check("can't write rows for someone else", blocked, true);
blocked = false;
try { await asUser(DEV, `insert into session_change (user_id, what, by) values ('${DEV}', 'created', 'app')`); }
catch { blocked = true; }
check("can't write the change log directly", blocked, true);

// History: a change by Claude, then a delete through the connector.
const thu = (await one(`select id from session where date = '2026-12-03'`)).id;
await asUser(DEV, `update session set title = 'Easy run', session_type = 'easy', changed_by = 'claude' where id = '${thu}'`);
const upd = await one(`select what, by, before->>'title' b, after->>'title' a from session_change where session_id = $1 and what = 'updated'`, [thu]);
check('update logged with before and after, by Claude', upd, { what: 'updated', by: 'claude', b: 'Tempo run', a: 'Easy run' });
check('no-op update is not logged', await (async () => {
  await asUser(DEV, `update session set title = title where id = '${thu}'`);
  return (await one(`select count(*)::int n from session_change where session_id = $1 and what = 'updated'`, [thu])).n;
})(), 1);
await db.exec(`begin; select set_config('app.changed_by', 'claude', true); delete from session where id = '${thu}'; commit;`);
const del = await one(`select by, before->>'id' id, before->>'title' title from session_change where what = 'deleted'`);
check('delete logged by Claude, original kept', del, { by: 'claude', id: thu, title: 'Easy run' });
check('history survives the delete', (await one(`select count(*)::int n from session_change where before->>'id' = $1 or after->>'id' = $1`, [thu])).n, 3);

// Constraints
for (const [name, sql] of [
  ['goal month must be the 1st', `insert into monthly_goal (user_id, month, kind, sport, description, target) values ('${DEV}', '2026-12-02', 'count', 'run', 'x', 1)`],
  ['effort is 1 to 10', `insert into log (user_id, session_id, effort) values ('${DEV}', (select id from session limit 1), 11)`],
  ['log needs a workout or a session', `insert into log (user_id, effort) values ('${DEV}', 5)`],
  ['codes are 3 or 4 capitals', `insert into activity_type (user_id, name, code) values ('${DEV}', 'x', 'ab')`],
]) {
  let rejected = false;
  try { await db.exec(sql); } catch { rejected = true; }
  check(name, rejected, true);
}
check('prediction total is the sum of legs', (await one(`insert into prediction (user_id, swim_min, t1_min, bike_min, t2_min, run_min, range_low_min, range_high_min)
  values ('${DEV}', 35, 4, 82, 2, 62, 170, 205) returning total_min::float t`)).t, 185);


// Apple Health import: a re-import doesn't duplicate, and a session takes one workout.
const sat = (await one(`select id from session where date = '2026-12-05'`)).id;
await db.exec(`insert into workout (user_id, healthkit_id, start_at, sport, healthkit_type, duration_min, matched_session_id)
  values ('${DEV}', 'hk-1', '2026-12-05 07:00+00', 'swim', 'swimming', 45, '${sat}')`);
for (const [name, sql] of [
  ['a workout is imported once', `insert into workout (user_id, healthkit_id, start_at, healthkit_type, duration_min)
    values ('${DEV}', 'hk-1', '2026-12-05 07:00+00', 'swimming', 45)`],
  ['a session is completed by one workout', `insert into workout (user_id, healthkit_id, start_at, healthkit_type, duration_min, matched_session_id)
    values ('${DEV}', 'hk-2', '2026-12-05 18:00+00', 'swimming', 30, '${sat}')`],
]) {
  let rejected = false;
  try { await db.exec(sql); } catch { rejected = true; }
  check(name, rejected, true);
}

// Step 7: tests, manual workouts, predictor inputs and one log per workout.
check('a session can be a test', (await one(`update session set session_type = 'test' where id = '${sat}' returning session_type t`)).t, 'test');
check('a workout is from Apple Health unless added by hand', (await one(`select manual from workout where healthkit_id = 'hk-1'`)).manual, false);
const hk1 = (await one(`select id from workout where healthkit_id = 'hk-1'`)).id;
await asUser(DEV, `insert into log (workout_id, effort, note) values ('${hk1}', 7, '') on conflict (workout_id) do update set effort = excluded.effort`);
await asUser(DEV, `insert into log (workout_id, effort, note) values ('${hk1}', 8, 'x') on conflict (workout_id) do update set effort = excluded.effort`);
check('saving a rating again updates it', (await one(`select count(*)::int n, max(effort)::int e from log where workout_id = $1`, [hk1])), { n: 1, e: 8 });
await asUser(DEV, `insert into predictor_settings (t1_min) values (4) on conflict (user_id) do update set t1_min = excluded.t1_min`);
await asUser(DEV, `insert into predictor_settings (t1_min) values (3.5) on conflict (user_id) do update set t1_min = excluded.t1_min`);
check('predictor inputs: one row each, defaults for the rest', (await asUser(DEV, 'select t1_min::float t1, t2_min::float t2, run_fatigue::float f from predictor_settings')).rows, [{ t1: 3.5, t2: 3, f: 1.08 }]);
check('nobody else sees them', (await asUser(OTHER, 'select count(*)::int n from predictor_settings')).rows[0].n, 0);
let badFatigue = false;
try { await asUser(DEV, `update predictor_settings set run_fatigue = 0.9`); } catch { badFatigue = true; }
check('running off the bike is never faster', badFatigue, true);

// Step 8: WHOOP tokens stay with the service role; the app sees only its status.
await db.exec(`insert into whoop_connection (user_id, access_token, refresh_token, expires_at) values ('${DEV}', 'a', 'r', now())`);
check('the app can’t read WHOOP tokens', (await asUser(DEV, 'select count(*)::int n from whoop_connection')).rows[0].n, 0);
check('it sees that WHOOP is connected', (await asUser(DEV, 'select connected from whoop_status()')).rows, [{ connected: true }]);
check('someone else sees it isn’t', (await asUser(OTHER, 'select connected from whoop_status()')).rows, [{ connected: false }]);
await asUser(OTHER, 'select whoop_disconnect()');
check('disconnecting touches only your own', (await one('select count(*)::int n from whoop_connection')).n, 1);
await asUser(DEV, 'select whoop_disconnect()');
check('disconnecting forgets the tokens', (await one('select count(*)::int n from whoop_connection')).n, 0);
check('recovery keeps strain', (await one(`insert into recovery (user_id, date, strain) values ('${DEV}', '2026-12-02', 11.3) returning strain::float s`)).s, 11.3);

// The starting plan, for an account that has none (a hosted project's first sign-in).
await db.exec(`insert into auth.users (id) values ('${OTHER}') on conflict do nothing`);
await db.exec(`select public.start_plan_for('${OTHER}')`);
const fresh = await one(`select (select count(*)::int from session where user_id = $1) sessions,
  (select count(*)::int from activity_type where user_id = $1) types,
  (select count(*)::int from session_change where user_id = $1 and what = 'created') created`, [OTHER]);
check('starting plan: December, the classes, and its history', fresh, { sessions: 31, types: 8, created: 31 });
await db.exec(`select public.start_plan_for('${OTHER}')`);
check('running it again adds nothing', (await one('select count(*)::int n from session where user_id = $1', [OTHER])).n, 31);
let notFromApp = false;
try { await asUser(OTHER, `select public.start_plan_for('${OTHER}')`); } catch { notFromApp = true; }
check('the app can’t run it', notFromApp, true);

// Step 9: the Claude connector. OTHER has the untouched starting plan.
const asClaude = async (sub, sql) => {
  await db.exec(`select set_config('request.jwt.claims', '{"client_id":"claude"}', false)`);
  try { return await asUser(sub, sql); } finally { await db.exec(`select set_config('request.jwt.claims', '', false)`); }
};
const fails = async (fn) => { try { await fn(); return null; } catch (e) { return e.message; } };
const rpc = async (sql) => Object.values((await asClaude(OTHER, `select ${sql} as r`)).rows[0])[0];
const row = (id) => one('select to_char(date, \'YYYY-MM-DD\') date, title, status, changed_by from session where id = $1', [id]);
const undo = (change, as = OTHER) => asUser(as, `select public.undo_connector_change('${change}')`);
const lastLog = () => one('select what, by from session_change where user_id = $1 order by ctid desc limit 1', [OTHER]);
const at = async (date) => (await one('select id from session where user_id = $1 and date = $2', [OTHER, date])).id;
const originals = async () => (await one(`select count(*)::int n from session_change where user_id = $1 and what = 'created' and after->>'source' = 'generated'`, [OTHER])).n;

const run17 = await at('2026-12-17');
const moved = await rpc(`connector_save_session('${run17}', '{"date":"2026-12-18","user_id":"${DEV}"}', 'Moved')`);
check('Claude moves a session', await row(run17), { date: '2026-12-18', title: 'Tempo run', status: 'planned', changed_by: 'claude' });
check('only the plan fields can be set', (await one('select user_id from session where id = $1', [run17])).user_id, OTHER);
check('logged as Claude', await lastLog(), { what: 'updated', by: 'claude' });
await asUser(OTHER, `update session set title = 'My run' where id = '${run17}'`);
check('my later edit is logged as mine', await lastLog(), { what: 'updated', by: 'app' });
check('undo refuses when it has changed since', /changed again since/.test(await fails(() => undo(moved.change_id))), true);
await asUser(OTHER, `update session set title = 'Tempo run' where id = '${run17}'`);
check('someone else can’t undo it', /no such change/.test(await fails(() => undo(moved.change_id, DEV))), true);
await undo(moved.change_id);
check('undo puts it back', await row(run17), { date: '2026-12-17', title: 'Tempo run', status: 'planned', changed_by: 'app' });
check('and only once', /already undone/.test(await fails(() => undo(moved.change_id))), true);

const runType = (await one(`select id from activity_type where user_id = $1 and code = 'RUN'`, [OTHER])).id;
const devType = (await one(`select id from activity_type where user_id = $1 and code = 'RUN'`, [DEV])).id;
const added = await rpc(`connector_save_session(null, '{"date":"2026-12-20","activity_type_id":"${runType}","session_type":"easy","title":"Easy run"}', 'Added')`);
check('Claude adds a session, marked as its own', await one('select source, status, load::float from session where id = $1', [added.id]), { source: 'claude', status: 'planned', load: 0 });
await undo(added.change_id);
check('undo removes it', (await one('select count(*)::int n from session where id = $1', [added.id])).n, 0);
check('not with someone else’s activity', /no such activity/.test(await fails(() => rpc(`connector_save_session(null, '{"date":"2026-12-20","activity_type_id":"${devType}","session_type":"easy","title":"x"}', 'x')`))), true);

const before = await originals();
const ride = await at('2026-12-20');
const removed = await rpc(`connector_delete_session('${ride}', 'Removed')`);
check('Claude removes a session', (await one('select count(*)::int n from session where id = $1', [ride])).n, 0);
await undo(removed.change_id);
check('undo brings it back with its id', (await row(ride)).title, 'Endurance ride');
check('without counting twice in the original plan', await originals(), before);

await db.exec(`update session set status = 'done' where id = '${ride}'`);
check('a done session can’t be changed or removed', [
  /already done/.test(await fails(() => rpc(`connector_save_session('${ride}', '{"title":"x"}', 'x')`))),
  /already done/.test(await fails(() => rpc(`connector_delete_session('${ride}', 'x')`))),
], [true, true]);
check('or marked done', /Only a workout/.test(await fails(() => rpc(`connector_save_session('${run17}', '{"status":"done"}', 'x')`))), true);

const goal = await rpc(`connector_save_goal(null, '{"month":"2027-01-01","kind":"distance","sport":"run","description":"10 km run","target":10000}', 'Goal')`);
const goal2 = await rpc(`connector_save_goal('${goal.id}', '{"target":12000}', 'Goal')`);
check('Claude sets a goal', (await one('select target::float t from monthly_goal where id = $1', [goal.id])).t, 12000);
await undo(goal2.change_id);
await undo(goal.change_id);
check('undone newest first', (await one('select count(*)::int n from monthly_goal where id = $1', [goal.id])).n, 0);

check('Claude can read the plan', (await asClaude(OTHER, 'select count(*)::int n from session')).rows[0].n, 31);
await asClaude(OTHER, `update session set title = 'x'`);
await asClaude(OTHER, 'delete from session');
check('but not change or delete it directly', await one(`select count(*)::int n, count(*) filter (where title = 'x')::int x from session where user_id = $1`, [OTHER]), { n: 31, x: 0 });
check('or add to it', /row-level security/.test(await fails(() => asClaude(OTHER, `insert into monthly_goal (user_id, month, kind, sport, description, target) values ('${OTHER}', '2027-02-01', 'count', 'run', 'x', 1)`))), true);
check('or write its own log', /row-level security/.test(await fails(() => asClaude(OTHER, `insert into connector_change (user_id, entity, entity_id, summary, after) values ('${OTHER}', 'goal', gen_random_uuid(), 'x', '{}')`))), true);
check('someone else sees none of Claude’s changes', (await asUser(DEV, 'select count(*)::int n from connector_change')).rows[0].n, 0);

// The season: race date and phases, and filling in a block once, all or nothing.
check('the race is on Sunday 22 August', (await one(`select to_char(date, 'YYYY-MM-DD') d from race where user_id = $1`, [DEV])).d, '2027-08-22');
check('phases follow the season', (await db.query(
  `select name || ' ' || to_char(start_date, 'YYYY-MM-DD') || ' ' || to_char(end_date, 'YYYY-MM-DD') p from phase where user_id = $1 order by start_date`, [DEV])).rows.map((r) => r.p), [
  'Pre-season 2026-12-01 2026-12-31', 'Base 2027-01-01 2027-03-28', 'Break 2027-03-29 2027-04-25',
  'Build 2027-04-26 2027-06-20', 'Peak 2027-06-21 2027-08-08', 'Taper 2027-08-09 2027-08-22']);
check('the app can’t set the season', !!(await fails(() => asUser(DEV, `select public.set_season('${DEV}')`))), true);

const planned = (date, code) => ({ date, code, sessionType: 'easy', title: `Easy ${code}`, purpose: 'x', steps: null, load: 3, isAnchor: code === 'SWM' });
const fill = async (as, block, sessions, goal = null) => Object.values((await asUser(as,
  `select public.build_block('${block}', '{}', '${JSON.stringify(sessions)}', ${goal ? `'${JSON.stringify(goal)}'` : 'null'}) r`)).rows[0])[0];
const filled = () => one(`select
  (select count(*)::int from session where user_id = $1 and date >= '2027-02-01' and source = 'generated' and status = 'planned') sessions,
  (select count(*)::int from session_change where user_id = $1 and what = 'created' and after->>'date' >= '2027-02-01') logged,
  (select count(*)::int from monthly_goal where user_id = $1 and month = '2027-02-01') goals,
  (select count(*)::int from plan_block where user_id = $1) blocks`, [DEV]);
const febGoal = { month: '2027-02-01', kind: 'distance', sport: 'swim', description: 'Swim 400 m without stopping', target: 400 };
check('a bad session saves nothing', /No activity with code XXX/.test(await fails(() => fill(DEV, 'february', [planned('2027-02-01', 'RUN'), planned('2027-02-02', 'XXX')], febGoal))), true);
check('not even the first one', await filled(), { sessions: 0, logged: 0, goals: 0, blocks: 0 });
check('a block is filled in', await fill(DEV, 'february', [planned('2027-02-01', 'RUN'), planned('2027-02-02', 'SWM')], febGoal), true);
check('with its sessions, history and goal', await filled(), { sessions: 2, logged: 2, goals: 1, blocks: 1 });
check('filling it again does nothing', await fill(DEV, 'february', [planned('2027-02-03', 'RUN')], febGoal), false);
check('and adds nothing', await filled(), { sessions: 2, logged: 2, goals: 1, blocks: 1 });
check('nobody else sees it', (await asUser(OTHER, 'select count(*)::int n from plan_block')).rows[0].n, 0);
check('Claude can’t fill in a block', /row-level security/.test(await fails(() => asClaude(OTHER, `select public.build_block('march', '{}', '[]', null)`))), true);

// My training preferences: one file, read by the app, Claude and the block builder.
const prefsOf = async (as) => (await asUser(as, 'select body from plan_preferences')).rows.map((r) => r.body);
const firstPrefs = await rpc(`connector_save_preferences('{"weekdayMaxMin":45}', 'Weekday sessions 45 min')`);
const secondPrefs = await rpc(`connector_save_preferences('{"weekdayMaxMin":40}', 'Weekday sessions 40 min')`);
check('Claude saves preferences, one file each', await prefsOf(OTHER), [{ weekdayMaxMin: 40 }]);
check('undo of an older change refuses', /changed again since/.test(await fails(() => undo(firstPrefs.change_id))), true);
await undo(secondPrefs.change_id);
check('undo puts the file back', await prefsOf(OTHER), [{ weekdayMaxMin: 45 }]);
await undo(firstPrefs.change_id);
check('and back to none', await prefsOf(OTHER), []);
check('Claude can’t write the file directly', /row-level security/.test(await fails(() => asClaude(OTHER, `insert into plan_preferences (body) values ('{}')`))), true);
await asUser(OTHER, `insert into plan_preferences (body) values ('{"weekdayMaxMin":30}')`);
check('someone else can’t see mine', await prefsOf(DEV), []);

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
