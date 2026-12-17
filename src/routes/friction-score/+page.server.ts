import metaImage from "$lib/assets/og/friction-score.jpg";
import type { PageServerLoad } from "./$types";

// The Brand Friction landing page (Tim's Figma, RD-Sales-Funnel-LP 5575:215)
// and its survey. It was staging-only behind a content-visibility gate and
// noindexed until the survey existed (the operator, cockpit 2026-12-10); the
// survey's PR deleted the gate and both noindex guards, so it now renders
// wherever `staging` is promoted.
//
// Rendered per request, never prerendered, as it was behind the gate: nothing
// on it needs to be, and a prerendered copy is built once per deploy.
export const prerender = false;

export const load: PageServerLoad = () => {
  return {
    title: "Is your brand slowing down your next yes? | Reddoor Creative",
    // The share card is the page's own hero, the headline beside the printed
    // certificate, drawn at 1200 × 630 from the page itself (not the site's
    // typographic default card, which says only "Reddoor Creative").
    meta_image: metaImage,
    // The page draws its own header (wordmark and one CTA) in place of the
    // site's nav; the footer stays the site's (the operator, 2026-12-10).
    siteNav: false,
    // It is a funnel page (FUNNEL_PATHS, for the Meta pixel and its Lead), but
    // keeps the site footer rather than the funnel's three lines (the
    // operator, 2026-12-17, decisions/2026-12-17-0035-rd-friction-survey-forks).
    siteFooter: true,
  };
};
