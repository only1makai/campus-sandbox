import assert from "node:assert/strict";
import { test } from "node:test";
import { as, createUser, db } from "./test-db.mjs";

/** Account, picture, upload and repeat-request rules (migration 033). */

const PROJECT = "https://project.supabase.co";
const PUBLIC = `${PROJECT}/storage/v1/object/public`;

/** Like as(), with a token that names the project that issued it. */
async function withToken(user, sql, params, issuer = `${PROJECT}/auth/v1`) {
  await db.query("begin");
  try {
    await db.query("set local role authenticated");
    await db.query(
      "select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)",
      [user, JSON.stringify({ sub: user, iss: issuer })],
    );
    const { rows } = await db.query(sql, params);
    await db.query("commit");
    return rows;
  } catch (err) {
    await db.query("rollback");
    throw err;
  }
}

const listing = async (author) =>
  (
    await as(
      author,
      "select create_post('thrift', 'Mini fridge', 'Works well', 4000, null, null, 'gold') as id",
    )
  )[0].id;
const request = async (buyer, post) =>
  (await as(buyer, "select create_request($1) as id", [post]))[0].id;
const setRequest = (user, id, status) =>
  as(user, "select update_request_status($1, $2)", [id, status]);

test("a declined buyer can't start another request on that listing", async () => {
  const [seller, buyer, other] = [await createUser(), await createUser(), await createUser()];
  const post = await listing(seller);
  const chat = await request(buyer, post);
  await setRequest(seller, chat, "declined");
  await assert.rejects(request(buyer, post), /passed on your last request/);

  await request(other, post);
  await request(buyer, await listing(seller));

  await setRequest(seller, chat, "open");
  await request(buyer, post);
});

test("a buyer who withdrew can ask again", async () => {
  const [seller, buyer] = [await createUser(), await createUser()];
  const post = await listing(seller);
  await setRequest(buyer, await request(buyer, post), "declined");
  await request(buyer, post);
});

test("a profile picture must be the person's own upload", async () => {
  const [me, other] = [await createUser(), await createUser()];
  const save = (url, issuer) =>
    withToken(
      me,
      "select update_profile_identity(p_avatar_image_url => $1, p_update_avatar => true)",
      [url],
      issuer,
    );
  for (const url of [`${PUBLIC}/avatars/${me}/avatar?v=1767000000000`, `${PUBLIC}/avatars/${me}/me.png`]) {
    await save(url);
  }
  for (const url of [
    "https://elsewhere.example/pixel.png",
    `https://elsewhere.example/storage/v1/object/public/avatars/${me}/avatar`,
    `${PUBLIC}/avatars/${other}/avatar`,
    `${PUBLIC}/avatars/${me}/../${other}/avatar`,
    `${PUBLIC}/avatars/${me}/avatar?v=1&next=2`,
  ]) {
    await assert.rejects(save(url), /Upload a picture/, url);
  }
  await assert.rejects(save(`${PUBLIC}/avatars/${me}/new`, null), /Upload a picture/);
  await save(null);
});

test("a shop banner must be the seller's own upload", async () => {
  const me = await createUser();
  const save = (url) =>
    withToken(me, "select update_shop_profile('My shop', null, 'gold', $1)", [url]);
  await save(`${PUBLIC}/listing-images/${me}/hero/abc-123.jpg`);
  await assert.rejects(save("https://elsewhere.example/banner.jpg"), /Upload a banner/);
  await save(null);
});

test("an old picture doesn't block other profile edits", async () => {
  const me = await createUser();
  await db.query("update profiles set avatar_image_url = 'https://old.example/a.png' where id = $1", [me]);
  await withToken(me, "select update_profile_identity(p_bio => 'hi', p_update_bio => true)");
  const { rows } = await db.query("select bio from profiles where id = $1", [me]);
  assert.equal(rows[0].bio, "hi");
});

test("an account's email can only change to another UCSC one", async () => {
  const me = await createUser();
  const set = (email) => db.query("update auth.users set email = $2 where id = $1", [me, email]);
  await assert.rejects(set("me@elsewhere.example"), /UCSC-only/);
  await assert.rejects(set(null), /UCSC-only/);
  await set(`new-${me.slice(0, 8)}@ucsc.edu`);
  await db.query("update auth.users set raw_user_meta_data = '{}' where id = $1", [me]);
});

test("uploads stop at the limit, in your own folder only", async () => {
  const [me, other] = [await createUser(), await createUser()];
  const upload = (user, bucket, name) =>
    as(user, "insert into storage.objects (bucket_id, name) values ($1, $2) returning id", [bucket, name]);

  for (let i = 0; i < 30; i++) await upload(me, "listing-images", `${me}/d/${i}.jpg`);
  await assert.rejects(upload(me, "listing-images", `${me}/d/30.jpg`), /row-level security/);
  await upload(other, "listing-images", `${other}/d/0.jpg`);
  await assert.rejects(upload(other, "listing-images", `${me}/d/x.jpg`), /row-level security/);

  await db.query("update storage.objects set created_at = now() - interval '25 hours'");
  await upload(me, "listing-images", `${me}/d/31.jpg`);

  for (let i = 0; i < 10; i++) await upload(me, "avatars", `${me}/${i}`);
  await assert.rejects(upload(me, "avatars", `${me}/10`), /row-level security/);

  const seen = await as(other, "select name from storage.objects");
  assert.deepEqual(seen.map((row) => row.name), [`${other}/d/0.jpg`]);
});

test("a link click counts once per person, and never your own", async () => {
  const [seller, visitor] = [await createUser(), await createUser()];
  const post = await listing(seller);
  const click = (user) => as(user, "select record_cta_click($1)", [post]);
  await click(visitor);
  await click(visitor);
  await click(seller);
  const { rows } = await db.query(
    "select points, verified from karma_ledger where source_post_id = $1 and action = 'cta_click'",
    [post],
  );
  assert.deepEqual(rows, [{ points: 5, verified: false }]);
});

test("nobody can write to a table directly", async () => {
  const me = await createUser();
  for (const sql of [
    "update profiles set verified = true",
    "update posts set upvotes = 99",
    "delete from karma_ledger",
    "insert into reviews (post_id, author, body) values (gen_random_uuid(), gen_random_uuid(), 'x')",
  ]) {
    await assert.rejects(as(me, sql), /permission denied/, sql);
  }
});
