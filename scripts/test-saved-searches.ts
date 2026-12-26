import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { describeSearch, matchesWords, searchFromParams, searchHref } from "../lib/search";
import { as, createUser, db } from "./test-db.mjs";

/**
 * Saved search rules, tested against real Postgres: who gets an alert for a new
 * listing, and who can see a search. Needs a local Postgres: see test-db.mjs.
 */

type Target = { endpoint: string; words: string[] };
type Listing = { dollars: number; category?: string; description?: string };

/** Saves what the feed would save for this query string. */
async function save(userId: string, query: string): Promise<string> {
  const params = new URLSearchParams(query);
  const s = searchFromParams((name) => params.get(name));
  const [row] = await as(userId, "select save_search($1, $2, $3, $4) as id", [
    s.words,
    s.category,
    s.minCents,
    s.maxCents,
  ]);
  return row.id;
}

async function studentWithAlerts() {
  const id = await createUser();
  const phone = `https://fcm.googleapis.com/fcm/send/${randomUUID()}`;
  await as(id, "select save_push_subscription($1, 'key', 'auth')", [phone]);
  return { id, phone };
}

/** Posts through create_post(), the only way a listing gets in. */
async function list(seller: string, title: string, { dollars, category, description }: Listing) {
  const [row] = await as(
    seller,
    "select create_post('thrift', $1, $2, $3, $4, null, 'gold') as id",
    [title, description ?? "", dollars * 100, category ?? null],
  );
  return row.id as string;
}

/** The devices alertSavedSearches() would send to: the database, then the words. */
async function alerted(postId: string): Promise<string[]> {
  const { rows: targets } = await db.query("select * from saved_search_targets($1)", [postId]);
  const { rows: posts } = await db.query("select * from posts where id = $1", [postId]);
  const text = [posts[0].title, posts[0].description, posts[0].tags[0]];
  const hits = (targets as Target[]).filter((t) => matchesWords(t.words, text));
  return [...new Set(hits.map((t) => t.endpoint))];
}

test("PS5 under $300: a $250 PS5 sends an alert and a $350 one doesn't", async () => {
  const buyer = await studentWithAlerts();
  const seller = await createUser();
  await save(buyer.id, "q=PS5 under $300");

  assert.deepEqual(await alerted(await list(seller, "PS5 with two controllers", { dollars: 250 })), [buyer.phone]);
  assert.deepEqual(await alerted(await list(seller, "PS5 with two controllers", { dollars: 350 })), []);
  assert.deepEqual(await alerted(await list(seller, "PlayStation 5", { dollars: 300 })), [buyer.phone]);
  assert.deepEqual(await alerted(await list(seller, "Mini fridge", { dollars: 60 })), []);
});

test("category and lowest price count too", async () => {
  const buyer = await studentWithAlerts();
  const [a, b] = [await createUser(), await createUser()];
  await save(buyer.id, "category=bikes&min=50");

  assert.deepEqual(await alerted(await list(a, "Road bike", { dollars: 80, category: "bikes" })), [buyer.phone]);
  assert.deepEqual(await alerted(await list(a, "Kids bike", { dollars: 40, category: "bikes" })), []);
  assert.deepEqual(await alerted(await list(b, "Bike poster", { dollars: 80, category: "posters" })), []);
  assert.deepEqual(await alerted(await list(b, "Bike", { dollars: 80 })), []);
});

test("sellers aren't alerted about their own listing, nor anyone about a sold one", async () => {
  const seller = await studentWithAlerts();
  const buyer = await studentWithAlerts();
  await save(seller.id, "q=couch");
  await save(buyer.id, "q=couch");
  const post = await list(seller.id, "Green couch", { dollars: 40 });
  assert.deepEqual(await alerted(post), [buyer.phone]);
  await as(seller.id, "select update_thrift_status($1, 'sold')", [post]);
  assert.deepEqual(await alerted(post), []);
});

test("saving twice keeps one search, and removing it stops the alerts", async () => {
  const buyer = await studentWithAlerts();
  const seller = await createUser();
  const saved = await save(buyer.id, "q=tent under 90");
  assert.equal(await save(buyer.id, "q=Tent&max=90"), saved);

  // someone else can't remove it
  await as(seller, "select delete_saved_search($1)", [saved]);
  assert.deepEqual(await alerted(await list(seller, "Tent", { dollars: 70 })), [buyer.phone]);
  await as(buyer.id, "select delete_saved_search($1)", [saved]);
  assert.deepEqual(await alerted(await list(seller, "Tent", { dollars: 70 })), []);
});

test("20 searches each, and an empty or upside-down one is refused", async () => {
  const buyer = await createUser();
  for (let i = 0; i < 20; i++) await save(buyer, `q=thing${i}`);
  await assert.rejects(save(buyer, "q=onemore"), /saved search limit reached/);
  await assert.rejects(save(buyer, ""), /search for something first/);
  await assert.rejects(save(buyer, "min=50&max=20"), /valid price range/);
});

test("a search is private, and push addresses stay on the server", async () => {
  const buyer = await studentWithAlerts();
  const other = await createUser();
  await save(buyer.id, "q=camera");
  assert.equal((await as(buyer.id, "select * from my_saved_searches()")).length, 1);
  assert.equal((await as(other, "select * from my_saved_searches()")).length, 0);
  await assert.rejects(as(other, "select * from saved_searches"), /permission denied/);
  await assert.rejects(
    as(other, "select * from saved_search_targets($1)", [randomUUID()]),
    /permission denied/,
  );
});

test("a saved search reads back the same and opens the same results", () => {
  const read = (query: string) => {
    const params = new URLSearchParams(query);
    return searchFromParams((name) => params.get(name));
  };
  const search = read("q=PS5 under $300&category=gaming&max=350&min=20");
  assert.equal(describeSearch(search), "ps5 · gaming · from $20 up to $300");
  assert.deepEqual(read(searchHref(search).slice(2)), search);
});
