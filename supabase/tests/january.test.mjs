// Runs scripts/build-block.mjs's SQL for January on a fresh in-memory Postgres (PGlite) with
// every migration and the seed, as it will be run on the hosted project.
// Run with `npm run test:db`.
import { PGlite } from '@electric-sql/pglite';
import { execFileSync } from 'node:child_process';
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
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `: got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`}`);
};
const one = async (sql) => (await db.query(sql)).rows[0];

const sql = execFileSync('node', [join(root, '../scripts/build-block.mjs'), 'january'], { encoding: 'utf8' });
const january = () =>
  one(`select count(*)::int sessions, count(*) filter (where a.code = 'SWM')::int swims,
    min(to_char(s.date, 'YYYY-MM-DD')) first, max(to_char(s.date, 'YYYY-MM-DD')) last,
    (select description from monthly_goal where month = '2027-01-01') goal
    from session s join activity_type a on a.id = s.activity_type_id where s.date >= '2027-01-01'`);
const wanted = { sessions: 31, swims: 4, first: '2027-01-01', last: '2027-01-31', goal: 'Swim 4 times' };

await db.exec(sql);
check('January goes in', await january(), wanted);
check('with its load and steps', await one(`select load::float, steps ->> 'mainLabel' label from session where date = '2027-01-12'`), {
  load: 12,
  label: '6 × 1 min hard',
});
check('a rest day has no steps', await one(`select steps from session where date = '2027-01-01'`), { steps: null });
check('December is left alone', (await one(`select count(*)::int n from session where date < '2027-01-01'`)).n, 31);
await db.exec(sql);
check('running it again changes nothing', await january(), wanted);

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
