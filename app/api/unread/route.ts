import { NextResponse } from "next/server";
import { fetchUnreadCounts } from "@/lib/queries";

export const dynamic = "force-dynamic";

/** The signed-in student's total unread messages, for the nav badge. */
export async function GET() {
  const counts = await fetchUnreadCounts();
  const unread = [...counts.values()].reduce((sum, n) => sum + n, 0);
  return NextResponse.json({ unread }, { headers: { "Cache-Control": "no-store" } });
}
