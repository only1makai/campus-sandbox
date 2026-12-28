"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { usePathname } from "next/navigation";

const POLL_MS = 60_000;

type Unread = {
  unread: number;
  /** reports waiting for review; null unless the student is a moderator */
  reports: number | null;
  refreshUnread: () => void;
};

const UnreadContext = createContext<Unread>({
  unread: 0,
  reports: null,
  refreshUnread: () => {},
});

export const useUnread = () => useContext(UnreadContext);

/**
 * Keeps the nav badge current. It checks on each page change, when the student
 * comes back to the app, and once a minute while it's on screen. It doesn't hold
 * a live connection: the free plan allows 200, and those are for open chats.
 */
export default function UnreadProvider({
  enabled,
  children,
}: {
  enabled: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [unread, setUnread] = useState(0);
  const [reports, setReports] = useState<number | null>(null);

  const refreshUnread = useCallback(() => {
    if (!enabled || document.visibilityState !== "visible") return;
    fetch("/api/unread")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data) return;
        setUnread(data.unread);
        setReports(data.reports);
      })
      .catch(() => {}); // offline: keep the last count
  }, [enabled]);

  useEffect(refreshUnread, [refreshUnread, pathname]);

  useEffect(() => {
    const timer = setInterval(refreshUnread, POLL_MS);
    document.addEventListener("visibilitychange", refreshUnread);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshUnread);
    };
  }, [refreshUnread]);

  return (
    <UnreadContext.Provider
      value={{ unread: enabled ? unread : 0, reports: enabled ? reports : null, refreshUnread }}
    >
      {children}
    </UnreadContext.Provider>
  );
}
