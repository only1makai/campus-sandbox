import { NextResponse, type NextRequest } from "next/server";
import { signInFromEmailLink } from "@/lib/email-link";
import { safeInternalPath } from "@/lib/redirect";

/** Lands email-confirmation links; verifies the token and signs the user in. */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const ok = await signInFromEmailLink(searchParams);
  const path = ok ? safeInternalPath(searchParams.get("next")) : "/login?error=confirmation";
  return NextResponse.redirect(new URL(path, request.url));
}
