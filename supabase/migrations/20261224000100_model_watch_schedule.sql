-- Runs the watcher every minute. It stays idle until model_watch.settings has
-- a function_url, and stops while paused is true.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

select cron.schedule(
  'model-watch',
  '* * * * *',
  $$
  select net.http_post(
    url := function_url,
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-watch-key', run_key
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 45000
  )
  from model_watch.settings
  where function_url is not null and not paused;
  $$
);

-- The schedule keeps a line per run; three days of them are enough.
select cron.schedule(
  'model-watch-tidy',
  '17 3 * * *',
  $$ delete from cron.job_run_details where end_time < now() - interval '3 days'; $$
);
