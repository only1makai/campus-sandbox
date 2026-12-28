"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { ChevronRight, PackageCheck } from "lucide-react";
import { listBuyers, markSold, markThriftSold, type RequestResult } from "@/app/actions/requests";
import { attempt } from "@/lib/attempt";
import SellerBadge from "@/components/SellerBadge";
import { tapPress, transitionFast } from "@/lib/motion";
import type { Buyer } from "@/types";

const ROW =
  "flex w-full items-center justify-between gap-2 rounded-btn border-2 border-ink bg-card px-3 py-2 text-left transition-colors hover:bg-paper disabled:opacity-60";

/**
 * Seller-only: tap Sold, then tap who bought it. Naming a buyer completes their
 * request and asks them for a rating. The second tap is also the confirmation,
 * because a sale can't be undone.
 *
 * A chat already knows who might have bought it and passes `buyers`. A listing
 * card doesn't, so it looks them up on the first tap.
 */
export default function SoldPicker({
  postId,
  buyers: knownBuyers,
  allowOther,
  primary = false,
}: {
  postId: string;
  buyers?: Buyer[];
  /** offer "Someone else", for a one-time item sold outside the app's chats */
  allowOther: boolean;
  primary?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState<Buyer[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, startT] = useTransition();
  const buyers = knownBuyers ?? found;

  const start = () => {
    setError(null);
    if (knownBuyers) {
      setOpen(true);
      return;
    }
    startT(async () => {
      const result = await attempt(() => listBuyers(postId));
      if (!result.ok) {
        setError(result.message ?? "Something went wrong.");
        return;
      }
      setFound(result.buyers);
      setOpen(true);
    });
  };

  const sell = (action: () => Promise<RequestResult>) => {
    setError(null);
    startT(async () => {
      const result = await attempt(action);
      if (!result.ok) {
        setError(result.message ?? "Something went wrong.");
        return;
      }
      setOpen(false);
      router.refresh();
    });
  };

  return (
    <div>
      {open ? (
        <div data-open className="rounded-card border-2 border-ink bg-cream p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-meta font-semibold text-ink">Who bought it?</p>
            <button
              type="button"
              onClick={() => setOpen(false)}
              disabled={busy}
              className="px-2 py-1 text-meta font-semibold text-text-secondary hover:text-ink"
            >
              Cancel
            </button>
          </div>
          <div className="mt-2 flex max-h-64 flex-col gap-2 overflow-y-auto">
            {buyers.map((buyer) => (
              <button
                key={buyer.requestId}
                type="button"
                disabled={busy}
                onClick={() => sell(() => markSold(buyer.requestId))}
                className={ROW}
              >
                <SellerBadge profile={buyer.profile} />
                <span className="flex shrink-0 items-center gap-1 text-meta text-text-faint">
                  @{buyer.profile.handle}
                  <ChevronRight size={15} />
                </span>
              </button>
            ))}
            {allowOther && (
              <button
                type="button"
                disabled={busy}
                onClick={() => sell(() => markThriftSold(postId))}
                className={ROW}
              >
                <span className="whitespace-nowrap text-meta font-bold text-ink">Someone else</span>
                <span className="whitespace-nowrap text-meta text-text-faint">No rating</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <motion.button
          type="button"
          onClick={start}
          disabled={busy}
          whileTap={tapPress}
          transition={transitionFast}
          className={`flex w-full items-center justify-center gap-1.5 rounded-btn border-2 border-ink px-3 py-2 font-sans text-meta font-semibold shadow-resting transition-shadow hover:shadow-elevated disabled:opacity-60 ${
            primary ? "bg-live-green text-white" : "bg-card text-ink hover:bg-paper"
          }`}
        >
          <PackageCheck size={15} />
          {busy ? "…" : "Sold"}
        </motion.button>
      )}
      {error && (
        <p role="alert" className="mt-1 rounded-chip border-2 border-ink bg-tomato px-2 py-1 text-meta font-semibold text-white">
          {error}
        </p>
      )}
    </div>
  );
}
