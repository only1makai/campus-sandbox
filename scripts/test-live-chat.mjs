import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createClient } from "@supabase/supabase-js";
import pg from "pg";

/**
 * Chat rules, tested against a real local Supabase, Realtime included: live
 * messages, unread counts and alerts reach the right person and nobody else, a
 * chat can pass 20 messages, and the speed limit holds.
 *
 * Start one with `supabase start` in an empty folder, apply schema.sql and every
 * migration to it, then set TEST_SUPABASE_URL, TEST_SUPABASE_ANON_KEY and
 * TEST_DATABASE_URL from what it prints. Run with:
 *   node --test scripts/test-live-chat.mjs
 * It leaves test rows behind, never reads .env.local, and refuses any host that
 * isn't local, so it can't reach the live project.
 */
const { TEST_SUPABASE_URL: url, TEST_SUPABASE_ANON_KEY: anonKey, TEST_DATABASE_URL: dbUrl } =
  process.env;
if (!url || !anonKey || !dbUrl) {
  console.error("Set TEST_SUPABASE_URL, TEST_SUPABASE_ANON_KEY and TEST_DATABASE_URL.");
  process.exit(1);
}
for (const value of [url, dbUrl]) {
  if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(value).hostname)) {
    console.error("The test URLs must point at localhost.");
    process.exit(1);
  }
}

const db = new pg.Client({ connectionString: dbUrl });
const clients = [];
before(() => db.connect());
after(async () => {
  await Promise.all(clients.map((client) => client.realtime.disconnect()));
  await db.end();
});

function connect() {
  const client = createClient(url, anonKey, { auth: { persistSession: false } });
  clients.push(client);
  return client;
}

async function signUp() {
  const client = connect();
  const { data, error } = await client.auth.signUp({
    email: `t${randomUUID().slice(0, 8)}@ucsc.edu`,
    password: randomUUID(),
  });
  assert.ifError(error);
  assert.ok(data.session, "local Supabase must not require email confirmation");
  return { client, id: data.user.id };
}

async function rpc(user, name, args) {
  const { data, error } = await user.client.rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}

const send = (user, requestId, body) =>
  rpc(user, "send_request_message", { p_request_id: requestId, p_body: body });

async function createChat(seller, buyer) {
  const { rows } = await db.query(
    `insert into posts (type, author, title, description)
     values ('shop', $1, 'Test listing', 'Test listing') returning id`,
    [seller.id],
  );
  return rpc(buyer, "create_request", { p_post_id: rows[0].id });
}

/** Joins a channel and collects every event it's given. */
async function listen(client, options) {
  const events = [];
  await client.realtime.setAuth();
  let ready;
  const listening = new Promise((resolve) => (ready = resolve));
  const channel = client
    .channel(`test:${randomUUID()}`)
    .on("postgres_changes", { schema: "public", table: "request_messages", ...options }, (e) =>
      events.push(e),
    )
    // "SUBSCRIBED" only means joined. This says the database listener is up.
    .on("system", {}, (message) => {
      if (message.extension === "postgres_changes") ready(message.status);
    });
  channel.subscribe();
  assert.equal(await Promise.race([listening, sleep(15000, "timed out")]), "ok");
  return events;
}

async function waitFor(condition, label) {
  for (let i = 0; i < 100; i++) {
    if (condition()) return;
    await sleep(100);
  }
  assert.fail(`timed out waiting for ${label}`);
}

const bodies = (events) => events.map((e) => e.new?.body);

