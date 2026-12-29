/**
 * The assistant's words as the page prints them, and the identity a statement
 * is known by. Kept apart from `model.ts` and `overrides.ts`: both need them,
 * and they already import each other.
 */

/** The words without their Markdown emphasis. What the page prints, so it is also
 *  what a pattern must read: "a **4.8** rating" is a rating. */
export function withoutEmphasis(text: string): string {
  return (
    text
      .replace(/(\*\*|__)(?=\S)([\s\S]+?)(?<=\S)\1/g, "$2")
      // A quote cut inside the emphasis has one end of the pair: "Rating:** 4.2".
      // Between two word characters it is not emphasis: "2**3".
      .replace(/(?<!\w)\*\*(?=\S)|(?<=\S)\*\*(?!\w)/g, "")
      .replace(/(?<![\w*])\*(?=\S)([^*\n]+?)(?<=\S)\*(?![\w*])/g, "$1")
      .replace(/(?<!\w)_(?=\S)([^_\n]+?)(?<=\S)_(?!\w)/g, "$1")
      .replace(/`+([^`\n]+)`+/g, "$1")
  );
}

/**
 * The assistant's words as a reader sees them. The model's quote can carry
 * markdown emphasis, which a reader would see as stray asterisks: "**Example
 * Studio**" printed as stars on a document sent to a prospect. The emphasis
 * markers are dropped for display only; the words are untouched, so the quote
 * still survives being checked against the answer.
 */
export function displayQuote(text: string): string {
  return nested(withoutEmphasis(text).trim());
}

/**
 * The quote marks inside a quote. The page wraps every quote in its own marks,
 * so one that starts or ends with a mark printed doubled: `""Northwind
 * Creative" isn't a single…"`. A pair around the whole quote goes; otherwise
 * inner pairs become single marks, and a mark with no partner at either end
 * goes, unless it is a straight mark after a figure, where it means inches. A
 * quote with marks only in its middle is left as it is.
 */
function nested(text: string): string {
  if (!/^["“”]|["“”]$/.test(text)) return text;
  // Which mark closes which. A straight mark opens after a space or a bracket.
  const open: number[] = [];
  const pairs: [number, number][] = [];
  for (const m of text.matchAll(/["“”]/g)) {
    const i = m.index;
    const opens = m[0] === "“" || (m[0] === '"' && /^$|[\s([—–-]/.test(text.charAt(i - 1)));
    if (opens) open.push(i);
    else if (open.length > 0) pairs.push([open.pop()!, i]);
  }
  const last = text.length - 1;
  if (pairs.some(([a, b]) => a === 0 && b === last)) return nested(text.slice(1, -1).trim());
  const chars = text.split("");
  for (const [a, b] of pairs) {
    chars[a] = "‘";
    chars[b] = "’";
  }
  return chars
    .join("")
    .replace(/^["“”]|[“”]$|(?<!\d)"$/g, "")
    .trim();
}

/**
 * A statement's identity on the page: its quote as printed, with case and
 * whitespace folded. Several rows can share one quote, because the model splits
 * one sentence into several claims, and the page prints that sentence once. The
 * question it answered is not part of the identity: the same sentence is the
 * same statement whichever question drew it out.
 *
 * An empty quote has nothing to print under, so each such row keeps its own
 * question: two unquoted rows under two questions are two statements.
 */
export function statementIdentity(a: { engineQuote: string; query: unknown }): string {
  const folded = displayQuote(a.engineQuote).replace(/\s+/g, " ").trim().toLowerCase();
  return folded === "" ? `\u0000${String(a.query)}` : folded;
}
