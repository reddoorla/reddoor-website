/**
 * Take named params out of the address bar without leaving the page.
 *
 * Two pages need this and for the same reason: the CRM's own links carry a
 * lead's email, name and phone as query params, so `/schedule` and the inquiry
 * modal can greet somebody by name instead of asking twice. An address in a URL
 * is an address in the browser history, in a screenshot, in a pasted "look at
 * this" link, and in anything that later reads `location.href` — gtag.js above
 * all. GA is deferred until the first pointer/key/scroll event (see app.html),
 * so it initialises after this runs and reads a clean URL. That ordering is the
 * only thing keeping a lead's address out of analytics; move GA back to
 * load-time and this stops being sufficient.
 *
 * ── Why the native History API, and not SvelteKit's `replaceState` ─────────
 *
 * SvelteKit's call stores `page.url`, params and all, in the history entry
 * (`pageUrl`) and navigates to it on Back. A visitor who left and came back was
 * greeted by the pop-up again, and the lead's address stayed in the entry. It
 * is also async, so a click could leave the page before it ran, and in dev it
 * rejects before the router has started. The native call runs here and now,
 * during mount. It passes `history.state` through, so the router keeps its own
 * bookkeeping for the entry and Back returns to the clean address.
 *
 * `page.url` keeps the params until the next navigation. The callers read them
 * from there once, at mount, whichever of them strips first.
 *
 * `vite dev` and the smoke run warn that this "will conflict with the router".
 * The patch that says so is behind `if (DEV && BROWSER)` in SvelteKit's client
 * runtime, so a production build has none.
 */
export function stripQueryParams(keys: readonly string[]): void {
  if (typeof window === "undefined") return;
  const url = new URL(location.href);
  if (!keys.some((k) => url.searchParams.has(k))) return;
  for (const k of keys) url.searchParams.delete(k);
  history.replaceState(history.state, "", url.pathname + url.search + url.hash);
}
