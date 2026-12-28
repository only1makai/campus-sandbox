"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { Bookmark } from "lucide-react";
import { saveSearch } from "@/app/actions/saved-searches";
import { attempt } from "@/lib/attempt";
import { tapPress, transitionFast } from "@/lib/motion";

const buttonClass =
  "inline-flex items-center gap-1.5 rounded-btn border-2 border-ink bg-card px-3 py-1.5 font-sans text-meta font-semibold text-ink shadow-resting transition-shadow hover:bg-paper hover:shadow-elevated disabled:opacity-60";

/** Saves the feed's current search. `query` is the feed's query string. */
export default function SaveSearchButton({
  query,
  isAuthed,
}: {
  query: string;
  isAuthed: boolean;
}) {
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, startT] = useTransition();

  if (!isAuthed) {
    return (
      <Link href={`/login?next=${encodeURIComponent(`/?${query}`)}`} className={`mt-3 ${buttonClass}`}>
        <Bookmark size={15} />
        Sign in to save this search
      </Link>
    );
  }

  if (saved) {
    return (
      <p role="status" className="mt-3 py-1.5 text-meta font-semibold text-ink">
        Search saved.{" "}
        <Link href="/saved" className="text-link-blue hover:underline">
          See saved searches
        </Link>
      </p>
    );
  }

  return (
    <div className="mt-3">
      <motion.button
        type="button"
        disabled={busy}
        whileTap={tapPress}
        transition={transitionFast}
        onClick={() => {
          setError(null);
          startT(async () => {
            const result = await attempt(() => saveSearch(query));
            if (result.ok) setSaved(true);
            else setError(result.message);
          });
        }}
        className={buttonClass}
      >
        <Bookmark size={15} />
        {busy ? "Saving…" : "Save this search"}
      </motion.button>
      {error && (
        <p role="alert" className="mt-2 text-meta font-semibold text-tomato">
          {error}
        </p>
      )}
    </div>
  );
}
