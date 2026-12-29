import type { Handle } from "@sveltejs/kit/hooks";
import { building } from "$app/env";
import { applySecurityHeaders } from "$lib/security/headers";

/**
 * Give SSR responses the security headers that `netlify.toml` gives static ones.
 *
 * Netlify's `[[headers]]` never reach a function response, so before this the
 * 404 page and `/contact` — the site's only form, carrying a Turnstile widget —
 * were the two pages served with no CSP and no `nosniff`. See
 * `$lib/security/headers` for the policy and why it is enforced rather than
 * report-only.
 *
 * Prerendered pages are unaffected: they are served as files, so Netlify's copy
 * applies and this never runs for them. In `vite dev` nothing is prerendered, so
 * this covers everything — which is what makes the smoke suite's assertions
 * meaningful locally.
 */
export const handle: Handle = async ({ event, resolve }) => {
  // The path picks the framing policy: /slice-simulator is the one route the
  // CMS loads in an iframe from another origin (CMS_FRAMED_ROUTES).
  // Kit throws on reading a query while prerendering, and a file has none.
  const search = building ? "" : event.url.search;
  const response = await resolve(event);
  const { pathname } = event.url;
  // The root layout asks the CDN to keep every page, and Kit copies that onto
  // an error: a product published a moment later, or a shop back after an
  // outage, would stay an error for minutes (#405). A client-side navigation
  // gets its error inside a 200, so the shop's loads say so in `locals` too.
  const shopError = response.status >= 400 && /^\/shop(\/|$)/.test(pathname);
  if (shopError || event.locals.uncached) {
    response.headers.set("Netlify-CDN-Cache-Control", "no-store");
  }
  return applySecurityHeaders(response, pathname, search);
};
