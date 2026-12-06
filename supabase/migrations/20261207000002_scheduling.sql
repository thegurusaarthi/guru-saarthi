-- De-duplicate WhatsApp deliveries (Meta retries) and schedule the worker.

create unique index if not exists message_log_wa_in_unique
  on message_log (wa_message_id) where direction = 'in' and wa_message_id is not null;

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Two Vault secrets must exist (see docs/SETUP.md):
--   project_url   e.g. https://<project-ref>.supabase.co
--   worker_secret the same value as the WORKER_SECRET function secret
create or replace function call_worker(task text default null)
returns void
language plpgsql
security definer
as $$
declare
  base text := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url');
  secret text := (select decrypted_secret from vault.decrypted_secrets where name = 'worker_secret');
begin
  if base is null or secret is null then
    raise notice 'call_worker: vault secrets project_url / worker_secret not set';
    return;
  end if;
  perform net.http_post(
    url := base || '/functions/v1/worker' || coalesce('?task=' || task, ''),
    headers := jsonb_build_object('Authorization', 'Bearer ' || secret, 'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000
  );
end;
$$;

select cron.schedule('guru-saarthi-worker', '* * * * *', $$ select call_worker(); $$);
select cron.schedule('guru-saarthi-cleanup', '30 21 * * *', $$ select call_worker('cleanup'); $$); -- 03:00 IST
