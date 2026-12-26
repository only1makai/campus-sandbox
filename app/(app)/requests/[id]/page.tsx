import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getCurrentUser } from "@/lib/identity";
import {
  CHAT_HISTORY_LIMIT,
  fetchBuyers,
  fetchChatSafety,
  fetchMyRating,
  fetchRequestThread,
} from "@/lib/queries";
import SellerBadge from "@/components/SellerBadge";
import RequestStatusPill from "@/components/RequestStatusPill";
import AlertsCard from "@/components/AlertsCard";
import ChatMessages from "@/components/ChatMessages";
import MessageComposer from "@/components/MessageComposer";
import RequestActions from "@/components/RequestActions";
import RatingPrompt from "@/components/RatingPrompt";
import SafetyActions from "@/components/SafetyActions";
import TestFirstNote from "@/components/TestFirstNote";
import { shouldTestFirst } from "@/lib/meetup";

export const dynamic = "force-dynamic";

export default async function RequestThreadPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=/requests/${id}`);

  const thread = await fetchRequestThread(id, user.id);

  // Null = no such request OR the viewer isn't a participant (RLS returned zero
  // rows). Both render the same not-found — a third party sees nothing.
  if (!thread) {
    return (
      <main className="flex flex-1 items-center justify-center px-6 py-16">
        <div className="w-full max-w-md rounded-card border-2 border-ink bg-card p-8 text-center shadow-resting">
          <h1 className="font-display text-heading text-ink">Request not found</h1>
          <p className="mt-2 text-body text-text-secondary">
            This request doesn&apos;t exist, or you&apos;re not part of it.
          </p>
          <Link
            href="/requests"
            className="mt-4 inline-flex items-center justify-center rounded-btn border-2 border-ink bg-gold px-4 py-2 font-sans text-meta font-semibold text-ink shadow-resting transition-shadow hover:shadow-elevated hover:bg-gold-hover"
          >
            Back to requests
          </Link>
        </div>
      </main>
    );
  }

  const counterpart = thread.myRole === "buyer" ? thread.seller : thread.buyer;
  const safety = await fetchChatSafety(thread.id);
  const closed = thread.status === "declined" || thread.status === "expired";
  const myRating =
    thread.myRole === "buyer" && thread.status === "fulfilled"
      ? await fetchMyRating(thread.id)
      : null;
  const selling = thread.myRole === "seller" && thread.status === "open";
  const buyers = selling ? await fetchBuyers(thread.post.id, user.id) : null;
  const sellerName = thread.seller.displayName?.trim() || `@${thread.seller.handle}`;

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-6 pt-8">
      <Link
        href="/requests"
        className="inline-flex items-center gap-1 text-meta font-semibold text-link-blue hover:underline"
      >
        <ArrowLeft size={14} />
        All requests
      </Link>

      {/* thread header */}
      <div className="mt-3 rounded-card border-2 border-ink bg-card p-4 shadow-resting">
        <div className="flex items-center justify-between gap-2">
          <h1 className="min-w-0 truncate font-display text-heading text-ink">
            {thread.post.title}
          </h1>
          <RequestStatusPill status={thread.status} />
        </div>
        <div className="mt-2 flex items-center gap-2 text-meta text-text-secondary">
          <span>{thread.myRole === "buyer" ? "Seller:" : "Buyer:"}</span>
          <SellerBadge profile={counterpart} />
        </div>
      </div>
      <SafetyActions
        target={{ requestId: thread.id }}
        person={{
          id: counterpart.id,
          name: counterpart.displayName?.trim() || `@${counterpart.handle}`,
        }}
        blocked={safety.blockedByMe}
        canReportSale={thread.myRole === "buyer" && thread.status === "open"}
      />

      {thread.myRole === "buyer" &&
        thread.status === "open" &&
        !thread.post.sold &&
        !safety.messagingOff &&
        shouldTestFirst(thread.post) && <TestFirstNote />}

      {thread.messages.length === CHAT_HISTORY_LIMIT && (
        <p className="mt-1 text-meta text-text-faint">
          Showing the latest {CHAT_HISTORY_LIMIT} messages.
        </p>
      )}

      <ChatMessages
        requestId={thread.id}
        userId={user.id}
        status={thread.status}
        sellerName={sellerName}
        history={thread.messages}
      />

      {/* how long the chat lasts: mirrors cleanup_expired_requests (migration 030) */}
      <p className="mt-3 text-meta text-text-secondary">
        {safety.reportedByMe
          ? "You reported this chat. It's kept until the report is reviewed."
          : thread.status === "open"
            ? "This chat is temporary. It clears after 14 days without a message, or 48 hours after the sale is done, unless it's been reported."
            : "This chat clears once it's been quiet for 48 hours, unless it's been reported."}
      </p>

      {!closed && !safety.messagingOff && <AlertsCard promptOnly />}

      {/* seller actions on an open request */}
      {buyers && (
        <div className="mt-3">
          <RequestActions
            requestId={thread.id}
            post={thread.post}
            buyers={buyers.buyers}
            // Only a one-time item can be gone for good.
            soldTo={thread.post.type === "thrift" ? buyers.soldTo : null}
          />
        </div>
      )}

      {thread.myRole === "buyer" && thread.status === "open" && thread.post.sold && (
        <p className="mt-3 text-meta font-semibold text-text-secondary">
          The seller marked this item as sold.
        </p>
      )}

      {/* buyer rating once the seller marks it sold */}
      {thread.myRole === "buyer" && thread.status === "fulfilled" && (
        <div className="mt-3">
          <RatingPrompt requestId={thread.id} sellerName={sellerName} existingRating={myRating} />
        </div>
      )}

      {/* stays in reach while the chat scrolls, above the phone tab bar */}
      <div className="sticky bottom-14 -mx-6 mt-3 bg-paper px-6 py-3 md:bottom-0">
        <MessageComposer requestId={thread.id} closed={closed} blocked={safety.messagingOff} />
      </div>
    </main>
  );
}
