/**
 * The fourth column of Tim's survey doc, "A low answer tells you", keyed by
 * statement number. Tim, 2026-12-14: "This is info for us, not them". It lives
 * under `$lib/server` so SvelteKit refuses to bundle it into the browser, and it
 * is written only into the CRM note for whoever takes the discovery call.
 */
export const LOW_ANSWER_TELLS: Readonly<Record<number, string>> = {
  1: "They lead with the technology, not the problem",
  2: "Engineering voice is running the brand",
  3: "No shared story; every pitch is improvised",
  4: "Investors are doing the work of connecting dots",
  5: "The deck can't travel without the founder",
  6: "Diligence surfaces inconsistency, which reads as risk",
  7: "Clinicians can't picture it in their day",
  8: "Proof exists but is buried or too technical",
  9: "Materials feel salesy or unfinished",
  10: "They sell to users but not to the people who sign",
  11: "The economic case lives in a spreadsheet, not the story",
  12: "Status quo is winning by default",
  13: "Possible compliance exposure; urgent",
  14: "No claims guardrails across the team",
  15: "They look like a startup to risk-averse buyers",
  16: "Brand system is missing or ignored",
  17: "They look smaller than they are",
  18: "They've outgrown their launch brand",
};

/** An answer of 1 or 2 ("Not at all" or "Rarely") is a low answer. */
export const LOW_ANSWER_MAX = 2;
