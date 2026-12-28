-- Enforce listing and request rules in the database, not only in the app.
--
-- 1. A listing the site owner hid stays hidden, whatever its seller does.
-- 2. Hidden listings are readable only by their seller and by people already in
--    a chat about them.
-- 3. Listing photos must be files the seller uploaded to this project.
-- 4. A closed request can only be changed by the seller.
-- 5. Requests only start on listings that are for sale.
--
-- The write rules are triggers rather than edits to the functions that make the
-- change, as in migration 024: later migrations replace those functions, and
-- whichever file ran last would silently undo the rule.
--
-- auth.uid() is null only for the service role, cron and the SQL editor. Those
-- skip the write rules, so the owner can still hide or restore a listing.
--
-- No row, column or function signature changes. Needs only migrations up to 021,
-- so it can go in before or after 024 to 031. Safe to run twice.

-- ---------------------------------------------------------------------------
-- 1. Hidden stays hidden
--
-- Marking it sold is let through without changing the status: the sale was real,
-- and refusing it would stop the buyer from rating the seller.
-- ---------------------------------------------------------------------------
create or replace function enforce_hidden_listing()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.uid() is not null and old.status = 'hidden' and new.status is distinct from 'hidden' then
    if new.status is distinct from 'sold' then
      raise exception 'this listing can''t be changed anymore';
    end if;
    new.status := old.status;
    new.status_label := old.status_label;
  end if;
  return new;
end;
$$;

drop trigger if exists post_stays_hidden on posts;
create trigger post_stays_hidden
  before update of status on posts
  for each row execute function enforce_hidden_listing();

-- ---------------------------------------------------------------------------
-- 2. Who can read a hidden listing
--
-- Buyers keep the listing's name in their chats. ranked_posts runs with its
-- owner's rights so it can sum the karma ledger, which means the policy doesn't
-- reach it and it needs its own filter. The ranking formula is unchanged from
-- migration 021.
-- ---------------------------------------------------------------------------
drop policy if exists "posts are publicly readable" on posts;
drop policy if exists "posts are readable unless hidden" on posts;
create policy "posts are readable unless hidden"
  on posts for select
  using (
    status is distinct from 'hidden'
    or author = auth.uid()
    or exists (
      select 1 from requests r
       where r.post_id = posts.id
         and auth.uid() in (r.buyer_id, r.seller_id)
    )
  );

drop view if exists ranked_posts;
create view ranked_posts
with (security_invoker = off) as
select
  p.*,
  b.boost,
  p.upvotes + b.boost as score
from posts p
cross join lateral (
  select case
    when p.boost_expires_at is not null and now() < p.boost_expires_at then
      least(
        coalesce((
          select sum(k.points)::int
            from karma_ledger k
           where k.source_post_id = p.id
             and k.verified
             and k.created_at >= p.boost_expires_at - interval '3 days'
        ), 0),
        10
      )
    else 0
  end as boost
) b
where p.status is distinct from 'hidden' or p.author = auth.uid();

grant select on ranked_posts to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Listing photos
--
-- The signed-in user's token names the project that issued it, so the address
-- doesn't have to be written here. Uploads already land under the user's own id.
-- ---------------------------------------------------------------------------
create or replace function enforce_listing_photos()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_issuer text := nullif(current_setting('request.jwt.claims', true), '')::json ->> 'iss';
  v_prefix text;
  v_url    text;
begin
  if auth.uid() is null or new.image_urls is null then
    return new;
  end if;
  v_prefix := regexp_replace(v_issuer, '/auth/v1/?$', '')
    || '/storage/v1/object/public/listing-images/' || new.author || '/';
  foreach v_url in array new.image_urls loop
    -- coalesce: a missing issuer makes the comparison null, which an IF skips
    if not coalesce(starts_with(v_url, v_prefix), false)
       or substr(v_url, char_length(v_prefix) + 1) !~ '^[A-Za-z0-9_-]+/[A-Za-z0-9_-]+\.[a-z]+$' then
      raise exception 'invalid image url';
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists post_photos_are_ours on posts;
create trigger post_photos_are_ours
  before insert or update of image_urls on posts
  for each row execute function enforce_listing_photos();

-- ---------------------------------------------------------------------------
-- 4. Closed requests
-- ---------------------------------------------------------------------------
create or replace function enforce_closed_request()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.uid() is not null
     and old.status <> 'open'
     and new.status <> old.status
     and auth.uid() <> old.seller_id then
    raise exception 'this request is closed';
  end if;
  return new;
end;
$$;

drop trigger if exists request_stays_closed on requests;
create trigger request_stays_closed
  before update of status on requests
  for each row execute function enforce_closed_request();

-- ---------------------------------------------------------------------------
-- 5. New requests: the same rule as isForSale() in lib/listing.ts
--
-- The lock makes a request and a sale at the same moment take turns.
-- ---------------------------------------------------------------------------
create or replace function enforce_request_for_sale()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_post posts%rowtype;
begin
  if auth.uid() is null then
    return new;
  end if;
  select * into v_post from posts where id = new.post_id for share;
  if (v_post.type = 'shop' and v_post.status in ('in_stock', 'made_to_order'))
     or (v_post.type = 'thrift' and v_post.status = 'available' and v_post.expires_at > now()) then
    return new;
  end if;
  raise exception 'this listing is no longer available';
end;
$$;

drop trigger if exists request_needs_open_listing on requests;
create trigger request_needs_open_listing
  before insert on requests
  for each row execute function enforce_request_for_sale();
