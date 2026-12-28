import "server-only"; // holds the private push key
import { sendNotification, WebPushError } from "web-push";
import { formatPrice } from "@/lib/price";
import { REPORT_REASONS, type ReportReason } from "@/lib/reports";
import { describeSearch, matchesWords } from "@/lib/search";
import { supabaseService } from "@/lib/supabase";

/** Give someone with the chat open time to read the message before alerting. */
const READ_GRACE_MS = 4000;
/** An alert that can't be delivered in 3 days (phone off) is dropped. */
const TTL_SECONDS = 3 * 24 * 60 * 60;
/** Supabase returns at most 1,000 rows per call by default. */
const PAGE = 1000;

/**
 * The browser vendors' push services. Addresses come from the client, so
 * without this list a made-up one could point our server at any host.
 */
const PUSH_HOSTS = [
  "fcm.googleapis.com",
  "push.services.mozilla.com",
  "push.apple.com",
  "notify.windows.com",
];

export function isPushEndpoint(endpoint: string): boolean {
  try {
    const { protocol, hostname, port } = new URL(endpoint);
    return (
      protocol === "https:" &&
      port === "" &&
      PUSH_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`))
    );
  } catch {
    return false;
  }
}

type Device = { endpoint: string; p256dh: string; auth: string };

/** Null when alerts aren't set up on this server. */
function vapidDetails() {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return null;
  return { subject: "https://campussandbox.club", publicKey, privateKey };
}

/**
 * Send one notification to one device. Never throws. `topicId` is the chat or
 * listing it's about: a phone that was off gets the newest alert per topic, not
 * a pile of them.
 */
async function sendAlert(
  device: Device,
  alert: { title: string; body: string; url: string },
  { topicId, urgency }: { topicId: string; urgency: "normal" | "high" },
): Promise<void> {
  const vapid = vapidDetails();
  if (!vapid || !isPushEndpoint(device.endpoint)) return;
  try {
    await sendNotification(
      { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
      JSON.stringify(alert),
      {
        vapidDetails: vapid,
        TTL: TTL_SECONDS,
        urgency,
        topic: topicId.replaceAll("-", ""),
        timeout: 10_000,
      },
    );
  } catch (err) {
    const status = err instanceof WebPushError ? err.statusCode : undefined;
    if (status === 404 || status === 410) {
      // The browser dropped this address: alerts turned off or app removed.
      await supabaseService().from("push_subscriptions").delete().eq("endpoint", device.endpoint);
    } else {
      console.warn("[push] alert not delivered:", status ?? (err as Error).message);
    }
  }
}

/**
 * Alert the other person in a chat about a new message, or a sale to rate, on
 * every device where they turned alerts on. Never throws: the message is already
 * saved, and a failed alert must not look like a failed send.
 *
 * The alert names the sender and the listing but never quotes the message,
 * because chats clear and a notification would outlive them.
 */
export async function alertNewMessage(
  messageId: string,
  kind: "text" | "sold" = "text",
): Promise<void> {
  if (!vapidDetails()) return;

  try {
    await new Promise((resolve) => setTimeout(resolve, READ_GRACE_MS));

    const { data: targets, error } = await supabaseService().rpc("push_targets", {
      p_message_id: messageId,
    });
    if (error) throw new Error(error.message);

    await Promise.all(
      targets.map((target) =>
        sendAlert(
          target,
          {
            title:
              kind === "sold"
                ? `How was it? Rate ${target.sender_name}`
                : `New message from ${target.sender_name}`,
            body: target.post_title,
            url: `/requests/${target.request_id}`,
          },
          { topicId: target.request_id, urgency: "high" },
        ),
      ),
    );
  } catch (err) {
    console.warn("[push] alert failed:", (err as Error).message);
  }
}

/**
 * Alert everyone whose saved search fits a new listing. Category and price are
 * matched in the database, words here, with the same rule as the feed. Votes,
 * karma and ratings play no part. Never throws: the listing is already up.
 */
export async function alertSavedSearches(postId: string): Promise<void> {
  if (!vapidDetails()) return;

  try {
    const supabase = supabaseService();
    const { data: post, error: postError } = await supabase
      .from("posts")
      .select("title, description, price_cents, tags")
      .eq("id", postId)
      .single();
    if (postError) throw new Error(postError.message);

    // One alert per device, even when several of its searches match.
    const matches = new Map<string, { device: Device; search: string }>();
    for (let from = 0; ; from += PAGE) {
      const { data: targets, error } = await supabase
        .rpc("saved_search_targets", { p_post_id: postId })
        .order("search_id")
        .order("endpoint")
        .range(from, from + PAGE - 1);
      if (error) throw new Error(error.message);
      for (const target of targets) {
        if (matches.has(target.endpoint)) continue;
        if (!matchesWords(target.words, [post.title, post.description, post.tags[0]])) continue;
        const search = describeSearch({
          words: target.words,
          category: target.category,
          minCents: target.min_cents,
          maxCents: target.max_cents,
        });
        matches.set(target.endpoint, { device: target, search });
      }
      if (targets.length < PAGE) break;
    }

    await Promise.all(
      [...matches.values()].map(({ device, search }) =>
        sendAlert(
          device,
          {
            title: `${formatPrice(post.price_cents ?? 0)} · ${post.title}`,
            body: `New match for your saved search: ${search}`,
            url: `/p/${postId}`,
          },
          { topicId: postId, urgency: "normal" },
        ),
      ),
    );
  } catch (err) {
    console.warn("[push] saved search alert failed:", (err as Error).message);
  }
}

/**
 * Tell moderators a report came in. Names nobody: the details stay behind the
 * sign-in on /reports. Never throws: the report is already saved.
 */
export async function alertNewReport(reason: ReportReason): Promise<void> {
  if (!vapidDetails()) return;

  try {
    const { data: devices, error } = await supabaseService().rpc("moderator_targets");
    if (error) throw new Error(error.message);
    await Promise.all(
      devices.map((device) =>
        sendAlert(
          device,
          { title: "New report", body: REPORT_REASONS[reason], url: "/reports" },
          { topicId: "reports", urgency: "high" },
        ),
      ),
    );
  } catch (err) {
    console.warn("[push] report alert failed:", (err as Error).message);
  }
}
