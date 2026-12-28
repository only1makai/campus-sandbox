import assert from "node:assert/strict";
import { test } from "node:test";
import { dollarsToCents, inPriceRange, matchesWords, parseSearch } from "../lib/search";

/** Run with: pnpm exec tsx --test scripts/test-search.ts */

/** Would this search show a listing with this title and price? */
function finds(query: string, title: string, dollars: number): boolean {
  const s = parseSearch(query);
  return matchesWords(s.words, [title]) && inPriceRange(dollars * 100, s.minCents, s.maxCents);
}

test("PS5 under $300 finds the cheap one and skips the rest", () => {
  assert.equal(finds("PS5 under $300", "PS5 with two controllers", 250), true);
  assert.equal(finds("PS5 under $300", "PS5 with two controllers", 350), false);
  assert.equal(finds("PS5 under $300", "Mini fridge", 60), false);
});

test("the console is found however the seller wrote it", () => {
  for (const title of ["PS5", "ps 5 slim", "PS-5", "PlayStation 5", "Playstation5 disc"]) {
    assert.equal(finds("ps5 under 300", title, 250), true, title);
    assert.equal(finds("playstation 5", title, 250), true, title);
  }
  assert.equal(finds("ps5", "PS4", 100), false);
  assert.equal(finds("ps5", "Desk lamps, 5 of them", 100), false);
});

test("prices are read from the words around them", () => {
  assert.deepEqual(parseSearch("desk under $1,200"), { words: ["desk"], minCents: null, maxCents: 120000 });
  assert.deepEqual(parseSearch("camera over $50 under $200"), { words: ["camera"], minCents: 5000, maxCents: 20000 });
  assert.deepEqual(parseSearch("lamp under 20 bucks"), { words: ["lamp"], minCents: null, maxCents: 2000 });
  assert.deepEqual(parseSearch("ps5 under $"), { words: ["ps5"], minCents: null, maxCents: null });
  assert.equal(parseSearch("tv under 50 inches").maxCents, null);
});

test("plurals and filler words don't hide a match", () => {
  assert.equal(finds("tickets", "Concert ticket", 40), true);
  assert.equal(finds("a desk for my dorm", "Standing desk, fits a dorm", 40), true);
});

test("an amount that isn't a number is ignored", () => {
  assert.equal(dollarsToCents("abc"), null);
  assert.equal(dollarsToCents(""), null);
  assert.equal(dollarsToCents("$1,200.50"), 120050);
});
