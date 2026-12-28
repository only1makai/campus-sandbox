/**
 * Hand-written Database types for the tables in supabase/schema.sql.
 * (Small enough to maintain by hand; swap for `supabase gen types` if it grows.)
 */

// NOTE: rows must be `type`, not `interface` — interfaces lack implicit index
// signatures and fail supabase-js's `Record<string, unknown>` constraint.
export type ProfileRow = {
  id: string;
  handle: string;
  display_name: string;
  campus: string;
  verified: boolean;
  avatar_color: string;
  avatar_image_url: string | null;
  bio: string | null;
  college_year: string | null;
  pronouns: string | null;
  github_url: string | null;
  website_url: string | null;
  contact_email: string | null;
  instagram_url: string | null;
  shop_name: string | null;
  shop_tagline: string | null;
  shop_banner_color: string | null;
  shop_hero_url: string | null;
  specialty_tags: string[] | null;
  accepts_custom: boolean;
  shop_story: string | null;
  created_at: string;
};

export type PostRow = {
  id: string;
  type: "app" | "shop" | "thrift";
  author: string;
  title: string;
  description: string;
  upvotes: number;
  platform: "ios" | "web" | null;
  status: string | null;
  status_label: string | null;
  cta_label: string | null;
  cta_url: string | null;
  banner_color: string | null;
  testers_needed: number | null;
  boosted: boolean;
  tags: string[];
  price_cents: number | null;
  location_label: string | null;
  boost_expires_at: string | null;
  /** thrift only: listing auto-expiry (~21d); null for app/shop */
  expires_at: string | null;
  /** thrift only: when marked sold (null otherwise); row persists forever */
  sold_at: string | null;
  /** thrift only: the request that bought it (migration 028); no FK */
  sold_request_id: string | null;
  /** listing photos; element 0 = card image. ≤3 shop / ≤1 thrift. null on app/legacy */
  image_urls: string[] | null;
  /** thrift only: New/Like new/Good/Used/Well-loved (optional); null otherwise */
  condition: string | null;
  /** seeded placeholder post — cannot accrue real karma/reviews/ratings */
  is_demo: boolean;
  /** when this post was FIRST boosted (null = never); caps boost at first+30d */
  boost_first_started_at: string | null;
  /** app-only maker fields */
  tester_goal: number | null;
  max_testers: number | null;
  version: string | null;
  changelog: string | null;
  /** denormalized count of joined testers (0 for non-app) */
  tester_count: number;
  created_at: string;
};

/** ranked_posts view: posts + live boost/score (BOOST_CAP 10, 3-day window). */
export type RankedPostRow = PostRow & {
  boost: number;
  score: number;
};

export type ReviewRow = {
  id: string;
  post_id: string;
  author: string;
  body: string;
  reply: string | null;
  replied_at: string | null;
  created_at: string;
};

export type RequestStatus = "open" | "fulfilled" | "declined" | "expired";

export type RequestRow = {
  id: string;
  post_id: string;
  buyer_id: string;
  /** denormalized from posts.author */
  seller_id: string;
  status: RequestStatus;
  created_at: string;
  last_activity_at: string;
  /** who closed it, when it was declined */
  declined_by: string | null;
};

export type RequestMessageRow = {
  id: string;
  request_id: string;
  sender_id: string;
  body: string;
  kind: "text" | "sold";
  created_at: string;
};

export type PushSubscriptionRow = {
  endpoint: string;
  user_id: string;
  p256dh: string;
  auth: string;
  created_at: string;
};

export type PushTargetRow = Pick<PushSubscriptionRow, "endpoint" | "p256dh" | "auth"> & {
  request_id: string;
  sender_name: string;
  post_title: string;
};

/** request_id has no FK — a rating outlives its (ephemeral) request. */
export type SellerRatingRow = {
  id: string;
  request_id: string;
  rater_id: string | null;
  seller_id: string;
  stars: number;
  created_at: string;
};

export type TesterRow = {
  id: string;
  post_id: string;
  user_id: string;
  created_at: string;
};

export type KarmaLedgerRow = {
  id: string;
  /** karma recipient (post author) */
  user_id: string;
  /** acting user (auth.uid() of clicker); null on pre-auth rows */
  actor_id: string | null;
  action: string;
  points: number;
  source_post_id: string | null;
  verified: boolean;
  created_at: string;
};

