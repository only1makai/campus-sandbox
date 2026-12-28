-- Live chat: push new messages to the other person, and swap the 20-message
-- stop for a speed limit.
--
-- 1. request_messages joins the supabase_realtime publication, so an open chat
--    receives new messages without a refresh. No policy changes: Realtime
--    checks each INSERT against the table's existing SELECT policy (migration
--    011), so only the buyer and the seller receive it. `requests` is left out.
--
--    Realtime can't apply RLS to DELETE events. When the retention cron clears
--    a chat, a signed-in listener could see the deleted messages' random ids,
--    and nothing else, because the replica identity stays at the default
--    (primary key only). Never set this table to REPLICA IDENTITY FULL.
--
-- 2. The 20-message cap ended real conversations early. A limit of 20 messages
--    a minute per sender, across all their chats, still stops flooding.
--
-- Unchanged: 10 new requests a day, 1000 characters a message, who can read or
-- write, and what the retention cron deletes. No rows are touched.
--
-- Numbered 026: 022 is the analytics branch, 023 is reserved for the hidden
-- listing status, 024 and 025 are open pull requests. Doesn't depend on them.

-- ---------------------------------------------------------------------------
-- 1. live messages
-- ---------------------------------------------------------------------------
do $$
begin
  -- Every Supabase project has this publication. A plain Postgres (used by the
  -- migration tests) doesn't.
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise warning 'supabase_realtime publication not found: live messages are off';
  elsif not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public'
       and tablename = 'request_messages'
  ) then
    alter publication supabase_realtime add table public.request_messages;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. speed limit instead of the cap
-- ---------------------------------------------------------------------------
create index if not exists request_messages_sender_idx
  on request_messages (sender_id, created_at desc);

create or replace function enforce_request_message_rate()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- One sender's messages take turns, so parallel sends can't slip past the count.
  perform pg_advisory_xact_lock(hashtextextended('request_message:' || new.sender_id, 0));

  if (select count(*) from request_messages
       where sender_id = new.sender_id
         and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'message speed limit reached: max 20 messages per minute';
  end if;
  return new;
end;
$$;

drop trigger if exists request_message_rate on request_messages;
create trigger request_message_rate
  before insert on request_messages
  for each row execute function enforce_request_message_rate();

drop trigger if exists request_message_cap on request_messages;
drop function if exists enforce_request_message_cap();
