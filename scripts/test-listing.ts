import assert from "node:assert/strict";
import { test } from "node:test";
import { isForSale, isUuid } from "../lib/listing";

/** No database needed: pnpm exec tsx --test scripts/test-listing.ts */

const inAnHour = new Date(Date.now() + 3_600_000).toISOString();
const anHourAgo = new Date(Date.now() - 3_600_000).toISOString();

test("a secondhand listing is for sale until it sells or its date passes", () => {
  assert.ok(isForSale({ type: "thrift", status: "available", expiresAt: inAnHour }));
  assert.ok(!isForSale({ type: "thrift", status: "available", expiresAt: anHourAgo }));
  for (const status of ["sold", "expired", "hidden", null]) {
    assert.ok(!isForSale({ type: "thrift", status, expiresAt: inAnHour }));
  }
});

test("a storefront listing is for sale unless it's sold out or hidden", () => {
  assert.ok(isForSale({ type: "shop", status: "in_stock" }));
  assert.ok(isForSale({ type: "shop", status: "made_to_order" }));
  assert.ok(!isForSale({ type: "shop", status: "sold_out" }));
  assert.ok(!isForSale({ type: "shop", status: "hidden" }));
});

test("apps are never for sale", () => {
  assert.ok(!isForSale({ type: "app", status: "live" }));
});

test("only a whole id counts as one", () => {
  assert.ok(isUuid("10000000-0000-4000-8000-000000000001"));
  assert.ok(!isUuid("abc"));
  assert.ok(!isUuid("10000000-0000-4000-8000-000000000001x"));
});
