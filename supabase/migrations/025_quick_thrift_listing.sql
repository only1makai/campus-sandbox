-- Three-tap listing: a thrift post needs only a title and a price (photo optional).
--
-- Description, category and pickup location were required for every listing, so a
-- quick secondhand post couldn't go up without answering questions the seller may
-- not care about. For THRIFT they are now optional. Shop rules are unchanged.
--
--   * No category given → tags = '{}'. The database never guesses one.
--   * No location given → location_label null. No description → ''.
--   * New thrift categories: gaming, posters, outdoor gear, tickets.
--
-- Unchanged: the 5-posts/24h limit, price and title bounds, image and condition
-- rules, author = auth.uid(), and posts having no INSERT policy.
--
-- Same 9-arg signature as migration 021, so this replaces in place, keeps the
-- existing grants, and still accepts every call the previous app version makes.
-- Apply it BEFORE deploying the matching app change: the old function rejects a
-- listing with no category.
--
-- Numbered 025 because 022 (analytics), 023 (hidden status) and 024 (trust
-- loopholes) are taken by other work. Any later migration that recreates
-- create_post, including the unmerged 022, must start from this body.

create or replace function create_post(
  p_type         text,
  p_title        text,
  p_description  text,
  p_price_cents  integer,
  p_category     text,
  p_location     text,
  p_banner_color text,
  p_image_urls   text[] default null,
  p_condition    text   default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_author   uuid := auth.uid();
  v_title    text := trim(coalesce(p_title, ''));
  v_desc     text := trim(coalesce(p_description, ''));
  v_category text := nullif(lower(trim(coalesce(p_category, ''))), '');
  v_location text := nullif(trim(coalesce(p_location, '')), '');
  v_condition text := nullif(trim(coalesce(p_condition, '')), '');
  v_images   text[] := coalesce(p_image_urls, array[]::text[]);
  v_img      text;
  v_max_images integer;
  v_desc_max integer;
  v_recent   integer;
  v_status       text;
  v_status_label text;
  v_id       uuid;
  shop_categories text[] := array[
    'ceramics','apparel','prints','stickers','jewelry','plants','flowers',
    'candles','fiber','art','food','service','other'
  ];
  thrift_categories text[] := array[
    'furniture','electronics','gaming','textbooks','clothing','kitchen','decor',
    'posters','bikes','outdoor gear','tickets','other'
  ];
begin
  if v_author is null then
    raise exception 'auth required';
  end if;

  -- type: shop/thrift only — 'app' is explicitly not self-serve
  if p_type not in ('shop', 'thrift') then
    raise exception 'app posts aren''t self-serve yet — pick shop or thrift';
  end if;

  if char_length(v_title) < 2 or char_length(v_title) > 80 then
    raise exception 'title must be 2–80 characters';
  end if;

  -- description: shop 3–600, required. thrift optional, stored as '' when
  -- omitted (posts.description is NOT NULL), otherwise 3–280.
  v_desc_max := case when p_type = 'shop' then 600 else 280 end;
  if (p_type = 'shop' or v_desc <> '')
     and (char_length(v_desc) < 3 or char_length(v_desc) > v_desc_max) then
    raise exception 'description must be 3–% characters', v_desc_max;
  end if;

  if p_price_cents is null or p_price_cents < 1 or p_price_cents > 1000000 then
    raise exception 'price must be between $0.01 and $10,000';
  end if;

  -- category + location: required for shop, optional for thrift. The null checks
  -- are explicit because `not (null = any(...))` is null, which an IF skips.
  if p_type = 'shop' and (v_category is null or not (v_category = any(shop_categories))) then
    raise exception 'pick a valid category';
  end if;
  if p_type = 'thrift' and v_category is not null
     and not (v_category = any(thrift_categories)) then
    raise exception 'pick a valid category';
  end if;

  if p_type = 'shop' and v_location is null then
    raise exception 'location must be 2–60 characters';
  end if;
  if v_location is not null
     and (char_length(v_location) < 2 or char_length(v_location) > 60) then
    raise exception 'location must be 2–60 characters';
  end if;

  if p_banner_color not in ('gold', 'live-green', 'link-blue', 'tomato', 'grape') then
    raise exception 'pick a valid color';
  end if;

  -- images: up to 3 shop / 1 thrift; each must be one of our listing-images
  -- public URLs (defends against arbitrary/off-site URLs slipping in).
  v_max_images := case when p_type = 'shop' then 3 else 1 end;
  if array_length(v_images, 1) > v_max_images then
    raise exception 'too many images: max % for %', v_max_images, p_type;
  end if;
  foreach v_img in array v_images loop
    if v_img is null or v_img !~ '/storage/v1/object/public/listing-images/' then
      raise exception 'invalid image url';
    end if;
  end loop;

  -- condition: thrift-only and optional. Rejected outright on shop.
  if p_type = 'shop' and v_condition is not null then
    raise exception 'condition is thrift-only';
  end if;
  if v_condition is not null
     and v_condition not in ('New','Like new','Good','Used','Well-loved') then
    raise exception 'pick a valid condition';
  end if;

  -- rate limit: max 5 new posts per author per rolling 24h
  select count(*) into v_recent
    from posts
   where author = v_author
     and created_at > now() - interval '24 hours';
  if v_recent >= 5 then
    raise exception 'posting limit reached: max 5 new listings per 24 hours';
  end if;

  if p_type = 'shop' then
    v_status := 'in_stock';
    v_status_label := 'In stock';
  else
    v_status := 'available';
    v_status_label := 'Available';
  end if;

  insert into posts (
    type, author, title, description, price_cents, tags,
    location_label, banner_color, status, status_label,
    image_urls, condition
  )
  values (
    p_type::post_type, v_author, v_title, v_desc, p_price_cents,
    case when v_category is null then array[]::text[] else array[v_category] end,
    v_location, p_banner_color, v_status, v_status_label,
    nullif(v_images, array[]::text[]), v_condition
  )
  returning id into v_id;

  return v_id;
end;
$$;
