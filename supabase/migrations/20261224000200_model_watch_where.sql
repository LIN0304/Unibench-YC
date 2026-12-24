-- Supabase refuses an UPDATE without a WHERE clause when it comes through the
-- API (the safeupdate extension), even inside a function and on a table with
-- one row. These two had none. Nothing else in them changes.

create or replace function public.model_watch_record(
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
         etag = p_etag
   where only_row;
  return v_new;
end;
$$;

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
         bot_username = coalesce(p_note ->> 'bot_username', bot_username)
   where only_row;
$$;
