import assert from "node:assert/strict";
import { test } from "node:test";
import { as, createUser, db } from "./test-db.mjs";

/** Listing and request rules the database enforces itself (migration 032). */

const PROJECT = "https://project.supabase.co";
const FOLDER = "/storage/v1/object/public/listing-images/";

async function listing(author, type = "thrift") {
  const [row] = await as(
    author,
    `select create_post($1, 'Mini fridge', 'Works well', 4000, $2, 'McHenry Library', 'gold') as id`,
    [type, type === "shop" ? "other" : null],
  );
  return row.id;
}
const setStatus = (id, status) =>
  db.query("update posts set status = $2 where id = $1", [id, status]);
const read = async (id) => (await db.query("select * from posts where id = $1", [id])).rows[0];
const request = async (buyer, id) =>
  (await as(buyer, "select create_request($1) as id", [id]))[0].id;
const setRequest = (user, id, status) =>
  as(user, "select update_request_status($1, $2)", [id, status]);

/** How many rows each public read path returns, signed in or not. */
async function visible(userId, id) {
  await db.query("begin");
  try {
    await db.query(`set local role ${userId ? "authenticated" : "anon"}`);
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [userId ?? ""]);
    const posts = await db.query("select 1 from posts where id = $1", [id]);
    const ranked = await db.query("select 1 from ranked_posts where id = $1", [id]);
    return [posts.rowCount, ranked.rowCount];
  } finally {
    await db.query("rollback");
  }
}

/** Posts with a photo, using a token issued by PROJECT unless told otherwise. */
async function postWithPhoto(author, url, issuer = `${PROJECT}/auth/v1`) {
  await db.query("begin");
  try {
    await db.query("set local role authenticated");
    await db.query(
      "select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)",
      [author, JSON.stringify({ sub: author, iss: issuer })],
    );
    const { rows } = await db.query(
      `select create_post('thrift', 'Lamp', '', 900, null, null, 'gold', array[$1]) as id`,
      [url],
    );
    await db.query("commit");
    return rows[0].id;
  } catch (err) {
    await db.query("rollback");
    throw err;
  }
}

test("a hidden listing stays hidden, and the owner can still restore it", async () => {
  const seller = await createUser();
  const id = await listing(seller);
  await setStatus(id, "hidden");
  await assert.rejects(
    as(seller, "select update_thrift_status($1, 'available')", [id]),
    /can't be changed anymore/,
  );
  assert.equal((await read(id)).status, "hidden");
  await setStatus(id, "available");
  assert.equal((await read(id)).status, "available");
});

test("a sale on a hidden listing completes without showing it again", async () => {
  const [seller, buyer] = [await createUser(), await createUser()];
  const id = await listing(seller);
  const chat = await request(buyer, id);
  await setStatus(id, "hidden");
  await as(seller, "select mark_sold($1)", [chat]);
  assert.equal((await read(id)).status, "hidden");
  await as(buyer, "select rate_seller($1, 5)", [chat]);
});

test("only the seller and people in a chat about it can read a hidden listing", async () => {
  const [seller, buyer, stranger] = [await createUser(), await createUser(), await createUser()];
  const id = await listing(seller);
  await request(buyer, id);
  for (const user of [null, stranger]) assert.deepEqual(await visible(user, id), [1, 1]);
  await setStatus(id, "hidden");
  for (const user of [null, stranger]) assert.deepEqual(await visible(user, id), [0, 0]);
  assert.deepEqual(await visible(seller, id), [1, 1]);
  assert.deepEqual(await visible(buyer, id), [1, 0]);
});

test("a listing photo must be the seller's own upload", async () => {
  const seller = await createUser();
  const own = `${PROJECT}${FOLDER}${seller}/draft-1/photo.jpg`;
  assert.deepEqual((await read(await postWithPhoto(seller, own))).image_urls, [own]);

  for (const url of [
    `https://elsewhere.example${FOLDER}${seller}/draft-1/photo.jpg`,
    `https://elsewhere.example/?x=${own}`,
    `${PROJECT}${FOLDER}${await createUser()}/draft-1/photo.jpg`,
    `${PROJECT}${FOLDER}${seller}/../photo.jpg`,
    `${own}?x=1`,
  ]) {
    await assert.rejects(postWithPhoto(seller, url), /invalid image url/, url);
  }
  await assert.rejects(postWithPhoto(seller, own, null), /invalid image url/);
});

test("only the seller can change a closed request", async () => {
  const [seller, buyer] = [await createUser(), await createUser()];
  const chat = await request(buyer, await listing(seller));
  await setRequest(seller, chat, "declined");
  await assert.rejects(setRequest(buyer, chat, "open"), /request is closed/);
  await assert.rejects(
    as(buyer, "select send_request_message($1, 'hello?')", [chat]),
    /request is closed/,
  );
  await setRequest(seller, chat, "open");
  await as(buyer, "select send_request_message($1, 'thanks')", [chat]);
});

test("requests only start on listings that are for sale", async () => {
  const [seller, buyer] = [await createUser(), await createUser()];
  for (const status of ["sold", "expired", "hidden", "withdrawn"]) {
    const id = await listing(seller);
    await setStatus(id, status);
    await assert.rejects(request(buyer, id), /no longer available/, status);
  }
  const past = await listing(seller);
  await db.query("update posts set expires_at = now() - interval '1 minute' where id = $1", [past]);
  await assert.rejects(request(buyer, past), /no longer available/);

  const shopSeller = await createUser();
  await request(buyer, await listing(shopSeller, "shop"));
  await request(buyer, await listing(shopSeller));
});
