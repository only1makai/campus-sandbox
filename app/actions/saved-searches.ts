"use server";

import { revalidatePath } from "next/cache";
import { searchFromParams } from "@/lib/search";
import { supabaseServer } from "@/lib/supabase/server";

export type SaveSearchResult = { ok: true } | { ok: false; message: string };

function friendly(message: string): string {
  if (message.includes("saved search limit reached")) {
    return "You can save up to 20 searches. Remove one first.";
  }
  if (message.includes("search is too long")) return "That search is too long to save.";
  if (message.includes("valid price range")) return "The lowest price is above the highest one.";
  if (message.includes("auth required")) return "Sign in to save a search.";
  return "Couldn't save that search. Try again in a moment.";
}

/** Save the search in the feed's query string, read by the same rules as the feed. */
export async function saveSearch(query: string): Promise<SaveSearchResult> {
  const params = new URLSearchParams(query);
  const search = searchFromParams((name) => params.get(name));

  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("save_search", {
    p_words: search.words,
    p_category: search.category,
    p_min_cents: search.minCents,
    p_max_cents: search.maxCents,
  });
  if (error) {
    console.warn("[saved-searches] save failed:", error.message);
    return { ok: false, message: friendly(error.message) };
  }
  revalidatePath("/saved");
  return { ok: true };
}

export async function deleteSavedSearch(id: string): Promise<{ ok: boolean }> {
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("delete_saved_search", { p_id: id });
  if (error) console.warn("[saved-searches] delete failed:", error.message);
  revalidatePath("/saved");
  return { ok: !error };
}
