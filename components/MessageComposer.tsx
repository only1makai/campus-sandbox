"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { MapPin, SendHorizontal } from "lucide-react";
import { sendMessage } from "@/app/actions/requests";
import { attempt } from "@/lib/attempt";
import MeetupSpots from "@/components/MeetupSpots";
import { tapPress, transitionFast } from "@/lib/motion";

/**
 * Thread composer. Disabled when the request is closed (declined/expired) or either person blocked the other. On
 * success, refreshes the server component so the sender sees their message even
 * if the live connection is down.
 */
export default function MessageComposer({
  requestId,
  closed,
  blocked,
}: {
  requestId: string;
  closed?: boolean;
  /** either person blocked the other */
  blocked?: boolean;
}) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [showSpots, setShowSpots] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, startT] = useTransition();

  if (closed || blocked) {
    return (
      <p className="rounded-btn border-2 border-border-soft bg-cream px-3 py-2 text-meta text-text-secondary">
        {closed
          ? "This request is closed — no more messages can be sent."
          : "You can't message each other."}
      </p>
    );
  }

  const submit = () => {
    setError(null);
    startT(async () => {
      const result = await attempt(() => sendMessage(requestId, body));
      if (!result.ok) {
        if (result.reason === "auth_required") {
          router.push(`/login?next=/requests/${requestId}`);
          return;
        }
        setError(result.message ?? "Something went wrong.");
        return;
      }
      setBody("");
      router.refresh();
    });
  };

  // Adds to whatever is already typed, and never sends by itself.
  const suggest = (spot: string) => {
    setBody((typed) => `${typed.trimEnd()} Want to meet outside ${spot}?`.trimStart().slice(0, 1000));
    setShowSpots(false);
  };

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {error && (
        <p role="alert" className="rounded-chip border-2 border-ink bg-tomato px-2 py-1 text-meta font-semibold text-white">
          {error}
        </p>
      )}
      <button
        type="button"
        aria-expanded={showSpots}
        onClick={() => setShowSpots((open) => !open)}
        className="-my-1 flex min-h-11 items-center gap-1 self-start text-meta font-semibold text-link-blue hover:underline"
      >
        <MapPin size={14} /> {showSpots ? "Hide meetup spots" : "Suggest a meetup spot"}
      </button>
      {showSpots && <MeetupSpots onPick={suggest} />}
      <div className="flex items-end gap-2">
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={2}
          maxLength={1000}
          aria-label="Message"
          placeholder="Write a message…"
          className="min-w-0 flex-1 rounded-btn border-2 border-ink bg-cream p-2 text-body text-ink placeholder:text-text-faint focus:bg-card focus:outline-none"
        />
        <motion.button
          type="submit"
          disabled={busy || body.trim().length < 1}
          whileTap={tapPress}
          transition={transitionFast}
          className="flex shrink-0 items-center gap-1.5 rounded-btn border-2 border-ink bg-gold px-4 py-2.5 font-sans text-meta font-semibold text-ink shadow-resting transition-shadow hover:shadow-elevated hover:bg-gold-hover active:bg-gold-active disabled:opacity-60"
        >
          <SendHorizontal size={15} />
          {busy ? "…" : "Send"}
        </motion.button>
      </div>
    </form>
  );
}
