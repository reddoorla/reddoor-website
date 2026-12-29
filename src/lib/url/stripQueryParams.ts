import { replaceState } from "$app/navigation";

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
 * ── Why the deferral, and why the fallback ────────────────────────────────
 *
 * SvelteKit's `replaceState` throws "Cannot call replaceState(...) before
 * router is initialized" when called during mount — and `afterNavigate` is no
 * escape, because on a first load it runs DURING hydration, before the router
 * is up. Both measured. Deferring by a macrotask puts it after hydration, where
 * the router answers.
 *
 * The native History API works from anywhere, but SvelteKit warns that it
 * "will conflict with the router" — and it is right to: `page.url` keeps the
 * params the address bar no longer shows. So the router's own call is tried
 * first. When the router is not ready on the first try, the params come out of
 * the address at once with the native API, so nothing a visitor clicks in the
 * next few hundred milliseconds can leave them in the entry behind it. The
 * router's call is then retried on the same schedule, but only while the
 * address is still the one we wrote: `page.url` catches up, and a visitor who
 * has moved on is left where they are. Getting the params out of the URL
 * matters more than which API does it.
 *
 * You will see that warning in `vite dev` and in the smoke run, on the loads
 * where the retries run out. It does not ship: the monkeypatch that produces it
 * is behind `if (DEV && BROWSER)` in SvelteKit's client runtime, so a
 * production build never installs it. Checked rather than assumed — the console
 * is a Lighthouse Best-Practices input, and "it is probably dev-only" would not
 * be good enough.
 */
export function stripQueryParams(keys: readonly string[]): void {
  if (typeof window === "undefined") return;
  const present = () => keys.some((k) => new URL(location.href).searchParams.has(k));
  if (!present()) return;

  // How long the router takes to initialise varies with what else is hydrating,
  // so one attempt is a coin flip. Retrying costs nothing and means the common
  // case keeps `page.url` truthful.
  const RETRY_MS = [0, 20, 100, 300];

  // The clean path this caller writes, and the full address it last left behind.
  let next: string | undefined;
  let written: string | undefined;

  const attempt = (i: number) => {
    setTimeout(() => {
      if (next === undefined) {
        // The URL can have moved on in the meantime — a click, a redirect — and
        // rewriting it then would drag the visitor back to a page they left.
        if (!present()) return;
        // From the address as it is now: another caller may have taken its own out.
        const url = new URL(location.href);
        for (const k of keys) url.searchParams.delete(k);
        next = url.pathname + url.search + url.hash;
      } else if (location.href !== written) {
        // The visitor has moved on since we cleaned the address: leave it be.
        return;
      }
      try {
        replaceState(next, {});
      } catch {
        // Out of the address now, not on the last attempt: a click before the
        // router is ready must not find the params in this entry.
        history.replaceState(history.state, "", next);
        written = location.href;
        if (i + 1 < RETRY_MS.length) attempt(i + 1);
      }
    }, RETRY_MS[i]);
  };
  attempt(0);
}
