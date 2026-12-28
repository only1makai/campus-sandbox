"use client";

import Link from "next/link";
import UnreadBadge from "@/components/UnreadBadge";
import { useUnread } from "@/components/UnreadProvider";
import { usePathname } from "next/navigation";
import { Radar, ShoppingBag, Store, MessageSquare, User } from "lucide-react";

/** Bottom tab bar for mobile — the Sidebar is desktop-only (md+). */
export default function MobileNav({ youHref }: { youHref: string }) {
  const pathname = usePathname();
  const { unread } = useUnread();

  const items = [
    { href: "/", label: "Market", icon: ShoppingBag, match: (p: string) => p === "/" },
    { href: "/market", label: "Storefronts", icon: Store, match: (p: string) => p === "/market" },
    { href: "/beta", label: "Beta Board", icon: Radar, match: (p: string) => p === "/beta" },
    {
      href: "/requests",
      label: "Requests",
      icon: MessageSquare,
      match: (p: string) => p.startsWith("/requests"),
    },
    { href: youHref, label: "You", icon: User, match: (p: string) => p.startsWith("/u/") },
  ];

  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 flex border-t-2 border-ink bg-cream md:hidden">
      {items.map((it) => {
        const Icon = it.icon;
        const active = it.match(pathname);
        return (
          <Link
            key={it.label}
            href={it.href}
            aria-current={active ? "page" : undefined}
            className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-semibold ${
              active ? "text-ink" : "text-text-secondary"
            }`}
          >
            <span className="relative">
              <Icon size={20} />
              {it.href === "/requests" && (
                <UnreadBadge count={unread} className="absolute -top-2 left-3" />
              )}
            </span>
            {it.label}
          </Link>
        );
      })}
    </nav>
  );
}
