import type {
  AppPost,
  AppStatus,
  Buyer,
  ChatSafety,
  FilterTag,
  MarketPost,
  OpenReport,
  Platform,
  Feedback,
  Post,
  RequestMessage,
  RequestRole,
  RequestSummary,
  RequestThread,
  SellerRating,
  ShopIdentity,
  StudioSummary,
  ShopPost,
  ShopStatus,
  SupportingColor,
  ThriftPost,
  ThriftStatus,
} from "@/types";
import type {
  PostRow,
  ProfileRow,
  RankedPostRow,
  RequestMessageRow,
  RequestRow,
  ReviewRow,
} from "@/types/supabase";
import type { ReportReason } from "@/lib/reports";
import type { FullSearch } from "@/lib/search";
import { isUuid } from "@/lib/listing";
import { supabaseAnon } from "@/lib/supabase";
import { supabaseServer } from "@/lib/supabase/server";
import { toProfile } from "@/lib/identity";
import { apps as appFixtures, shopListings as shopFixtures } from "@/lib/fixtures";

function envMissing(): boolean {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    console.warn("[queries] Supabase env missing — serving fixture data");
    return true;
  }
  return false;
}

/**
 * Leaves hidden listings out. Posts are never deleted, so a listing that must
 * come down gets status 'hidden'. Rows with no status stay in: a plain
 * `status <> 'hidden'` would drop them.
 */
const NOT_HIDDEN = "status.is.null,status.neq.hidden";
/** Public pages also leave out what the seller took down. Only its seller sees it. */
const LISTED = "status.is.null,status.not.in.(hidden,withdrawn)";

/** Same ordering contract as the live queries: upvotes desc, then recency. */
function byUpvotesThenRecency<T extends { upvotes: number; createdAt: string }>(items: T[]): T[] {
  return [...items].sort(
    (a, b) => b.upvotes - a.upvotes || Date.parse(b.createdAt) - Date.parse(a.createdAt),
  );
}

type PostWithAuthor = RankedPostRow & { author_profile: ProfileRow };

function toAppPost(row: PostWithAuthor): AppPost {
  return {
    id: row.id,
    type: "app",
    author: toProfile(row.author_profile),
    title: row.title,
    description: row.description,
    upvotes: row.upvotes,
    createdAt: row.created_at,
    isDemo: row.is_demo ?? false,
    boost: row.boost,
    boostExpiresAt: row.boost_expires_at,
    platform: (row.platform ?? "web") as Platform,
    status: (row.status ?? "live") as AppStatus,
    statusLabel: row.status_label ?? "",
    ctaLabel: row.cta_label ?? "Open",
    ctaUrl: row.cta_url ?? "#",
    bannerColor: (row.banner_color ?? "gold") as SupportingColor,
    tags: (row.tags ?? []) as FilterTag[],
    testersNeeded: row.testers_needed ?? undefined,
    boosted: row.boosted,
    testerCount: row.tester_count ?? 0,
    testerGoal: row.tester_goal,
    maxTesters: row.max_testers,
    version: row.version,
    changelog: row.changelog,
  };
}

type ShopWithAuthor = PostWithAuthor & { reviews: { count: number }[] };

function toShopPost(row: ShopWithAuthor): ShopPost {
  return {
    id: row.id,
    type: "shop",
    author: toProfile(row.author_profile),
    title: row.title,
    description: row.description,
    upvotes: row.upvotes,
    createdAt: row.created_at,
    isDemo: row.is_demo ?? false,
    boost: row.boost,
    boostExpiresAt: row.boost_expires_at,
    priceCents: row.price_cents ?? 0,
    category: row.tags?.[0] ?? "goods",
    status: (row.status ?? "in_stock") as ShopStatus,
    statusLabel: row.status_label ?? "",
    bannerColor: (row.banner_color ?? "gold") as SupportingColor,
    locationLabel: row.location_label ?? "on campus",
    tags: row.tags ?? [],
    reviewCount: row.reviews?.[0]?.count ?? 0,
    imageUrls: row.image_urls ?? undefined,
    // storefront identity read straight off the author profile row (select *),
    // NOT via toProfile — shop fields stay off the shared Profile type.
    shopName: row.author_profile.shop_name,
    shopTagline: row.author_profile.shop_tagline,
    shopBannerColor: (row.author_profile.shop_banner_color ?? null) as SupportingColor | null,
    shopHeroUrl: row.author_profile.shop_hero_url,
  };
}

