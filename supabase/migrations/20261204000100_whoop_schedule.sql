-- Syncs WHOOP every hour, as a backstop for missed webhooks (WHOOP recommends a reconciliation
-- job). The job reads the project's URL and secret key from Vault, which are set once per
-- project by hand (README, "WHOOP"); until then the call fails harmlessly.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron')
     and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_cron;
    create extension if not exists pg_net;
    perform cron.schedule(
      'whoop-sync-hourly',
      '17 * * * *',
      $job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/whoop-sync',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'secret_key')
        ),
        body := '{}'::jsonb
      );
      $job$
    );
  end if;
end
$$;
