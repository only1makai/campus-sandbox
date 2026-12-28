# Campus Sandbox

A marketplace for UC Santa Cruz students, built around one question: how do you know who you're buying from?

**It's in progress and hasn't launched.** The code on `main` is deployed at [campussandbox.club](https://www.campussandbox.club), but it hasn't been opened up to students yet, so this README has no user or sales numbers. The storefronts and apps marked as examples there are sample data.

| Browse everything for sale | Pick who bought it, then they rate you |
|---|---|
| <img src="docs/screenshots/marketplace-home-after.png" alt="The marketplace on a phone, with categories, a price filter and two listings" height="420"> | <img src="docs/screenshots/sold-then-rate-after.png" alt="Two phone screens: a seller choosing which person bought a loveseat, and the buyer rating the seller" height="420"> |

*Screens from a local copy with test accounts and made-up listings.*

## What it does

- **One home feed:** search everything for sale, filter by price and category, and save a search such as "PS5 under $300".
- **Secondhand:** list a used item with a photo, a price and a name. Listings expire after 21 days, always run newest first, and can't be ranked up.
- **Storefronts:** students who sell regularly get a shop page, reviews and a seller dashboard.
- **Beta Board:** students post apps they've built and find classmates to test them.
- **Live chat:** a buyer messages a seller about a listing. Only those two can read the chat, and it's deleted 48 hours after the sale or after 14 quiet days.
- **Sold, then rate:** the seller picks who bought the item, and that buyer can rate them from 1 to 5 stars, once.
- **Safety:** students can report a chat, listing or person, block someone, and suggest a campus meetup spot. A reported chat is kept, and a moderator can read it, until it's reviewed.

## What's live and what isn't

As of December 28, 2026, everything above is on `main`, which Vercel deploys to the site. These parts aren't finished:

| | Status |
|---|---|
| Phone alerts for messages and saved searches | Built, but off until their keys are set |
| Usage counts | Not built on `main` |
| Sign-up for other campuses | Not started |

The features were tested on local copies, not yet by students on the live site.

## Decisions that shaped it

**UCSC emails only.** A database trigger rejects any sign-up that isn't an `@ucsc.edu` address, so calling the API directly doesn't get around it. See [`002_auth.sql`](supabase/migrations/002_auth.sql).

**Being liked isn't the same as being trusted.** Upvotes and clicks earn karma for show. Reviews earn verified karma. Star ratings come only from a buyer on a completed request, and never change the order of anything. The ledger behind karma is only ever added to.

**A review boost has limits.** A reviewed storefront listing moves up the feed for a while. I found that a few friends could keep each other boosted forever by trading reviews. Now a boost is worth at most 10 points, lasts 3 days at a time, and ends 30 days after the listing's first one. See [`016_demo_and_boost_cap.sql`](supabase/migrations/016_demo_and_boost_cap.sql) and [`docs/RANKING.md`](docs/RANKING.md).

**Listings are kept, conversations aren't.** The app never deletes a listing, so a seller's history stays honest. Chats are cleared on a schedule, unless one has been reported. Ratings outlive the chat they came from.

**The database makes the rules.** Actions like listing, requesting and rating go through Postgres functions that check who is asking. Row-level security limits who can read a chat.

## Tradeoffs and open problems

- **Friends can still trade reviews.** The limits above shrink the payoff to about 30 days per listing. They don't detect or stop it.
- **Clearing chats loses evidence.** It protects privacy, but it also removes the record of a bad sale unless someone reports the chat in time.
- **Features got ahead of users.** Most of this was built before students tried it, and nothing on `main` counts usage yet.

## Run it locally

You need Node.js and [pnpm](https://pnpm.io).

```bash
git clone https://github.com/only1makai/campus-sandbox.git
cd campus-sandbox
pnpm install
pnpm dev
```

Open [localhost:3000](http://localhost:3000). With no setup, you can browse sample storefronts and apps. Signing in, listing and messaging need a database.

<details>
<summary>Connect a database</summary>

1. Create a new, empty [Supabase](https://supabase.com) project. Don't use one that holds real data.
2. Copy `.env.local.example` to `.env.local` and fill in the four Supabase values. The rest are optional and turn on phone alerts.
3. Create the tables:

   ```bash
   node scripts/apply-schema.mjs
   for f in supabase/migrations/*.sql; do node scripts/apply-schema.mjs "$f" || break; done
   ```

4. Add six sample storefronts if you want them: `pnpm exec tsx scripts/seed-makers.ts`

`scripts/seed.ts`, for the sample apps, currently fails on a new project.

</details>

`pnpm build` makes a production build. `pnpm test` needs a local Postgres superuser URL in `TEST_DATABASE_URL`, and never touches the database in `.env.local`. Every pull request runs the type check and tests. `pnpm lint` currently reports 2 known errors.

## How it's built

Next.js, React, TypeScript and Tailwind CSS, with Supabase for the database, sign-in and photo storage. It's hosted on Vercel.

| Path | What's there |
|---|---|
| `app/`, `components/` | Pages, server actions and interface |
| `lib/queries.ts` | How the app reads listings and requests |
| `supabase/migrations/` | Every database change, in order |
| [`docs/COMMERCE.md`](docs/COMMERCE.md) | Listings, requests and ratings |
| [`docs/RANKING.md`](docs/RANKING.md) | How the feed is ordered |
| [`docs/IDENTITY.md`](docs/IDENTITY.md) | Student accounts, designed to be shared with a second app |

Built by Makai La Madrid, a Technology & Information Management student at UC Santa Cruz, with AI coding tools.
