"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { toCents } from "@/lib/price";
import { alertSavedSearches } from "@/lib/push";
import { supabaseServer } from "@/lib/supabase/server";

/** Same discriminated-union convention as app/actions/karma.ts + requests.ts. */
export type CreateListingInput = {
  type: "shop" | "thrift";
  title: string;
  /** description, category and location are optional for thrift, required for shop */
  description: string;
  priceCents: number;
  category: string | null;
  location: string | null;
  bannerColor: string;
  /** ordered public URLs; element 0 is the card image (≤3 shop / ≤1 thrift) */
  imageUrls?: string[];
  /** thrift-only, optional item condition (New/Like new/Good/Used/Well-loved) */
  condition?: string | null;
};

export type CreateListingResult =
  | { ok: true; id: string }
  | { ok: false; reason: "auth_required" | "error"; message?: string };

/** Map a raw DB error to human copy; the RPC's validation strings are already
 *  friendly, so only the rate-limit one is rewritten. */
function friendly(message: string): string {
  if (message.toLowerCase().includes("posting limit reached")) {
    return "You've hit today's posting limit — try again tomorrow.";
  }
  return message;
}

/**
 * Create a shop or thrift listing. The ONLY write path to posts is the
 * create_post security-definer RPC (posts has no INSERT policy); it re-validates
 * everything server-side and derives the author from auth.uid(). Must run
 * through supabaseServer() so the session/auth context reaches the RPC.
 */
export async function createListing(input: CreateListingInput): Promise<CreateListingResult> {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, reason: "auth_required" };

  const { data, error } = await supabase.rpc("create_post", {
    p_type: input.type,
    p_title: input.title,
    p_description: input.description,
    p_price_cents: input.priceCents,
    p_category: input.category,
    p_location: input.location,
    p_banner_color: input.bannerColor,
    p_image_urls: input.imageUrls?.length ? input.imageUrls : null,
    p_condition: input.condition ?? null,
  });

  if (error || !data) {
    return {
      ok: false,
      reason: "error",
      message: friendly(error?.message ?? "Couldn't create the listing."),
    };
  }

  after(() => alertSavedSearches(data));
  revalidatePath("/");
  revalidatePath(input.type === "shop" ? "/market" : "/thrift");
  return { ok: true, id: data };
}

export type ManageResult = { ok: true } | { ok: false; message: string };

/** Runs one of the seller-only functions in migration 031. */
async function manage(
  call: (supabase: Awaited<ReturnType<typeof supabaseServer>>) => PromiseLike<{
    error: { message: string } | null;
  }>,
): Promise<ManageResult> {
  const { error } = await call(await supabaseServer());
  if (error) return { ok: false, message: manageError(error.message) };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** The limits' own wording is fine to show; anything unexpected isn't. */
function manageError(message: string): string {
  if (/must be|can't be changed|only the seller/.test(message)) {
    return `${message[0].toUpperCase()}${message.slice(1)}.`;
  }
  if (/auth required|permission denied/.test(message)) return "Sign in first.";
  console.warn("[listing] change failed:", message);
  return "That didn't go through. Try again in a moment.";
}

export async function updateListing(
  postId: string,
  input: { title: string; description: string; price: string },
): Promise<ManageResult> {
  const cents = toCents(input.price);
  if (!Number.isFinite(cents)) return { ok: false, message: "Enter a price, like 40 or 12.50." };
  return manage((supabase) =>
    supabase.rpc("update_listing", {
      p_post_id: postId,
      p_title: input.title,
      p_description: input.description,
      p_price_cents: cents,
    }),
  );
}

export async function takeDownListing(postId: string): Promise<ManageResult> {
  return manage((supabase) => supabase.rpc("take_down_listing", { p_post_id: postId }));
}

export async function renewListing(postId: string): Promise<ManageResult> {
  return manage((supabase) => supabase.rpc("renew_listing", { p_post_id: postId }));
}
