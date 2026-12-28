"use client";

import { useState, useTransition } from "react";
import { X } from "lucide-react";
import { deleteSavedSearch } from "@/app/actions/saved-searches";
import { attempt } from "@/lib/attempt";

export default function RemoveSearchButton({ id, label }: { id: string; label: string }) {
  const [failed, setFailed] = useState(false);
  const [busy, startT] = useTransition();
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => startT(async () => setFailed(!(await attempt(() => deleteSavedSearch(id))).ok))}
      aria-label={`Remove ${label}`}
      className="flex shrink-0 items-center gap-1 rounded-btn p-3 text-meta font-semibold text-text-secondary hover:text-ink disabled:opacity-60"
    >
      {failed && "Try again"}
      <X size={18} />
    </button>
  );
}
