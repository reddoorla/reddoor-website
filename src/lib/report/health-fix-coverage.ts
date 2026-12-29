import type { Fix } from "./model";
import { HEALTH_FIXES } from "./narrative";

/** The audit's own fixes for a site check name it by a key of their own. */
const ADDRESSED_ROW: Record<string, string> = {
  "headings-h1": "h1-present",
  "meta-canonical": "canonical-self",
};

/** Is one of these fixes the one for this problem row? */
function hasFix(rowKey: string, fixes: readonly Fix[]): boolean {
  const covers = Object.hasOwn(HEALTH_FIXES, rowKey) ? HEALTH_FIXES[rowKey]!.covers : null;
  return fixes.some(
    (f) =>
      f.rowKey === rowKey ||
      (f.addresses && (ADDRESSED_ROW[f.addresses] ?? f.addresses) === rowKey) ||
      // The audit's own fix, matched as `healthFixEntries` matches it.
      (!f.rowKey && covers?.test(f.title)),
  );
}

/**
 * The sentence that points from the problem rows under "Does it work" to
 * "what to fix" (DES-04). It used to promise "Each of these has a matching
 * item" whenever a row alerted, and most site-check rows have no fix.
 *
 * `fixes` is the list "What to fix" prints, so the sentence cannot point at one
 * that is not there. "Each" is printed only when every problem row has a fix in
 * it, and nothing when none has (#390).
 *
 * Returns the text either side of the "what to fix" link, or null.
 */
export function fixLinkSentence(
  problemKeys: readonly string[],
  fixes: readonly Fix[],
): { before: string; after: string } | null {
  const fixed = problemKeys.filter((key) => hasFix(key, fixes)).length;
  if (fixed === 0) return null;
  if (fixed === problemKeys.length) {
    return { before: "Each of these has a matching item in ", after: "." };
  }
  return { before: "The ones we would act on first are in ", after: "." };
}
