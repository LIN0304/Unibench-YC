-- The bot answers now: Telegram calls the function with each message (a
-- webhook) and shows a secret made here, and the owner chooses how loud new
-- models are.

alter table model_watch.settings
  -- What Telegram shows the function, so nobody else can speak for it.
  add column hook_secret text not null
    default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  -- Which bot, address and menu were last set up. Anything else is set up anew.
  add column hook text,
  add column alerts text not null default 'on'
    check (alerts in ('on', 'silent', 'off'));

create or replace function public.model_watch_begin(p_run_key text)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  update model_watch.settings s
     set last_run_at = now()
   where s.run_key = p_run_key
     and not s.paused
     and (s.last_run_at is null or s.last_run_at < now() - interval '20 seconds')
  returning jsonb_build_object(
    'seeded', s.seeded_at is not null,
    'fingerprint', s.fingerprint,
    'etag', s.etag,
    'chat_id', s.chat_id,
    'last_ok_at', s.last_ok_at,
    'warned_at', s.warned_at,
    'alerts', s.alerts,
    'hook', s.hook,
    'hook_secret', s.hook_secret
  );
$$;

-- What an incoming message needs. Null when the secret is wrong.
create function public.model_watch_hook(p_secret text)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'chat_id', s.chat_id,
    'link_code', s.link_code,
    'alerts', s.alerts
  )
    from model_watch.settings s
   where s.hook_secret = p_secret;
$$;

-- On, silent or off. What came while they were off is not sent afterwards.
create function public.model_watch_alerts(p_mode text)
returns void
language sql
security definer
set search_path = ''
as $$
  update model_watch.models
     set state = 'known'
   where state = 'waiting'
     and p_mode <> 'off'
     and exists (select from model_watch.settings where alerts = 'off');
  update model_watch.settings
     set alerts = p_mode
   where only_row;
$$;

-- As before, and also: hook.
create or replace function public.model_watch_note(p_note jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  update model_watch.settings
     set last_ok_at = case when p_note ? 'ok' then now() else last_ok_at end,
         last_error = case
           when p_note ? 'error' then p_note ->> 'error'
           when p_note ? 'ok' then null
           else last_error end,
         warned_at = case
           when p_note ? 'warned' then now()
           when p_note ? 'ok' then null
           else warned_at end,
         -- The first chat to bring the code is the only one.
         chat_id = coalesce(chat_id, (p_note ->> 'chat_id')::bigint),
         bot_username = coalesce(p_note ->> 'bot_username', bot_username),
         hook = coalesce(p_note ->> 'hook', hook)
   where only_row;
$$;

revoke all on function public.model_watch_hook(text) from public, anon, authenticated;
revoke all on function public.model_watch_alerts(text) from public, anon, authenticated;
grant execute on function public.model_watch_hook(text) to service_role;
grant execute on function public.model_watch_alerts(text) to service_role;
