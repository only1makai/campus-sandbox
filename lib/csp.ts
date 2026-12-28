/** The Supabase project, the only outside address pages load from. */
const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL
  ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin
  : "";

/**
 * What a page may load, and who may put it in a frame. Scripts only run with
 * this request's one-time nonce, which Next adds to its own, so a script that
 * someone managed to inject into a page would be ignored.
 */
export function contentSecurityPolicy(nonce: string): string {
  const dev = process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev}`,
    "style-src 'self' 'unsafe-inline'", // framer-motion writes style attributes
    `img-src 'self' data: blob: ${supabase}`,
    `connect-src 'self' ${supabase} ${supabase.replace(/^http/, "ws")}`,
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}
