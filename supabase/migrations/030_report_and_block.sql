-- Report and block.
--
-- Three new internal tables, on the same rule as 027 and 029: RLS on with zero
-- policies, no direct access for signed-in users, and every read or write goes
-- through a function below. No existing policy or row changes.
--
--   blocks      who blocked whom. While either has blocked the other, neither
--               can message the other or start a chat.
--   reports     what a student reported, kept after the chat clears.
--   moderators  who reads reports. Empty until the owner adds a row (see the end).
--
-- Two rules change on purpose:
--   * A chat with an unreviewed report is skipped by the retention cron, so the
--     evidence can't clear itself. Everything else about the cron is as in 013.
--   * A moderator can read a chat, but only one that has an unreviewed report,
--     and only through reported_chat(). The read policies from 011 stay as they
--     are: buyer and seller only.
--
-- Apply after 029: it replaces push_targets() (027) and saved_search_targets()
-- (029) to leave out blocked people.
--
-- The unpublished analytics migration (022) also replaces
-- cleanup_expired_requests(). Rebuild it from the version here, or it undoes the
-- hold on reported chats.

-- ---------------------------------------------------------------------------
-- tables
-- ---------------------------------------------------------------------------
create table if not exists blocks (
  blocker_id uuid not null references profiles (id) on delete cascade,
  blocked_id uuid not null references profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create table if not exists moderators (
  user_id uuid primary key references profiles (id) on delete cascade
);

create table if not exists reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid references profiles (id) on delete set null,
  reported_id uuid references profiles (id) on delete set null,
  -- what was reported: a chat (which also names its listing), a listing, or
  -- just the person. No foreign key on the chat, because the report outlives it.
  request_id  uuid,
  post_id     uuid references posts (id) on delete set null,
  reason      text not null
              check (reason in ('scam', 'harassment', 'prohibited', 'not_marked_sold', 'other')),
  details     text check (char_length(details) between 1 and 500),
  created_at  timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references profiles (id) on delete set null
);

create index if not exists reports_open_request_idx on reports (request_id)
  where reviewed_at is null;
create index if not exists reports_reporter_idx on reports (reporter_id, created_at desc);

alter table blocks enable row level security;
alter table moderators enable row level security;
alter table reports enable row level security;
revoke all on blocks, moderators, reports from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- internal helpers: not callable by clients
-- ---------------------------------------------------------------------------
create or replace function is_blocked_between(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from blocks
     where (blocker_id = p_a and blocked_id = p_b)
        or (blocker_id = p_b and blocked_id = p_a)
  );
$$;

create or replace function is_moderator()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from moderators where user_id = auth.uid());
$$;

-- ---------------------------------------------------------------------------
-- block
--
-- Triggers rather than edits to create_request() and send_request_message(),
-- for the same reason as migration 024: 022 replaces create_request().
-- The error doesn't say who blocked whom.
-- ---------------------------------------------------------------------------
create or replace function enforce_no_blocked_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if is_blocked_between(new.buyer_id, new.seller_id) then
    raise exception 'messaging is off between these two people';
  end if;
  return new;
end;
$$;

drop trigger if exists request_not_blocked on requests;
create trigger request_not_blocked
  before insert on requests
  for each row execute function enforce_no_blocked_request();

-- The 'sold' note is let through: its text is fixed, only the seller can cause
-- it, and only once per chat. Stopping it would let a block undo a real sale.
create or replace function enforce_no_blocked_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.kind = 'text' and exists (
    select 1 from requests r
     where r.id = new.request_id and is_blocked_between(r.buyer_id, r.seller_id)
  ) then
    raise exception 'messaging is off between these two people';
  end if;
  return new;
end;
$$;

drop trigger if exists request_message_not_blocked on request_messages;
create trigger request_message_not_blocked
  before insert on request_messages
  for each row execute function enforce_no_blocked_message();

create or replace function block_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'auth required';
  end if;
  if p_user_id = v_user then
    raise exception 'you cannot block yourself';
  end if;
  insert into blocks (blocker_id, blocked_id) values (v_user, p_user_id)
  on conflict do nothing;
end;
$$;

