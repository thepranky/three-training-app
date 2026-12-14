-- Data model from the product brief (first draft).
-- Every row belongs to one user and is readable and writable only by that user.
-- The plan keeps its history: every change to a session is logged in session_change,
-- so Progress can show both the original and the current plan.

-- ---------------------------------------------------------------- types

create type public.sport_bucket as enum ('swim', 'bike', 'run', 'strength');

create type public.session_type as enum (
  'easy', 'endurance', 'tempo', 'intervals', 'long', 'technique', 'brick', 'strength', 'class', 'rest'
);

create type public.session_status as enum ('suggested', 'planned', 'done', 'skipped');

-- Who created a session: the rule-based generator, me in the app, or Claude through the connector.
create type public.session_source as enum ('generated', 'me', 'claude');

-- Who made a change: the app or Claude through the connector.
create type public.change_actor as enum ('app', 'claude');

create type public.goal_kind as enum ('distance', 'time', 'pace', 'count');

-- ---------------------------------------------------------------- tables

create table public.race (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  date date not null,
  swim_m integer not null check (swim_m > 0),
  bike_km numeric(5, 1) not null check (bike_km > 0),
  run_km numeric(5, 1) not null check (run_km > 0)
);

create table public.phase (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  start_date date not null,
  end_date date not null,
  -- Weekly targets. Load per bucket stays empty until the plan itself is designed.
  load_swim numeric,
  load_bike numeric,
  load_run numeric,
  load_strength numeric,
  hard_session_cap smallint check (hard_session_cap >= 0),
  rest_days smallint not null default 1 check (rest_days between 1 and 7),
  check (end_date >= start_date)
);

create table public.monthly_goal (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  kind public.goal_kind not null,
  sport public.sport_bucket not null,
  -- How the goal reads, e.g. "1,500 m non-stop swim".
  description text not null,
  -- Metres for distance, seconds for time and pace (pace per 100 m swim, per km run), a count otherwise.
  target numeric not null check (target > 0),
  current_best numeric check (current_best >= 0)
);

create table public.activity_type (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  -- Text code shown in the week strip: SWM, BKE, RUN, STR, BRY, SPN, REST.
  code text not null check (code ~ '^[A-Z]{3,4}$'),
  -- The sport a plain session belongs to; null for classes that credit several buckets, and for rest.
  sport_bucket public.sport_bucket,
  -- Classes only: minutes of one class credited to each bucket, e.g. {"run": 25, "strength": 25}.
  credit_minutes jsonb check (credit_minutes is null or jsonb_typeof(credit_minutes) = 'object'),
  is_hard boolean not null default false,
  unique (user_id, code)
);

create table public.session (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  activity_type_id uuid not null references public.activity_type (id),
  session_type public.session_type not null,
  title text not null,
  purpose text not null default '',
  -- {"mainLabel": "3 × 8 min tempo", "blocks": [{"part": "warmup", "durationMin": 10, "effort": 3}, ...]}
  steps jsonb check (steps is null or jsonb_typeof(steps) = 'object'),
  -- Duration × intensity: the sum over blocks of minutes × effort / 10.
  load numeric not null default 0 check (load >= 0),
  is_anchor boolean not null default false,
  status public.session_status not null default 'planned',
  source public.session_source not null default 'me',
  -- Set by whoever writes the row; recorded against the change in session_change.
  changed_by public.change_actor not null default 'app',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index session_user_date on public.session (user_id, date);

create table public.session_change (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Kept after the session is deleted, so the original plan survives.
  session_id uuid references public.session (id) on delete set null,
  what text not null check (what in ('created', 'updated', 'deleted')),
  before jsonb,
  after jsonb,
  by public.change_actor not null,
  created_at timestamptz not null default now()
);

create index session_change_session on public.session_change (session_id, created_at);

create table public.workout (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Apple Health's id for the workout, so re-imports don't duplicate it.
  healthkit_id text not null,
  start_at timestamptz not null,
  sport public.sport_bucket,
  -- Apple Health's own activity type, kept for classes and anything that doesn't map to a bucket.
  healthkit_type text not null,
  duration_min numeric not null check (duration_min >= 0),
  distance_m numeric check (distance_m >= 0),
  avg_hr smallint check (avg_hr > 0),
  max_hr smallint check (max_hr > 0),
  matched_session_id uuid references public.session (id) on delete set null,
  unique (user_id, healthkit_id)
);

create index workout_user_start on public.workout (user_id, start_at);

create table public.log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  workout_id uuid references public.workout (id) on delete cascade,
  session_id uuid references public.session (id) on delete cascade,
  -- RPE 1 to 10; empty when logging a skip.
  effort smallint check (effort between 1 and 10),
  -- Free text, including "skipped because...".
  note text not null default '',
  created_at timestamptz not null default now(),
  check (workout_id is not null or session_id is not null)
);

