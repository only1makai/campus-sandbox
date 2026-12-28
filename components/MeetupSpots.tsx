import { MapPin } from "lucide-react";
import { MEETUP_SPOTS } from "@/lib/meetup";

/**
 * Tappable campus meetup spots. The caller decides what a tap fills in. One row
 * that scrolls sideways on phones, so the list doesn't cover an open chat.
 */
export default function MeetupSpots({
  onPick,
  picked,
}: {
  onPick: (spot: string) => void;
  picked?: string;
}) {
  return (
    <div role="group" aria-label="Campus meetup spots" className="flex gap-2 overflow-x-auto pb-1 md:flex-wrap">
      {MEETUP_SPOTS.map((spot) => (
        <button
          key={spot}
          type="button"
          aria-pressed={picked === undefined ? undefined : picked === spot}
          onClick={() => onPick(spot)}
          className={`flex min-h-11 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border-2 border-ink px-3 py-1 text-left text-meta font-semibold text-ink transition-colors ${
            picked === spot ? "bg-gold" : "bg-card hover:bg-cream"
          }`}
        >
          <MapPin size={13} className="shrink-0" /> {spot}
        </button>
      ))}
    </div>
  );
}
