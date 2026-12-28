"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { markRequestRead } from "@/app/actions/alerts";
import { useUnread } from "@/components/UnreadProvider";
import { supabaseBrowser } from "@/lib/supabase/browser";
import type { RequestMessage, RequestStatus } from "@/types";
import type { RequestMessageRow } from "@/types/supabase";

/**
 * The messages in a chat, updated live. The server renders the history; new
 * rows arrive over Supabase Realtime, which applies the same buyer-or-seller
 * read policy as the page itself.
 *
 * Phones drop the connection when the screen locks, so coming back to the chat
 * or reconnecting also refreshes from the server. That catches anything missed,
 * including a status change.
 */
export default function ChatMessages({
  requestId,
  userId,
  status,
  sellerName,
  history,
}: {
  requestId: string;
  userId: string;
  status: RequestStatus;
  sellerName: string;
  history: RequestMessage[];
}) {
  const router = useRouter();
  const { refreshUnread } = useUnread();
  const [live, setLive] = useState<RequestMessage[]>([]);
  const [reconnecting, setReconnecting] = useState(false);
  const opened = useRef(false);

  useEffect(() => {
    const supabase = supabaseBrowser();
    let cancelled = false;

    const channel = supabase.channel(`chat:${requestId}`).on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "request_messages",
        filter: `request_id=eq.${requestId}`,
      },
      (payload) => {
        const row = payload.new as RequestMessageRow;
        const message: RequestMessage = {
          id: row.id,
          senderId: row.sender_id,
          body: row.body,
          kind: row.kind ?? "text",
          createdAt: row.created_at,
          mine: row.sender_id === userId,
        };
        setLive((seen) => (seen.some((m) => m.id === row.id) ? seen : [...seen, message]));
        // The sale changed the rest of the page too: it now asks for a rating.
        if (row.kind === "sold") router.refresh();
      },
    );

    // Covers messages sent between the page render and the listener starting.
    // "SUBSCRIBED" is too early for that: after a quiet spell, the database
    // listener can take seconds longer, and a sale in that gap would be missed.
    channel.on("system", {}, (message) => {
      if (!cancelled && message.extension === "postgres_changes") router.refresh();
    });

    // The session has to be on the socket before joining, or the read policy
    // sees a signed-out visitor and sends nothing.
    supabase.realtime.setAuth().then(() => {
      if (cancelled) return;
      channel.subscribe((status) => {
        if (cancelled) return;
        setReconnecting(status !== "SUBSCRIBED");
      });
    });

    const onVisible = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      supabase.removeChannel(channel);
    };
  }, [requestId, userId, router]);

  const known = new Set(history.map((m) => m.id));
  const messages = [...history, ...live.filter((m) => !known.has(m.id))];
  const last = messages.at(-1);
  const lastId = last?.id;
  const lastIsMine = last?.mine ?? false;

  // Open at the newest message and follow the conversation, but don't pull
  // someone away from older messages they've scrolled up to read. A status change
  // counts too, because it adds the rating card under the messages.
  useEffect(() => {
    const { scrollHeight } = document.documentElement;
    const nearEnd = scrollHeight - window.scrollY - window.innerHeight < 300;
    if (!opened.current || lastIsMine || nearEnd) window.scrollTo(0, scrollHeight);
    opened.current = true;
  }, [lastId, lastIsMine, status]);

  // Read means it was on screen: a chat left open in a background tab still
  // counts as unread, so the alert goes out.
  useEffect(() => {
    if (!lastId) return;
    const markRead = () => {
      if (document.visibilityState !== "visible") return;
      markRequestRead(requestId, lastId).then(refreshUnread, () => {});
    };
    markRead();
    document.addEventListener("visibilitychange", markRead);
    return () => document.removeEventListener("visibilitychange", markRead);
  }, [requestId, lastId, refreshUnread]);

  return (
    <div className="mt-3 flex flex-1 flex-col gap-2">
      <div role="log" aria-label="Messages" className="flex flex-col gap-2">
        {messages.length === 0 ? (
          <p className="text-body text-text-faint">No messages yet.</p>
        ) : (
          messages.map((m) =>
            m.kind === "sold" ? (
              <p
                key={m.id}
                className="py-1 text-center text-meta font-semibold text-text-secondary"
              >
                {m.mine ? "You" : sellerName} marked this as sold.
              </p>
            ) : (
              <div key={m.id} className={`flex ${m.mine ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[80%] rounded-card border-2 border-ink px-3 py-2 shadow-resting ${
                    m.mine ? "bg-gold text-ink" : "bg-cream text-ink"
                  }`}
                >
                  <p className="whitespace-pre-wrap break-words text-body">
                    {/* color and side are the only other clue to who wrote it */}
                    <span className="sr-only">{m.mine ? "You: " : "Them: "}</span>
                    {m.body}
                  </p>
                </div>
              </div>
            ),
          )
        )}
      </div>
      {reconnecting && (
        <p className="text-meta text-text-faint">Reconnecting. New messages may be delayed.</p>
      )}
    </div>
  );
}
