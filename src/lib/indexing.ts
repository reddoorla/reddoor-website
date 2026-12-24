// Which copy of the site a search engine may index, and which address each page
// is known by. Imported by vite.config.js too, so nothing here may use $lib.

/** The hosts the production Netlify site can have as its primary address. */
const PRODUCTION_HOSTS = ["reddoorla.com", "www.reddoorla.com", "reddoorla.netlify.app"];

/**
 * Whether this build must tell search engines not to index it. Decided at build
 * time because prerendered pages never learn their host. Staging is its own
 * Netlify site, whose own production context is the `staging` branch, so the
 * context alone cannot tell the two apart; `URL` is the site's main address.
 *
 * When in doubt it answers false. A preview that gets indexed is untidy;
 * production dropping out of Google is not something to risk on a variable.
 */
export function noindexBuild(env: Record<string, string | undefined>): boolean {
  if (!env.NETLIFY) return false;
  if (env.CONTEXT && env.CONTEXT !== "production") return true;
  try {
    return !PRODUCTION_HOSTS.includes(new URL(env.URL ?? "").hostname);
  } catch {
    return false;
  }
}

/** A page's one address: production's, without the query, and without the
 *  /preview prefix the CMS serves the same pages under. */
export function canonicalUrl(siteUrl: string, pathname: string): string {
  return new URL(pathname.replace(/^\/preview(?=\/|$)/, "") || "/", siteUrl).href;
}