test("live messages reach the buyer and the seller, and nobody else", async () => {
  const [seller, buyer, stranger] = await Promise.all([signUp(), signUp(), signUp()]);
  const chat = await createChat(seller, buyer);
  const filter = `request_id=eq.${chat}`;
  const ownChat = await createChat(seller, stranger);

  const [buyerSees, sellerSees, strangerSees, strangerAll, signedOut] = await Promise.all([
    listen(buyer.client, { event: "INSERT", filter }),
    listen(seller.client, { event: "INSERT", filter }),
    listen(stranger.client, { event: "INSERT", filter }),
    listen(stranger.client, { event: "*" }),
    listen(connect(), { event: "*" }),
  ]);

  await send(buyer, chat, "is this still available?");
  await send(seller, chat, "yes, it is");
  // Sent last, so once it arrives the stranger's connection is proven to work
  // and the two private messages have had their chance to leak.
  await send(stranger, ownChat, "hello from my own chat");

  await waitFor(() => buyerSees.length === 2 && sellerSees.length === 2, "both messages");
  await waitFor(() => strangerAll.length > 0, "the stranger's own message");
  await sleep(1000);

  const expected = ["is this still available?", "yes, it is"];
  assert.deepEqual(bodies(buyerSees), expected);
  assert.deepEqual(bodies(sellerSees), expected);
  assert.deepEqual(bodies(strangerSees), []);
  assert.deepEqual(bodies(strangerAll), ["hello from my own chat"]);
  assert.deepEqual(signedOut, []);
});

test("a sale reaches the buyer live, as unread and as an alert", async () => {
  const [seller, buyer] = await Promise.all([signUp(), signUp()]);
  const chat = await createChat(seller, buyer);
  const phone = newEndpoint();
  await saveDevice(buyer, phone);
  const buyerSees = await listen(buyer.client, {
    event: "INSERT",
    filter: `request_id=eq.${chat}`,
  });

  const note = await rpc(seller, "mark_sold", { p_request_id: chat });
  await waitFor(() => buyerSees.length === 1, "the sold note");
  assert.equal(buyerSees[0].new.kind, "sold");
  assert.deepEqual(await unread(buyer), { [chat]: 1 });
  assert.deepEqual(await alertedDevices(note), [phone]);
  await rpc(buyer, "rate_seller", { p_request_id: chat, p_stars: 5 });
});

test("a stranger can't read the chat or write to it", async () => {
  const [seller, buyer, stranger] = await Promise.all([signUp(), signUp(), signUp()]);
  const chat = await createChat(seller, buyer);
  await send(buyer, chat, "hi");
  const { data } = await stranger.client
    .from("request_messages")
    .select("*")
    .eq("request_id", chat);
  assert.deepEqual(data, []);
  await assert.rejects(send(stranger, chat, "hi"), /not a participant/);
});

test("a cleared chat reveals message ids only", async () => {
  const [seller, buyer, stranger] = await Promise.all([signUp(), signUp(), signUp()]);
  const chat = await createChat(seller, buyer);
  const messageId = await send(buyer, chat, "private");
  const events = await listen(stranger.client, { event: "*" });
  await db.query("delete from requests where id = $1", [chat]);
  await waitFor(() => events.length > 0, "the delete event");
  assert.deepEqual(events.map((e) => e.old), [{ id: messageId }]);
  assert.deepEqual(events.map((e) => e.new), [{}]);
});

test("a chat can go past 20 messages, up to 20 a minute per sender", async () => {
  const [seller, buyer] = await Promise.all([signUp(), signUp()]);
  const chat = await createChat(seller, buyer);
  const results = await Promise.allSettled(
    Array.from({ length: 25 }, (_, i) => send(buyer, chat, `message ${i}`)),
  );
  const rejected = results.filter((r) => r.status === "rejected");
  assert.equal(rejected.length, 5);
  for (const r of rejected) assert.match(r.reason.message, /message speed limit reached/);

  await send(seller, chat, "the other person isn't limited");
  await db.query(
    "update request_messages set created_at = created_at - interval '1 minute' where request_id = $1",
    [chat],
  );
  await send(buyer, chat, "a minute later");
});

test("still 10 new requests a day", async () => {
  const [seller, buyer] = await Promise.all([signUp(), signUp()]);
  for (let i = 0; i < 10; i++) await createChat(seller, buyer);
  await assert.rejects(createChat(seller, buyer), /request limit reached/);
});

const unread = async (user) =>
  Object.fromEntries((await rpc(user, "unread_counts")).map((r) => [r.request_id, r.unread]));

const markRead = (user, requestId, messageId) =>
  rpc(user, "mark_request_read", { p_request_id: requestId, p_message_id: messageId });

