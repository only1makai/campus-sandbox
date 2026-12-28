"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { X } from "lucide-react";
import { setRequestStatus } from "@/app/actions/requests";
import { attempt } from "@/lib/attempt";
import SoldPicker from "@/components/SoldPicker";
import { tapPress, transitionFast } from "@/lib/motion";
import type { Buyer, PostCategory } from "@/types";

/**
 * Seller-only controls on an open request: Sold or Decline. The database rejects
 * anyone but the seller marking it sold (migrations 024 and 028).
 *
 * A thrift item has one buyer, so once it has sold to someone (`soldTo`) only
 * Decline is left. A shop listing can sell again and again, so its picker holds
 * just this chat's buyer.
 */
export default function RequestActions({
  requestId,
  post,
  buyers,
  soldTo,
}: {
  requestId: string;
  post: { id: string; type: PostCategory };
  buyers: Buyer[];
  soldTo: string | null;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, startT] = useTransition();
  const oneTime = post.type === "thrift";

  const decline = () => {
    setError(null);
    startT(async () => {
      const result = await attempt(() => setRequestStatus(requestId, "declined"));
      if (!result.ok) {
        setError(result.message ?? "Something went wrong.");
        return;
      }
      router.refresh();
    });
  };

  // This chat's buyer goes first: they're the likeliest answer.
  const thisBuyer = buyers.filter((b) => b.requestId === requestId);
  const others = buyers.filter(
    (b) => b.requestId !== requestId && b.profile.id !== thisBuyer[0]?.profile.id,
  );

  return (
    <div className="flex flex-col gap-2">
      {soldTo && (
        <p className="text-meta font-semibold text-text-secondary">You sold this to {soldTo}.</p>
      )}
      <div className="flex items-start gap-2 has-[[data-open]]:flex-col has-[[data-open]]:items-stretch">
        {!soldTo && (
          <div className="min-w-0 flex-1">
            <SoldPicker
              postId={post.id}
              buyers={oneTime ? [...thisBuyer, ...others] : thisBuyer}
              allowOther={oneTime}
              primary
            />
          </div>
        )}
        <motion.button
          type="button"
          onClick={decline}
          disabled={busy}
          whileTap={tapPress}
          transition={transitionFast}
          className="flex items-center justify-center gap-1.5 rounded-btn border-2 border-ink bg-card px-3 py-2 font-sans text-meta font-semibold text-ink shadow-resting transition-shadow hover:shadow-elevated hover:bg-paper disabled:opacity-60"
        >
          <X size={15} />
          Decline
        </motion.button>
      </div>
      {error && (
        <p role="alert" className="rounded-chip border-2 border-ink bg-tomato px-2 py-1 text-meta font-semibold text-white">
          {error}
        </p>
      )}
    </div>
  );
}
