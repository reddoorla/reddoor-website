import { isCredentialUrl } from "$lib/url/credentialPaths";

/**
 * The site's security headers, in one place.
 *
 * ── Why this file exists ──────────────────────────────────────────────────
 *
 * Netlify attaches `[[headers]]` only to STATICALLY SERVED files. Every SSR
 * response — the 404 page, and `/contact`, which is `prerender = false` for its
 * form action — shipped with no custom headers at all. So the one page on the
 * site that takes a form submission and embeds a Turnstile widget was the one
 * page with no CSP, no `nosniff`, and no framing protection. Exactly backwards.
 *
 * `hooks.server.ts` applies these to SSR responses; `netlify.toml` applies the
 * same values to static ones. Two copies of a policy drift, so `headers.test.ts`
 * parses `netlify.toml` and asserts the CSP matches this file byte for byte.
 * Change one and the test names the other.
 *
 * ── Why enforcing, rather than Report-Only ────────────────────────────────
 *
 * Report-Only was the right call when this policy was first written and nobody
 * knew what it would break. It is the wrong call now: this exact string has been
 * ENFORCED on every prerendered page of this same app since 2026-07-16, and the
 * SSR routes render the same components from the same bundle. The only thing
 * `/contact` adds is Turnstile, whose hosts are already in `script-src` and
 * `frame-src`. And we run no report collector — `Report-Only` here would send
 * violations to the browser console, where nobody is looking, while leaving the
 * page unprotected. A smoke test that fails on any `securitypolicyviolation` is
 * worth more than a report nobody receives.
 */

/**
 * The policy. Kept identical to `netlify.toml`'s — see the long comment there
 * for why each entry is present, especially `p.typekit.net` in `style-src`
 * (dropping it silently fell the whole type family back to system sans).
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self'",
  "frame-ancestors 'self'",
  "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://www.google-analytics.com https://static.cdn.prismic.io https://challenges.cloudflare.com https://connect.facebook.net",
  "style-src 'self' 'unsafe-inline' https://use.typekit.net https://p.typekit.net https://fonts.googleapis.com",
  "font-src 'self' data: https://use.typekit.net https://p.typekit.net https://fonts.gstatic.com",
  "img-src 'self' data: https:",
  "frame-src https://player.vimeo.com https://*.prismic.io https://challenges.cloudflare.com https://app.netlify.com",
  "media-src 'self' https://reddoor-la.cdn.prismic.io https://prismic-io.s3.amazonaws.com https://media.reddoorla.com",
  "connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://*.g.doubleclick.net https://*.google.com https://*.prismic.io https://*.typekit.net https://www.facebook.com",
].join("; ");

/**
 * Routes the CMS loads in an iframe from another origin. The Prismic Type
 * Builder and Page Builder (https://*.prismic.io), and a local simulator URL
 * (http://localhost:*) while developing, frame /slice-simulator to render
 * slice previews. SAMEORIGIN plus
 * `frame-ancestors 'self'` made every preview in the editor read "Error" from
 * the day hooks.server.ts started applying this policy to dev responses
 * (2026-08-19); the route is also `prerender = false` so the same hook, not
 * netlify.toml, decides its headers on every host. X-Frame-Options has no
 * multi-origin form, so the route carries none and names its framers in the
 * CSP instead. The page renders nothing but the slices it is handed, so there
 * is nothing on it to clickjack.
 */
export const CMS_FRAMED_ROUTES: ReadonlySet<string> = new Set(["/slice-simulator"]);
export const CMS_FRAME_ANCESTORS =
  "frame-ancestors 'self' http://localhost:* https://*.prismic.io https://prismic.io";
export const CMS_FRAMED_CONTENT_SECURITY_POLICY = CONTENT_SECURITY_POLICY.replace(
  "frame-ancestors 'self'",
  CMS_FRAME_ANCESTORS,
);

