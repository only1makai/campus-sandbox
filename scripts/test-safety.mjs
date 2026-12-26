import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { as, createUser, db } from "./test-db.mjs";

/**
 * Block and report rules, tested against real Postgres: a blocked person can't
 * message, a report reaches moderators only, and a reported chat is kept until
 * it's reviewed. Needs a local Postgres: see test-db.mjs.
 */

async function createChat() {
  const [seller, buyer] = [await createUser(), await createUser()];
  const { rows } = await db.query(
    `insert into posts (type, author, title, description, status, price_cents)
     values ('thrift', $1, 'Test listing', 'Test listing', 'available', 1000) returning id`,
    [seller],
  );
  const postId = rows[0].id;
  return { seller, buyer, postId, id: await request(buyer, postId) };
}

const request = async (buyer, postId) =>
  (await as(buyer, "select create_request($1) as id", [postId]))[0].id;
const send = async (user, chat, body = "hi") =>
  (await as(user, "select send_request_message($1, $2) as id", [chat, body]))[0].id;
const block = (user, other) => as(user, "select block_user($1)", [other]);
const unblock = (user, other) => as(user, "select unblock_user($1)", [other]);
const reportChat = async (user, chat, reason = "scam", details = null) =>
  (await as(user, "select create_report($1, $2, p_request_id => $3) as id", [reason, details, chat]))[0].id;
const openReports = (user) => as(user, "select * from open_reports()");
const resolve = (user, id) => as(user, "select resolve_report($1)", [id]);

async function createModerator() {
  const id = await createUser();
  await db.query("insert into moderators (user_id) values ($1)", [id]);
  return id;
}

async function addPhone(user) {
  const endpoint = `https://fcm.googleapis.com/fcm/send/${randomUUID()}`;
  await as(user, "select save_push_subscription($1, 'key', 'auth')", [endpoint]);
  return endpoint;
}

const age = (chat, interval) =>
  db.query("update requests set last_activity_at = now() - $2::interval where id = $1", [chat, interval]);
const cleanUp = () => db.query("select cleanup_expired_requests()");
const exists = async (chat) =>
  (await db.query("select 1 from requests where id = $1", [chat])).rowCount === 1;

test("a blocked person can't message or start a new chat, and neither can the blocker", async () => {
  const chat = await createChat();
  await send(chat.buyer, chat.id);
  await block(chat.seller, chat.buyer);

  await assert.rejects(send(chat.buyer, chat.id), /messaging is off/);
  await assert.rejects(send(chat.seller, chat.id), /messaging is off/);
  await assert.rejects(request(chat.buyer, chat.postId), /messaging is off/);

  // Only the person who blocked can undo it.
  await unblock(chat.buyer, chat.seller);
  await assert.rejects(send(chat.buyer, chat.id), /messaging is off/);
  await unblock(chat.seller, chat.buyer);
  await send(chat.buyer, chat.id);
});

test("a block doesn't touch anyone else's chats", async () => {
  const [chat, other] = [await createChat(), await createChat()];
  await block(chat.seller, chat.buyer);
  await send(other.buyer, other.id);
  await send(chat.buyer, await request(chat.buyer, other.postId));
});

test("no alerts between blocked people", async () => {
  const chat = await createChat();
  await addPhone(chat.seller);
  const message = await send(chat.buyer, chat.id);
  await as(chat.buyer, "select save_search('{}', null, null, 5000)");
  await addPhone(chat.buyer);
  const alerts = async () => [
    (await db.query("select 1 from push_targets($1)", [message])).rowCount,
    (await db.query("select 1 from saved_search_targets($1)", [chat.postId])).rowCount,
  ];
  assert.deepEqual(await alerts(), [1, 1]);
  await block(chat.seller, chat.buyer);
  assert.deepEqual(await alerts(), [0, 0]);
});

test("a block can't stop a sale or its rating", async () => {
  const chat = await createChat();
  await block(chat.buyer, chat.seller);
  await as(chat.seller, "select mark_sold($1)", [chat.id]);
  await as(chat.buyer, "select rate_seller($1, 1)", [chat.id]);
});

test("the chat says messaging is off, but not who did it", async () => {
  const chat = await createChat();
  await block(chat.seller, chat.buyer);
  const safety = async (user) => (await as(user, "select * from chat_safety($1)", [chat.id]))[0];
  assert.deepEqual(await safety(chat.seller), { blocked_by_me: true, messaging_off: true, reported_by_me: false });
  assert.deepEqual(await safety(chat.buyer), { blocked_by_me: false, messaging_off: true, reported_by_me: false });
  assert.equal(await safety(await createUser()), undefined);
  assert.deepEqual(await as(chat.buyer, "select * from my_blocks()"), []);
});

