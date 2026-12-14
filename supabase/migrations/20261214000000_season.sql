-- The season (src/lib/season.ts): its race date and phases, and filling in one block of the plan.

-- Which blocks are filled in, so one can't go in twice.
create table public.plan_block (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  block text not null check (block in ('january', 'february', 'march', 'april', 'may', 'june', 'july', 'race')),
  -- Minutes in its biggest week as accepted, which the next month's review starts from.
  peak jsonb not null check (jsonb_typeof(peak) = 'object'),
  built_at timestamptz not null default now(),
  primary key (user_id, block)
);

grant select, insert, update, delete on public.plan_block to authenticated;
alter table public.plan_block enable row level security;
create policy "own rows" on public.plan_block for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "connector can't insert" on public.plan_block as restrictive for insert to authenticated
  with check ((select auth.jwt() ->> 'client_id') is null);
create policy "connector can't update" on public.plan_block as restrictive for update to authenticated
  using ((select auth.jwt() ->> 'client_id') is null);
create policy "connector can't delete" on public.plan_block as restrictive for delete to authenticated
  using ((select auth.jwt() ->> 'client_id') is null);

-- Saves a block's sessions (PlannedSession in src/lib/block.ts) and its goal, all or nothing.
-- False, and nothing saved, if the block is already filled in. Runs as the caller, under
-- row-level security.
create function public.build_block(p_block text, p_peak jsonb, p_sessions jsonb, p_goal jsonb)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  missing text;
begin
  if uid is null then raise exception 'Not signed in.'; end if;
  insert into public.plan_block (user_id, block, peak) values (uid, p_block, p_peak) on conflict do nothing;
  if not found then return false; end if;

  select s ->> 'code' into missing
  from jsonb_array_elements(p_sessions) s
  where not exists (select 1 from public.activity_type a where a.user_id = uid and a.code = s ->> 'code')
  limit 1;
  if missing is not null then raise exception 'No activity with code %', missing; end if;

  insert into public.session (user_id, date, activity_type_id, session_type, title, purpose, steps, load, is_anchor, source)
  select uid, (s ->> 'date')::date, a.id, (s ->> 'sessionType')::public.session_type, s ->> 'title', s ->> 'purpose',
    nullif(s -> 'steps', 'null'::jsonb), (s ->> 'load')::numeric, (s ->> 'isAnchor')::boolean, 'generated'
  from jsonb_array_elements(p_sessions) s
  join public.activity_type a on a.user_id = uid and a.code = s ->> 'code';

  if p_goal is not null then
    insert into public.monthly_goal (user_id, month, kind, sport, description, target)
    select uid, (p_goal ->> 'month')::date, (p_goal ->> 'kind')::public.goal_kind, (p_goal ->> 'sport')::public.sport_bucket,
      p_goal ->> 'description', (p_goal ->> 'target')::numeric
    -- A goal I or Claude already set for that month stays.
    where not exists (select 1 from public.monthly_goal where user_id = uid and month = (p_goal ->> 'month')::date);
  end if;
  return true;
end;
$$;

revoke all on function public.build_block(text, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.build_block(text, jsonb, jsonb, jsonb) to authenticated;

-- Sets an account's race date and phases to the season's. Run by hand as the database owner.
create function public.set_season(owner uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.race set date = '2027-08-22' where user_id = owner;
  delete from public.phase where user_id = owner;
  insert into public.phase (user_id, name, start_date, end_date)
  values
    (owner, 'Pre-season', '2026-12-01', '2026-12-31'),
    (owner, 'Base',       '2027-01-01', '2027-03-28'),
    (owner, 'Break',      '2027-03-29', '2027-04-25'),
    (owner, 'Build',      '2027-04-26', '2027-06-20'),
    (owner, 'Peak',       '2027-06-21', '2027-08-08'),
    (owner, 'Taper',      '2027-08-09', '2027-08-22');
end;
$$;

revoke all on function public.set_season(uuid) from public, anon, authenticated;
