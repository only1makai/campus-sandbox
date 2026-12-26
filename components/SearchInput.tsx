"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import { setSearchParams } from "@/lib/url";

/**
 * Header search. Results always show on the home feed, which covers every
 * listing plus the Beta Board: on home it filters as you type, anywhere else it
 * goes there on Enter, so a half-filled form isn't lost to a stray keystroke.
 *
 * Keyed by path so the box picks up the new page's `q` after each navigation.
 */
export default function SearchInput() {
  const pathname = usePathname();
  return <SearchBox key={pathname} onHome={pathname === "/"} />;
}

function SearchBox({ onHome }: { onHome: boolean }) {
  const router = useRouter();
  const query = useSearchParams().get("q") ?? "";
  // what's being typed; null means "show what the URL says"
  const [draft, setDraft] = useState<string | null>(null);

  useEffect(() => {
    if (!onHome || draft === null) return;
    const timer = setTimeout(() => setSearchParams({ q: draft }), 200);
    return () => clearTimeout(timer);
  }, [draft, onHome]);

  const submit = () => {
    const text = (draft ?? query).trim();
    if (onHome) setSearchParams({ q: text });
    else if (text) router.push(`/?q=${encodeURIComponent(text)}`);
  };

  return (
    <form
      role="search"
      className="relative w-full max-w-md"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Search
        size={16}
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-faint"
      />
      <input
        type="search"
        enterKeyHint="search"
        value={draft ?? query}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (!onHome || draft === null) return;
          submit();
          setDraft(null);
        }}
        placeholder="Desk under $50"
        aria-label="Search everything"
        className="w-full rounded-btn border-2 border-border-soft bg-cream py-2 pl-9 pr-3 text-body text-ink placeholder:text-text-faint focus:border-ink focus:bg-card focus:outline-none"
      />
    </form>
  );
}