/** Thrift never carries boost/reviews — this reads only the base post fields,
 *  so it works for both the plain `posts` query and a `ranked_posts` row. */
function toThriftPost(row: PostRow & { author_profile: ProfileRow }): ThriftPost {
  return {
    id: row.id,
    type: "thrift",
    author: toProfile(row.author_profile),
    title: row.title,
    description: row.description,
    upvotes: row.upvotes,
    createdAt: row.created_at,
    isDemo: row.is_demo ?? false,
    priceCents: row.price_cents ?? 0,
    category: row.tags?.[0] ?? null,
    status: (row.status ?? "available") as ThriftStatus,
    statusLabel: row.status_label ?? "",
    bannerColor: (row.banner_color ?? "gold") as SupportingColor,
    locationLabel: row.location_label,
    tags: row.tags ?? [],
    expiresAt: row.expires_at,
    soldAt: row.sold_at,
    imageUrls: row.image_urls ?? undefined,
    condition: row.condition,
  };
}

function toPost(row: ShopWithAuthor): Post {
  if (row.type === "app") return toAppPost(row);
  if (row.type === "thrift") return toThriftPost(row);
  return toShopPost(row);
}

/**
 * Beta Board feed. Ordering = score (upvotes + capped verified boost) desc,
 * then recency, via the ranked_posts view — the single home of the formula.
 * Cosmetic karma contributes nothing.
 */
export async function fetchApps(): Promise<AppPost[]> {
  if (envMissing()) return byUpvotesThenRecency(appFixtures);

  const { data, error } = await supabaseAnon()
    .from("ranked_posts")
    .select("*, author_profile:profiles!posts_author_fkey(*)")
    .eq("type", "app")
    .or(LISTED)
    .order("score", { ascending: false })
    .order("created_at", { ascending: false });

  if (error) throw new Error(`fetchApps failed: ${error.message}`);
  return (data as unknown as PostWithAuthor[]).map(toAppPost);
}

/**
 * Marketplace ('shop') feed — recurring sellers. Same ordering contract as the
 * board: score (upvotes + capped verified boost) desc, then recency, via
 * ranked_posts. Reviews/boost are shop-only, so this is the only commerce feed
 * that ranking touches at all.
 */
export async function fetchShopPosts(): Promise<ShopPost[]> {
  if (envMissing()) return byUpvotesThenRecency(shopFixtures);

  const { data, error } = await supabaseAnon()
    .from("ranked_posts")
    .select("*, author_profile:profiles!posts_author_fkey(*), reviews(count)")
    .eq("type", "shop")
    .or(LISTED)
    .order("score", { ascending: false })
    .order("created_at", { ascending: false });

  if (error) throw new Error(`fetchShopPosts failed: ${error.message}`);
  return (data as unknown as ShopWithAuthor[]).map(toShopPost);
}

/**
 * Home feed: every open listing, storefront and secondhand together. NEWEST
 * FIRST, full stop. It mixes in thrift, which is never ranked, so it queries the
 * base `posts` table (not ranked_posts) and orders on created_at alone.
 * Statuses are allowlisted, so sold, expired or any later kind of hidden listing
 * stays out by default.
 */
export async function fetchForSale(): Promise<MarketPost[]> {
  if (envMissing()) {
    return [...shopFixtures].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  const { data, error } = await supabaseAnon()
    .from("posts")
    .select("*, author_profile:profiles!posts_author_fkey(*)")
    .or(
      "and(type.eq.shop,status.in.(in_stock,made_to_order))," +
        `and(type.eq.thrift,status.eq.available,expires_at.gt.${new Date().toISOString()})`,
    )
    .order("created_at", { ascending: false });

  if (error) throw new Error(`fetchForSale failed: ${error.message}`);
  return (data as unknown as ShopWithAuthor[]).map((row) =>
    row.type === "thrift" ? toThriftPost(row) : toShopPost(row),
  );
}

/**
 * Thrift feed — one-time used-goods sales. Ordering is NEWEST FIRST, full stop:
 * no upvote/karma/rating influence, so this deliberately queries the base
 * `posts` table (not ranked_posts) and orders on created_at alone. Sold and
 * expired listings drop out (status='available' + a live expiry window).
 */
export async function fetchThriftPosts(): Promise<ThriftPost[]> {
  if (envMissing()) return [];

  const { data, error } = await supabaseAnon()
    .from("posts")
    .select("*, author_profile:profiles!posts_author_fkey(*)")
    .eq("type", "thrift")
    .eq("status", "available")
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false });

  if (error) throw new Error(`fetchThriftPosts failed: ${error.message}`);
  return (data as unknown as (PostRow & { author_profile: ProfileRow })[]).map(toThriftPost);
}

