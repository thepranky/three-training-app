-- Step 9: the Claude connector. Brief: "Every change made through the connector is logged with a
-- one-tap undo in the app."

-- ---------------------------------------------------------------- who made a change

-- An update is Claude's only when the connector says so for its transaction (app.changed_by), or
-- the row's own changed_by was just set. Before this, my edit to a session Claude had touched was
-- still logged as Claude's. Bringing back a deleted session is logged as an update, so it isn't
-- counted twice in the original plan (the 'created' rows).
create or replace function public.log_session_change() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor public.change_actor := coalesce(nullif(current_setting('app.changed_by', true), ''), 'app')::public.change_actor;
begin
  if tg_op = 'INSERT' then
    if current_setting('app.restoring', true) = 'on' then
      insert into public.session_change (user_id, session_id, what, before, after, by)
      values (new.user_id, new.id, 'updated', null, to_jsonb(new), actor);
    else
      insert into public.session_change (user_id, session_id, what, before, after, by)
      values (new.user_id, new.id, 'created', null, to_jsonb(new), new.changed_by);
    end if;
    return new;
  elsif tg_op = 'UPDATE' then
    if new.changed_by is not distinct from old.changed_by then
      new.changed_by := actor;
    end if;
    new.updated_at := now();
    insert into public.session_change (user_id, session_id, what, before, after, by)
    values (new.user_id, new.id, 'updated', to_jsonb(old), to_jsonb(new), new.changed_by);
    return new;
  else
    insert into public.session_change (user_id, session_id, what, before, after, by)
    values (old.user_id, null, 'deleted', to_jsonb(old), null, actor);
    return old;
  end if;
end;
$$;

-- Triggers still run it; nobody needs to call it.
revoke all on function public.log_session_change() from public, anon, authenticated;

-- ---------------------------------------------------------------- Claude's changes

create table public.connector_change (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Orders changes made in the same moment.
  seq bigint generated always as identity,
  entity text not null check (entity in ('session', 'goal')),
  entity_id uuid not null,
  -- How it reads in the app: "Moved Tempo run from Thu 3 Dec to Fri 4 Dec".
  summary text not null,
  -- The whole row before and after; null before when added, null after when removed.
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now(),
  undone_at timestamptz,
  check (before is not null or after is not null)
);

create index connector_change_user on public.connector_change (user_id, seq desc);

alter table public.connector_change enable row level security;
-- Written only by the functions below.
create policy "read own changes" on public.connector_change for select to authenticated
  using (user_id = (select auth.uid()));

-- The parts of a row a person would call its content, to tell whether it has changed since.
create function public.connector_content(r jsonb) returns jsonb
language sql immutable set search_path = ''
as $$ select r - 'updated_at' - 'created_at' - 'changed_by' - 'current_best' $$;

