"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  renewListing,
  takeDownListing,
  updateListing,
  type ManageResult,
} from "@/app/actions/posts";
import { attempt } from "@/lib/attempt";
import type { ShopPost, ThriftPost } from "@/types";

const inputClass =
  "w-full rounded-btn border-2 border-ink bg-cream px-3 py-2 text-body text-ink focus:bg-card focus:outline-none";
const buttonClass =
  "rounded-btn border-2 border-ink px-4 py-2 font-sans text-meta font-semibold text-ink shadow-resting transition-shadow hover:shadow-elevated disabled:opacity-60";

/**
 * The seller's controls for a listing that hasn't sold: change it, take it down,
 * or put it back up. The database checks ownership and limits (migration 031).
 */
export default function ListingEditor({
  post,
  forSale,
  daysLeft,
}: {
  post: ShopPost | ThriftPost;
  forSale: boolean;
  /** thrift only: days until it leaves the feed */
  daysLeft: number | null;
}) {
  const router = useRouter();
  const [title, setTitle] = useState(post.title);
  const [description, setDescription] = useState(post.description);
  const [price, setPrice] = useState((post.priceCents / 100).toFixed(2));
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, startT] = useTransition();

  const run = (action: () => Promise<ManageResult>, done: string) => {
    setNotice(null);
    setError(null);
    startT(async () => {
      const result = await attempt(action);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setNotice(done);
      router.refresh();
    });
  };

  return (
    <section className="mt-6 rounded-card border-2 border-ink bg-card p-6 shadow-resting">
      <h2 className="font-display text-card-title text-ink">Your listing</h2>
      <p className="mt-1 text-body text-text-secondary">
        {!forSale
          ? "It's not up right now. Only you can see it here."
          : daysLeft === null
            ? "It's up until you take it down."
            : `It's up for ${daysLeft} more ${daysLeft === 1 ? "day" : "days"}.`}
      </p>

      <form
        className="mt-4 flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => updateListing(post.id, { title, description, price }), "Changes saved.");
        }}
      >
        <label className="flex flex-col gap-1 text-meta font-semibold text-ink">
          Name
          <input
            className={inputClass}
            value={title}
            maxLength={80}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-meta font-semibold text-ink">
          Price (USD)
          <input
            className={inputClass}
            value={price}
            inputMode="decimal"
            onChange={(e) => setPrice(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-meta font-semibold text-ink">
          Description
          <textarea
            className={inputClass}
            value={description}
            rows={3}
            maxLength={post.type === "shop" ? 600 : 280}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy} className={`${buttonClass} bg-gold hover:bg-gold-hover`}>
            {busy ? "Saving…" : "Save changes"}
          </button>
          {(!forSale || post.type === "thrift") && (
            <button
              type="button"
              disabled={busy}
              onClick={() => run(() => renewListing(post.id), "It's up.")}
              className={`${buttonClass} bg-card hover:bg-paper`}
            >
              {post.type === "shop"
                ? "Put it back up"
                : forSale
                  ? "Restart the 21 days"
                  : "Put it back up for 21 days"}
            </button>
          )}
          {forSale && (
            <button
              type="button"
              disabled={busy}
              onClick={() => run(() => takeDownListing(post.id), "Taken down. You can put it back up.")}
              className={`${buttonClass} bg-card hover:bg-paper`}
            >
              Take it down
            </button>
          )}
        </div>
      </form>

      {notice && (
        <p role="status" className="mt-3 text-meta font-semibold text-ink">
          {notice}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="mt-3 rounded-chip border-2 border-ink bg-tomato px-3 py-2 text-meta font-semibold text-white"
        >
          {error}
        </p>
      )}
    </section>
  );
}
