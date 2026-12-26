import { NextResponse } from "next/server";
import { fetchOpenReportCount, fetchUnreadCounts } from "@/lib/queries";

export const dynamic = "force-dynamic";

/** The signed-in student's total unread messages, for the nav badge, and how many
 *  reports are waiting (null unless they're a moderator). */
export async function GET() {
  const [counts, reports] = await Promise.all([fetchUnreadCounts(), fetchOpenReportCount()]);
  const unread = [...counts.values()].reduce((sum, n) => sum + n, 0);
  return NextResponse.json({ unread, reports }, { headers: { "Cache-Control": "no-store" } });
}