/**
 * Read-only thrift preview for the public landing page. UNLIKE fetchThriftPosts
 * (the future live feed, which shows only available listings), this deliberately
 * includes sold/expired listings — newest first, capped — so the landing can
 * render the "sold" state. No ranking influence (base `posts`, created_at only).
 */
export async function fetchThriftPreview(limit = 4): Promise<ThriftPost[]> {
  if (envMissing()) return [];

  const { data, error } = await supabaseAnon()
    .from("posts")
    .select("*, author_profile:profiles!posts_author_fkey(*)")
    .eq("type", "thrift")
    .or(LISTED)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw new Error(`fetchThriftPreview failed: ${error.message}`);
  return (data as unknown as (PostRow & { author_profile: ProfileRow })[]).map(toThriftPost);
}

/**
 * The live /thrift feed. Keeps `sold` listings visible (faded on the card) for
 * **24h after sold_at**, then drops them — while available listings stay until
 * their expiry window passes. Sold rows are never deleted; this only bounds
 * their PUBLIC visibility (Session 14 P1). Structural no-ranking: base `posts`
 * table (never ranked_posts), created_at desc only.
 */
export async function fetchThriftFeed(): Promise<ThriftPost[]> {
  if (envMissing()) return [];

  const now = new Date().toISOString();
  const soldCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await supabaseAnon()
    .from("posts")
    .select("*, author_profile:profiles!posts_author_fkey(*)")
    .eq("type", "thrift")
    .in("status", ["available", "sold"])
    .or(
      `and(status.eq.available,expires_at.gt.${now}),and(status.eq.sold,sold_at.gt.${soldCutoff})`,
    )
    .order("created_at", { ascending: false });

  if (error) throw new Error(`fetchThriftFeed failed: ${error.message}`);
  return (data as unknown as (PostRow & { author_profile: ProfileRow })[]).map(toThriftPost);
}

/**
 * Posts (apps + shop + thrift) by one author, for the profile page's "shipped"
 * list. Same score-then-recency ordering; boost is only ever non-zero on shop
 * rows (reviews are the only verified-karma path).
 */
export async function fetchPostsByAuthor(
  authorId: string,
  { withdrawn = false } = {},
): Promise<Post[]> {
  if (envMissing()) return [];

  const { data, error } = await supabaseAnon()
    .from("ranked_posts")
    .select("*, author_profile:profiles!posts_author_fkey(*), reviews(count)")
    .eq("author", authorId)
    .or(withdrawn ? NOT_HIDDEN : LISTED)
    .order("score", { ascending: false })
    .order("created_at", { ascending: false });

  if (error) throw new Error(`fetchPostsByAuthor failed: ${error.message}`);
  return (data as unknown as ShopWithAuthor[]).map(toPost);
}

/**
 * Post ids one user has upvoted. karma_ledger has no anon read surface — only a
 * narrow self-read RLS policy (auth.uid() = actor_id, migration 008) — so this
 * MUST run through the session-scoped server client, not supabaseAnon(), or RLS
 * silently returns zero rows. Deduped because the ledger can hold repeat
 * upvotes from before migration 024.
 */
export async function fetchUpvotedPostIds(actorId: string): Promise<string[]> {
  if (envMissing()) return [];

  const supabase = await supabaseServer();
  const { data, error } = await supabase
    .from("karma_ledger")
    .select("source_post_id")
    .eq("actor_id", actorId)
    .eq("action", "upvote_received");
  if (error) throw new Error(`fetchUpvotedPostIds failed: ${error.message}`);

  return [
    ...new Set((data ?? []).map((r) => r.source_post_id).filter((id): id is string => id !== null)),
  ];
}

