/** Why someone can report. Keys match the check on reports.reason (migration 030). */
export const REPORT_REASONS = {
  scam: "Scam or fake listing",
  harassment: "Harassment or threats",
  prohibited: "Unsafe or banned item",
  not_marked_sold: "I bought it, but the seller hasn't marked it sold",
  other: "Something else",
} as const;

export type ReportReason = keyof typeof REPORT_REASONS;

/** What's being reported: exactly one of these. */
export type ReportTarget = { requestId: string } | { postId: string } | { userId: string };
