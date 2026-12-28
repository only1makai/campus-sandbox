import { ShieldCheck } from "lucide-react";

/** Shown to buyers of electronics, on the listing and in the chat. */
export default function TestFirstNote() {
  return (
    <p className="flex items-center gap-2 rounded-btn border-2 border-ink bg-cream px-3 py-2 text-meta font-semibold text-ink">
      <ShieldCheck size={16} className="shrink-0 text-live-green" />
      Meet in person and test it before you pay.
    </p>
  );
}
