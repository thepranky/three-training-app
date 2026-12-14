// Prints the SQL that fills in one month of the plan, built by src/lib/block.ts.
//   npm run --silent build:block -- january > january.sql
//   npm run --silent build:block -- january --list     the sessions, to read first
// Run the SQL as the database owner. It acts as the one account that has a race, and does
// nothing if that month is already filled in. Later months are accepted in the app instead.
import { build } from 'esbuild';

const [name, mode] = process.argv.slice(2);
const root = new URL('..', import.meta.url).pathname;
const { outputFiles } = await build({
  absWorkingDir: root,
  stdin: {
    contents: `export { buildBlock } from './src/lib/block'; export { SEASON } from './src/lib/season'; export { totalMinutes } from './src/lib/shape';`,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  write: false,
});
const { buildBlock, SEASON, totalMinutes } = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`
);

const block = SEASON.find((b) => b.key === name);
if (!block) {
  console.error(`Name a month: ${SEASON.map((b) => b.key).join(', ')}`);
  process.exit(1);
}
const sessions = buildBlock(block, []);

if (mode === '--list') {
  for (const s of sessions) {
    const minutes = s.steps ? `${totalMinutes(s.steps)} min` : '';
    console.log([s.date, s.code.padEnd(4), s.title.padEnd(20), minutes, s.isAnchor ? 'key' : ''].join('  ').trimEnd());
  }
  process.exit(0);
}

const json = (v) => `$json$${JSON.stringify(v)}$json$::jsonb`;
const goal = block.goal && { month: block.month, ...block.goal };
console.log(`do $do$
declare
  owner uuid;
  added boolean;
begin
  if (select count(*) from public.race) <> 1 then
    raise exception 'Expected one account with a race.';
  end if;
  select user_id into owner from public.race;
  perform set_config('request.jwt.claim.sub', owner::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  set local role authenticated;
  added := public.build_block('${block.key}', ${json(block.peak)}, ${json(sessions)}, ${goal ? json(goal) : 'null'});
  reset role;
  raise notice '%', case when added then '${block.name} is filled in.' else '${block.name} was already filled in.' end;
end
$do$;`);