/** Posts one user has upvoted, for the "Upvoted" personal view. */
export async function fetchUpvotedPosts(actorId: string): Promise<Post[]> {
  const postIds = await fetchUpvotedPostIds(actorId);
  if (postIds.length === 0) return [];

  const { data, error } = await supabaseAnon()
    .from("ranked_posts")
    .select("*, author_profile:profiles!posts_author_fkey(*), reviews(count)")
    .in("id", postIds)
    .or(LISTED)
    .order("score", { ascending: false })
    .order("created_at", { ascending: false });

  if (error) throw new Error(`fetchUpvotedPosts failed: ${error.message}`);
  return (data as unknown as ShopWithAuthor[]).map(toPost);
}

/**
 * Seller star-rating aggregate — a read-only display fact, exposed through the
 * SAME shape as profile_reputation (an owner-privileged aggregate RPC; public
 * to anon). GUARDRAIL: this value feeds NO ranking/ordering anywhere. Kept in
 * the Sandbox query layer (not lib/identity) so the shared identity seam stays
 * free of commerce concepts.
 */
export async function getSellerRating(sellerId: string): Promise<SellerRating> {
  if (envMissing()) return { count: 0, avg: null };

  const { data, error } = await supabaseAnon().rpc("seller_rating_summary", {
    p_seller_id: sellerId,
  });
  if (error || !data) {
    console.warn("[queries] seller rating fetch failed:", error?.message);
    return { count: 0, avg: null };
  }
  const raw = data as { count: number; avg: number | null };
  return { count: raw.count ?? 0, avg: raw.avg ?? null };
}

/**
 * A profile's storefront identity (shop_name/tagline/banner_color). Sandbox-
 * owned commerce fields read directly from the public `profiles` row — kept in
 * the Sandbox query layer, not lib/identity, per IDENTITY.md's boundary.
 */
export async function fetchShopIdentity(profileId: string): Promise<ShopIdentity> {
  const empty: ShopIdentity = {
    shopName: null,
    shopTagline: null,
    shopBannerColor: null,
    shopHeroUrl: null,
    specialtyTags: [],
    acceptsCustom: false,
    shopStory: null,
  };
  if (envMissing()) return empty;
  const { data, error } = await supabaseAnon()
    .from("profiles")
    .select(
      "shop_name, shop_tagline, shop_banner_color, shop_hero_url, specialty_tags, accepts_custom, shop_story",
    )
    .eq("id", profileId)
    .maybeSingle();
  if (error || !data) return empty;
  return {
    shopName: data.shop_name,
    shopTagline: data.shop_tagline,
    shopBannerColor: (data.shop_banner_color ?? null) as ShopIdentity["shopBannerColor"],
    shopHeroUrl: data.shop_hero_url ?? null,
    specialtyTags: data.specialty_tags ?? [],
    acceptsCustom: data.accepts_custom ?? false,
    shopStory: data.shop_story ?? null,
  };
}

/** How many app betas a profile has joined (public display fact; anon RPC). */
export async function fetchBetasTested(profileId: string): Promise<number> {
  if (envMissing()) return 0;
  const { data, error } = await supabaseAnon().rpc("betas_tested", { p_profile_id: profileId });
  if (error || data == null) {
    console.warn("[queries] betas_tested failed:", error?.message);
    return 0;
  }
  return data as number;
}

/**
 * Batch seller-rating lookup for a feed — dedupes ids and fans out to the
 * per-seller aggregate RPC. Display-only, never ranking (feed order is set
 * before this runs).
 */
export async function fetchSellerRatings(
  sellerIds: string[],
): Promise<Record<string, SellerRating>> {
  const unique = [...new Set(sellerIds)];
  const entries = await Promise.all(
    unique.map(async (id) => [id, await getSellerRating(id)] as const),
  );
  return Object.fromEntries(entries);
}

// --- Requests / messages (participant-only reads via supabaseServer) ---
//
// requests + request_messages have RLS restricted to buyer/seller. These MUST
// run through supabaseServer() (session-scoped) — supabaseAnon() would silently
// return zero rows. A non-participant gets zero rows too: that IS the denial
// (Session-11/12 denied-vs-empty standard), so callers treat "no row" as
// not-found.

type RequestListRow = RequestRow & {
  post: {
    id: string;
    title: string;
    type: string;
    status: string | null;
    tags: string[] | null;
  } | null;
  buyer: ProfileRow | null;
  seller: ProfileRow | null;
  request_messages: { count: number }[];
};

