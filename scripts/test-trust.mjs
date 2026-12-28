import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import pg from "pg";

/**
 * Trust rules, tested against real Postgres: only the seller completes a
 * request, one sale gets one rating, and one person's upvote counts once per post.
 *
 * Builds a throwaway database from schema.sql plus every migration, then drops
 * it. Needs a local Postgres superuser in TEST_DATABASE_URL, for example
 * postgres://postgres:postgres@localhost:5432/postgres. It never reads
 * .env.local and refuses any host that isn't local, so it can't reach the live
 * project.
 */
const adminUrl = process.env.TEST_DATABASE_URL;
if (!adminUrl) {
  console.error("Set TEST_DATABASE_URL to a local Postgres superuser URL.");
  process.exit(1);
}
if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(adminUrl).hostname)) {
  console.error("TEST_DATABASE_URL must point at localhost.");
  process.exit(1);
}

const supabaseDir = join(dirname(fileURLToPath(import.meta.url)), "..", "supabase");
const dbName = `campus_sandbox_test_${randomBytes(4).toString("hex")}`;
const testUrl = new URL(adminUrl);
testUrl.pathname = `/${dbName}`;

/** The parts of a Supabase project that the migrations expect to find. */
const SUPABASE_STUBS = `
  do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
    if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role bypassrls; end if;
  end $$;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;

  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role;
  create table auth.users (
    id uuid primary key,
    email text,
    raw_user_meta_data jsonb not null default '{}',
    email_confirmed_at timestamptz
  );
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

  create schema storage;
  create table storage.buckets (
    id text primary key, name text, public boolean,
    file_size_limit bigint, allowed_mime_types text[]
  );
  create table storage.objects (id uuid primary key, bucket_id text, name text);
  create function storage.foldername(name text) returns text[] language sql immutable
    as $$ select string_to_array(name, '/') $$;

  create schema cron;
  create function cron.schedule(text, text, text) returns bigint language sql
    as $$ select 1::bigint $$;
`;

const admin = new pg.Client({ connectionString: adminUrl });
const db = new pg.Client({ connectionString: testUrl.href });
let created = false;

before(async () => {
  await admin.connect();
  await admin.query(`create database ${dbName}`);
  created = true;
  await db.connect();
  await db.query(SUPABASE_STUBS);

  const migrations = readdirSync(join(supabaseDir, "migrations")).sort();
  for (const file of ["schema.sql", ...migrations.map((name) => join("migrations", name))]) {
    // pg_cron isn't in a stock Postgres; the stub above stands in for it.
    const sql = readFileSync(join(supabaseDir, file), "utf8").replace(
      /create extension if not exists pg_cron;/,
      "",
    );
    await db.query(sql).catch((err) => {
      throw new Error(`${file}: ${err.message}`);
    });
  }
});

after(async () => {
  await db.end();
  if (created) await admin.query(`drop database ${dbName}`);
  await admin.end();
});

/** Runs one query the way the API does: as `authenticated`, with a user id. */
async function as(userId, sql, params, client = db) {
  await client.query("begin");
  try {
    await client.query("set local role authenticated");
    await client.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
    const result = await client.query(sql, params);
    await client.query("commit");
    return result.rows;
  } catch (err) {
    await client.query("rollback");
    throw err;
  }
}

async function createUser() {
  const id = randomUUID();
  await db.query(
    "insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())",
    [id, `t${id.slice(0, 8)}@ucsc.edu`],
  );
  return id;
}

async function createPost(author, type = "shop") {
  const { rows } = await db.query(
    `insert into posts (type, author, title, description)
     values ($2, $1, 'Test listing', 'Test listing') returning id`,
    [author, type],
  );
  return rows[0].id;
}

async function createRequest() {
  const seller = await createUser();
  const buyer = await createUser();
  const postId = await createPost(seller);
  const [{ id }] = await as(buyer, "select create_request($1) as id", [postId]);
  return { seller, buyer, id };
}

const setStatus = (userId, requestId, status) =>
  as(userId, "select update_request_status($1, $2)", [requestId, status]);

const rate = (userId, requestId) => as(userId, "select rate_seller($1, 5)", [requestId]);

async function requestStatus(id) {
  const { rows } = await db.query("select status from requests where id = $1", [id]);
  return rows[0].status;
}

async function ratingCount(requestId) {
  const { rows } = await db.query(
    "select count(*)::int as n from seller_ratings where request_id = $1",
    [requestId],
  );
  return rows[0].n;
}

const upvote = async (userId, postId, client) =>
  (await as(userId, "select record_upvote($1) as upvotes", [postId], client))[0].upvotes;

async function upvoteState(postId) {
  const { rows } = await db.query(
    `select p.upvotes,
            (select count(*)::int from karma_ledger k
              where k.source_post_id = p.id and k.action = 'upvote_received') as ledger
       from posts p where p.id = $1`,
    [postId],
  );
  return rows[0];
}

test("a buyer can't complete their own request, so they can't rate from it", async () => {
  const request = await createRequest();
  await assert.rejects(setStatus(request.buyer, request.id, "fulfilled"), /only the seller/);
  assert.equal(await requestStatus(request.id), "open");
  await assert.rejects(rate(request.buyer, request.id), /after the request is fulfilled/);
  assert.equal(await ratingCount(request.id), 0);
});

test("the seller completes the request, then the buyer rates once", async () => {
  const request = await createRequest();
  await setStatus(request.seller, request.id, "fulfilled");
  assert.equal(await requestStatus(request.id), "fulfilled");
  await rate(request.buyer, request.id);
  await assert.rejects(rate(request.buyer, request.id), /duplicate key/);
  assert.equal(await ratingCount(request.id), 1);
});

