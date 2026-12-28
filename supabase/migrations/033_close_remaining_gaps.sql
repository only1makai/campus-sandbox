-- More rules the database enforces itself, continuing migration 032.
--
-- 1. A buyer the seller declined can't start another request on that listing.
-- 2. Profile pictures and shop banners must be files their owner uploaded here.
-- 3. An account's email can only change to another address the sign-up gate
--    would accept.
-- 4. Photo uploads have a limit, and people can only list their own files.
-- 5. A link click counts once per person per listing, and never your own.
-- 6. The public roles lose write rights they never use.
--
-- Shared with CAL-Links: 2, 3 and the profiles part of 6. It keeps every read
-- and update_profile_identity(). A picture it saves has to be in the person's
-- own folder of the `avatars` bucket.
--
-- auth.uid() is null only for the service role, cron and the SQL editor. Those
-- skip 1 and 2. No row changes and no function signature changes. Needs only
-- migrations up to 021, so it can go in before or after 024 to 032. Safe to run
-- twice.

-- ---------------------------------------------------------------------------
-- 1. A decline holds
--
-- Records who closed the request, because a buyer may also withdraw their own
-- and ask again. A seller who changes their mind can reopen the chat. Declined
-- requests are cleaned up after 48 quiet hours, so the block lasts that long.
-- ---------------------------------------------------------------------------
alter table requests add column if not exists declined_by uuid;

create or replace function record_who_declined()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status <> 'declined' then
    new.declined_by := null;
  elsif old.status <> 'declined' then
    new.declined_by := auth.uid();
  end if;
  return new;
end;
$$;

drop trigger if exists request_records_decline on requests;
create trigger request_records_decline
  before update of status on requests
  for each row execute function record_who_declined();

create or replace function enforce_decline()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and exists (
    select 1 from requests r
     where r.post_id = new.post_id
       and r.buyer_id = new.buyer_id
       and r.status = 'declined'
       and r.declined_by = r.seller_id
  ) then
    raise exception 'The seller passed on your last request for this listing.';
  end if;
  return new;
end;
$$;

drop trigger if exists request_respects_decline on requests;
create trigger request_respects_decline
  before insert on requests
  for each row execute function enforce_decline();

-- ---------------------------------------------------------------------------
-- 2. Profile pictures and shop banners
--
-- As in 032, the signed-in user's token names the project that issued it. Only
-- a changed address is checked, so saving a profile never fails over an old one.
-- ---------------------------------------------------------------------------
create or replace function enforce_profile_pictures()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_base text;
begin
  if auth.uid() is null then
    return new;
  end if;
  v_base := regexp_replace(
    nullif(current_setting('request.jwt.claims', true), '')::json ->> 'iss', '/auth/v1/?$', ''
  ) || '/storage/v1/object/public/';

  -- coalesce: a missing issuer makes the comparison null, which an IF skips
  if new.avatar_image_url is not null
     and new.avatar_image_url is distinct from old.avatar_image_url
     and not coalesce(
       starts_with(new.avatar_image_url, v_base || 'avatars/' || new.id || '/')
       and substr(new.avatar_image_url, char_length(v_base || 'avatars/' || new.id || '/') + 1)
           ~ '^[A-Za-z0-9_-]+(\.[A-Za-z]+)?(\?v=[0-9]+)?$', false) then
    raise exception 'Upload a picture instead of linking to one.';
  end if;

  if new.shop_hero_url is not null
     and new.shop_hero_url is distinct from old.shop_hero_url
     and not coalesce(
       starts_with(new.shop_hero_url, v_base || 'listing-images/' || new.id || '/')
       and substr(new.shop_hero_url, char_length(v_base || 'listing-images/' || new.id || '/') + 1)
           ~ '^[A-Za-z0-9_-]+/[A-Za-z0-9_-]+\.[A-Za-z]+$', false) then
    raise exception 'Upload a banner instead of linking to one.';
  end if;
  return new;
