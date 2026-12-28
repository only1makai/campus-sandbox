import { formatPrice } from "./price";

/**
 * Marketplace search. Pure functions, so the rules can be tested without a
 * database: `pnpm exec tsx --test scripts/test-search.ts`.
 *
 * GUARDRAIL: this only decides what is shown, never the order. Results keep the
 * feed's newest-first order, because secondhand items are never ranked.
 */

export type Search = {
  words: string[];
  minCents: number | null;
  maxCents: number | null;
};

/** A whole search: what was typed, plus the category and price filters. */
export type FullSearch = Search & { category: string | null };

const AMOUNT = String.raw`(?:\$\s*([\d,]+(?:\.\d{1,2})?)|([\d,]+(?:\.\d{1,2})?)\s*(?:dollars|bucks|$))`;
const MAX_WORDS = "under|below|less than|up to";
const MIN_WORDS = "over|above|more than|at least";
/** Words that carry no meaning in a search like "a desk for my dorm". */
const FILLER = new Set(["a", "an", "the", "for", "in", "on", "my", "with", "and"]);

/** "$1,200" or "300" → cents. Null when it isn't an amount. */
export function dollarsToCents(input: string | null | undefined): number | null {
  const clean = (input ?? "").replace(/[$,\s]/g, "");
  return /^(\d+\.?\d*|\.\d+)$/.test(clean) ? Math.round(parseFloat(clean) * 100) : null;
}

/**
 * Splits what someone typed into words and a price range, so "PS5 under $300"
 * works as one search. A number without a dollar sign only counts as a price at
 * the end ("ps5 under 300"), which leaves "tv under 50 inches" alone.
 */
export function parseSearch(input: string): Search {
  let text = input.toLowerCase();
  let minCents: number | null = null;
  let maxCents: number | null = null;

  text = text.replace(new RegExp(String.raw`\b(?:${MAX_WORDS})\s*${AMOUNT}`, "g"), (_, a, b) => {
    maxCents = dollarsToCents(a ?? b);
    return " ";
  });
  text = text.replace(new RegExp(String.raw`\b(?:${MIN_WORDS})\s*${AMOUNT}`, "g"), (_, a, b) => {
    minCents = dollarsToCents(a ?? b);
    return " ";
  });
  // still typing the price: "ps5 under $" shouldn't look for the word "under"
  text = text.replace(new RegExp(String.raw`\s(?:${MAX_WORDS}|${MIN_WORDS})\s*\$?\s*$`), " ");

  const words = text
    .split(/\s+/)
    .map((w) => w.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ""))
    .filter((w) => w && !FILLER.has(w));
  return { words, minCents, maxCents };
}

/** True when every word appears somewhere in the given text. */
export function matchesWords(words: string[], fields: (string | null | undefined)[]): boolean {
  const text = fields
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    // sellers write both, so either one finds the other
    .replace(/\bplaystation[\s-]*(\d)/g, "playstation $1 ps$1")
    .replace(/\bps[\s-]*(\d)/g, "ps$1 playstation");

  return words.every((word) => {
    // "ps5" and "size10" also match "PS 5" and "size-10"
    const model = word.match(/^([a-z]+)(\d+)$/);
    if (model) return new RegExp(String.raw`\b${model[1]}[\s-]*${model[2]}(?!\d)`).test(text);
    // "tickets" also matches "ticket"
    return text.includes(word.length > 3 ? word.replace(/s$/, "") : word);
  });
}

export function inPriceRange(
  priceCents: number,
  minCents: number | null,
  maxCents: number | null,
): boolean {
  return (minCents === null || priceCents >= minCents) && (maxCents === null || priceCents <= maxCents);
}

/**
 * Reads a search from the feed's URL params. A price typed in the search box and
 * one typed in the filter both apply, so the narrower one wins.
 */
export function searchFromParams(get: (name: string) => string | null): FullSearch {
  const typed = parseSearch(get("q") ?? "");
  const mins = [typed.minCents, dollarsToCents(get("min"))].filter((c) => c !== null);
  const maxes = [typed.maxCents, dollarsToCents(get("max"))].filter((c) => c !== null);
  return {
    words: typed.words,
    category: get("category") || null,
    minCents: mins.length ? Math.max(...mins) : null,
    maxCents: maxes.length ? Math.min(...maxes) : null,
  };
}

/** The feed link that runs a search again. */
export function searchHref({ words, category, minCents, maxCents }: FullSearch): string {
  const params = new URLSearchParams();
  if (words.length) params.set("q", words.join(" "));
  if (category) params.set("category", category);
  if (minCents !== null) params.set("min", String(minCents / 100));
  if (maxCents !== null) params.set("max", String(maxCents / 100));
  return `/?${params}`;
}

/** "from $50 up to $200", or "" with no price. */
export function describeRange(minCents: number | null, maxCents: number | null): string {
  return [
    minCents !== null && `from ${formatPrice(minCents)}`,
    maxCents !== null && `up to ${formatPrice(maxCents)}`,
  ]
    .filter(Boolean)
    .join(" ");
}

/** "ps5 · gaming · up to $300" */
export function describeSearch({ words, category, minCents, maxCents }: FullSearch): string {
  return [words.join(" "), category, describeRange(minCents, maxCents)].filter(Boolean).join(" · ");
}
