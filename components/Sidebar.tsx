"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import UnreadBadge from "@/components/UnreadBadge";
import { useUnread } from "@/components/UnreadProvider";
import {
  Radar,
  Rocket,
  ArrowBigUp,
  Users,
  FlaskConical,
  Bookmark,
  ShoppingBag,
  Store,
  Tag,
  MessageSquare,
  LayoutDashboard,
  Flag,
} from "lucide-react";
import type { CurrentUser } from "@/types";
import SignInLink from "@/components/SignInLink";

function NavLink({
  href,
  icon,
  label,
  active,
  badge = 0,
}: {
  href: string;
  icon: React.ReactNode;
  label: string;
  active: boolean;
  badge?: number;
}) {
  return (
    <Link
      href={href}
      className={`flex items-center gap-3 rounded-btn px-3 py-2 text-body font-semibold transition-colors ${
        active ? "bg-card text-ink shadow-resting" : "text-text-secondary hover:bg-cream hover:text-ink"
      }`}
    >
      {icon}
      {label}
      <UnreadBadge count={badge} className="ml-auto" />
    </Link>
  );
}

/** Not built yet — shown for visual completeness, honestly non-functional.
 *  No fake data behind these. */
function ComingSoonRow({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <div className="flex cursor-not-allowed items-center gap-3 rounded-btn border border-dashed border-border-soft px-3 py-2 text-body text-text-faint">
      {icon}
      {label}
      <span className="ml-auto text-[11px] font-semibold uppercase tracking-wide">Soon</span>
    </div>
  );
}

export default function Sidebar({ user }: { user: CurrentUser | null }) {
  const pathname = usePathname();
  const { unread, reports } = useUnread();

  return (
    <aside className="hidden w-64 shrink-0 flex-col gap-1 border-r-2 border-ink bg-paper px-3 py-6 md:flex">
      <NavLink
        href="/"
        icon={<ShoppingBag size={18} />}
        label="Marketplace"
        active={pathname === "/"}
      />
      <NavLink
        href="/market"
        icon={<Store size={18} />}
        label="Storefronts"
        active={pathname === "/market"}
      />
      <NavLink
        href="/thrift"
        icon={<Tag size={18} />}
        label="Thrift"
        active={pathname === "/thrift"}
      />
      <NavLink
        href="/beta"
        icon={<Radar size={18} />}
        label="Beta Board"
        active={pathname === "/beta"}
      />

      <div className="my-3 border-t border-border-soft" />

      {user ? (
        <>
          <NavLink
            href="/studio"
            icon={<LayoutDashboard size={18} />}
            label="Studio"
            active={pathname.startsWith("/studio")}
          />
          <NavLink
            href="/ships"
            icon={<Rocket size={18} />}
            label="Your ships"
            active={pathname === "/ships"}
          />
          <NavLink
            href="/upvoted"
            icon={<ArrowBigUp size={18} />}
            label="Upvoted"
            active={pathname === "/upvoted"}
          />
          <NavLink
            href="/requests"
            icon={<MessageSquare size={18} />}
            label="Requests"
            active={pathname.startsWith("/requests")}
            badge={unread}
          />
          <NavLink
            href="/saved"
            icon={<Bookmark size={18} />}
            label="Saved searches"
            active={pathname === "/saved"}
          />
          {reports !== null && (
            <NavLink
              href="/reports"
              icon={<Flag size={18} />}
              label="Reports"
              active={pathname === "/reports"}
              badge={reports}
            />
          )}
          <ComingSoonRow icon={<Users size={18} />} label="Following" />
          <ComingSoonRow icon={<FlaskConical size={18} />} label="Testing" />
        </>
      ) : (
        <p className="px-3 text-meta text-text-faint">
          <SignInLink className="font-semibold text-link-blue hover:underline" />{" "}
          to see your ships, upvotes, and more.
        </p>
      )}
    </aside>
  );
}