/**
 * The checkout pages (P1-139), where Stripe's payment fields load. Stripe.js
 * and its frames come from Stripe, so these pages, and only these, add the
 * hosts Stripe's security guide lists for Stripe.js and Link
 * (docs.stripe.com/security/guide, "Content Security Policy", read
 * 2026-12-07). `hooks.stripe.com` is for 3D Secure. No other page loads
 * Stripe, so no other page's policy names it. Netlify's static copy is
 * unaffected: every /shop page is rendered per request (shop/+layout.server.ts).
 */
export const CHECKOUT_ROUTE_PREFIX = "/shop/checkout";
const STRIPE_SOURCES: Record<string, string> = {
  "script-src": "https://js.stripe.com https://*.js.stripe.com",
  "frame-src":
    "https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com https://link.com https://*.link.com",
  "connect-src": "https://api.stripe.com https://link.com https://*.link.com",
};
export const CHECKOUT_CONTENT_SECURITY_POLICY = CONTENT_SECURITY_POLICY.split("; ")
  .map((d) => {
    const name = d.split(" ")[0];
    return STRIPE_SOURCES[name] ? `${d} ${STRIPE_SOURCES[name]}` : d;
  })
  .join("; ");
/**
 * Apple Pay and Google Pay run through the Payment Request API inside Stripe's
 * frames, which the site-wide `payment=()` forbids. The checkout pages allow
 * it for this origin and Stripe's frames only. Stripe's pages state the iframe
 * `allow="payment *"` rule, not this header; the wallets are first tried on a
 * live domain once one is registered with Stripe (the go-live steps).
 */
export const CHECKOUT_PERMISSIONS_POLICY =
  'geolocation=(), camera=(), microphone=(), payment=(self "https://js.stripe.com" "https://*.js.stripe.com")';

const isCheckout = (pathname: string) =>
  pathname === CHECKOUT_ROUTE_PREFIX || pathname.startsWith(`${CHECKOUT_ROUTE_PREFIX}/`);

/** Applied to every SSR response, HTML or not. */
export const BASE_SECURITY_HEADERS: Record<string, string> = {
  "X-Frame-Options": "SAMEORIGIN",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Permissions-Policy": "geolocation=(), camera=(), microphone=(), payment=()",
};

/**
 * Apply the headers to a response, without clobbering what a route already set.
 *
 * The exemption matters: some routes set their own `Referrer-Policy`, and
 * several API routes set `cache-control: no-store`. A blanket overwrite here
 * would quietly undo both. An address that is a credential gets `no-referrer`
 * from here too, because the meta tag those pages render is missing when their
 * load fails and the error page answers instead.
 * CSP goes on HTML only — a JSON error body has no content to govern, and a
 * policy header on it is noise in every response the funnel makes.
 *
 * `pathname` selects the framing policy: a route in CMS_FRAMED_ROUTES gets no
 * X-Frame-Options and the wider frame-ancestors; everything else is SAMEORIGIN.
 */
export function applySecurityHeaders(response: Response, pathname = "", search = ""): Response {
  const cmsFramed = CMS_FRAMED_ROUTES.has(pathname);
  const checkout = isCheckout(pathname);
  for (const [name, value] of Object.entries(BASE_SECURITY_HEADERS)) {
    if (cmsFramed && name === "X-Frame-Options") continue;
    const v =
      checkout && name === "Permissions-Policy"
        ? CHECKOUT_PERMISSIONS_POLICY
        : name === "Referrer-Policy" && isCredentialUrl({ pathname, search })
          ? "no-referrer"
          : value;
    if (!response.headers.has(name)) response.headers.set(name, v);
  }
  const type = response.headers.get("content-type") ?? "";
  if (type.includes("text/html") && !response.headers.has("Content-Security-Policy")) {
    response.headers.set(
      "Content-Security-Policy",
      cmsFramed
        ? CMS_FRAMED_CONTENT_SECURITY_POLICY
        : checkout
          ? CHECKOUT_CONTENT_SECURITY_POLICY
          : CONTENT_SECURITY_POLICY,
    );
  }
  return response;
}