create table public.recovery (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  recovery_pct smallint check (recovery_pct between 0 and 100),
  hrv_ms numeric check (hrv_ms > 0),
  resting_hr smallint check (resting_hr > 0),
  sleep_min smallint check (sleep_min >= 0),
  primary key (user_id, date)
);

create table public.prediction (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  swim_min numeric not null,
  t1_min numeric not null,
  bike_min numeric not null,
  t2_min numeric not null,
  run_min numeric not null,
  total_min numeric generated always as (swim_min + t1_min + bike_min + t2_min + run_min) stored,
  range_low_min numeric not null,
  range_high_min numeric not null,
  check (range_low_min <= range_high_min)
);

create index prediction_user_created on public.prediction (user_id, created_at);

-- ---------------------------------------------------------------- session history

-- Logs every create, update and delete of a session. A delete is logged as by 'claude'
-- when the connector sets `app.changed_by` to 'claude' for its transaction.
create function public.log_session_change() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor public.change_actor;
begin
  if tg_op = 'INSERT' then
    insert into public.session_change (user_id, session_id, what, before, after, by)
    values (new.user_id, new.id, 'created', null, to_jsonb(new), new.changed_by);
    return new;
  elsif tg_op = 'UPDATE' then
    new.updated_at := now();
    insert into public.session_change (user_id, session_id, what, before, after, by)
    values (new.user_id, new.id, 'updated', to_jsonb(old), to_jsonb(new), new.changed_by);
    return new;
  else
    actor := coalesce(nullif(current_setting('app.changed_by', true), ''), 'app')::public.change_actor;
    insert into public.session_change (user_id, session_id, what, before, after, by)
    values (old.user_id, null, 'deleted', to_jsonb(old), null, actor);
    return old;
  end if;
end;
$$;

create trigger session_history_insert
  after insert on public.session
  for each row execute function public.log_session_change();

create trigger session_history_update
  before update on public.session
  for each row
  when (old is distinct from new)
  execute function public.log_session_change();

create trigger session_history_delete
  after delete on public.session
  for each row execute function public.log_session_change();

-- ---------------------------------------------------------------- access

alter table public.race enable row level security;
alter table public.phase enable row level security;
alter table public.monthly_goal enable row level security;
alter table public.activity_type enable row level security;
alter table public.session enable row level security;
alter table public.session_change enable row level security;
alter table public.workout enable row level security;
alter table public.log enable row level security;
alter table public.recovery enable row level security;
alter table public.prediction enable row level security;

create policy "own rows" on public.race for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own rows" on public.phase for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own rows" on public.monthly_goal for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own rows" on public.activity_type for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own rows" on public.session for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own rows" on public.workout for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own rows" on public.log for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own rows" on public.recovery for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own rows" on public.prediction for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- The change log is written only by the trigger; users can read their own history.
create policy "read own history" on public.session_change for select to authenticated
  using (user_id = (select auth.uid()));
