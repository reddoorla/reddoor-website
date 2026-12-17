/**
 * Where every "Get My Friction Score" button on /friction-score goes.
 *
 * The Brand Friction Survey is a pop-up on the page itself
 * ($lib/components/friction-score/FrictionSurvey.svelte), opened by any link to
 * `#brand-friction-survey`. The link stays a real fragment, so the page's query
 * string (campaign utm_* tags, which reach the CRM through the survey's
 * `location.href`) is never dropped, and without JS it reaches the page's
 * <noscript> note instead of doing nothing.
 */
export const SURVEY_ANCHOR = "brand-friction-survey";

/** The page's "What you'll learn" section, which the buttons used to scroll
 *  to before the survey existed. */
export const FALLBACK_ANCHOR = "what-youll-learn";

export const FRICTION_SCORE_CTA_HREF: string = `#${SURVEY_ANCHOR}`;
