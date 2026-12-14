-- The starting plan: the brief's race, the draft phases, the class library, December's goal
-- and a session every day of December 2026 (the week drawn on the Today design), until the
-- plan itself is designed and the Setup steps are built. The local seed uses it for its dev
-- user; on a hosted project it's run once for your account (README, "Starting plan").
-- It does nothing for an account that already has a race.
create function public.start_plan_for(owner uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  if exists (select 1 from public.race where user_id = owner) then
    return;
  end if;

  insert into public.race (user_id, name, date, swim_m, bike_km, run_km)
  values (owner, 'London T100', '2027-08-21', 1500, 40, 10);

  insert into public.phase (user_id, name, start_date, end_date)
  select owner, p.name, p.start_date::date, p.end_date::date
  from (values
    ('Pre-season', '2026-12-01', '2026-12-31'),
    ('Base',       '2027-01-01', '2027-03-31'),
    ('Build',      '2027-04-01', '2027-06-30'),
    ('Peak',       '2027-07-01', '2027-08-08'),
    ('Taper',      '2027-08-09', '2027-08-21')
  ) as p (name, start_date, end_date);

  insert into public.activity_type (user_id, name, code, sport_bucket, credit_minutes, is_hard)
  select owner, a.name, a.code, a.sport_bucket::public.sport_bucket, a.credit_minutes::jsonb, a.is_hard
  from (values
    ('Swim',             'SWM',  'swim',     null,                                false),
    ('Bike',             'BKE',  'bike',     null,                                false),
    ('Run',              'RUN',  'run',      null,                                false),
    ('Gym strength day', 'STR',  'strength', null,                                false),
    ('Barry''s',         'BRY',  null,       '{"run": 25, "strength": 25}',       true),
    ('1Rebel spin',      'SPN',  'bike',     '{"bike": 45}',                      true),
    ('Hyrox class',      'HYR',  null,       '{"run": 30, "strength": 30}',       true),
    ('Rest',             'REST', null,       null,                                false)
  ) as a (name, code, sport_bucket, credit_minutes, is_hard);

  insert into public.monthly_goal (user_id, month, kind, sport, description, target, current_best)
  values (owner, '2026-12-01', 'distance', 'swim', '1,500 m non-stop swim', 1500, null);

  -- One session a day through December, Monday (1) to Sunday (7) as drawn on the Today design.
  -- Load matches src/lib/load.ts: steps, the sum of minutes × effort / 10; a class, its credited
  -- minutes × (8 if hard, else 5) / 10. Saturday's swim uses Monday's steps.
  with week (isodow, code, session_type, title, purpose, steps, is_anchor) as (values
  (1, 'SWM', 'technique', 'Technique swim', 'Smoother stroke for less effort.', $${
    "mainLabel": "Drills, 8 × 50 m",
    "blocks": [
      {"part": "warmup", "durationMin": 8, "effort": 3},
      {"part": "main", "durationMin": 10, "effort": 5},
      {"part": "main", "durationMin": 2, "effort": 8}, {"part": "main", "durationMin": 1, "effort": 2},
      {"part": "main", "durationMin": 2, "effort": 8}, {"part": "main", "durationMin": 1, "effort": 2},
      {"part": "main", "durationMin": 2, "effort": 8}, {"part": "main", "durationMin": 1, "effort": 2},
      {"part": "main", "durationMin": 2, "effort": 8}, {"part": "main", "durationMin": 1, "effort": 2},
      {"part": "main", "durationMin": 2, "effort": 8}, {"part": "main", "durationMin": 1, "effort": 2},
      {"part": "main", "durationMin": 2, "effort": 8}, {"part": "main", "durationMin": 1, "effort": 2},
      {"part": "main", "durationMin": 2, "effort": 8}, {"part": "main", "durationMin": 1, "effort": 2},
      {"part": "main", "durationMin": 2, "effort": 8},
      {"part": "cooldown", "durationMin": 6, "effort": 3}
    ]}$$, true),
  (2, 'BRY', 'class', 'Barry''s', 'Run intervals and strength.', null, false),
  (3, 'SPN', 'class', '1Rebel spin', 'Bike intervals.', null, false),
  (4, 'RUN', 'tempo', 'Tempo run', 'Builds the pace you can hold when your legs are tired.', $${
    "mainLabel": "3 × 8 min tempo",
    "blocks": [
      {"part": "warmup", "durationMin": 10, "effort": 3},
      {"part": "main", "durationMin": 8, "effort": 8}, {"part": "main", "durationMin": 2, "effort": 3},
      {"part": "main", "durationMin": 8, "effort": 8}, {"part": "main", "durationMin": 2, "effort": 3},
      {"part": "main", "durationMin": 8, "effort": 8},
      {"part": "cooldown", "durationMin": 10, "effort": 3}
    ]}$$, false),
  (5, 'REST', 'rest', 'Rest', 'Recover.', null, false),
  (6, 'SWM', 'technique', 'Technique swim', 'Smoother stroke for less effort.', null, true),
  (7, 'BKE', 'endurance', 'Endurance ride', 'Aerobic base for the 40 km.', $${
    "mainLabel": "55 min steady",
    "blocks": [
      {"part": "warmup", "durationMin": 10, "effort": 3},
      {"part": "main", "durationMin": 55, "effort": 6},
      {"part": "cooldown", "durationMin": 10, "effort": 3}
    ]}$$, true)
  ),
  filled as (
    select w.isodow, w.code, w.session_type::public.session_type as session_type, w.title, w.purpose,
      coalesce(w.steps::jsonb, case when w.isodow = 6 then (select m.steps::jsonb from week m where m.isodow = 1) end) as steps,
      w.is_anchor
    from week w
  )
  insert into public.session (user_id, date, activity_type_id, session_type, title, purpose, steps, load, is_anchor, status, source, changed_by)
  select
    owner,
    d::date,
    a.id,
    f.session_type,
    f.title,
    f.purpose,
    f.steps,
    coalesce(
      (select sum((b ->> 'durationMin')::numeric * (b ->> 'effort')::numeric) / 10
         from jsonb_array_elements(f.steps -> 'blocks') as b),
      (select sum(v::numeric) * (case when a.is_hard then 8 else 5 end) / 10
         from jsonb_each_text(a.credit_minutes) as c (k, v)),
      0
    ),
    f.is_anchor,
    'planned',
    'generated',
    'app'
  from generate_series('2026-12-01'::date, '2026-12-31'::date, interval '1 day') as d
  join filled f on f.isodow = extract(isodow from d)
  join public.activity_type a on a.user_id = owner and a.code = f.code;
end;
$fn$;

-- Run by hand as the database owner, not by the app.
revoke all on function public.start_plan_for(uuid) from public, anon, authenticated;