/** What my_saved_searches() returns. */
export type SavedSearchRow = {
  id: string;
  words: string[];
  category: string | null;
  min_cents: number | null;
  max_cents: number | null;
};

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: ProfileRow;
        Insert: Partial<ProfileRow> & Pick<ProfileRow, "id" | "handle" | "display_name">;
        Update: Partial<ProfileRow>;
        Relationships: [];
      };
      posts: {
        Row: PostRow;
        Insert: Partial<PostRow> & Pick<PostRow, "type" | "author" | "title" | "description">;
        Update: Partial<PostRow>;
        Relationships: [];
      };
      karma_ledger: {
        Row: KarmaLedgerRow;
        Insert: Partial<KarmaLedgerRow> &
          Pick<KarmaLedgerRow, "user_id" | "action" | "points">;
        Update: Partial<KarmaLedgerRow>;
        Relationships: [];
      };
      reviews: {
        Row: ReviewRow;
        Insert: Partial<ReviewRow> & Pick<ReviewRow, "post_id" | "author" | "body">;
        Update: Partial<ReviewRow>;
        Relationships: [];
      };
      requests: {
        Row: RequestRow;
        Insert: Partial<RequestRow> & Pick<RequestRow, "post_id" | "buyer_id" | "seller_id">;
        Update: Partial<RequestRow>;
        Relationships: [];
      };
      request_messages: {
        Row: RequestMessageRow;
        Insert: Partial<RequestMessageRow> &
          Pick<RequestMessageRow, "request_id" | "sender_id" | "body">;
        Update: Partial<RequestMessageRow>;
        Relationships: [];
      };
      push_subscriptions: {
        Row: PushSubscriptionRow;
        Insert: Omit<PushSubscriptionRow, "created_at"> & { created_at?: string };
        Update: Partial<PushSubscriptionRow>;
        Relationships: [];
      };
      seller_ratings: {
        Row: SellerRatingRow;
        Insert: Partial<SellerRatingRow> &
          Pick<SellerRatingRow, "request_id" | "seller_id" | "stars">;
        Update: Partial<SellerRatingRow>;
        Relationships: [];
      };
      testers: {
        Row: TesterRow;
        Insert: Partial<TesterRow> & Pick<TesterRow, "post_id" | "user_id">;
        Update: Partial<TesterRow>;
        Relationships: [];
      };
    };
    Views: {
      ranked_posts: {
        Row: RankedPostRow;
        Relationships: [];
      };
    };
    Functions: {
      record_upvote: { Args: { p_post_id: string }; Returns: number };
      record_cta_click: { Args: { p_post_id: string }; Returns: undefined };
      record_review: { Args: { p_post_id: string; p_body: string }; Returns: undefined };
      update_profile_identity: {
        Args: {
          p_bio?: string | null;
          p_avatar_image_url?: string | null;
          p_display_name?: string | null;
          p_college_year?: string | null;
          p_pronouns?: string | null;
          p_github_url?: string | null;
          p_website_url?: string | null;
          p_contact_email?: string | null;
          /** locked once non-null — update_profile_identity rejects changing an
           *  existing handle; only a one-time set from null is allowed. */
          p_handle?: string | null;
          p_instagram_url?: string | null;
          p_update_bio?: boolean;
          p_update_avatar?: boolean;
          p_update_display_name?: boolean;
          p_update_college_year?: boolean;
          p_update_pronouns?: boolean;
          p_update_github?: boolean;
          p_update_website?: boolean;
          p_update_contact_email?: boolean;
          p_update_handle?: boolean;
          p_update_instagram?: boolean;
        };
        Returns: undefined;
      };
      update_shop_profile: {
        Args: {
          p_shop_name: string | null;
          p_shop_tagline: string | null;
          p_shop_banner_color: string | null;
          p_shop_hero_url?: string | null;
          p_specialty_tags?: string[] | null;
          p_accepts_custom?: boolean;
          p_shop_story?: string | null;
        };
        Returns: undefined;
      };
      join_as_tester: { Args: { p_post_id: string }; Returns: undefined };
      record_app_feedback: { Args: { p_post_id: string; p_body: string }; Returns: undefined };
      reply_to_review: { Args: { p_review_id: string; p_reply: string }; Returns: undefined };
      update_app_details: {
        Args: {
          p_post_id: string;
          p_version: string | null;
          p_changelog: string | null;
          p_tester_goal: number | null;
          p_max_testers: number | null;
        };
        Returns: undefined;
      };
      studio_summary: { Args: Record<string, never>; Returns: unknown };
      betas_tested: { Args: { p_profile_id: string }; Returns: number };
      profile_reputation: { Args: { p_profile_id: string }; Returns: unknown };
      create_post: {
        Args: {
          p_type: string;
          p_title: string;
          p_description: string;
          p_price_cents: number;
          /** thrift may omit category and location (migration 025) */
          p_category: string | null;
          p_location: string | null;
          p_banner_color: string;
          p_image_urls?: string[] | null;
          p_condition?: string | null;
        };
        Returns: string;
      };
      create_request: { Args: { p_post_id: string }; Returns: string };
      send_request_message: { Args: { p_request_id: string; p_body: string }; Returns: string };
      mark_request_read: {
        Args: { p_request_id: string; p_message_id: string };
        Returns: undefined;
      };
      unread_counts: {
        Args: Record<string, never>;
        Returns: { request_id: string; unread: number }[];
      };
      save_push_subscription: {
        Args: { p_endpoint: string; p_p256dh: string; p_auth: string };
        Returns: undefined;
      };
      delete_push_subscription: { Args: { p_endpoint: string }; Returns: undefined };
      /** service role only */
      push_targets: { Args: { p_message_id: string }; Returns: PushTargetRow[] };
      update_request_status: {
        Args: { p_request_id: string; p_status: string };
        Returns: undefined;
      };
      update_listing: {
        Args: { p_post_id: string; p_title: string; p_description: string; p_price_cents: number };
        Returns: undefined;
      };
      take_down_listing: { Args: { p_post_id: string }; Returns: undefined };
      renew_listing: { Args: { p_post_id: string }; Returns: undefined };
      update_thrift_status: { Args: { p_post_id: string; p_status: string }; Returns: undefined };
      save_search: {
        Args: {
          p_words: string[];
          p_category?: string | null;
          p_min_cents?: number | null;
          p_max_cents?: number | null;
        };
        Returns: string;
      };
      my_saved_searches: { Args: Record<string, never>; Returns: SavedSearchRow[] };
      delete_saved_search: { Args: { p_id: string }; Returns: undefined };
      saved_search_targets: {
        Args: { p_post_id: string };
        Returns: (Omit<SavedSearchRow, "id"> & {
          search_id: string;
          endpoint: string;
          p256dh: string;
          auth: string;
        })[];
      };
      block_user: { Args: { p_user_id: string }; Returns: undefined };
      unblock_user: { Args: { p_user_id: string }; Returns: undefined };
      my_blocks: {
        Args: Record<string, never>;
        Returns: { user_id: string; handle: string; display_name: string }[];
      };
      chat_safety: {
        Args: { p_request_id: string };
        Returns: { blocked_by_me: boolean; messaging_off: boolean; reported_by_me: boolean }[];
      };
      create_report: {
        Args: {
          p_reason: string;
          p_details?: string | null;
          p_request_id?: string | null;
          p_post_id?: string | null;
          p_user_id?: string | null;
        };
        Returns: string;
      };
      /** null unless the caller is a moderator */
      open_report_count: { Args: Record<string, never>; Returns: number | null };
      open_reports: {
        Args: Record<string, never>;
        Returns: {
          id: string;
          reason: string;
          details: string | null;
          created_at: string;
          reporter_handle: string | null;
          reported_handle: string | null;
          post_id: string | null;
          post_title: string | null;
          is_chat: boolean;
        }[];
      };
      reported_chat: {
        Args: { p_report_id: string };
        Returns: { id: string; sender_handle: string; body: string; created_at: string }[];
      };
      resolve_report: { Args: { p_report_id: string }; Returns: undefined };
      /** service role only */
      moderator_targets: {
        Args: Record<string, never>;
        Returns: Pick<PushSubscriptionRow, "endpoint" | "p256dh" | "auth">[];
      };
      mark_sold: { Args: { p_request_id: string }; Returns: string | null };
      rate_seller: { Args: { p_request_id: string; p_stars: number }; Returns: undefined };
      seller_rating_summary: { Args: { p_seller_id: string }; Returns: unknown };
    };
    Enums: { post_type: "app" | "shop" | "thrift"; request_status: RequestStatus };
    CompositeTypes: Record<string, never>;
  };
}
