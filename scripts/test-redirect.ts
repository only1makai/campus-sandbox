import assert from "node:assert/strict";
import { test } from "node:test";
import { safeInternalPath } from "../lib/redirect";

/** Sign-in redirect rules. Run with: pnpm exec tsx --test scripts/test-redirect.ts */

const ID = "3f2b8c1e-9a4d-4e6f-8b7a-0c1d2e3f4a5b";

test("listing and request pages survive sign-in", () => {
  for (const path of [`/p/${ID}`, "/requests", `/requests/${ID}`]) {
    assert.equal(safeInternalPath(path), path);
    assert.equal(safeInternalPath(encodeURIComponent(path)), path);
  }
});

test("pages that were already allowed still are", () => {
  for (const path of ["/", "/market", "/thrift", "/sell", "/ships", "/upvoted", "/u/sammy"]) {
    assert.equal(safeInternalPath(path), path);
  }
});

test("a search survives, and the result is always the address that opens", () => {
  assert.equal(safeInternalPath("/market?q=desk#top"), "/market?q=desk#top");
  assert.equal(safeInternalPath("/market/../thrift"), "/thrift");
  for (const raw of ["/market/../thrift", "/u/sam/./x", "/thrift/a b", "/u/%C3%A9"]) {
    const path = safeInternalPath(raw);
    assert.equal(new URL(path, "https://site.example").href, `https://site.example${path}`);
  }
});

test("everything else falls back to home", () => {
  const unsafe = [
    undefined,
    "",
    "https://evil.com",
    "//evil.com",
    "/\\evil.com",
    "javascript:alert(1)",
    "/%2Fevil.com",
    "/%",
    "/studio",
    "/settings/profile",
    "/login",
    "/p",
    "/p/",
    "/p/not-an-id",
    `/p/${ID}/edit`,
    `/p//evil.com/${ID}`,
    `//evil.com/p/${ID}`,
    `https://evil.com/p/${ID}`,
    `/p/${ID}\n`,
    `/pp/${ID}`,
    "/requests/",
    "/requests/not-an-id",
    `/requests/${ID}/edit`,
    `/requestsx/${ID}`,
    "/market/../login",
    "/market/../settings/profile",
    "/u/..//evil.com",
    "/market/..//evil.com",
    "/market/%2e%2e//evil.com",
    "/market/%252e%252e//evil.com",
    "/market/.%252e//evil.com",
    "/u/..",
  ];
  for (const path of unsafe) assert.equal(safeInternalPath(path), "/", String(path));
});
