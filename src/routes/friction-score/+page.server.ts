import { error } from "@sveltejs/kit";
import { currentlyShowsHidden } from "$lib/server/content-visibility";
import metaImage from "$lib/assets/og/friction-score.jpg";
import type { PageServerLoad } from "./$types";

// The Brand Friction landing page (Tim's Figma, RD-Sales-Funnel-LP 5575:215)
// is staging-only until Nicole's quiz exists: the operator's call, cockpit
// 2026-12-10. `staging` is promoted into `main` wholesale, so "staging only"
// cannot be a promise about which branch the code sits on. It is this gate:
// the page renders where the staging site's PRISMIC_HIDDEN_CONTENT=show is
// set, or in local dev, and is a 404 everywhere else, production included.
// Unlike hidden Prismic documents, a preview cookie does NOT open it: any
// `io.prismic.preview` cookie, stale or forged, would otherwise serve the page
// on production. To launch it, delete the gate.
//
// Rendered per request, never prerendered: a prerendered copy would be built
// once and served whatever the environment.
export const prerender = false;

export const load: PageServerLoad = ({ setHeaders }) => {
  // No cookie passed: the decision is dev or the staging variable alone.
  if (!currentlyShowsHidden(undefined)) error(404, "Not found");

  // One of two noindex guards, with the robots meta the layout prints from
  // meta_robots: a staging page must never be indexed.
  setHeaders({ "x-robots-tag": "noindex, nofollow" });

  return {
    title: "Is your brand slowing down your next yes? | Reddoor Creative",
    meta_robots: "noindex, nofollow",
    // The share card is the page's own hero, the headline beside the printed
    // certificate, drawn at 1200 × 630 from the page itself (not the site's
    // typographic default card, which says only "Reddoor Creative").
    meta_image: metaImage,
    // The page draws its own header (wordmark and one CTA) in place of the
    // site's nav; the footer stays the site's (the operator, 2026-12-10).
    siteNav: false,
  };
};
