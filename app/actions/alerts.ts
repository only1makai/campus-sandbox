"use server";

import { isPushEndpoint } from "@/lib/push";
import { supabaseServer } from "@/lib/supabase/server";

/** Save this browser's push address for the signed-in student. */
export async function savePushSubscription(input: {
  endpoint: string;
  p256dh: string;
  auth: string;
}): Promise<{ ok: boolean }> {
  if (!isPushEndpoint(input.endpoint)) return { ok: false };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("save_push_subscription", {
    p_endpoint: input.endpoint,
    p_p256dh: input.p256dh,
    p_auth: input.auth,
  });
  if (error) console.warn("[alerts] save failed:", error.message);
  return { ok: !error };
}

export async function deletePushSubscription(endpoint: string): Promise<void> {
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("delete_push_subscription", { p_endpoint: endpoint });
  if (error) console.warn("[alerts] delete failed:", error.message);
}

/** Record how far the student has read. Failing only leaves a badge showing. */
export async function markRequestRead(requestId: string, messageId: string): Promise<void> {
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("mark_request_read", {
    p_request_id: requestId,
    p_message_id: messageId,
  });
  if (error) console.warn("[alerts] mark read failed:", error.message);
}