-- Adds (p_id null) or changes a planned session as Claude. Returns the change's id.
create function public.connector_save_session(p_id uuid, p_values jsonb, p_summary text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  allowed constant text[] := array['date', 'activity_type_id', 'session_type', 'title', 'purpose', 'steps', 'load', 'is_anchor', 'status'];
  vals jsonb;
  old_row public.session;
  row public.session;
  change_id uuid;
begin
  if uid is null then raise exception 'Not signed in.'; end if;
  select coalesce(jsonb_object_agg(key, value), '{}') into vals from jsonb_each(p_values) where key = any (allowed);
  if coalesce(vals ->> 'status', 'planned') not in ('planned', 'skipped') then
    raise exception 'A session can be planned or skipped here. Only a workout marks it done.';
  end if;
  perform set_config('app.changed_by', 'claude', true);

  if p_id is null then
    row := jsonb_populate_record(null::public.session, jsonb_build_object(
      'purpose', '', 'load', 0, 'is_anchor', false, 'status', 'planned') || vals);
    row.id := gen_random_uuid();
    row.user_id := uid;
    row.source := 'claude';
    row.changed_by := 'claude';
    row.created_at := now();
    row.updated_at := now();
  else
    select * into old_row from public.session where id = p_id and user_id = uid for update;
    if not found then raise exception 'There is no session with that id.'; end if;
    if old_row.status = 'done' then raise exception 'That session is already done, so it can''t be changed.'; end if;
    row := jsonb_populate_record(old_row, vals);
  end if;
  if not exists (select 1 from public.activity_type where id = row.activity_type_id and user_id = uid) then
    raise exception 'There is no such activity.';
  end if;

  if p_id is null then
    insert into public.session select row.*;
  else
    update public.session set
      date = row.date, activity_type_id = row.activity_type_id, session_type = row.session_type,
      title = row.title, purpose = row.purpose, steps = row.steps, load = row.load,
      is_anchor = row.is_anchor, status = row.status
    where id = p_id;
  end if;
  select * into row from public.session where id = row.id;

  insert into public.connector_change (user_id, entity, entity_id, summary, before, after)
  values (uid, 'session', row.id, p_summary, case when p_id is null then null else to_jsonb(old_row) end, to_jsonb(row))
  returning id into change_id;
  return jsonb_build_object('id', row.id, 'change_id', change_id);
end;
$$;

create function public.connector_delete_session(p_id uuid, p_summary text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  old_row public.session;
  change_id uuid;
begin
  if uid is null then raise exception 'Not signed in.'; end if;
  select * into old_row from public.session where id = p_id and user_id = uid for update;
  if not found then raise exception 'There is no session with that id.'; end if;
  if old_row.status = 'done' then raise exception 'That session is already done, so it can''t be removed.'; end if;
  perform set_config('app.changed_by', 'claude', true);
  delete from public.session where id = p_id;
  insert into public.connector_change (user_id, entity, entity_id, summary, before, after)
  values (uid, 'session', p_id, p_summary, to_jsonb(old_row), null)
  returning id into change_id;
  return jsonb_build_object('id', p_id, 'change_id', change_id);
end;
$$;

-- Adds (p_id null) or changes a month's goal as Claude.
create function public.connector_save_goal(p_id uuid, p_values jsonb, p_summary text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  allowed constant text[] := array['month', 'kind', 'sport', 'description', 'target'];
  vals jsonb;
  old_row public.monthly_goal;
  row public.monthly_goal;
  change_id uuid;
begin
  if uid is null then raise exception 'Not signed in.'; end if;
  select coalesce(jsonb_object_agg(key, value), '{}') into vals from jsonb_each(p_values) where key = any (allowed);
  if p_id is null then
    row := jsonb_populate_record(null::public.monthly_goal, vals);
    row.id := gen_random_uuid();
    row.user_id := uid;
    insert into public.monthly_goal select row.*;
  else
    select * into old_row from public.monthly_goal where id = p_id and user_id = uid for update;
    if not found then raise exception 'There is no goal with that id.'; end if;
    row := jsonb_populate_record(old_row, vals);
    -- The best so far is in the old goal's terms; the app works it out again.
    if (row.month, row.kind, row.sport) is distinct from (old_row.month, old_row.kind, old_row.sport) then
      row.current_best := null;
    end if;
    update public.monthly_goal set month = row.month, kind = row.kind, sport = row.sport,
      description = row.description, target = row.target, current_best = row.current_best
    where id = p_id;
  end if;
  insert into public.connector_change (user_id, entity, entity_id, summary, before, after)
  values (uid, 'goal', row.id, p_summary, case when p_id is null then null else to_jsonb(old_row) end, to_jsonb(row))
  returning id into change_id;
  return jsonb_build_object('id', row.id, 'change_id', change_id);
end;
$$;

-- Puts back what one of Claude's changes did, unless it has been changed again since.
create function public.undo_connector_change(p_change_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  c public.connector_change;
  now_row jsonb;
  s public.session;
  g public.monthly_goal;
begin
  if uid is null then raise exception 'Not signed in.'; end if;
  select * into c from public.connector_change where id = p_change_id and user_id = uid for update;
  if not found then raise exception 'There is no such change.'; end if;
  if c.undone_at is not null then raise exception 'That was already undone.'; end if;

  if c.entity = 'session' then
    select to_jsonb(x) into now_row from public.session x where id = c.entity_id and user_id = uid for update;
  else
    select to_jsonb(x) into now_row from public.monthly_goal x where id = c.entity_id and user_id = uid for update;
  end if;
  if public.connector_content(now_row) is distinct from public.connector_content(c.after) then
    raise exception 'It has been changed again since. Undo the later change first, or edit it yourself.';
  end if;

  perform set_config('app.changed_by', 'app', true);
  if c.entity = 'session' then
    if c.before is null then
      delete from public.session where id = c.entity_id;
    elsif c.after is null then
      s := jsonb_populate_record(null::public.session, c.before);
      perform set_config('app.restoring', 'on', true);
      insert into public.session select s.*;
      perform set_config('app.restoring', '', true);
    else
      s := jsonb_populate_record(null::public.session, c.before);
      update public.session set
        date = s.date, activity_type_id = s.activity_type_id, session_type = s.session_type,
        title = s.title, purpose = s.purpose, steps = s.steps, load = s.load,
        is_anchor = s.is_anchor, status = s.status
      where id = c.entity_id;
    end if;
  elsif c.before is null then
    delete from public.monthly_goal where id = c.entity_id;
  else
    g := jsonb_populate_record(null::public.monthly_goal, c.before);
    update public.monthly_goal set month = g.month, kind = g.kind, sport = g.sport,
      description = g.description, target = g.target, current_best = g.current_best
    where id = c.entity_id;
  end if;
  update public.connector_change set undone_at = now() where id = c.id;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'connector_content(jsonb)',
    'connector_save_session(uuid, jsonb, text)',
    'connector_delete_session(uuid, text)',
    'connector_save_goal(uuid, jsonb, text)',
    'undo_connector_change(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'connector_save_session(uuid, jsonb, text)',
    'connector_delete_session(uuid, text)',
    'connector_save_goal(uuid, jsonb, text)',
    'undo_connector_change(uuid)'
  ] loop
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;

-- ---------------------------------------------------------------- what Claude's sign-in may do

-- Claude signs in through Supabase's OAuth server, and its tokens carry a client_id that mine
-- don't. They may read whatever I can, but write nothing directly: only the functions above,
-- which log each change.
do $$
declare t text;
begin
  foreach t in array array['race', 'phase', 'monthly_goal', 'activity_type', 'session', 'workout',
    'log', 'recovery', 'prediction', 'predictor_settings'] loop
    execute format('create policy "connector can''t insert" on public.%I as restrictive for insert to authenticated
      with check ((select auth.jwt() ->> ''client_id'') is null)', t);
    execute format('create policy "connector can''t update" on public.%I as restrictive for update to authenticated
      using ((select auth.jwt() ->> ''client_id'') is null)', t);
    execute format('create policy "connector can''t delete" on public.%I as restrictive for delete to authenticated
      using ((select auth.jwt() ->> ''client_id'') is null)', t);
  end loop;
end;
$$;

-- Disconnecting WHOOP is mine to do, in the app.
create or replace function public.whoop_disconnect()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.whoop_connection
  where user_id = (select auth.uid()) and (select auth.jwt() ->> 'client_id') is null;
$$;
