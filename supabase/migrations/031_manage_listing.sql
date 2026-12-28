-- Let sellers fix, renew and take down their own listings.
--
-- Until now a listing couldn't change after posting. A typo or a price drop
-- meant posting again, and a storefront listing never came down.
--
-- 1. update_listing()  changes the name, description and price.
-- 2. take_down_listing() sets status 'withdrawn'. The row stays: posts are never
--    deleted.
-- 3. renew_listing()   puts a withdrawn or expired listing back, or restarts the
--    21 days of one that's still up.
--
-- 'withdrawn' is the seller's own choice and is separate from 'hidden', which is
-- the owner taking a listing down. None of these functions touch a hidden or
-- sold listing, so a seller can't use them to undo either.
--
-- Unchanged: created_at, so renewing never moves a listing up the newest-first
-- feed. Votes, boosts, ratings and every read policy are untouched. Additive: no
-- column, policy or existing row changes. Safe to apply before the code goes live.

-- The caller's own shop or thrift listing, locked, or an error. Internal.
create or replace function own_listing(p_post_id uuid)
returns posts
language plpgsql
security definer
set search_path = public
as $$
declare
  v_post posts%rowtype;
begin
  if auth.uid() is null then
    raise exception 'auth required';
  end if;
  select * into v_post from posts where id = p_post_id for update;
  if v_post.id is null or v_post.author <> auth.uid() then
    raise exception 'only the seller can change this listing';
  end if;
  if v_post.type not in ('shop', 'thrift') then
    raise exception 'this is for shop and thrift listings only';
  end if;
  if v_post.status in ('sold', 'hidden') then
    raise exception 'this listing can''t be changed anymore';
  end if;
  return v_post;
end;
$$;

-- Same limits as create_post (migration 025).
create or replace function update_listing(
  p_post_id     uuid,
  p_title       text,
  p_description text,
  p_price_cents integer
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_post     posts := own_listing(p_post_id);
  v_title    text := trim(coalesce(p_title, ''));
  v_desc     text := trim(coalesce(p_description, ''));
  v_desc_max integer := case when v_post.type = 'shop' then 600 else 280 end;
begin
  if char_length(v_title) < 2 or char_length(v_title) > 80 then
    raise exception 'title must be 2–80 characters';
  end if;
  if (v_post.type = 'shop' or v_desc <> '')
     and (char_length(v_desc) < 3 or char_length(v_desc) > v_desc_max) then
    raise exception 'description must be 3–% characters', v_desc_max;
  end if;
  if p_price_cents is null or p_price_cents < 1 or p_price_cents > 1000000 then
    raise exception 'price must be between $0.01 and $10,000';
  end if;

  update posts
     set title = v_title, description = v_desc, price_cents = p_price_cents
   where id = p_post_id;
end;
$$;

create or replace function take_down_listing(p_post_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform own_listing(p_post_id);
  update posts set status = 'withdrawn', status_label = 'Taken down' where id = p_post_id;
end;
$$;

create or replace function renew_listing(p_post_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_post posts := own_listing(p_post_id);
begin
  if v_post.type = 'thrift' then
    update posts
       set status = 'available', status_label = 'Available',
           expires_at = now() + interval '21 days'
     where id = p_post_id;
  elsif v_post.status = 'withdrawn' then
    update posts set status = 'in_stock', status_label = 'In stock' where id = p_post_id;
  end if;
end;
$$;

revoke execute on function own_listing(uuid) from public, anon, authenticated;
revoke execute on function update_listing(uuid, text, text, integer) from public, anon;
revoke execute on function take_down_listing(uuid) from public, anon;
revoke execute on function renew_listing(uuid) from public, anon;
grant execute on function update_listing(uuid, text, text, integer) to authenticated;
grant execute on function take_down_listing(uuid) to authenticated;
grant execute on function renew_listing(uuid) to authenticated;
