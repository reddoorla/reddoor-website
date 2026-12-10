/**
 * Where every "Get My Friction Score" button on /friction-score goes.
 *
 * The quiz behind it is not built yet (Nicole is designing the questionnaire),
 * so until it is, the buttons scroll to the page's own "What you'll learn"
 * section: never a 404. When the quiz has a URL, set `QUIZ_URL` here and every
 * button follows; nothing else on the page names a destination.
 *
 * The quiz must keep the landing page's query string when it takes over:
 * campaign tags (utm_*) reach the CRM through the funnel form's `location.href`.
 */
export const QUIZ_URL: string | null = null;

/** The in-page fallback while there is no quiz. */
export const FALLBACK_ANCHOR = "what-youll-learn";

export const FRICTION_SCORE_CTA_HREF: string = QUIZ_URL ?? `#${FALLBACK_ANCHOR}`;
