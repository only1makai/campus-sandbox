import type { Metadata } from "next";
import type { MarketPost, SellerRating } from "@/types";
import Landing from "@/components/Landing";
import { getCurrentUser } from "@/lib/identity";
import {
  fetchApps,
  fetchShopPosts,
  fetchThriftFeed,
  getSellerRating,
} from "@/lib/queries";

// Real posts, always live — never a build-time snapshot.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Campus Sandbox — for verified UCSC students",
  description: "Buy and sell with other Slugs. Used stuff, handmade goods, and apps to try.",
};

const CONTACT_EMAIL = "hello@campussandbox.club";

export default async function LandingPage() {
  const [apps, shop, thrift, user] = await Promise.all([
    fetchApps(),
    fetchShopPosts(),
    fetchThriftFeed(),
    getCurrentUser(),
  ]);

  // §1 leads with secondhand, then storefronts, capped at 4 (no padding).
  const shopPreview = shop.slice(0, 3);
  const market: MarketPost[] = [...thrift.slice(0, 3), ...shopPreview].slice(0, 4);

  // Seller star aggregates for the shop cards (anon RPC; display only).
  const ratingEntries = await Promise.all(
    shopPreview.map(
      async (s) => [s.author.id, await getSellerRating(s.author.id)] as const,
    ),
  );
  const ratings: Record<string, SellerRating> = Object.fromEntries(ratingEntries);

  return (
    <Landing
      apps={apps.slice(0, 3)}
      market={market}
      ratings={ratings}
      makerRows={shopPreview}
      contactEmail={CONTACT_EMAIL}
      loggedIn={user !== null}
    />
  );
}
