import type { PostCategory } from "@/types";

/**
 * Suggested places to meet: busy, staffed when open, and spread so every college
 * has one nearby. Names follow UCSC's own pages, checked December 26, 2026:
 *   https://guides.library.ucsc.edu/libraryhours
 *   https://dining.ucsc.edu/eat/index.html
 *
 * Quarry Plaza is left out on purpose. The Bay Tree Building is closed for
 * renovation until the 2027-28 school year:
 *   https://news.ucsc.edu/2026/01/bay-tree-building-closed-for-major-renovation/
 *
 * These are suggestions. Pickup location stays free text, up to 60 characters.
 */
export const MEETUP_SPOTS = [
  "McHenry Library",
  "Science & Engineering Library",
  "Cowell/Stevenson Dining Hall",
  "Crown/Merrill Dining Hall",
  "College Nine/John R. Lewis Dining Hall",
  "Porter/Kresge Dining Hall",
  "Rachel Carson/Oakes Dining Hall",
];

const TESTABLE_CATEGORIES = ["electronics", "gaming"];
/** Things you'd want to switch on. Only read when the seller picked no category. */
const DEVICE =
  /\b(tvs?|television|monitors?|laptops?|macbooks?|chromebooks?|computers?|pcs?|ipads?|tablets?|iphones?|phones?|smartphones?|airpods|headphones?|earbuds|speakers?|cameras?|consoles?|ps ?[2-5]|playstation|xbox|nintendo|kindle|printers?|projectors?|smartwatch|apple watch)\b/i;

/**
 * Whether to remind a buyer to test an item before paying. Most sellers skip the
 * category (three-tap listing), so an uncategorized listing goes by its title.
 */
export function shouldTestFirst(post: {
  type: PostCategory;
  title: string;
  category: string | null;
}): boolean {
  if (post.type !== "thrift") return false;
  if (post.category && post.category !== "other") return TESTABLE_CATEGORIES.includes(post.category);
  return DEVICE.test(post.title);
}
