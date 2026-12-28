import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@/types/supabase";

/**
 * Browser client, used only to listen for live messages. It holds the public
 * anon key plus the visitor's own session cookie, so everything it receives is
 * filtered by RLS. Writes still go through server actions.
 */
export function supabaseBrowser() {
  // Next inlines these at build time only when they're written out in full.
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
}