test("a report reaches a moderator, with the chat", async () => {
  const [chat, moderator] = [await createChat(), await createModerator()];
  await send(chat.buyer, chat.id, "is it real?");
  await send(chat.seller, chat.id, "pay first");
  const phone = await addPhone(moderator);
  const id = await reportChat(chat.buyer, chat.id, "scam", "  wants money up front ");

  const report = (await openReports(moderator)).find((r) => r.id === id);
  assert.equal(report.reason, "scam");
  assert.equal(report.details, "wants money up front");
  assert.equal(report.post_id, chat.postId);
  const { rows } = await db.query("select handle from profiles where id = $1", [chat.seller]);
  assert.equal(report.reported_handle, rows[0].handle);

  const messages = await as(moderator, "select body from reported_chat($1)", [id]);
  assert.deepEqual(messages.map((m) => m.body), ["is it real?", "pay first"]);
  const { rows: devices } = await db.query("select endpoint from moderator_targets()");
  assert.ok(devices.some((d) => d.endpoint === phone));
});

test("only moderators can read or review reports, and only reported chats", async () => {
  const [chat, moderator, stranger] = [await createChat(), await createModerator(), await createUser()];
  await send(chat.buyer, chat.id);
  assert.deepEqual(
    await as(moderator, "select * from request_messages where request_id = $1", [chat.id]),
    [],
  );
  const id = await reportChat(chat.buyer, chat.id);

  for (const user of [stranger, chat.buyer, chat.seller]) {
    assert.deepEqual(await openReports(user), []);
    assert.deepEqual(await as(user, "select * from reported_chat($1)", [id]), []);
    assert.equal((await as(user, "select open_report_count() as n"))[0].n, null);
    await assert.rejects(resolve(user, id), /moderators only/);
  }
  for (const table of ["blocks", "reports", "moderators"]) {
    await assert.rejects(as(moderator, `select * from ${table}`), /permission denied/);
  }
  await assert.rejects(as(stranger, "insert into moderators values ($1)", [stranger]), /permission denied/);
  for (const call of ["is_moderator()", "moderator_targets()", `is_blocked_between('${stranger}', '${stranger}')`]) {
    await assert.rejects(as(stranger, `select ${call}`), /permission denied/);
  }

  await resolve(moderator, id);
  assert.deepEqual(await as(moderator, "select * from reported_chat($1)", [id]), []);
});

test("a reported chat is kept until every report on it is reviewed", async () => {
  const [open, sold, plain, moderator] = [
    await createChat(), await createChat(), await createChat(), await createModerator(),
  ];
  await as(sold.seller, "select mark_sold($1)", [sold.id]);
  const first = await reportChat(open.buyer, open.id);
  const second = await reportChat(open.seller, open.id, "harassment");
  const third = await reportChat(sold.buyer, sold.id);
  await age(open.id, "60 days");
  await age(sold.id, "3 days");
  await age(plain.id, "15 days");

  await cleanUp();
  assert.deepEqual([await exists(open.id), await exists(sold.id)], [true, true]);
  assert.equal(await exists(plain.id), false, "an unreported chat still clears");

  await resolve(moderator, first);
  await resolve(moderator, third);
  await cleanUp();
  assert.deepEqual([await exists(open.id), await exists(sold.id)], [true, false]);

  await resolve(moderator, second);
  await cleanUp();
  assert.equal(await exists(open.id), false);
  const { rows } = await db.query("select count(*)::int as n from reports where request_id = $1", [open.id]);
  assert.equal(rows[0].n, 2, "the reports outlive the chat");
});

test("only the buyer in an open chat can report a missing Sold", async () => {
  const chat = await createChat();
  await reportChat(chat.buyer, chat.id, "not_marked_sold");
  await assert.rejects(reportChat(chat.seller, chat.id, "not_marked_sold"), /only the buyer/);
  await as(chat.seller, "select mark_sold($1)", [chat.id]);
  await assert.rejects(reportChat(chat.buyer, chat.id, "not_marked_sold"), /only the buyer/);
});

test("reports: one target, never yourself, 10 a day", async () => {
  const chat = await createChat();
  const report = (user, args, params) =>
    as(user, `select create_report('other', null, ${args})`, params);

  await assert.rejects(reportChat(await createUser(), chat.id), /not a participant/);
  await assert.rejects(report(chat.seller, "p_post_id => $1", [chat.postId]), /yourself/);
  await assert.rejects(report(chat.seller, "p_user_id => $1", [chat.seller]), /yourself/);
  await assert.rejects(
    report(chat.buyer, "p_post_id => $1, p_user_id => $2", [chat.postId, chat.seller]),
    /one thing at a time/,
  );
  await assert.rejects(report(chat.buyer, "p_post_id => $1", [randomUUID()]), /nothing to report/);

  await report(chat.buyer, "p_post_id => $1", [chat.postId]);
  for (let i = 0; i < 9; i++) await report(chat.buyer, "p_user_id => $1", [chat.seller]);
  await assert.rejects(report(chat.buyer, "p_user_id => $1", [chat.seller]), /report limit/);
});
