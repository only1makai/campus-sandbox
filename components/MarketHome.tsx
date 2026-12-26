"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { AppPost, MarketPost } from "@/types";
import ListingTile from "@/components/ListingTile";
import { formatPrice } from "@/lib/price";
import { dollarsToCents, inPriceRange, matchesWords, parseSearch } from "@/lib/search";
import { setSearchParams } from "@/lib/url";

const chipClass = (active: boolean) =>
  `shrink-0 rounded-full border-2 px-4 py-1.5 font-sans text-meta font-semibold first-letter:uppercase ${
    active ? "border-ink bg-ink text-white" : "border-border-soft bg-cream text-ink hover:border-ink"
  }`;

/** One end of the price range. Shows the URL's value unless it's being edited. */
function PriceInput({ param, label, value }: { param: string; label: string; value: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="flex w-28 items-center gap-1 rounded-btn border-2 border-border-soft bg-cream px-3 focus-within:border-ink focus-within:bg-card">
      <span className="text-body text-text-secondary">$</span>
      <input
        className="w-full bg-transparent py-1.5 text-body text-ink placeholder:text-text-secondary focus:outline-none"
        value={draft ?? value}
        onFocus={() => setDraft(value)}
        onChange={(e) => {
          setDraft(e.target.value);
          setSearchParams({ [param]: e.target.value.trim() });
        }}
        onBlur={() => setDraft(null)}
        inputMode="decimal"
        placeholder={label}
        aria-label={`${label} price`}
      />
    </label>
  );
}

/**
 * The opening screen: everything for sale, secondhand and storefront, in one
 * feed. Newest-first is STRUCTURAL: the order comes from the query and this only
 * ever filters it. There is no sort control, because the feed holds secondhand
 * items and those are never ranked by votes, karma or ratings (COMMERCE.md).
 */
export default function MarketHome({
  listings,
  apps,
}: {
  listings: MarketPost[];
  apps: AppPost[];
}) {
  // Opening a listing changes the URL to /p/[id] while this feed stays mounted
  // behind the overlay. Hold the last filters so it doesn't reset back there.
  const onHome = usePathname() === "/";
  const live = useSearchParams().toString();
  const [held, setHeld] = useState(live);
  if (onHome && live !== held) setHeld(live);
  const params = new URLSearchParams(held);

  const category = params.get("category") ?? "";
  const min = params.get("min") ?? "";
  const max = params.get("max") ?? "";
  const search = parseSearch(params.get("q") ?? "");

  // a price typed in the search box and one typed in the filter both apply
  const mins = [search.minCents, dollarsToCents(min)].filter((c) => c !== null);
  const maxes = [search.maxCents, dollarsToCents(max)].filter((c) => c !== null);
  const minCents = mins.length ? Math.max(...mins) : null;
  const maxCents = maxes.length ? Math.min(...maxes) : null;
  const priced = minCents !== null || maxCents !== null;

  const matches = listings.filter(
    (l) =>
      inPriceRange(l.priceCents, minCents, maxCents) &&
      matchesWords(search.words, [
        l.title,
        l.description,
        l.category,
        l.author.handle,
        l.author.displayName,
        l.type === "shop" ? l.shopName : null,
      ]),
  );
  const visible = category ? matches.filter((l) => l.category === category) : matches;
  // sellers can skip the category, so say when that is what hides a match
  const uncategorized = category ? matches.filter((l) => !l.category).length : 0;

  // Apps have no price or category, so they only answer a plain word search.
  const appMatches =
    search.words.length > 0 && !priced && !category
      ? apps.filter((a) =>
          matchesWords(search.words, [a.title, a.description, a.author.handle, a.author.displayName]),
        )
      : [];

  // Only offer categories that have something in them, plus the chosen one.
  const categories = [
    ...new Set([...listings.map((l) => l.category), category].filter((c): c is string => !!c)),
  ].sort((a, b) => Number(a === "other") - Number(b === "other") || a.localeCompare(b));

  const filtering = search.words.length > 0 || priced || !!category;
  const range = [
    minCents !== null && `from ${formatPrice(minCents)}`,
    maxCents !== null && `up to ${formatPrice(maxCents)}`,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-10">
      <h1 className="font-display text-heading text-ink sm:text-display">For sale at UCSC</h1>

      {listings.length > 0 && (
        <div className="mt-4 flex flex-col gap-3">
          {categories.length > 0 && (
            <div
              role="group"
              aria-label="Category"
              className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0"
            >
              {["", ...categories].map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={category === c}
                  onClick={() => setSearchParams({ category: c })}
                  className={chipClass(category === c)}
                >
                  {c || "All"}
                </button>
              ))}
            </div>
          )}
          <div role="group" aria-label="Price" className="flex items-center gap-2">
            <PriceInput param="min" label="Min" value={min} />
            <span className="text-meta text-text-secondary">to</span>
            <PriceInput param="max" label="Max" value={max} />
          </div>
        </div>
      )}

      {listings.length > 0 && (
        <p role="status" className="mt-4 text-meta text-text-secondary">
          {visible.length} {visible.length === 1 ? "listing" : "listings"}
          {range && ` ${range}`} · Newest first
          {filtering && (
            <>
              {" · "}
              <button
                type="button"
                onClick={() => setSearchParams({ q: "", category: "", min: "", max: "" })}
                className="font-semibold text-link-blue hover:underline"
              >
                Clear all
              </button>
            </>
          )}
        </p>
      )}

      {visible.length > 0 ? (
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
          {visible.map((l) => (
            <ListingTile key={l.id} listing={l} />
          ))}
        </div>
      ) : (
        <div className="mt-6 rounded-card border-2 border-dashed border-border-soft bg-cream p-8 text-center">
          <p className="font-display text-card-title text-ink">
            {listings.length === 0 ? "Nothing for sale yet" : "Nothing matches that yet"}
          </p>
          <p className="mt-1 text-body text-text-secondary">
            {listings.length === 0
              ? "Be the first to clear out your dorm."
              : "Try fewer words or a wider price range."}
          </p>
          {listings.length === 0 && (
            <Link
              href="/sell"
              className="mt-4 inline-flex rounded-btn border-2 border-ink bg-gold px-4 py-2 font-sans text-meta font-semibold text-ink shadow-resting transition-shadow hover:bg-gold-hover hover:shadow-elevated"
            >
              Sell something
            </Link>
          )}
        </div>
      )}

      {uncategorized > 0 && (
        <p className="mt-4 text-meta text-text-secondary">
          {uncategorized} more {uncategorized === 1 ? "match has" : "matches have"} no category.{" "}
          <button
            type="button"
            onClick={() => setSearchParams({ category: "" })}
            className="font-semibold text-link-blue hover:underline"
          >
            Search all categories
          </button>
        </p>
      )}

      {appMatches.length > 0 && (
        <section className="mt-8">
          <h2 className="font-display text-card-title text-ink">Apps on the Beta Board</h2>
          <ul className="mt-3 flex flex-col gap-2">
            {appMatches.map((a) => (
              <li key={a.id}>
                <Link
                  href={`/p/${a.id}`}
                  className="block rounded-btn border-2 border-border-soft bg-card px-4 py-3 hover:border-ink"
                >
                  <span className="text-body font-semibold text-ink">{a.title}</span>
                  <span className="block truncate text-meta text-text-secondary">{a.description}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
