import { questionsFor } from "./questions";

/**
 * Every heading and option the surveys have shown since 2026-08-20, old wording
 * included. A page left open across a copy change still sends the old strings,
 * and they are the site's words, not the visitor's (#322). Add to it, never
 * replace: the test beside this file fails until a new string in questions.ts is
 * here too.
 */
export const RELEASED_HEADINGS: readonly string[] = [
  "What problems are you experiencing?",
  "Where can we check out your work?",
  "What are your goals for this project?",
  "Is there anyone else involved in this project?",
  "Would you expect to pay $10,000+ to diagnose the problem and rebrand your business if needed?",
  "What do you need help with?",
  "Where can we see your current website?",
  "What's the main job your website needs to do?",
  "What's your budget for this project?",
  // Until 2026-08-24.
  "What would you expect to pay to rebrand a business and execute all the deliverables, if needed?",
];

export const RELEASED_OPTIONS: readonly string[] = [
  "Bigger companies are squeezing out small and medium-sized businesses",
  "Outdated sales and marketing materials",
  "Scattered messaging with inconsistent look and feel",
  "Brand lacks the credibility that buyers expect",
  "Using DIY tools with little or no success",
  "Internal team is too busy or not capable",
  "Building brand recognition and trust that converts customers",
  "Confidence to compete in new markets",
  "Marketing deliverables that do the selling for you",
  "Command instant credibility with healthcare workers",
  "Consistency across all marketing and sales presentations",
  "Just myself",
  "My business partner",
  "My department head",
  "Our board of directors",
  "Other",
  "Yes",
  "No",
  "A new website",
  "Redesigning our current website",
  "Showing up in Google and AI search",
  "Keeping our site updated",
  "Not sure yet",
  "Bring in leads and calls",
  "Sell online",
  "Make us look credible",
  "Support hiring",
  "Under $5,000",
  "$5,000 - $10,000",
  "$10,000 - $25,000",
  "$25,000+",
  // Until 2026-08-24.
  "Less than $10,000",
  "$10,000 - 30,000",
  "$30,000 - 50,000",
  "$50,000 - 100,000",
  "$100,000 - 200,000",
  "I don't have a budget, and I'm unsure of how much something like this costs.",
  // Until 2026-08-20.
  "To be honest, I have no idea because I'm not sure how much these things cost.",
];

/** What the site itself may have put in an answer to this survey. */
export function surveyText(surveyId: string): { headings: Set<string>; options: Set<string> } {
  // A survey this build does not know showed nothing we can vouch for.
  const known = questionsFor(surveyId) !== undefined;
  return {
    headings: new Set(known ? RELEASED_HEADINGS : []),
    options: new Set(known ? RELEASED_OPTIONS : []),
  };
}
