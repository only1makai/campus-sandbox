-- Sold, then rate: one tap in the chat sells the listing to a buyer and asks
-- that buyer for a rating.
--
-- Before this, "sold" (posts.status) and "fulfilled" (requests.status) were
-- separate buttons that knew nothing about each other. A seller could mark a
-- couch sold without unlocking a rating, or complete the request of every buyer
-- who asked about it, and each of them could rate the same sale.
--
-- 1. mark_sold(request) completes the request, marks a thrift listing sold and
--    leaves a "sold" note in the chat, all in one transaction.
-- 2. A thrift listing has one buyer. posts.sold_request_id records which request
--    bought it, and no other request on that listing can be completed. With
--    unique(seller_ratings.request_id), that makes one rating per sale.
--
-- Unchanged: shop listings can sell many times, and each completed request is
-- its own sale. rate_seller(), every read policy, what the retention cron
-- deletes, and ranking. No existing row is edited, and no post is deleted.
--
-- Apply after 024 (only the seller completes a request) and 026 (live messages,
-- which also removes the 20-message cap that could block the note).

-- ---------------------------------------------------------------------------
-- 1. which request bought a thrift listing
--
-- On the post because posts are permanent and requests aren't: after the cron
-- clears the chat, the listing still can't be sold to a second rater. No foreign
-- key, for the same reason as seller_ratings.request_id. Posts are public, so
-- this holds only the request's random id, never who bought it.
-- ---------------------------------------------------------------------------
alter table posts add column if not exists sold_request_id uuid;

comment on column posts.sold_request_id is
  'thrift only: the request that bought it (no FK: the request is ephemeral). '
  'Null if unsold, or sold to someone who never messaged.';

-- A trigger rather than an edit to update_request_status(), as in migration 024:
-- the unpublished analytics migration (022) replaces that function. The UPDATE
-- locks the post, so two completions at the same moment take turns.
create or replace function enforce_one_thrift_buyer()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status = 'fulfilled' and old.status <> 'fulfilled' then
    update posts
       set sold_request_id = new.id
     where id = new.post_id
       and type = 'thrift'
       and (sold_request_id is null or sold_request_id = new.id);
    if not found
       and exists (select 1 from posts where id = new.post_id and type = 'thrift') then
      raise exception 'this listing already sold to someone else';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists request_one_thrift_buyer on requests;
create trigger request_one_thrift_buyer
  before update of status on requests
  for each row execute function enforce_one_thrift_buyer();

-- ---------------------------------------------------------------------------
-- 2. the "sold" note in the chat
--
-- A message, so the buyer hears about the sale the same way as any other
-- message: live in an open chat, as an unread badge, or as an alert. Only
-- mark_sold() writes 'sold'; send_request_message() always gets the default.
-- ---------------------------------------------------------------------------
alter table request_messages
  add column if not exists kind text not null default 'text' check (kind in ('text', 'sold'));

-- ---------------------------------------------------------------------------
-- 3. mark_sold(request_id): seller only. Returns the note's id, or null if this
-- request was already completed, so a double tap changes nothing.
--
-- Goes through update_request_status() and update_thrift_status() so their
-- rules, and any analytics added to them later, still apply.
-- ---------------------------------------------------------------------------
create or replace function mark_sold(p_request_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor       uuid := auth.uid();
  v_request     requests%rowtype;
  v_type        post_type;
  v_post_status text;
  v_message_id  uuid;
begin
  if v_actor is null then
    raise exception 'auth required';
  end if;

  select * into v_request from requests where id = p_request_id for update;
  if v_request.id is null then
    raise exception 'request % not found', p_request_id;
  end if;
  if v_actor not in (v_request.buyer_id, v_request.seller_id) then
    raise exception 'not a participant on this request';
  end if;
  if v_actor <> v_request.seller_id then
    raise exception 'only the seller can mark this sold';
  end if;
  if v_request.status = 'fulfilled' then
    return null;
  end if;
  if v_request.status <> 'open' then
    raise exception 'this request is closed';
  end if;

  perform update_request_status(p_request_id, 'fulfilled');

  -- Skipped if the seller already marked it sold and is only now naming the
  -- buyer: running it again would restart the 24 hours it stays in the feed.
  select type, status into v_type, v_post_status from posts where id = v_request.post_id;
  if v_type = 'thrift' and v_post_status is distinct from 'sold' then
    perform update_thrift_status(v_request.post_id, 'sold');
  end if;

  insert into request_messages (request_id, sender_id, body, kind)
  values (p_request_id, v_actor, 'Marked as sold', 'sold')
  returning id into v_message_id;

  return v_message_id;
end;
$$;

revoke execute on function mark_sold(uuid) from public, anon;
grant execute on function mark_sold(uuid) to authenticated;
