# Campus Sandbox

A marketplace for UC Santa Cruz students, built around one question: how do you know who you're buying from?

**It hasn't launched.** The code on `main` is deployed at [campussandbox.club](https://campussandbox.club), but students aren't using it yet, so this README has no user or sales numbers. The storefronts and apps marked as examples there are sample data.

## What it does

- **Secondhand:** list a used item with a photo, price and condition. Listings expire after 21 days, always run newest first, and can't be ranked up.
- **Storefronts:** students who sell regularly get a shop page, reviews and a seller dashboard.
- **Beta Board:** students post apps they've built and find classmates to test them.
- **Requests:** a buyer messages a seller about a listing. Only those two can read the thread, and it's deleted 48 hours after the sale or after 14 quiet days.
- **Ratings:** a buyer can rate a seller from 1 to 5 stars, once, after the request is completed.

## What's live and what isn't

As of December 27, 2026:

| | Where it is |
|---|---|
| Everything under "What it does" | On `main` and deployed |
| Close two trust loopholes, in completing requests and in upvotes | Open: [#3](https://github.com/only1makai/campus-sandbox/pull/3) |
| List a secondhand item with a photo, price and name | Open: [#4](https://github.com/only1makai/campus-sandbox/pull/4) |
| Return to a shared listing after signing in | Open: [#5](https://github.com/only1makai/campus-sandbox/pull/5) |
| Live chat, unread badges and phone alerts | Open: [#7](https://github.com/only1makai/campus-sandbox/pull/7), [#8](https://github.com/only1makai/campus-sandbox/pull/8) |
| Seller picks the buyer, then the buyer is asked for a rating | Open: [#9](https://github.com/only1makai/campus-sandbox/pull/9) |
| One searchable home feed, and saved searches | Open: [#10](https://github.com/only1makai/campus-sandbox/pull/10), which includes [#6](https://github.com/only1makai/campus-sandbox/pull/6) |
| Report, block, and campus meetup spots | Open: [#11](https://github.com/only1makai/campus-sandbox/pull/11), [#12](https://github.com/only1makai/campus-sandbox/pull/12) |
| Usage counts | Not on `main` |
| Sign-up for other campuses | Not started |

The open pull requests were tested on local copies, not on the live database or a real phone.

## Decisions that shaped it

**Verified students only.** A database trigger rejects any sign-up that isn't an `@ucsc.edu` address, so calling the API directly doesn't get around it. See [`002_auth.sql`](supabase/migrations/002_auth.sql).

**Being liked isn't the same as being trusted.** Upvotes and clicks earn karma for show. Reviews earn verified karma. Star ratings come only from a buyer on a completed request, and never change the order of anything. The ledger behind karma is only ever added to.

**A review boost has limits.** A reviewed storefront listing moves up the feed for a while. I found that a few friends could keep each other boosted forever by trading reviews. Now a boost is worth at most 10 points, lasts 3 days at a time, and ends 30 days after the listing's first one. See [`016_demo_and_boost_cap.sql`](supabase/migrations/016_demo_and_boost_cap.sql) and [`docs/RANKING.md`](docs/RANKING.md).

**Listings are kept, conversations aren't.** The app never deletes a listing, so a seller's history stays honest. Message threads are cleared on a schedule. Ratings outlive the thread they came from.

**The database makes the rules.** Actions like listing, requesting and rating go through Postgres functions that check who is asking. Row-level security limits who can read a thread.

## Tradeoffs and open problems

- **Friends can still trade reviews.** The limits above shrink the payoff to about 30 days per listing. They don't detect or stop it.
- **Clearing threads loses evidence.** It protects privacy, but it also removes the record of a bad sale. #11 keeps a reported chat until someone reviews it.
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
2. Copy `.env.local.example` to `.env.local` and fill in its four values.
3. Create the tables:

   ```bash
   node scripts/apply-schema.mjs
   for f in supabase/migrations/*.sql; do node scripts/apply-schema.mjs "$f" || break; done
   ```

4. Add six sample storefronts if you want them: `pnpm exec tsx scripts/seed-makers.ts`

`scripts/seed.ts`, for the sample apps, currently fails on a new project.

</details>

`pnpm build` makes a production build. `pnpm lint` currently reports 3 known errors.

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
