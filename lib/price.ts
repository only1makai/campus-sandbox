/** 4000 → "$40", 1250 → "$12.50". */
export function formatPrice(cents: number): string {
  return `$${(cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: cents % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

/** "$1,200" → 120000. NaN for anything that isn't a plain dollar amount, so a
 *  typo is caught instead of silently posting at the wrong price. */
export function toCents(input: string): number {
  const clean = input.replace(/[$,\s]/g, "");
  return /^(\d+\.?\d{0,2}|\.\d{1,2})$/.test(clean) ? Math.round(parseFloat(clean) * 100) : NaN;
}
