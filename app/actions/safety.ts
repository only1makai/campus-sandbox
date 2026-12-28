"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { alertNewReport } from "@/lib/push";
import { REPORT_REASONS, type ReportReason, type ReportTarget } from "@/lib/reports";
import { supabaseServer } from "@/lib/supabase/server";

export type SafetyResult = { ok: true } | { ok: false; message: string };

const failed = (what: string, message: string): SafetyResult => {
  console.warn(`[safety] ${what} failed:`, message);
  if (message.includes("report limit reached")) {
    return { ok: false, message: "You've sent 10 reports today. Try again tomorrow." };
  }
  if (message.includes("auth required") || message.includes("permission denied")) {
    return { ok: false, message: "Sign in first." };
  }
  return { ok: false, message: "That didn't go through. Try again in a moment." };
};

export async function sendReport(
  target: ReportTarget,
  reason: ReportReason,
  details: string,
): Promise<SafetyResult> {
  if (!Object.hasOwn(REPORT_REASONS, reason)) return { ok: false, message: "Pick a reason." };

  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("create_report", {
    p_reason: reason,
    p_details: details.trim().slice(0, 500) || null,
    p_request_id: "requestId" in target ? target.requestId : null,
    p_post_id: "postId" in target ? target.postId : null,
    p_user_id: "userId" in target ? target.userId : null,
  });
  if (error) return failed("report", error.message);

  after(() => alertNewReport(reason));
  if ("requestId" in target) revalidatePath(`/requests/${target.requestId}`);
  return { ok: true };
}

export async function setBlocked(userId: string, blocked: boolean): Promise<SafetyResult> {
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc(blocked ? "block_user" : "unblock_user", {
    p_user_id: userId,
  });
  if (error) return failed(blocked ? "block" : "unblock", error.message);
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Moderators only, enforced in the RPC. */
export async function resolveReport(reportId: string): Promise<SafetyResult> {
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("resolve_report", { p_report_id: reportId });
  if (error) return failed("review", error.message);
  revalidatePath("/reports");
  return { ok: true };
}
