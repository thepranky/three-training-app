-- Step 7: the predictor, Progress and Log.

-- A timed effort the predictor trusts most: swim 400 m, bike 20 km or run 5 km.
alter type public.session_type add value if not exists 'test';

-- The predictor's own inputs (brief, "Finish-time predictor"): transition allowances, the
-- fatigue factor for running off the bike, and a manual estimate per leg, used only when a
-- leg has no recent data. One row per user; the app uses defaults until one is saved.
create table public.predictor_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  t1_min numeric not null default 5 check (t1_min >= 0),
  t2_min numeric not null default 3 check (t2_min >= 0),
  run_fatigue numeric not null default 1.08 check (run_fatigue between 1 and 1.5),
  swim_per_100m_s numeric check (swim_per_100m_s > 0),
  bike_kmh numeric check (bike_kmh > 0),
  run_per_km_s numeric check (run_per_km_s > 0),
  updated_at timestamptz not null default now()
);

alter table public.predictor_settings enable row level security;
create policy "own rows" on public.predictor_settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- A workout added by hand in the Log has no Apple Health workout behind it.
alter table public.workout add column manual boolean not null default false;

-- One rating per workout, and one note per skipped session, so saving again updates it.
alter table public.log add constraint log_one_per_workout unique (workout_id);
alter table public.log add constraint log_one_per_session unique (session_id);
