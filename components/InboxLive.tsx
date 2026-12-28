"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useUnread } from "@/components/UnreadProvider";
import { supabaseBrowser } from "@/lib/supabase/browser";

/**
 * Refreshes the inbox when a message arrives in any of the student's chats. The
 * read policy on request_messages decides which inserts reach this browser.
 */
export default function InboxLive() {
  const router = useRouter();
  const { refreshUnread } = useUnread();

  useEffect(() => {
    const supabase = supabaseBrowser();
    let cancelled = false;
    const refresh = () => {
      if (cancelled || document.visibilityState !== "visible") return;
      router.refresh();
      refreshUnread();
    };
    const channel = supabase
      .channel("inbox")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "request_messages" },
        refresh,
      );
    supabase.realtime.setAuth().then(() => {
      if (!cancelled) channel.subscribe();
    });
    document.addEventListener("visibilitychange", refresh);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", refresh);
      supabase.removeChannel(channel);
    };
  }, [router, refreshUnread]);

  return null;
}
