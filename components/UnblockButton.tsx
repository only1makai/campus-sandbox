"use client";

import { useState, useTransition } from "react";
import { setBlocked } from "@/app/actions/safety";
import { attempt } from "@/lib/attempt";

export default function UnblockButton({ userId, name }: { userId: string; name: string }) {
  const [failed, setFailed] = useState(false);
  const [busy, startT] = useTransition();
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => startT(async () => setFailed(!(await attempt(() => setBlocked(userId, false))).ok))}
      aria-label={`Unblock ${name}`}
      className="min-h-11 shrink-0 text-meta font-semibold text-link-blue hover:underline disabled:opacity-60"
    >
      {failed ? "Try again" : "Unblock"}
    </button>
  );
}
