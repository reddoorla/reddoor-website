/**
 * Paths whose URL is itself a credential: whoever holds the address can read a
 * prospect's report, move or cancel a booking, or write to a client's CRM
 * record. Prefixes, so `/audit/{token}/print` counts as well as
 * `/audit/{token}`.
 *
 * `src/app.html` repeats this list, because its inline script can import
 * nothing; `analytics-hostname.test.ts` fails if the two disagree.
 */
export const CREDENTIAL_PATHS: readonly string[] = [
  "/audit/",
  "/reschedule/",
  "/cancel/",
  "/calendar/",
  "/meeting-outcome",
  "/shop/checkout/thank-you",
];

export function isCredentialPath(pathname: string): boolean {
  return CREDENTIAL_PATHS.some((p) => pathname.startsWith(p));
}

/**
 * True when a navigation goes from an ordinary page to a credential one, or
 * back. The root layout turns those into full page loads.
 *
 * Refusing to load gtag.js on a credential page is not enough by itself: once
 * it has loaded on an ordinary page it stays for as long as the document does,
 * and GA4 reports each history change with `location.href`. With a full load at
 * the boundary the two kinds of page never share a document, and Back is a
 * full load too, because the entry it returns to belongs to another document.
 */
export function crossesCredentialBoundary(from: string, to: string): boolean {
  return isCredentialPath(from) !== isCredentialPath(to);
}

/**
 * The address a plain left click would open in this tab, when that crosses the
 * credential boundary; otherwise null.
 *
 * Clicks are read directly because SvelteKit skips `beforeNavigate` while it
 * thinks a navigation is running, and a link that answers with a download (the
 * .ics on the booked page) leaves it thinking so for good.
 */
export function boundaryClickTarget(event: MouseEvent, here: URL): string | null {
  if (event.defaultPrevented || event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const anchor = (event.target as Element | null)?.closest?.<HTMLAnchorElement>("a[href]");
  if (!anchor || anchor.hasAttribute("download")) return null;
  if (anchor.target && anchor.target !== "_self") return null;
  const to = new URL(anchor.href, here);
  if (to.origin !== here.origin) return null;
  return crossesCredentialBoundary(here.pathname, to.pathname) ? to.href : null;
}