end;
$$;

drop trigger if exists profile_pictures_are_ours on profiles;
create trigger profile_pictures_are_ours
  before update of avatar_image_url, shop_hero_url on profiles
  for each row execute function enforce_profile_pictures();

-- ---------------------------------------------------------------------------
-- 3. Email changes
--
-- The sign-up gate (002) only runs when an account is created. Deleting an
-- account scrambles its email, which has to stay possible.
-- ---------------------------------------------------------------------------
create or replace function public.auth_gate_email_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if to_jsonb(new) ->> 'deleted_at' is null
     and (new.email is null or new.email !~* '@ucsc\.edu$') then
    raise exception 'Campus Sandbox is UCSC-only: keep an @ucsc.edu email';
  end if;
  return new;
end;
$$;

drop trigger if exists gate_ucsc_email_change on auth.users;
create trigger gate_ucsc_email_change
  before update of email on auth.users
  for each row when (new.email is distinct from old.email)
  execute function public.auth_gate_email_change();

-- ---------------------------------------------------------------------------
-- 4. Uploads
--
-- 30 listing photos a day covers the 5-listings-a-day limit twice over. Avatars
-- are one file per person, replaced in place. Pictures still open from their
-- public address; only listing a folder's contents is narrowed.
-- ---------------------------------------------------------------------------
drop policy if exists "users upload their own listing images" on storage.objects;
create policy "users upload their own listing images"
  on storage.objects for insert
  with check (
    bucket_id = 'listing-images'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (
      select count(*) from storage.objects o
       where o.bucket_id = 'listing-images'
         and (storage.foldername(o.name))[1] = auth.uid()::text
         and o.created_at > now() - interval '24 hours'
    ) < 30
  );

drop policy if exists "users can upload their own avatar" on storage.objects;
create policy "users can upload their own avatar"
  on storage.objects for insert
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (
      select count(*) from storage.objects o
       where o.bucket_id = 'avatars'
         and (storage.foldername(o.name))[1] = auth.uid()::text
    ) < 10
  );

drop policy if exists "listing images are publicly readable" on storage.objects;
drop policy if exists "people can list their own listing images" on storage.objects;
create policy "people can list their own listing images"
  on storage.objects for select
  using (bucket_id = 'listing-images' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "avatar images are publicly readable" on storage.objects;
drop policy if exists "people can list their own avatar" on storage.objects;
create policy "people can list their own avatar"
  on storage.objects for select
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------------------------------------------------------------------------
-- 5. Link clicks
--
-- Skips the extra row instead of failing, so the link still opens. This karma
-- is cosmetic (verified = false) and has never affected ranking.
-- ---------------------------------------------------------------------------
create or replace function count_click_once()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.actor_id = new.user_id or exists (
    select 1 from karma_ledger k
     where k.source_post_id = new.source_post_id
       and k.actor_id = new.actor_id
       and k.action = 'cta_click'
  ) then
    return null;
  end if;
  return new;
end;
$$;

drop trigger if exists click_counts_once on karma_ledger;
create trigger click_counts_once
  before insert on karma_ledger
  for each row when (new.action = 'cta_click')
  execute function count_click_once();

-- ---------------------------------------------------------------------------
-- 6. Unused write rights
--
-- Every write already goes through a function, and no table has a policy that
-- allows a direct one. This is a second lock in case a policy is ever added by
-- mistake.
-- ---------------------------------------------------------------------------
revoke insert, update, delete, truncate on
  profiles, posts, karma_ledger, reviews, requests, request_messages, seller_ratings, testers
  from anon, authenticated;

-- A function without a fixed search_path can be pointed at look-alike tables.
alter function stamp_thrift_expiry() set search_path = public;
do $$
begin
  -- migration 026 removes this one
  if to_regprocedure('enforce_request_message_cap()') is not null then
    alter function enforce_request_message_cap() set search_path = public;
  end if;
end;
$$;
