import Link from "next/link";
import type { MarketPost } from "@/types";
import DemoBadge from "@/components/DemoBadge";
import { FILL } from "@/lib/colors";
import { formatPrice } from "@/lib/price";

/**
 * Home-feed tile: the photo, the price, the name. Requests, reviews and seller
 * ratings live one tap away on the detail view, so the feed stays easy to scan.
 */
export default function ListingTile({ listing }: { listing: MarketPost }) {
  const photo = listing.imageUrls?.[0];
  const detail =
    listing.type === "shop"
      ? (listing.shopName ?? `@${listing.author.handle}`)
      : [listing.condition, listing.locationLabel].filter(Boolean).join(" · ");

  return (
    <Link
      href={`/p/${listing.id}`}
      className="flex min-w-0 flex-col overflow-hidden rounded-card border-2 border-ink bg-card shadow-resting transition duration-150 hover:-translate-y-0.5 hover:shadow-elevated"
    >
      <div
        className={`relative flex aspect-square items-center justify-center p-3 ${
          photo ? "bg-cream" : FILL[listing.bannerColor]
        }`}
      >
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element -- Supabase Storage public URL
          <img
            src={photo}
            alt=""
            loading="lazy"
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <span
            aria-hidden
            className={
              listing.category
                ? "text-center text-meta font-semibold uppercase tracking-[0.14em] text-ink/60"
                : "font-display text-display uppercase text-ink/60"
            }
          >
            {listing.category ?? listing.title[0]}
          </span>
        )}
        {listing.isDemo && <DemoBadge className="absolute left-2 top-2" />}
      </div>

      <div className="min-w-0 p-3">
        <p className="font-display text-card-title text-ink">{formatPrice(listing.priceCents)}</p>
        <h2 className="line-clamp-2 text-body font-semibold leading-snug text-ink">{listing.title}</h2>
        {detail && <p className="mt-0.5 truncate text-meta text-text-secondary">{detail}</p>}
      </div>
    </Link>
  );
}