create or replace function unblock_user(p_user_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  delete from blocks where blocker_id = auth.uid() and blocked_id = p_user_id;
$$;

-- The caller's own list. Nobody can ask who has blocked them.
create or replace function my_blocks()
returns table (user_id uuid, handle text, display_name text)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.handle, p.display_name
    from blocks b join profiles p on p.id = b.blocked_id
   where b.blocker_id = auth.uid()
   order by b.created_at desc;
$$;

-- What an open chat needs to know. messaging_off is true for both people, so
-- the composer can say so instead of failing; it doesn't say who did it.
create or replace function chat_safety(p_request_id uuid)
returns table (blocked_by_me boolean, messaging_off boolean, reported_by_me boolean)
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from blocks b
                  where b.blocker_id = auth.uid()
                    and b.blocked_id in (r.buyer_id, r.seller_id)),
         is_blocked_between(r.buyer_id, r.seller_id),
         exists (select 1 from reports p
                  where p.request_id = r.id
                    and p.reporter_id = auth.uid()
                    and p.reviewed_at is null)
    from requests r
   where r.id = p_request_id
     and auth.uid() in (r.buyer_id, r.seller_id);
$$;

-- ---------------------------------------------------------------------------
-- report: exactly one of a chat, a listing or a person. Who is being reported is
-- worked out here, never taken from the caller. Max 10 per student per 24 hours.
-- ---------------------------------------------------------------------------
create or replace function create_report(
  p_reason     text,
  p_details    text default null,
  p_request_id uuid default null,
  p_post_id    uuid default null,
  p_user_id    uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user     uuid := auth.uid();
  v_request  requests%rowtype;
  v_reported uuid;
  v_post     uuid := p_post_id;
  v_id       uuid;
begin
  if v_user is null then
    raise exception 'auth required';
  end if;
  if num_nonnulls(p_request_id, p_post_id, p_user_id) <> 1 then
    raise exception 'report one thing at a time';
  end if;

  if p_request_id is not null then
    select * into v_request from requests
     where id = p_request_id and v_user in (buyer_id, seller_id);
    if v_request.id is null then
      raise exception 'not a participant on this request';
    end if;
    v_reported := case when v_user = v_request.buyer_id
                       then v_request.seller_id else v_request.buyer_id end;
    v_post := v_request.post_id;
  elsif p_post_id is not null then
    select author into v_reported from posts where id = p_post_id;
  else
    select id into v_reported from profiles where id = p_user_id;
  end if;

  if v_reported is null then
    raise exception 'nothing to report';
  end if;
  if v_reported = v_user then
    raise exception 'you cannot report yourself';
  end if;
  if p_reason = 'not_marked_sold'
     and (v_request.id is null or v_user <> v_request.buyer_id or v_request.status <> 'open') then
    raise exception 'only the buyer can report a missing sale';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('create_report:' || v_user, 0));
  if (select count(*) from reports
       where reporter_id = v_user and created_at > now() - interval '24 hours') >= 10 then
    raise exception 'report limit reached';
  end if;

  insert into reports (reporter_id, reported_id, request_id, post_id, reason, details)
  values (v_user, v_reported, p_request_id, v_post, p_reason, nullif(trim(p_details), ''))
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- review: moderators only
-- ---------------------------------------------------------------------------

-- Null for everyone who isn't a moderator, which is how the app knows whether
-- to show the Reports link.
create or replace function open_report_count()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select case when is_moderator()
              then (select count(*)::integer from reports where reviewed_at is null) end;
$$;

