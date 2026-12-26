import Link from "next/link";
import { redirect } from "next/navigation";
import AlertsCard from "@/components/AlertsCard";
import RemoveSearchButton from "@/components/RemoveSearchButton";
import { getCurrentUser } from "@/lib/identity";
import { fetchSavedSearches } from "@/lib/queries";
import { describeSearch, searchHref } from "@/lib/search";

export const dynamic = "force-dynamic";

export default async function SavedPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const searches = await fetchSavedSearches();

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-12">
      <h1 className="font-display text-display text-ink">Saved searches</h1>
      <p className="mt-1 text-body text-text-secondary">Tap one to see what&rsquo;s for sale now.</p>
      <AlertsCard prompt="Get an alert when a new listing matches, and for new messages." />

      {searches.length === 0 ? (
        <div className="mt-10 rounded-card border-2 border-dashed border-border-soft bg-cream p-10 text-center">
          <p className="font-display text-heading text-ink">Nothing saved yet</p>
          <p className="mt-1 text-body text-text-secondary">
            Search for something like &ldquo;PS5 under $300&rdquo;, then tap Save this search.
          </p>
          <Link
            href="/"
            className="mt-4 inline-flex rounded-btn border-2 border-ink bg-gold px-4 py-2 font-sans text-meta font-semibold text-ink shadow-resting transition-shadow hover:bg-gold-hover hover:shadow-elevated"
          >
            Browse Marketplace
          </Link>
        </div>
      ) : (
        <ul className="mt-6 flex flex-col gap-3">
          {searches.map((s) => {
            const label = describeSearch(s);
            return (
              <li
                key={s.id}
                className="flex items-center rounded-card border-2 border-ink bg-card shadow-resting transition-shadow hover:shadow-elevated"
              >
                <Link href={searchHref(s)} className="min-w-0 flex-1 py-3 pl-4">
                  <span className="block break-words font-display text-card-title text-ink">{label}</span>
                  {s.category && (
                    // sellers can skip the category (migration 025)
                    <span className="mt-0.5 block text-meta text-text-secondary">
                      Skips listings with no category
                    </span>
                  )}
                </Link>
                <RemoveSearchButton id={s.id} label={label} />
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
