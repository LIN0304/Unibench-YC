-- The Telegram watcher's memory: which models it has seen, which ones it still
-- owes a message for, and who to send to. Docs: supabase/README.md.
--
-- Nothing here is readable from a browser: the tables live in a schema the API
-- does not serve, and only the service role may call the five functions.

create schema if not exists model_watch;
revoke all on schema model_watch from public;

create table model_watch.settings (
  only_row boolean primary key default true check (only_row),
  -- What the schedule shows the function, so nobody else can start a check.
  run_key text not null
    default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  -- What the owner's first message to the bot must carry: t.me/<bot>?start=<code>
  link_code text not null
    default replace(gen_random_uuid()::text, '-', ''),
  -- The schedule runs only while this is set and paused is false.
  function_url text check (function_url like 'https://%'),
  paused boolean not null default false,
  bot_username text,
  chat_id bigint,
  seeded_at timestamptz,
  fingerprint text,
  etag text,
  last_run_at timestamptz,
  last_ok_at timestamptz,
  last_error text,
  warned_at timestamptz
);
insert into model_watch.settings default values;

create table model_watch.models (
  id text primary key,
  details jsonb not null,
  first_seen_at timestamptz not null default now(),
  -- known: there before the watcher, or old news when it was listed.
  state text not null check (state in ('known', 'waiting', 'sent', 'gave_up')),
  attempts integer not null default 0,
  next_try_at timestamptz not null default now(),
  sent_at timestamptz,
  last_error text
);
create index models_waiting on model_watch.models (next_try_at)
  where state = 'waiting';

-- Every name a model goes by, so its second listing is not a second model.
create table model_watch.keys (
  key text primary key,
  model_id text not null references model_watch.models (id) on delete cascade
);
create index keys_model on model_watch.keys (model_id);

alter table model_watch.settings enable row level security;
alter table model_watch.models enable row level security;
alter table model_watch.keys enable row level security;

-- Starts one check. Null when the key is wrong, the watcher is paused, or
-- another check began in the last 20 seconds.
create function public.model_watch_begin(p_run_key text)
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
    'link_code', s.link_code,
    'bot_username', s.bot_username,
    'last_ok_at', s.last_ok_at,
    'warned_at', s.warned_at
  );
$$;

-- Takes the whole list and keeps what is new. The first list ever is only
-- remembered. After that a model is owed a message, unless its own date says
-- it came more than 30 days ago (an old model added to a list late).
create function public.model_watch_record(
  p_models jsonb,
  p_fingerprint text,
  p_etag text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_first boolean;
  v_model jsonb;
  v_id text;
  v_known text;
  v_new integer := 0;
begin
  -- One list at a time: a slow check cannot race the next one.
  select seeded_at is null into v_first from model_watch.settings for update;
  for v_model in select * from jsonb_array_elements(p_models) loop
    v_id := v_model ->> 'id';
    select k.model_id into v_known
      from model_watch.keys k
     where k.key in (select jsonb_array_elements_text(v_model -> 'keys'))
     limit 1;
    if v_known is null then
      insert into model_watch.models (id, details, state)
      values (
        v_id,
        v_model - 'keys',
        case
          when v_first then 'known'
          when (v_model ->> 'since')::timestamptz < now() - interval '30 days'
            then 'known'
          else 'waiting'
        end
      )
      on conflict (id) do nothing;
      v_known := v_id;
      v_new := v_new + 1;
    end if;
    insert into model_watch.keys (key, model_id)
    select jsonb_array_elements_text(v_model -> 'keys'), v_known
    on conflict (key) do nothing;
  end loop;
  update model_watch.settings
     set seeded_at = coalesce(seeded_at, now()),
         fingerprint = p_fingerprint,
         etag = p_etag;
  return v_new;
end;
$$;

-- Hands out what is owed, oldest first, and books the next try before the
-- message is sent: a check that dies halfway is retried, not forgotten.
create function public.model_watch_claim(p_limit integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows jsonb;
begin
  update model_watch.models
     set state = 'gave_up'
   where state = 'waiting' and first_seen_at < now() - interval '7 days';
  with due as (
    select id
      from model_watch.models
     where state = 'waiting' and next_try_at <= now()
     order by first_seen_at, id
     limit p_limit
       for update skip locked
  ), taken as (
    update model_watch.models m
       set attempts = m.attempts + 1,
           next_try_at =
             now() + least(interval '1 hour', interval '2 minutes' * (2 ^ least(m.attempts, 5)))
      from due
     where m.id = due.id
    returning m.id, m.details, m.first_seen_at
  )
  select coalesce(
           jsonb_agg(details order by details ->> 'since', first_seen_at, id),
           '[]'::jsonb
         )
    into v_rows
    from taken;
  return v_rows;
end;
$$;

-- What became of a message: sent, or why not.
create function public.model_watch_settle(p_ids text[], p_error text)
returns void
language sql
security definer
set search_path = ''
as $$
  update model_watch.models
     set state = case when p_error is null then 'sent' else state end,
         sent_at = case when p_error is null then now() else sent_at end,
         last_error = p_error
   where id = any (p_ids) and state = 'waiting';
$$;

-- What the check found out: any of ok, error, chat_id, bot_username, warned.
create function public.model_watch_note(p_note jsonb)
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
         bot_username = coalesce(p_note ->> 'bot_username', bot_username);
$$;

do $$
declare
  v_function regprocedure;
begin
  for v_function in
    select p.oid::regprocedure
      from pg_catalog.pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname like 'model\_watch\_%'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', v_function);
    execute format('grant execute on function %s to service_role', v_function);
  end loop;
end;
$$;
