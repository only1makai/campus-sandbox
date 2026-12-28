import Link from "next/link";

/** The page for a link that leads nowhere: a typo, or a listing taken down. */
export default function NotFoundCard() {
  return (
    <main className="flex flex-1 items-center justify-center px-6 py-16">
      <div className="w-full max-w-md rounded-card border-2 border-ink bg-card p-8 text-center shadow-resting">
        <h1 className="font-display text-heading text-ink">Nothing here</h1>
        <p className="mt-2 text-body text-text-secondary">
          The link may be mistyped, or what it pointed to was taken down.
        </p>
        <Link
          href="/"
          className="mt-4 inline-flex items-center justify-center rounded-btn border-2 border-ink bg-gold px-4 py-2 font-sans text-meta font-semibold text-ink shadow-resting transition-shadow hover:bg-gold-hover hover:shadow-elevated"
        >
          See what&rsquo;s for sale
        </Link>
      </div>
    </main>
  );
}
