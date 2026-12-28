"use client";

import { useState, useTransition } from "react";
import { resolveReport } from "@/app/actions/safety";
import { attempt } from "@/lib/attempt";
import { useUnread } from "@/components/UnreadProvider";

export default function ResolveReportButton({ id }: { id: string }) {
  const { refreshUnread } = useUnread();
  const [error, setError] = useState<string | null>(null);
  const [busy, startT] = useTransition();
  return (
    <div>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          startT(async () => {
            const result = await attempt(() => resolveReport(id));
            setError(result.ok ? null : result.message);
            refreshUnread();
          })
        }
        className="rounded-btn border-2 border-ink bg-gold px-3 py-2 font-sans text-meta font-semibold text-ink shadow-resting transition-shadow hover:bg-gold-hover hover:shadow-elevated disabled:opacity-60"
      >
        {busy ? "Saving…" : "Mark reviewed"}
      </button>
      {error && <p role="alert" className="mt-1 text-meta font-semibold text-tomato">{error}</p>}
    </div>
  );
}
