import "server-only";
import type { EmailOtpType } from "@supabase/supabase-js";
import { supabaseServer } from "@/lib/supabase/server";

/**
 * Signs someone in from a link we emailed. Which kind of link it is depends on
 * the email template in Supabase: a `token_hash` works on any device, while the
 * default template's `code` only works in the browser that asked for the email.
 */
export async function signInFromEmailLink(
  params: URLSearchParams,
  allowed: (type: string) => boolean = () => true,
): Promise<boolean> {
  const supabase = await supabaseServer();
  const tokenHash = params.get("token_hash");
  const type = params.get("type");
  if (tokenHash && type && allowed(type)) {
    const { error } = await supabase.auth.verifyOtp({
      type: type as EmailOtpType,
      token_hash: tokenHash,
    });
    return !error;
  }
  const code = params.get("code");
  if (!code) return false;
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  return !error;
}