const saveDevice = (user, endpoint) =>
  rpc(user, "save_push_subscription", { p_endpoint: endpoint, p_p256dh: "key", p_auth: "auth" });

const newEndpoint = () => `https://fcm.googleapis.com/fcm/send/${randomUUID()}`;

/** Run as the database owner: signed-in users can't call push_targets(). */
async function alertedDevices(messageId) {
  const { rows } = await db.query("select endpoint from push_targets($1)", [messageId]);
  return rows.map((r) => r.endpoint).sort();
}

test("unread counts cover the other person's messages, up to the last one seen", async () => {
  const [seller, buyer, stranger] = await Promise.all([signUp(), signUp(), signUp()]);
  const chat = await createChat(seller, buyer);
  const first = await send(buyer, chat, "one");
  await send(buyer, chat, "two");

  assert.deepEqual(await unread(seller), { [chat]: 2 });
  assert.deepEqual(await unread(buyer), {});
  assert.deepEqual(await unread(stranger), {});

  await markRead(seller, chat, first);
  assert.deepEqual(await unread(seller), { [chat]: 1 });
  await assert.rejects(markRead(stranger, chat, first), /not a participant/);
});

test("an alert goes to the other person's devices, unless they've read the message", async () => {
  const [seller, buyer, stranger] = await Promise.all([signUp(), signUp(), signUp()]);
  const chat = await createChat(seller, buyer);
  const phones = { seller: newEndpoint(), laptop: newEndpoint(), buyer: newEndpoint() };
  await saveDevice(seller, phones.seller);
  await saveDevice(seller, phones.laptop);
  await saveDevice(buyer, phones.buyer);
  await saveDevice(stranger, newEndpoint());

  const message = await send(buyer, chat, "hi");
  assert.deepEqual(await alertedDevices(message), [phones.seller, phones.laptop].sort());
  await markRead(seller, chat, message);
  assert.deepEqual(await alertedDevices(message), []);

  const reply = await send(seller, chat, "hello");
  assert.deepEqual(await alertedDevices(reply), [phones.buyer]);
});

test("a shared browser alerts only the student signed in last", async () => {
  const [seller, buyer, roommate] = await Promise.all([signUp(), signUp(), signUp()]);
  const chat = await createChat(seller, buyer);
  const browser = newEndpoint();
  await saveDevice(seller, browser);
  await saveDevice(roommate, browser);
  assert.deepEqual(await alertedDevices(await send(buyer, chat, "hi")), []);

  // Someone else's device can't be removed.
  await rpc(seller, "delete_push_subscription", { p_endpoint: browser });
  const { rowCount } = await db.query("select 1 from push_subscriptions where endpoint = $1", [
    browser,
  ]);
  assert.equal(rowCount, 1);
});

test("each student keeps their 10 newest devices", async () => {
  const user = await signUp();
  const endpoints = Array.from({ length: 12 }, newEndpoint);
  for (const endpoint of endpoints) await saveDevice(user, endpoint);
  const { rows } = await db.query("select endpoint from push_subscriptions where user_id = $1", [
    user.id,
  ]);
  assert.deepEqual(rows.map((r) => r.endpoint).sort(), endpoints.slice(2).sort());
});

test("signed-in and signed-out visitors can't reach read marks or push addresses", async () => {
  const [seller, buyer] = await Promise.all([signUp(), signUp()]);
  const chat = await createChat(seller, buyer);
  const message = await send(buyer, chat, "hi");
  await saveDevice(seller, newEndpoint());
  await markRead(seller, chat, message);
  for (const client of [buyer.client, seller.client, connect()]) {
    for (const table of ["request_reads", "push_subscriptions"]) {
      assert.match((await client.from(table).select("*")).error?.message ?? "", /permission denied/);
    }
    const { error } = await client.rpc("push_targets", { p_message_id: message });
    assert.match(error?.message ?? "", /permission denied/);
  }
  assert.match((await connect().rpc("unread_counts")).error?.message ?? "", /permission denied/);
});
