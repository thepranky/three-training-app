-- My training preferences: one file (a row of JSON, src/lib/preferences.ts) that Claude updates
-- when I change the routine, and that each new month is built from.
create table public.plan_preferences (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  body jsonb not null check (jsonb_typeof(body) = 'object' and length(body::text) <= 20000),
  updated_at timestamptz not null default now()
);

grant select, insert, update, delete on public.plan_preferences to authenticated;
alter table public.plan_preferences enable row level security;
create policy "own rows" on public.plan_preferences for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- As for the plan itself: Claude's token reads, and writes only through the function below.
create policy "connector can't insert" on public.plan_preferences as restrictive for insert to authenticated
  with check ((select auth.jwt() ->> 'client_id') is null);
create policy "connector can't update" on public.plan_preferences as restrictive for update to authenticated
  using ((select auth.jwt() ->> 'client_id') is null);
create policy "connector can't delete" on public.plan_preferences as restrictive for delete to authenticated
  using ((select auth.jwt() ->> 'client_id') is null);

alter table public.connector_change drop constraint connector_change_entity_check;
alter table public.connector_change add constraint connector_change_entity_check
  check (entity in ('session', 'goal', 'preferences'));

-- Saves the whole file as Claude, logged for undo. Returns the change's id.
create function public.connector_save_preferences(p_body jsonb, p_summary text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  old_row jsonb;
  new_row jsonb;
  change_id uuid;
begin
  if uid is null then raise exception 'Not signed in.'; end if;
  select to_jsonb(p) into old_row from public.plan_preferences p where user_id = uid for update;
  insert into public.plan_preferences (user_id, body) values (uid, p_body)
    on conflict (user_id) do update set body = excluded.body, updated_at = now();
  select to_jsonb(p) into new_row from public.plan_preferences p where user_id = uid;
  insert into public.connector_change (user_id, entity, entity_id, summary, before, after)
  values (uid, 'preferences', uid, p_summary, old_row, new_row)
  returning id into change_id;
  return jsonb_build_object('change_id', change_id);
end;
$$;

revoke all on function public.connector_save_preferences(jsonb, text) from public, anon, authenticated;
grant execute on function public.connector_save_preferences(jsonb, text) to authenticated;

-- Puts back what one of Claude's changes did, unless it has been changed again since.
create or replace function public.undo_connector_change(p_change_id uuid)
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
  elsif c.entity = 'preferences' then
    select to_jsonb(x) into now_row from public.plan_preferences x where user_id = uid for update;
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
  elsif c.entity = 'preferences' then
    if c.before is null then
      delete from public.plan_preferences where user_id = uid;
    else
      update public.plan_preferences set body = c.before -> 'body', updated_at = now() where user_id = uid;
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
