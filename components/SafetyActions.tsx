"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban, Flag } from "lucide-react";
import { sendReport, setBlocked } from "@/app/actions/safety";
import { attempt } from "@/lib/attempt";
import { REPORT_REASONS, type ReportReason, type ReportTarget } from "@/lib/reports";

const linkClass =
  "flex min-h-11 items-center gap-1 text-meta font-semibold text-text-secondary hover:text-ink disabled:opacity-60";
const buttonClass =
  "rounded-btn border-2 border-ink px-3 py-2 font-sans text-meta font-semibold text-ink shadow-resting transition-shadow hover:shadow-elevated disabled:opacity-60";

/**
 * Report, and block when there's a person to block. A report needs one tap on a
 * reason; the note is optional. `blocked` is left out where only reporting
 * makes sense, such as a listing.
 */
export default function SafetyActions({
  target,
  person,
  blocked,
  canReportSale = false,
}: {
  target: ReportTarget;
  person: { id: string; name: string };
  blocked?: boolean;
  /** the buyer in an open chat: the one person a missing Sold tap hurts */
  canReportSale?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<"report" | "block" | null>(null);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, startT] = useTransition();

  const isChat = "requestId" in target;
  const reasons = (Object.keys(REPORT_REASONS) as ReportReason[]).filter(
    (r) => r !== "not_marked_sold" || canReportSale,
  );

  const toggle = (panel: "report" | "block") => {
    setError(null);
    setSent(false);
    setOpen((now) => (now === panel ? null : panel));
  };

  const submitReport = () => {
    if (!reason) return;
    setError(null);
    startT(async () => {
      const result = await attempt(() => sendReport(target, reason, details));
      if (!result.ok) return setError(result.message);
      setSent(true);
      setOpen(null);
      setReason(null);
      setDetails("");
      router.refresh();
    });
  };

  const changeBlock = (next: boolean) => {
    setError(null);
    startT(async () => {
      const result = await attempt(() => setBlocked(person.id, next));
      if (!result.ok) return setError(result.message);
      setOpen(null);
      router.refresh();
    });
  };

  return (
    <div>
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={() => toggle("report")}
          aria-expanded={open === "report"}
          className={linkClass}
        >
          <Flag size={14} /> Report
        </button>
        {blocked === false && (
          <button
            type="button"
            onClick={() => toggle("block")}
            aria-expanded={open === "block"}
            className={linkClass}
          >
            <Ban size={14} /> Block
          </button>
        )}
        {blocked && (
          <button type="button" onClick={() => changeBlock(false)} disabled={busy} className={linkClass}>
            <Ban size={14} /> Unblock
          </button>
        )}
      </div>

      {open === "report" && (
        <div className="mt-1 rounded-card border-2 border-ink bg-card p-4 shadow-resting">
          <fieldset className="flex flex-col">
            <legend className="font-display text-card-title text-ink">What&rsquo;s wrong?</legend>
            {reasons.map((r) => (
              <label key={r} className="flex min-h-11 cursor-pointer items-center gap-2 text-body text-ink">
                <input
                  type="radio"
                  name="report-reason"
                  checked={reason === r}
                  onChange={() => setReason(r)}
                  className="h-4 w-4 shrink-0 accent-ink"
                />
                {REPORT_REASONS[r]}
              </label>
            ))}
          </fieldset>
          <textarea
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            rows={2}
            maxLength={500}
            aria-label="Anything else we should know (optional)"
            placeholder="Anything else we should know? (optional)"
            className="mt-1 w-full rounded-btn border-2 border-ink bg-cream p-2 text-body text-ink placeholder:text-text-faint focus:bg-card focus:outline-none"
          />
          <p className="mt-1 text-meta text-text-secondary">
            {isChat
              ? `Campus Sandbox will be able to read this chat until the report is reviewed, and it won't clear before then. ${person.name} isn't told.`
              : `${person.name} isn't told who reported this.`}
          </p>
          <button
            type="button"
            onClick={submitReport}
            disabled={busy || !reason}
            className={`${buttonClass} mt-3 bg-gold hover:bg-gold-hover`}
          >
            {busy ? "Sending…" : "Send report"}
          </button>
        </div>
      )}

      {open === "block" && (
        <div className="mt-1 rounded-card border-2 border-ink bg-card p-4 shadow-resting">
          <p className="text-body text-ink">
            Block {person.name}? You won&rsquo;t be able to message each other. You can undo this.
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => changeBlock(true)}
              disabled={busy}
              className={`${buttonClass} bg-gold hover:bg-gold-hover`}
            >
              {busy ? "Blocking…" : "Block"}
            </button>
            <button
              type="button"
              onClick={() => setOpen(null)}
              className={`${buttonClass} bg-card hover:bg-paper`}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {sent && (
        <p role="status" className="text-meta font-semibold text-ink">
          Report sent. Thanks for telling us.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-1 rounded-chip border-2 border-ink bg-tomato px-2 py-1 text-meta font-semibold text-white">
          {error}
        </p>
      )}
    </div>
  );
}