test("a buyer can still withdraw a request", async () => {
  const request = await createRequest();
  await setStatus(request.buyer, request.id, "declined");
  assert.equal(await requestStatus(request.id), "declined");
});

const markSold = async (userId, requestId, client) =>
  (await as(userId, "select mark_sold($1) as note", [requestId], client))[0].note;

/** One listing and a request on it from each of `buyerCount` buyers. */
async function createSale(type, buyerCount) {
  const seller = await createUser();
  const postId = await createPost(seller, type);
  const requests = [];
  for (let i = 0; i < buyerCount; i++) {
    const buyer = await createUser();
    const [{ id }] = await as(buyer, "select create_request($1) as id", [postId]);
    requests.push({ buyer, id });
  }
  return { seller, postId, requests };
}

async function post(id) {
  const { rows } = await db.query("select * from posts where id = $1", [id]);
  return rows[0];
}

test("Sold completes the request, marks the item sold and leaves one note", async () => {
  const { seller, postId, requests } = await createSale("thrift", 1);
  const [{ buyer, id }] = requests;
  await as(buyer, "select send_request_message($1, 'hi')", [id]);

  const note = await markSold(seller, id);
  assert.equal(await markSold(seller, id), null, "a double tap changes nothing");

  assert.equal(await requestStatus(id), "fulfilled");
  assert.equal((await post(postId)).status, "sold");
  const messages = await as(
    buyer,
    "select id, kind, sender_id from request_messages where request_id = $1 order by created_at",
    [id],
  );
  assert.deepEqual(messages.map((m) => m.kind), ["text", "sold"]);
  assert.deepEqual([messages[1].id, messages[1].sender_id], [note, seller]);
  await rate(buyer, id);
  assert.equal(await ratingCount(id), 1);
});

test("only the seller can mark it sold", async () => {
  const { postId, requests } = await createSale("thrift", 1);
  const [{ buyer, id }] = requests;
  await assert.rejects(markSold(buyer, id), /only the seller/);
  await assert.rejects(markSold(await createUser(), id), /not a participant/);
  assert.equal(await requestStatus(id), "open");
  assert.notEqual((await post(postId)).status, "sold");
});

test("a secondhand item has one buyer, even after the chat clears", async () => {
  const { seller, postId, requests } = await createSale("thrift", 2);
  const [maya, theo] = requests;
  await markSold(seller, maya.id);
  await assert.rejects(markSold(seller, theo.id), /already sold/);
  await assert.rejects(setStatus(seller, theo.id, "fulfilled"), /already sold/);

  await rate(maya.buyer, maya.id);
  await db.query("update requests set last_activity_at = now() - interval '3 days' where id = $1", [
    maya.id,
  ]);
  await db.query("select cleanup_expired_requests()");
  assert.equal((await db.query("select 1 from requests where id = $1", [maya.id])).rowCount, 0);

  await assert.rejects(markSold(seller, theo.id), /already sold/);
  await assert.rejects(rate(theo.buyer, theo.id), /after the request is fulfilled/);
  assert.equal(await ratingCount(maya.id), 1, "the rating outlives the chat");
  assert.equal((await post(postId)).status, "sold", "the listing is kept");
});

test("simultaneous sales of one item go to one buyer", async () => {
  const { seller, requests } = await createSale("thrift", 6);
  const clients = requests.map(() => new pg.Client({ connectionString: testUrl.href }));
  try {
    await Promise.all(clients.map((client) => client.connect()));
    const results = await Promise.allSettled(
      requests.map(({ id }, i) => markSold(seller, id, clients[i])),
    );
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    for (const r of results.filter((r) => r.status === "rejected")) {
      assert.match(r.reason.message, /already sold/);
    }
  } finally {
    await Promise.all(clients.map((client) => client.end()));
  }
});

test("a seller who already marked it sold can still name the buyer", async () => {
  const { seller, postId, requests } = await createSale("thrift", 1);
  await as(seller, "select update_thrift_status($1, 'sold')", [postId]);
  const { sold_at: soldAt } = await post(postId);
  await markSold(seller, requests[0].id);
  assert.deepEqual((await post(postId)).sold_at, soldAt);
  await rate(requests[0].buyer, requests[0].id);
});

test("a storefront listing can sell to many buyers and stays up", async () => {
  const { seller, postId, requests } = await createSale("shop", 2);
  const { status } = await post(postId);
  for (const { buyer, id } of requests) {
    await markSold(seller, id);
    await rate(buyer, id);
  }
  assert.equal((await post(postId)).status, status);
});

test("a declined request can't be marked sold", async () => {
  const { seller, requests } = await createSale("thrift", 1);
  await setStatus(seller, requests[0].id, "declined");
  await assert.rejects(markSold(seller, requests[0].id), /closed/);
});

test("a second upvote from the same person doesn't count", async () => {
  const postId = await createPost(await createUser());
  const [first, second] = [await createUser(), await createUser()];
  assert.equal(await upvote(first, postId), 1);
  assert.equal(await upvote(first, postId), 1);
  assert.deepEqual(await upvoteState(postId), { upvotes: 1, ledger: 1 });
  assert.equal(await upvote(second, postId), 2);
  assert.deepEqual(await upvoteState(postId), { upvotes: 2, ledger: 2 });
});

test("simultaneous upvotes from the same person count once", async () => {
  const postId = await createPost(await createUser());
  const voter = await createUser();
  const clients = Array.from({ length: 8 }, () => new pg.Client({ connectionString: testUrl.href }));
  try {
    await Promise.all(clients.map((client) => client.connect()));
    await Promise.all(clients.map((client) => upvote(voter, postId, client)));
  } finally {
    await Promise.all(clients.map((client) => client.end()));
  }
  assert.deepEqual(await upvoteState(postId), { upvotes: 1, ledger: 1 });
});
