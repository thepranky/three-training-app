-- Seed data for December 2026 (pre-season), for the local database.
-- Runs after the migrations on `supabase db reset`.
--
-- Facts come from the brief: the race, the draft phases and the class library.
-- The weekly pattern is the week drawn on the Today design, repeated through December,
-- until the plan itself is designed. Phase load targets stay empty for the same reason.

-- A local-only user to own the data. Sign in as dev@example.com with the emailed link
-- (local emails land in Mailpit at http://127.0.0.1:54324).
-- Supabase Auth expects the token columns to be empty strings, not null, and an email identity.
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change)
values (
  '00000000-0000-4000-8000-000000000001',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'dev@example.com', now(),
  '{"provider": "email", "providers": ["email"]}', '{}', now(), now(),
  '', '', '', ''
);

insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
values (
  '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  '{"sub": "00000000-0000-4000-8000-000000000001", "email": "dev@example.com", "email_verified": true}',
  'email', now(), now(), now()
);

-- The starting plan (supabase/migrations/20261204000200_start_plan.sql), owned by that user.
select public.start_plan_for('00000000-0000-4000-8000-000000000001');
-- Its race date and phases, as the season sets them (supabase/migrations/20261214000000_season.sql).
select public.set_season('00000000-0000-4000-8000-000000000001');
