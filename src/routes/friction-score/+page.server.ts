import { error } from "@sveltejs/kit";
import { currentlyShowsHidden, PREVIEW_COOKIE } from "$lib/server/content-visibility";
import type { PageServerLoad } from "./$types";

// The Brand Friction landing page (Tim's Figma, RD-Sales-Funnel-LP 5575:215)
// is staging-only until Nicole's quiz exists: the operator's call, cockpit
// 2026-12-10. `staging` is promoted into `main` wholesale, so "staging only"
// cannot be a promise about which branch the code sits on. It is this gate:
// the page renders where hidden Prismic content is shown (the staging site's
// PRISMIC_HIDDEN_CONTENT=show, local dev, a preview session) and is a 404
// everywhere else, production included. To launch it, delete the gate.
//
// Rendered per request, never prerendered: a prerendered copy would be built
// once and served whatever the environment.
export const prerender = false;

export const load: PageServerLoad = ({ cookies, setHeaders }) => {
  if (!currentlyShowsHidden(cookies.get(PREVIEW_COOKIE))) error(404, "Not found");

  // One of two noindex guards, with the robots meta the layout prints from
  // meta_robots: a staging page must never be indexed.
  setHeaders({ "x-robots-tag": "noindex, nofollow" });

  return {
    title: "Is your brand slowing down your next yes? | Reddoor Creative",
    meta_robots: "noindex, nofollow",
    // The page draws its own header (wordmark and one CTA), not the site's.
    siteChrome: false,
  };
};
