import assert from "node:assert/strict";
import { test } from "node:test";
import { as, createUser, db } from "./test-db.mjs";

/** Editing, taking down and renewing a listing (migration 031). */

async function listing(author, type = "thrift") {
  const [row] = await as(
    author,
    `select create_post($1, 'Mini fridge', 'Works well', 4000, $2, 'McHenry Library', 'gold') as id`,
    [type, type === "shop" ? "other" : null],
  );
  return row.id;
}
const read = async (id) => (await db.query("select * from posts where id = $1", [id])).rows[0];
const update = (user, id, title = "Mini fridge, cheaper", cents = 3000) =>
  as(user, "select update_listing($1, $2, 'Works well', $3)", [id, title, cents]);
const takeDown = (user, id) => as(user, "select take_down_listing($1)", [id]);
const renew = (user, id) => as(user, "select renew_listing($1)", [id]);

test("the seller can change the name and price, and its place in the feed stays", async () => {
  const seller = await createUser();
  const id = await listing(seller);
  const before = await read(id);
  await update(seller, id);
  const after = await read(id);
  assert.equal(after.title, "Mini fridge, cheaper");
  assert.equal(after.price_cents, 3000);
  assert.deepEqual(after.created_at, before.created_at);
});

test("nobody else can change, take down or renew it", async () => {
  const id = await listing(await createUser());
  const stranger = await createUser();
  for (const act of [update, takeDown, renew]) {
    await assert.rejects(act(stranger, id), /only the seller/);
  }
  assert.equal((await read(id)).status, "available");
});

test("edits follow the same limits as posting", async () => {
  const seller = await createUser();
  const id = await listing(seller);
  await assert.rejects(update(seller, id, "x"), /2–80 characters/);
  await assert.rejects(update(seller, id, "Fridge", 0), /price must be/);
  await assert.rejects(update(seller, id, "Fridge", null), /price must be/);
});

test("a taken-down listing can go back up, and the row is never deleted", async () => {
  const seller = await createUser();
  for (const [type, up] of [["thrift", "available"], ["shop", "in_stock"]]) {
    const id = await listing(seller, type);
    await takeDown(seller, id);
    assert.equal((await read(id)).status, "withdrawn");
    await renew(seller, id);
    assert.equal((await read(id)).status, up);
  }
});

test("renewing an expired listing gives it 21 more days, in its old place", async () => {
  const seller = await createUser();
  const id = await listing(seller);
  await db.query(
    "update posts set status = 'expired', expires_at = now() - interval '1 day', created_at = now() - interval '22 days' where id = $1",
    [id],
  );
  const { created_at } = await read(id);
  await renew(seller, id);
  const after = await read(id);
  assert.equal(after.status, "available");
  const days = (after.expires_at - Date.now()) / 86_400_000;
  assert.ok(days > 20.9 && days < 21.1);
  assert.deepEqual(after.created_at, created_at);
});

test("a sold or hidden listing can't be changed or brought back", async () => {
  const seller = await createUser();
  for (const status of ["sold", "hidden"]) {
    const id = await listing(seller);
    await db.query("update posts set status = $2 where id = $1", [id, status]);
    for (const act of [update, takeDown, renew]) {
      await assert.rejects(act(seller, id), /can't be changed anymore/);
    }
    assert.equal((await read(id)).status, status);
  }
});
