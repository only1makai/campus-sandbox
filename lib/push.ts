import "server-only"; // holds the private push key
import { sendNotification, WebPushError } from "web-push";
import { supabaseService } from "@/lib/supabase";

/** Give someone with the chat open time to read the message before alerting. */
const READ_GRACE_MS = 4000;
/** An alert that can't be delivered in 3 days (phone off) is dropped. */
const TTL_SECONDS = 3 * 24 * 60 * 60;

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
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return; // alerts not set up

  try {
    await new Promise((resolve) => setTimeout(resolve, READ_GRACE_MS));

    const supabase = supabaseService();
    const { data: targets, error } = await supabase.rpc("push_targets", {
      p_message_id: messageId,
    });
    if (error) throw new Error(error.message);

    await Promise.all(
      targets
        .filter((target) => isPushEndpoint(target.endpoint))
        .map(async (target) => {
          try {
            await sendNotification(
              { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
              JSON.stringify({
                title:
                  kind === "sold"
                    ? `How was it? Rate ${target.sender_name}`
                    : `New message from ${target.sender_name}`,
                body: target.post_title,
                url: `/requests/${target.request_id}`,
              }),
              {
                vapidDetails: { subject: "https://campussandbox.club", publicKey, privateKey },
                TTL: TTL_SECONDS,
                urgency: "high",
                // A phone that was off gets one alert per chat, not one per message.
                topic: target.request_id.replaceAll("-", ""),
                timeout: 10_000,
              },
            );
          } catch (err) {
            const status = err instanceof WebPushError ? err.statusCode : undefined;
            if (status === 404 || status === 410) {
              // The browser dropped this address: alerts turned off or app removed.
              await supabase.from("push_subscriptions").delete().eq("endpoint", target.endpoint);
            } else {
              console.warn("[push] alert not delivered:", status ?? (err as Error).message);
            }
          }
        }),
    );
  } catch (err) {
    console.warn("[push] alert failed:", (err as Error).message);
  }
}
