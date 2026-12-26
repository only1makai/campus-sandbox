-- Unread counts and closed-app alerts for chats.
--
-- Two new internal tables. Both follow the repo's rule for internal data: RLS on
-- with zero policies, no direct access for signed-in users, and every read or
-- write goes through a function below. No existing table, policy or row changes.
--
--   request_reads       how far each person has read in each chat. Deleted with
--                       the chat, and never shown to the other person, so it
--                       isn't a read receipt.
--   push_subscriptions  the address a browser gives out when a student turns
--                       alerts on. No message text is ever stored here.
--
-- Doesn't depend on migrations 024, 025 or 026.

-- ---------------------------------------------------------------------------
-- unread counts
-- ---------------------------------------------------------------------------
create table if not exists request_reads (
  request_id   uuid not null references requests (id) on delete cascade,
  user_id      uuid not null references profiles (id) on delete cascade,
  last_read_at timestamptz not null,
  primary key (request_id, user_id)
);

alter table request_reads enable row level security;
revoke all on request_reads from public, anon, authenticated;
-- no policies: see mark_request_read() and unread_counts().

-- Takes the last message the reader actually saw, not the current time, so a
-- message that lands while the page is loading still counts as unread.
create or replace function mark_request_read(p_request_id uuid, p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reader uuid := auth.uid();
  v_seen   timestamptz;
begin
  if v_reader is null then
    raise exception 'auth required';
  end if;

  select m.created_at into v_seen
    from request_messages m
    join requests r on r.id = m.request_id
   where m.id = p_message_id
     and r.id = p_request_id
     and v_reader in (r.buyer_id, r.seller_id);
  if v_seen is null then
    raise exception 'not a participant on this request';
  end if;

  insert into request_reads (request_id, user_id, last_read_at)
  values (p_request_id, v_reader, v_seen)
  on conflict (request_id, user_id) do update
    set last_read_at = greatest(request_reads.last_read_at, excluded.last_read_at);
end;
$$;

-- The caller's own unread messages, one row per chat that has any.
create or replace function unread_counts()
returns table (request_id uuid, unread integer)
language sql
stable
security definer
set search_path = public
as $$
  select r.id, count(*)::integer
    from requests r
    join request_messages m on m.request_id = r.id
    left join request_reads rr on rr.request_id = r.id and rr.user_id = auth.uid()
   where auth.uid() in (r.buyer_id, r.seller_id)
     and m.sender_id <> auth.uid()
     and (rr.last_read_at is null or m.created_at > rr.last_read_at)
   group by r.id;
$$;

-- ---------------------------------------------------------------------------
-- alerts when the app is closed
-- ---------------------------------------------------------------------------
create table if not exists push_subscriptions (
  endpoint   text primary key check (char_length(endpoint) <= 1000),
  user_id    uuid not null references profiles (id) on delete cascade,
  p256dh     text not null check (char_length(p256dh) <= 200),
  auth       text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_idx
  on push_subscriptions (user_id, created_at desc);

alter table push_subscriptions enable row level security;
revoke all on push_subscriptions from public, anon, authenticated;
grant select, delete on push_subscriptions to service_role;
-- no policies: see the functions below.

-- A browser has one address, so saving it again moves it to whoever is signed in
-- there now. Keeps each student's 10 newest devices.
create or replace function save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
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
  if p_endpoint is null or p_endpoint not like 'https://%' then
    raise exception 'invalid push address';
  end if;

  insert into push_subscriptions (endpoint, user_id, p256dh, auth)
  values (p_endpoint, v_user, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
        created_at = now();

  delete from push_subscriptions
   where endpoint in (
     select endpoint from push_subscriptions
      where user_id = v_user
      order by created_at desc
      offset 10
   );
end;
$$;

create or replace function delete_push_subscription(p_endpoint text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
$$;

-- Where to send the alert for one message: the other person's devices, or none
-- if they've already read it. Server only, because a push address is private.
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
     and (rr.last_read_at is null or rr.last_read_at < m.created_at);
$$;

revoke execute on function mark_request_read(uuid, uuid) from public, anon;
revoke execute on function unread_counts() from public, anon;
revoke execute on function save_push_subscription(text, text, text) from public, anon;
revoke execute on function delete_push_subscription(text) from public, anon;
revoke execute on function push_targets(uuid) from public, anon, authenticated;
grant execute on function mark_request_read(uuid, uuid) to authenticated;
grant execute on function unread_counts() to authenticated;
grant execute on function save_push_subscription(text, text, text) to authenticated;
grant execute on function delete_push_subscription(text) to authenticated;
grant execute on function push_targets(uuid) to service_role;
