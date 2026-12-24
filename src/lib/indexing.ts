// Which copy of the site a search engine may index, and which address each page
// is known by. Imported by vite.config.js too, so nothing here may use $lib.

/** The hosts the staging Netlify site can have as its primary address. */
const STAGING_HOSTS = ["staging.reddoorla.com", "reddoor-staging.netlify.app"];

/**
 * Whether this build must tell search engines not to index it. Decided at build
 * time because prerendered pages never learn their host. Staging is its own
 * Netlify site, whose own production context is the `staging` branch, so the
 * context alone cannot tell the two apart; `URL` is the site's main address.
 *
 * When in doubt, as on a laptop with none of these set, it answers false. A preview that gets indexed is untidy;
 * production dropping out of Google is not something to risk on a variable.
 *
 * The answer is baked into the deploy, so never publish a deploy preview as
 * production in Netlify: it would carry its noindex with it. Merge instead.
 */
export function noindexBuild(env: Record<string, string | undefined>): boolean {
  if (env.CONTEXT && env.CONTEXT !== "production") return true;
  try {
    return STAGING_HOSTS.includes(new URL(env.URL ?? "").hostname);
  } catch {
    return false;
  }
}

/** A page's one address: production's, without the query, and without the
 *  /preview prefix the CMS serves the same pages under. The CMS also serves the
 *  home page at /home. */
export function canonicalUrl(siteUrl: string, pathname: string): string {
  const path = pathname.replace(/^\/preview(?=\/|$)/, "");
  return new URL(path === "/home" ? "/" : path || "/", siteUrl).href;
}
