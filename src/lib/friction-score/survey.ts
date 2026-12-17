/**
 * The Brand Friction Survey's visitor-facing content: Tim's Google Doc "Brand
 * Friction Survey: Intro, Email Gate and Questions", word for word.
 *
 * The doc's fourth column ("A low answer tells you") is NOT here. Tim, in a doc
 * comment on 2026-12-14: "This is info for us, not them". Anything in this
 * module ships in the browser bundle, so those lines live server-side only, in
 * `$lib/server/friction-survey-notes`, and reach the CRM note and nothing else.
 */

export type CategoryId =
  | "message-clarity"
  | "investor-confidence"
  | "clinician-trust"
  | "buyer-readiness"
  | "regulatory-confidence"
  | "visual-consistency";

/** The six categories in the doc's order, which is also the tie-break order
 *  for the Biggest Barrier. */
export const CATEGORIES: readonly { id: CategoryId; label: string }[] = [
  { id: "message-clarity", label: "Message Clarity" },
  { id: "investor-confidence", label: "Investor Confidence" },
  { id: "clinician-trust", label: "Clinician Trust" },
  { id: "buyer-readiness", label: "Buyer Readiness" },
  { id: "regulatory-confidence", label: "Regulatory Confidence" },
  { id: "visual-consistency", label: "Visual Consistency" },
];

export type Statement = { n: number; category: CategoryId; text: string };

/** One at a time, grouped by category, in this order (the doc). */
export const STATEMENTS: readonly Statement[] = [
  {
    n: 1,
    category: "message-clarity",
    text: "Someone outside our industry could explain what we do after 10 seconds on our homepage.",
  },
  {
    n: 2,
    category: "message-clarity",
    text: "Our messaging leads with the problem we solve, not the technology we built.",
  },
  {
    n: 3,
    category: "message-clarity",
    text: "Everyone on our team describes the company the same way.",
  },
  {
    n: 4,
    category: "investor-confidence",
    text: "Our pitch deck tells a clear story, not just a stack of data.",
  },
  {
    n: 5,
    category: "investor-confidence",
    text: "Investors understand our market opportunity without us walking them through it.",
  },
  {
    n: 6,
    category: "investor-confidence",
    text: "Our deck, website and LinkedIn feel like they come from the same company.",
  },
  {
    n: 7,
    category: "clinician-trust",
    text: "Our materials speak to clinical outcomes and workflow, not just product features.",
  },
  {
    n: 8,
    category: "clinician-trust",
    text: "Our clinical evidence is easy to find and easy to understand.",
  },
  {
    n: 9,
    category: "clinician-trust",
    text: "A physician would feel comfortable sharing our materials with a colleague.",
  },
  {
    n: 10,
    category: "buyer-readiness",
    text: "We have a clear value story for hospital administrators and value analysis committees.",
  },
  {
    n: 11,
    category: "buyer-readiness",
    text: "We can show ROI, cost savings or a reimbursement path in plain language.",
  },
  {
    n: 12,
    category: "buyer-readiness",
    text: "Our materials answer “why switch from what we use now?”",
  },
  {
    n: 13,
    category: "regulatory-confidence",
    text: "Our claims are consistent with our current regulatory status.",
  },
  {
    n: 14,
    category: "regulatory-confidence",
    text: "We know which words and claims we can’t use yet, and our team follows that.",
  },
  {
    n: 15,
    category: "regulatory-confidence",
    text: "Our brand feels established and credible, not early and experimental.",
  },
  {
    n: 16,
    category: "visual-consistency",
    text: "Our logo, colors and typography hold together on every touchpoint.",
  },
  {
    n: 17,
    category: "visual-consistency",
    text: "Our brand looks like it belongs next to the companies we compete with.",
  },
  {
    n: 18,
    category: "visual-consistency",
    text: "Our brand still fits who we are today.",
  },
];

/**
 * The one answer scale. A higher number is always less friction. The doc
 * writes the labels "Not at all true … Completely true"; Nicole's frames print
 * them under a "This is true:" lead-in, which carries the "true", so each card
 * reads as the frame draws it ("1 – Not at all").
 */
export const SCALE: readonly { value: 1 | 2 | 3 | 4 | 5; label: string; full: string }[] = [
  { value: 1, label: "Not at all", full: "Not at all true" },
  { value: 2, label: "Rarely", full: "Rarely true" },
  { value: 3, label: "Somewhat", full: "Somewhat true" },
  { value: 4, label: "Mostly", full: "Mostly true" },
  { value: 5, label: "Completely", full: "Completely true" },
];

export const INTRO = {
  headline: "Brand Friction Survey",
  subhead: "18 statements. 4 minutes. Be honest.",
  body: "Rate how true each statement is for your company today, not where you plan to be. There are no wrong answers, only useful ones.",
  // Nicole's frame 5595:238; Tim's doc says "Start" (the operator chose the
  // frame, 2026-12-17).
  button: "Get Started",
};

export const GATE = {
  kicker: "Survey complete",
  thanks: "Thank You!",
  headline: "Your Brand Friction Scorecard is ready.",
  body: "Tell us where to send your full Scorecard, including your category breakdown and your Biggest Barrier.",
  button: "Show my Scorecard",
  fine: "We’ll send your results and a few short follow-ups. Unsubscribe anytime.",
};

export const ROLES = ["Founder or CEO", "Commercial or Marketing lead", "Other"] as const;
export const STAGES = ["Pre-seed or seed", "Series A", "Series B or later", "Commercial"] as const;
