import MarketHome from "@/components/MarketHome";
import { fetchApps, fetchForSale } from "@/lib/queries";

// Live feed — always render from the database, never a build-time snapshot.
export const dynamic = "force-dynamic";

export default async function Home() {
  // Apps aren't in the feed; they're here so search covers the Beta Board too.
  const [listings, apps] = await Promise.all([fetchForSale(), fetchApps()]);
  return <MarketHome listings={listings} apps={apps} />;
}
