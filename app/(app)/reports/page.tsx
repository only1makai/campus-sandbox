import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import AlertsCard from "@/components/AlertsCard";
import ResolveReportButton from "@/components/ResolveReportButton";
import { getCurrentUser } from "@/lib/identity";
import { fetchOpenReportCount, fetchOpenReports } from "@/lib/queries";
import { REPORT_REASONS } from "@/lib/reports";

export const dynamic = "force-dynamic";

const when = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Los_Angeles",
});

function Person({ handle }: { handle: string | null }) {
  if (!handle) return <>a deleted account</>;
  return (
    <Link href={`/u/${handle}`} className="font-semibold text-link-blue hover:underline">
      @{handle}
    </Link>
  );
}

/** Reports waiting for review. Moderators only (migration 030); anyone else gets
 *  the same page as a wrong address. */
export default async function ReportsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if ((await fetchOpenReportCount()) === null) notFound();

  const reports = await fetchOpenReports();

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-12">
      <h1 className="font-display text-display text-ink">Reports</h1>
      <p className="mt-1 text-body text-text-secondary">
        Oldest first. A reported chat is kept, and you can read it here, until you mark it reviewed.
      </p>
      <AlertsCard prompt="Get an alert for new reports and messages when the app is closed." />

      {reports.length === 0 ? (
        <p className="mt-10 rounded-card border-2 border-dashed border-border-soft bg-cream p-10 text-center font-display text-heading text-ink">
          Nothing to review
        </p>
      ) : (
        <ul className="mt-6 flex flex-col gap-4">
          {reports.map((r) => (
            <li key={r.id} className="rounded-card border-2 border-ink bg-card p-4 shadow-resting">
              <h2 className="font-display text-card-title text-ink">{REPORT_REASONS[r.reason]}</h2>
              <p className="mt-1 text-meta text-text-secondary">
                <Person handle={r.reporterHandle} /> reported <Person handle={r.reportedHandle} /> ·{" "}
                {when.format(new Date(r.createdAt))}
              </p>
              {r.post && (
                <p className="mt-1 text-meta text-text-secondary">
                  Listing:{" "}
                  <Link href={`/p/${r.post.id}`} className="font-semibold text-link-blue hover:underline">
                    {r.post.title}
                  </Link>
                </p>
              )}
              {r.details && (
                <p className="mt-2 whitespace-pre-wrap break-words text-body text-ink">{r.details}</p>
              )}
              {r.messages && (
                <details className="mt-3 rounded-btn border-2 border-border-soft bg-cream px-3 py-2">
                  <summary className="cursor-pointer text-meta font-semibold text-ink">
                    Read the chat ({r.messages.length})
                  </summary>
                  <ol className="mt-2 flex flex-col gap-2">
                    {r.messages.map((m) => (
                      <li key={m.id} className="break-words text-body text-ink">
                        <span className="text-meta text-text-secondary">
                          @{m.senderHandle} · {when.format(new Date(m.createdAt))}
                        </span>
                        <span className="block whitespace-pre-wrap">{m.body}</span>
                      </li>
                    ))}
                  </ol>
                </details>
              )}
              <div className="mt-3">
                <ResolveReportButton id={r.id} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
