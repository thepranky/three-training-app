-- Step 8: WHOOP for recovery, sleep and strain (brief: "Apple Health is the source for workouts
-- and WHOOP for recovery and strain").

-- Day strain from the WHOOP cycle that starts with the night's sleep, 0 to 21.
alter table public.recovery add column strain numeric check (strain between 0 and 21);

-- One WHOOP connection per user. Its tokens are read and written only by the edge functions
-- (service role); the app asks whoop_status() instead.
create table public.whoop_connection (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- WHOOP's own id for the member, learnt from the first records, to route webhooks.
  whoop_user_id bigint unique,
  access_token text not null,
  refresh_token text not null,
  expires_at timestamptz not null,
  scope text not null default '',
  connected_at timestamptz not null default now(),
  last_sync_at timestamptz,
  last_error text
);
alter table public.whoop_connection enable row level security;
-- No policies: only the service role reaches it.

-- The OAuth `state` sent to WHOOP, so the callback knows whose connection it is. Short-lived.
create table public.whoop_oauth_state (
  state text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Where to send the browser afterwards: the app (triathlon://) or the local web build.
  return_to text not null,
  created_at timestamptz not null default now()
);
alter table public.whoop_oauth_state enable row level security;

-- What the app may know about its own connection: no tokens.
create function public.whoop_status()
returns table (connected boolean, connected_at timestamptz, last_sync_at timestamptz, last_error text)
language sql
stable
security definer
set search_path = ''
as $$
  select true, c.connected_at, c.last_sync_at, c.last_error
  from public.whoop_connection c
  where c.user_id = (select auth.uid())
  union all
  select false, null, null, null
  where not exists (select 1 from public.whoop_connection c where c.user_id = (select auth.uid()))
$$;
revoke all on function public.whoop_status() from public, anon;
grant execute on function public.whoop_status() to authenticated;

-- Disconnecting forgets the tokens. Recovery already synced stays.
create function public.whoop_disconnect()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.whoop_connection where user_id = (select auth.uid());
$$;
revoke all on function public.whoop_disconnect() from public, anon;
grant execute on function public.whoop_disconnect() to authenticated;
