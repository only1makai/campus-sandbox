-- Saved searches: a student saves "PS5 under $300" and gets an alert when a
-- matching listing goes up.
--
-- One new internal table, on the same rule as 027: RLS on with zero policies, no
-- direct access for signed-in users, and every read or write goes through a
-- function below. No existing table, policy or row changes.
--
-- GUARDRAIL: a match depends on words, category and price only. Nothing here
-- reads votes, karma, boosts or ratings, and a match never changes the order of
-- any feed.
--
-- Apply after 027, which adds push_subscriptions.

create table if not exists saved_searches (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references profiles (id) on delete cascade,
  words      text[] not null default '{}',
  category   text,
  min_cents  integer,
  max_cents  integer,
  created_at timestamptz not null default now()
);

create index if not exists saved_searches_user_idx on saved_searches (user_id, created_at desc);

alter table saved_searches enable row level security;
revoke all on saved_searches from public, anon, authenticated;
-- no policies: what someone is looking for is private to them.

-- Saving the same search twice returns the first one. The lock makes two saves
-- by one student take turns, so neither the check nor the limit can be raced.
create or replace function save_search(
  p_words     text[],
  p_category  text    default null,
  p_min_cents integer default null,
  p_max_cents integer default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user     uuid := auth.uid();
  v_words    text[] := coalesce(p_words, '{}');
  v_category text := nullif(lower(trim(coalesce(p_category, ''))), '');
  v_id       uuid;
begin
  if v_user is null then
    raise exception 'auth required';
  end if;
  if cardinality(v_words) = 0 and v_category is null
     and p_min_cents is null and p_max_cents is null then
    raise exception 'search for something first';
  end if;
  if cardinality(v_words) > 10
     or exists (select 1 from unnest(v_words) w where w is null or char_length(w) not between 1 and 40)
     or char_length(v_category) > 40 then
    raise exception 'search is too long';
  end if;
  if p_min_cents < 0 or p_max_cents < 0 or p_min_cents > p_max_cents then
    raise exception 'pick a valid price range';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('save_search:' || v_user, 0));

  select id into v_id
    from saved_searches
   where user_id = v_user
     and words = v_words
     and category is not distinct from v_category
     and min_cents is not distinct from p_min_cents
     and max_cents is not distinct from p_max_cents;
  if v_id is not null then
    return v_id;
  end if;

  if (select count(*) from saved_searches where user_id = v_user) >= 20 then
    raise exception 'saved search limit reached';
  end if;

  insert into saved_searches (user_id, words, category, min_cents, max_cents)
  values (v_user, v_words, v_category, p_min_cents, p_max_cents)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function my_saved_searches()
returns table (id uuid, words text[], category text, min_cents integer, max_cents integer)
language sql
stable
security definer
set search_path = public
as $$
  select s.id, s.words, s.category, s.min_cents, s.max_cents
    from saved_searches s
   where s.user_id = auth.uid()
   order by s.created_at desc;
$$;

create or replace function delete_saved_search(p_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  delete from saved_searches where id = p_id and user_id = auth.uid();
$$;

-- Who might want an alert about one listing: every device of every student whose
-- category and price fit, except the seller. Server only, because it returns
-- push addresses. The caller still has to match the words, which lib/search.ts
-- does for the feed too ("ps5" finds "PlayStation 5"), so that rule has one copy.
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
       or (p.type = 'thrift' and p.status = 'available'));
$$;

revoke execute on function save_search(text[], text, integer, integer) from public, anon;
revoke execute on function my_saved_searches() from public, anon;
revoke execute on function delete_saved_search(uuid) from public, anon;
revoke execute on function saved_search_targets(uuid) from public, anon, authenticated;
grant execute on function save_search(text[], text, integer, integer) to authenticated;
grant execute on function my_saved_searches() to authenticated;
grant execute on function delete_saved_search(uuid) to authenticated;
grant execute on function saved_search_targets(uuid) to service_role;
