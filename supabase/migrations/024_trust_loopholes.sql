-- Close two trust loopholes.
--
-- 1. A buyer could mark their own request fulfilled and then rate the seller,
--    so a rating didn't prove a sale. The UI hid the button, but
--    update_request_status() (migration 011) accepted either participant.
-- 2. record_upvote() (migration 002) never checked for an earlier upvote, so
--    one person could raise a post's count, and its ranking score, repeatedly.
--
-- Additive: no table, column, policy or existing row changes. karma_ledger
-- stays append-only, and duplicate upvotes recorded before this migration stay
-- in the ledger and in posts.upvotes.
--
-- Numbered 024 because 022 is the analytics branch and 023 is reserved for the
-- hidden listing status (ROADMAP-CampusSandbox.md, item 2.3).

-- ---------------------------------------------------------------------------
-- 1. Only the seller completes a request.
--
-- A trigger rather than an edit to update_request_status(): the analytics
-- migration (022) replaces that function too, and whichever file ran last would
-- silently undo the other. On the table, the rule holds either way.
--
-- auth.uid() is null only for the service role, cron and the SQL editor. The
-- RPC rejects signed-out callers, and requests has no UPDATE policy, so no
-- client can reach this trigger without a user id.
-- ---------------------------------------------------------------------------
create or replace function enforce_seller_completes_request()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status = 'fulfilled'
     and auth.uid() is not null
     and auth.uid() <> new.seller_id then
    raise exception 'only the seller can mark this request fulfilled';
  end if;
  return new;
end;
$$;

drop trigger if exists request_seller_completes on requests;
create trigger request_seller_completes
  before update of status on requests
  for each row execute function enforce_seller_completes_request();

-- ---------------------------------------------------------------------------
-- 2. One upvote per person per post.
--
-- A repeat is a no-op that returns the current count, so a double tap or a
-- stale tab isn't an error. The row lock makes two simultaneous upvotes on a
-- post take turns, so the second sees the first one's ledger row.
--
-- No unique index: it would fail to build if the ledger already holds
-- duplicates, and those rows can't be removed.
-- ---------------------------------------------------------------------------
create or replace function record_upvote(p_post_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_author uuid;
  v_upvotes integer;
begin
  if v_actor is null then
    raise exception 'auth required';
  end if;

  select author, upvotes into v_author, v_upvotes
    from posts where id = p_post_id
    for update;

  if v_author is null then
    raise exception 'post % not found', p_post_id;
  end if;

  if exists (
    select 1 from karma_ledger
     where source_post_id = p_post_id
       and actor_id = v_actor
       and action = 'upvote_received'
  ) then
    return v_upvotes;
  end if;

  update posts
     set upvotes = upvotes + 1
   where id = p_post_id
   returning upvotes into v_upvotes;

  insert into karma_ledger (user_id, actor_id, action, points, source_post_id)
  values (v_author, v_actor, 'upvote_received', 1, p_post_id);

  return v_upvotes;
end;
$$;

revoke execute on function record_upvote(uuid) from public, anon;
grant execute on function record_upvote(uuid) to authenticated;
