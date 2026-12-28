import { NextResponse, type NextRequest } from "next/server";
import { signInFromEmailLink } from "@/lib/email-link";

/** Lands password-reset links. The destination is fixed, so no redirect target
 *  from the link is ever followed. */
export async function GET(request: NextRequest) {
  const ok = await signInFromEmailLink(
    request.nextUrl.searchParams,
    (type) => type === "recovery",
  );
  return NextResponse.redirect(new URL(ok ? "/reset-password" : "/login?error=reset", request.url));
}
