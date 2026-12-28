import assert from "node:assert/strict";
import { test } from "node:test";
import { MEETUP_SPOTS, shouldTestFirst } from "../lib/meetup";

/** No database needed: pnpm exec tsx --test scripts/test-meetup.ts */

const secondhand = (title: string, category: string | null = null) =>
  shouldTestFirst({ type: "thrift", title, category });

test("electronics and gaming get the reminder, whatever the title", () => {
  assert.ok(secondhand("Barely used", "electronics"));
  assert.ok(secondhand("Two controllers", "gaming"));
});

test("with no category, the title decides", () => {
  for (const title of ["PS5 with two controllers", "PS 4", "Samsung TV 50in", "iPhone 13", "Canon camera", "MacBook Air"]) {
    assert.ok(secondhand(title), title);
    assert.ok(secondhand(title, "other"), title);
  }
  for (const title of ["Mini fridge", "Desk", "Concert tickets", "Hiking pack", "Poster set"]) {
    assert.ok(!secondhand(title), title);
  }
});

test("another category, or a storefront listing, doesn't", () => {
  assert.ok(!secondhand("TV stand", "furniture"));
  assert.ok(!shouldTestFirst({ type: "shop", title: "Phone case", category: "other" }));
});

test("every spot fits the pickup location field", () => {
  for (const spot of MEETUP_SPOTS) assert.ok(spot.length >= 2 && spot.length <= 60, spot);
  assert.equal(new Set(MEETUP_SPOTS).size, MEETUP_SPOTS.length);
});