function toRequestSummary(row: RequestListRow, userId: string, unread: number): RequestSummary {
  const role: RequestRole = row.buyer_id === userId ? "buyer" : "seller";
  const counterpartRow = role === "buyer" ? row.seller : row.buyer;
  return {
    id: row.id,
    post: {
      id: row.post?.id ?? row.post_id,
      title: row.post?.title ?? "(listing removed)",
      type: (row.post?.type ?? "shop") as RequestSummary["post"]["type"],
      sold: row.post?.status === "sold",
      category: row.post?.tags?.[0] ?? null,
    },
    // counterpart should always exist (FKs are NOT NULL); fall back defensively.
    counterpart: toProfile(counterpartRow as ProfileRow),
    role,
    status: row.status,
    lastActivityAt: row.last_activity_at,
    messageCount: row.request_messages?.[0]?.count ?? 0,
    unread,
  };
}

/** Unread messages per chat for the signed-in student; chats with none are absent.
 *  Empty on failure: a missing badge shouldn't take the inbox down with it. */
export async function fetchUnreadCounts(): Promise<Map<string, number>> {
  if (envMissing()) return new Map();
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("unread_counts");
  if (error) {
    console.warn("[queries] unread_counts failed:", error.message);
    return new Map();
  }
  return new Map(data.map((row) => [row.request_id, row.unread]));
}

/** The viewer's own request threads (as buyer OR seller), most-recent first. */
export async function fetchMyRequests(userId: string): Promise<RequestSummary[]> {
  if (envMissing()) return [];

  const supabase = await supabaseServer();
  const [{ data, error }, unread] = await Promise.all([
    supabase
      .from("requests")
      .select(
        "*, post:posts!requests_post_id_fkey(id,title,type,status,tags), buyer:profiles!requests_buyer_id_fkey(*), seller:profiles!requests_seller_id_fkey(*), request_messages(count)",
      )
      .order("last_activity_at", { ascending: false }),
    fetchUnreadCounts(),
  ]);

  if (error) throw new Error(`fetchMyRequests failed: ${error.message}`);
  return (data as unknown as RequestListRow[]).map((row) =>
    toRequestSummary(row, userId, unread.get(row.id) ?? 0),
  );
}

/** Newest messages shown in a chat. Below PostgREST's 1000-row limit, which would
 *  otherwise drop the newest messages of a long chat without an error. */
export const CHAT_HISTORY_LIMIT = 500;

/**
 * A single thread the viewer participates in, with its messages. Returns null
 * when the viewer isn't a participant (RLS returns no row) — the caller renders
 * not-found. Messages are fetched separately (RLS-filtered by the parent).
 */
export async function fetchRequestThread(
  requestId: string,
  userId: string,
): Promise<RequestThread | null> {
  if (envMissing() || !isUuid(requestId)) return null;

  const supabase = await supabaseServer();
  const { data: reqRow, error: reqError } = await supabase
    .from("requests")
    .select(
      "*, post:posts!requests_post_id_fkey(id,title,type,status,tags), buyer:profiles!requests_buyer_id_fkey(*), seller:profiles!requests_seller_id_fkey(*)",
    )
    .eq("id", requestId)
    .maybeSingle();

  if (reqError) throw new Error(`fetchRequestThread failed: ${reqError.message}`);
  if (!reqRow) return null; // not a participant, or no such request → not-found

  const row = reqRow as unknown as RequestListRow;

  const { data: msgRows, error: msgError } = await supabase
    .from("request_messages")
    .select("*")
    .eq("request_id", requestId)
    .order("created_at", { ascending: false })
    .limit(CHAT_HISTORY_LIMIT);
  if (msgError) throw new Error(`fetchRequestThread (messages) failed: ${msgError.message}`);

  const messages: RequestMessage[] = (msgRows as RequestMessageRow[]).reverse().map((m) => ({
    id: m.id,
    senderId: m.sender_id,
    body: m.body,
    kind: m.kind ?? "text",
    createdAt: m.created_at,
    mine: m.sender_id === userId,
  }));

  return {
    id: row.id,
    post: {
      id: row.post?.id ?? row.post_id,
      title: row.post?.title ?? "(listing removed)",
      type: (row.post?.type ?? "shop") as RequestThread["post"]["type"],
      sold: row.post?.status === "sold",
      category: row.post?.tags?.[0] ?? null,
    },
    buyer: toProfile(row.buyer as ProfileRow),
    seller: toProfile(row.seller as ProfileRow),
    status: row.status,
    myRole: row.buyer_id === userId ? "buyer" : "seller",
    messages,
  };
}

