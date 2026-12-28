import type { Post } from "@/types";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Postgres rejects any other id with an error, so a mistyped link would look
 *  like an outage instead of a page that doesn't exist. */
export const isUuid = (id: string) => UUID.test(id);

/**
 * Whether someone can still buy this. Same rule as the home feed's query. A
 * secondhand listing past its date stays 'available' until the hourly job marks
 * it expired, so the date counts too.
 */
export function isForSale(post: {
  type: Post["type"];
  status: string | null;
  expiresAt?: string | null;
}): boolean {
  if (post.type === "shop") return post.status === "in_stock" || post.status === "made_to_order";
  if (post.type !== "thrift" || post.status !== "available") return false;
  return !!post.expiresAt && Date.parse(post.expiresAt) > Date.now();
}