create or replace function open_reports()
returns table (
  id uuid, reason text, details text, created_at timestamptz,
  reporter_handle text, reported_handle text,
  post_id uuid, post_title text,
  is_chat boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select r.id, r.reason, r.details, r.created_at,
         reporter.handle, reported.handle,
         p.id, p.title,
         r.request_id is not null
    from reports r
    left join profiles reporter on reporter.id = r.reporter_id
    left join profiles reported on reported.id = r.reported_id
    left join posts p on p.id = r.post_id
   where is_moderator() and r.reviewed_at is null
   order by r.created_at, r.id;
$$;

-- The newest 500 messages, oldest first, and only until the report is reviewed.
create or replace function reported_chat(p_report_id uuid)
returns table (id uuid, sender_handle text, body text, created_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select * from (
    select m.id, s.handle, m.body, m.created_at
      from reports r
      join request_messages m on m.request_id = r.request_id
      join profiles s on s.id = m.sender_id
     where r.id = p_report_id
       and r.reviewed_at is null
       and is_moderator()
     order by m.created_at desc
     limit 500
  ) newest
  order by created_at;
$$;

create or replace function resolve_report(p_report_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not is_moderator() then
    raise exception 'moderators only';
  end if;
  update reports set reviewed_at = now(), reviewed_by = auth.uid()
   where id = p_report_id and reviewed_at is null;
end;
$$;

-- Server only: where to send "new report" alerts.
create or replace function moderator_targets()
returns table (endpoint text, p256dh text, auth text)
language sql
stable
security definer
set search_path = public
as $$
  select s.endpoint, s.p256dh, s.auth
    from push_subscriptions s join moderators m on m.user_id = s.user_id;
$$;

-- ---------------------------------------------------------------------------
-- keep a reported chat until it's reviewed. Same as 013 apart from the last
-- condition. Once every report on it is reviewed, the usual clock applies.
-- ---------------------------------------------------------------------------
create or replace function cleanup_expired_requests()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  with deleted as (
    delete from requests
     where ((status in ('fulfilled', 'declined')
             and last_activity_at < now() - interval '48 hours')
         or (last_activity_at < now() - interval '14 days'))
       and not exists (
         select 1 from reports r where r.request_id = requests.id and r.reviewed_at is null
       )
    returning 1
  )
  select count(*) into v_count from deleted;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- no alerts between blocked people. Same as 027 and 029 apart from the last
-- condition in each.
-- ---------------------------------------------------------------------------
create or replace function push_targets(p_message_id uuid)
returns table (
  endpoint text, p256dh text, auth text,
  request_id uuid, sender_name text, post_title text
)
language sql
stable
security definer
set search_path = public
as $$
  select s.endpoint, s.p256dh, s.auth, r.id, sender.display_name, p.title
    from request_messages m
    join requests r on r.id = m.request_id
    join posts p on p.id = r.post_id
    join profiles sender on sender.id = m.sender_id
    join push_subscriptions s
      on s.user_id = case when m.sender_id = r.buyer_id then r.seller_id else r.buyer_id end
    left join request_reads rr on rr.request_id = r.id and rr.user_id = s.user_id
   where m.id = p_message_id
     and (rr.last_read_at is null or rr.last_read_at < m.created_at)
     and not is_blocked_between(r.buyer_id, r.seller_id);
$$;

create or replace function saved_search_targets(p_post_id uuid)
returns table (search_id uuid, words text[], category text, min_cents integer, max_cents integer,
               endpoint text, p256dh text, auth text)
language sql
stable
security definer
set search_path = public
as $$
  select s.id, s.words, s.category, s.min_cents, s.max_cents, d.endpoint, d.p256dh, d.auth
    from posts p
    join saved_searches s
      on s.user_id <> p.author
     and (s.category is null or s.category = p.tags[1])
     and (s.min_cents is null or p.price_cents >= s.min_cents)
     and (s.max_cents is null or p.price_cents <= s.max_cents)
    join push_subscriptions d on d.user_id = s.user_id
   where p.id = p_post_id
     and ((p.type = 'shop' and p.status in ('in_stock', 'made_to_order'))
       or (p.type = 'thrift' and p.status = 'available'))
     and not is_blocked_between(s.user_id, p.author);
$$;

-- ---------------------------------------------------------------------------
-- grants
-- ---------------------------------------------------------------------------
revoke execute on function is_blocked_between(uuid, uuid) from public, anon, authenticated;
revoke execute on function is_moderator() from public, anon, authenticated;
revoke execute on function enforce_no_blocked_request() from public, anon, authenticated;
revoke execute on function enforce_no_blocked_message() from public, anon, authenticated;
revoke execute on function moderator_targets() from public, anon, authenticated;
revoke execute on function cleanup_expired_requests() from public, anon, authenticated;
revoke execute on function push_targets(uuid) from public, anon, authenticated;
revoke execute on function saved_search_targets(uuid) from public, anon, authenticated;
grant execute on function moderator_targets() to service_role;
grant execute on function push_targets(uuid) to service_role;
grant execute on function saved_search_targets(uuid) to service_role;

revoke execute on function block_user(uuid) from public, anon;
revoke execute on function unblock_user(uuid) from public, anon;
revoke execute on function my_blocks() from public, anon;
revoke execute on function chat_safety(uuid) from public, anon;
revoke execute on function create_report(text, text, uuid, uuid, uuid) from public, anon;
revoke execute on function open_report_count() from public, anon;
revoke execute on function open_reports() from public, anon;
revoke execute on function reported_chat(uuid) from public, anon;
revoke execute on function resolve_report(uuid) from public, anon;
grant execute on function block_user(uuid) to authenticated;
grant execute on function unblock_user(uuid) to authenticated;
grant execute on function my_blocks() to authenticated;
grant execute on function chat_safety(uuid) to authenticated;
grant execute on function create_report(text, text, uuid, uuid, uuid) to authenticated;
grant execute on function open_report_count() to authenticated;
grant execute on function open_reports() to authenticated;
grant execute on function reported_chat(uuid) to authenticated;
grant execute on function resolve_report(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- After applying, the owner makes themselves a moderator, once, in the Supabase
-- SQL editor. Until then reports are saved but nobody can open them:
--
--   insert into moderators select id from profiles where handle = 'your-handle';
-- ---------------------------------------------------------------------------