/**
 * Who a seller can name when they tap Sold: everyone with an open request on the
 * listing, most recent first, one row per person. `soldTo` is the name of the
 * buyer they already picked, if that chat hasn't cleared yet.
 */
export async function fetchBuyers(
  postId: string,
  sellerId: string,
): Promise<{ buyers: Buyer[]; soldTo: string | null }> {
  if (envMissing()) return { buyers: [], soldTo: null };

  const supabase = await supabaseServer();
  const { data, error } = await supabase
    .from("requests")
    .select("id, status, buyer:profiles!requests_buyer_id_fkey(*)")
    .eq("post_id", postId)
    .eq("seller_id", sellerId)
    .in("status", ["open", "fulfilled"])
    .order("last_activity_at", { ascending: false });
  if (error) throw new Error(`fetchBuyers failed: ${error.message}`);

  const rows = (
    data as unknown as { id: string; status: "open" | "fulfilled"; buyer: ProfileRow }[]
  ).map((row) => ({ requestId: row.id, status: row.status, profile: toProfile(row.buyer) }));

  const seen = new Set<string>();
  const buyers = rows.filter((row) => {
    if (row.status !== "open" || seen.has(row.profile.id)) return false;
    seen.add(row.profile.id);
    return true;
  });
  const sold = rows.find((row) => row.status === "fulfilled")?.profile;
  return {
    buyers: buyers.map(({ requestId, profile }) => ({ requestId, profile })),
    soldTo: sold ? sold.displayName?.trim() || `@${sold.handle}` : null,
  };
}

/**
 * The buyer's own rating on a request, if they've already rated it. Requires
 * migration 014 (self-read policy: auth.uid() = rater_id) — must run through
 * supabaseServer() so RLS sees the caller's session. Returns null both when no
 * rating exists yet and when the viewer isn't the rater (RLS hides the row
 * either way — indistinguishable, which is fine since callers only check this
 * for the buyer on their own request).
 */
export async function fetchMyRating(requestId: string): Promise<number | null> {
  if (envMissing()) return null;

  const supabase = await supabaseServer();
  const { data, error } = await supabase
    .from("seller_ratings")
    .select("stars")
    .eq("request_id", requestId)
    .maybeSingle();

  if (error) throw new Error(`fetchMyRating failed: ${error.message}`);
  return data?.stars ?? null;
}

/** A single post by id (public ranked_posts read) — for the ship-management page. */
export async function fetchPostById(
  id: string,
  { withdrawn = false } = {},
): Promise<Post | null> {
  if (envMissing() || !isUuid(id)) return null;
  const { data, error } = await supabaseAnon()
    .from("ranked_posts")
    .select("*, author_profile:profiles!posts_author_fkey(*), reviews(count)")
    .eq("id", id)
    .or(withdrawn ? NOT_HIDDEN : LISTED)
    .maybeSingle();
  if (error) throw new Error(`fetchPostById failed: ${error.message}`);
  if (!data) return null;
  return toPost(data as unknown as ShopWithAuthor);
}

/** The caller's Studio dashboard aggregates (studio_summary RPC — the sanctioned
 *  window over the maker's OWN received karma/testers). */
export async function fetchStudioSummary(): Promise<StudioSummary> {
  const empty: StudioSummary = { karmaFromTestersWeek: 0, newTestersWeek: 0, activity: [] };
  if (envMissing()) return empty;
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("studio_summary");
  if (error || !data) {
    console.warn("[queries] studio_summary failed:", error?.message);
    return empty;
  }
  const raw = data as {
    karma_from_testers_week: number;
    new_testers_week: number;
    activity: { week: string; upvotes: number; testers: number }[];
  };
  return {
    karmaFromTestersWeek: raw.karma_from_testers_week ?? 0,
    newTestersWeek: raw.new_testers_week ?? 0,
    activity: raw.activity ?? [],
  };
}

