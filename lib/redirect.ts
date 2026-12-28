/**
 * Safe internal-redirect validation for the deep-link auth flow.
 *
 * SECURITY — these rules must NOT be loosened by future sessions. A redirect
 * target is only honored if it is an internal, same-origin path on the
 * allowlist below. Everything else falls back to "/". This blocks open-redirect
 * attacks (`?next=https://evil.com`, `//evil.com`, `/\evil.com`, protocol
 * strings, and unknown internal paths).
 */

const FALLBACK = "/";
/** Stands in for the site's address. Only the path is ever used. */
const ORIGIN = "http://internal.invalid";

/** Exact match, or a sub-path under these (e.g. "/market/xyz"). */
const ALLOWED_EXACT_OR_SUBPATH = ["/market", "/thrift", "/sell", "/ships", "/upvoted"];
/** Sub-tree prefixes — a real segment must follow (e.g. "/u/sammy"). */
const ALLOWED_SUBTREE = ["/u/"];
/**
 * Listing and request pages (owner-approved 2026-12-26), so a shared link
 * survives sign-in. Matched as whole paths with a real id, not as prefixes.
 */
const UUID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const ALLOWED_PAGES = [
  new RegExp(`^/p/${UUID}$`, "i"),
  new RegExp(`^/requests(?:/${UUID})?$`, "i"),
];

function isClean(path: string): boolean {
  if (!path.startsWith("/")) return false; // must be root-relative
  if (path.startsWith("//")) return false; // protocol-relative (//evil.com)
  if (path.includes("\\")) return false; // backslash tricks (/\evil.com)
  if (path.includes(":")) return false; // scheme/protocol (javascript:, http:)
  for (let i = 0; i < path.length; i++) {
    if (path.charCodeAt(i) < 0x20) return false; // control chars
  }
  return true;
}

function onAllowlist(path: string): boolean {
  const clean = path.split(/[?#]/)[0]; // ignore query/hash for the prefix check
  if (clean === "/") return true;
  if (ALLOWED_EXACT_OR_SUBPATH.some((p) => clean === p || clean.startsWith(`${p}/`))) {
    return true;
  }
  if (ALLOWED_SUBTREE.some((p) => clean.startsWith(p) && clean.length > p.length)) {
    return true;
  }
  return ALLOWED_PAGES.some((page) => page.test(clean));
}

/**
 * Returns a validated internal path, or "/" if `raw` fails any rule. Safe to
 * pass straight to `redirect()` / `NextResponse.redirect`.
 */
export function safeInternalPath(raw: string | null | undefined): string {
  if (!raw || typeof raw !== "string") return FALLBACK;

  let path: string;
  try {
    path = decodeURIComponent(raw);
  } catch {
    return FALLBACK; // malformed percent-encoding
  }

  if (!isClean(path)) return FALLBACK;

  // Check and return the address the browser will actually open, so what was
  // checked and what is followed can't differ.
  const url = new URL(path, ORIGIN);
  if (url.origin !== ORIGIN || !onAllowlist(url.pathname)) return FALLBACK;
  return url.pathname + url.search + url.hash;
}