/** Reviews/feedback across a maker's own posts, with reviewer + reply. */
export async function fetchMakerFeedback(userId: string): Promise<Feedback[]> {
  if (envMissing()) return [];
  const supabase = await supabaseServer();
  const { data: mine, error: mineErr } = await supabase
    .from("posts")
    .select("id, title, type")
    .eq("author", userId);
  if (mineErr) throw new Error(`fetchMakerFeedback (posts) failed: ${mineErr.message}`);
  const posts = (mine ?? []) as { id: string; title: string; type: string }[];
  if (posts.length === 0) return [];
  const byId = new Map(posts.map((p) => [p.id, p]));

  const { data, error } = await supabase
    .from("reviews")
    .select("*, reviewer:profiles!reviews_author_fkey(*)")
    .in(
      "post_id",
      posts.map((p) => p.id),
    )
    .order("created_at", { ascending: false });
  if (error) throw new Error(`fetchMakerFeedback failed: ${error.message}`);

  return (data as unknown as (ReviewRow & { reviewer: ProfileRow })[]).map((r) => ({
    id: r.id,
    postId: r.post_id,
    postTitle: byId.get(r.post_id)?.title ?? "(removed)",
    postType: (byId.get(r.post_id)?.type ?? "shop") as Feedback["postType"],
    reviewer: toProfile(r.reviewer),
    body: r.body,
    reply: r.reply,
    repliedAt: r.replied_at,
    createdAt: r.created_at,
  }));
}

/**
 * Post ids the viewer has joined as a tester. Uses supabaseServer (testers has
 * a self-read RLS policy: auth.uid() = user_id), so it returns only the caller's
 * own joins — used to unlock the feedback box on the Beta Board.
 */
export async function fetchJoinedPostIds(userId: string): Promise<string[]> {
  if (envMissing()) return [];
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("testers").select("post_id").eq("user_id", userId);
  if (error) throw new Error(`fetchJoinedPostIds failed: ${error.message}`);
  return (data ?? []).map((r) => r.post_id as string);
}

/** The viewer's own saved searches, newest first. */
export async function fetchSavedSearches(): Promise<(FullSearch & { id: string })[]> {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("my_saved_searches");
  if (error) throw new Error(`fetchSavedSearches failed: ${error.message}`);
  return data.map((s) => ({
    id: s.id,
    words: s.words,
    category: s.category,
    minCents: s.min_cents,
    maxCents: s.max_cents,
  }));
}

// --- Blocks and reports (migration 030): internal tables, read through RPCs ---

/** Block and report state for a chat the viewer is in. */
export async function fetchChatSafety(requestId: string): Promise<ChatSafety> {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("chat_safety", { p_request_id: requestId });
  if (error) throw new Error(`fetchChatSafety failed: ${error.message}`);
  const row = data[0];
  return {
    blockedByMe: row?.blocked_by_me ?? false,
    messagingOff: row?.messaging_off ?? false,
    reportedByMe: row?.reported_by_me ?? false,
  };
}

/** People the viewer has blocked, newest first. */
export async function fetchMyBlocks(): Promise<{ id: string; name: string }[]> {
  if (envMissing()) return [];
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("my_blocks");
  if (error) throw new Error(`fetchMyBlocks failed: ${error.message}`);
  return data.map((b) => ({ id: b.user_id, name: b.display_name.trim() || `@${b.handle}` }));
}

/** Reports waiting for review, or null when the viewer isn't a moderator. */
export async function fetchOpenReportCount(): Promise<number | null> {
  if (envMissing()) return null;
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("open_report_count");
  if (error) {
    console.warn("[queries] open_report_count failed:", error.message);
    return null;
  }
  return data;
}

/** Moderators only: every open report, with the chat when one was reported. */
export async function fetchOpenReports(): Promise<OpenReport[]> {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("open_reports");
  if (error) throw new Error(`fetchOpenReports failed: ${error.message}`);

  return Promise.all(
    data.map(async (r) => {
      let messages: OpenReport["messages"] = null;
      if (r.is_chat) {
        const chat = await supabase.rpc("reported_chat", { p_report_id: r.id });
        if (chat.error) throw new Error(`fetchOpenReports (chat) failed: ${chat.error.message}`);
        messages = chat.data.map((m) => ({
          id: m.id,
          senderHandle: m.sender_handle,
          body: m.body,
          createdAt: m.created_at,
        }));
      }
      return {
        id: r.id,
        reason: r.reason as ReportReason,
        details: r.details,
        createdAt: r.created_at,
        reporterHandle: r.reporter_handle,
        reportedHandle: r.reported_handle,
        post: r.post_id ? { id: r.post_id, title: r.post_title ?? "" } : null,
        messages,
      };
    }),
  );
}
