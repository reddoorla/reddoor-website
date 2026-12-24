// Where a visitor came from, remembered from their first page to the form they
// send. A visitor who lands on an ad's URL and clicks on to /contact has lost
// the ad's tags by then, and document.referrer is only right on the first page.
//
// Kept in sessionStorage, so it lasts as long as the tab. It leaves the browser
// only inside a form the visitor sends (as `source`; $lib/server/lead-source
// checks it on arrival).

const KEY = "reddoor:source";
const MAX_VALUE = 200;
const MAX_UTM = 1000;

export type LeadSource = {
  /** The first page's path, without its query. */
  landingPage?: string;
  /** The site that linked here, as its origin alone. Never our own. */
  referrer?: string;
  /** The campaign fields alone, as a query string: "utm_source=x&gclid=y". */
  utm?: string;
};

const UTM = /^utm_[a-z_]{1,30}$/;
const CLICK_ID = /^(gclid|gbraid|wbraid|fbclid)$/;

/** The campaign fields of a query string. An allowlist: the CRM's links put a
 *  lead's own email, name and phone in the query, and an "@" is an address
 *  whatever field it sits in. When they come to more than MAX_UTM, whole fields
 *  are left out, click ids before the named ones. */
export function campaignFields(search: string): string {
  const all = [...new URLSearchParams(search)];
  const out = new URLSearchParams();
  let room = MAX_UTM;
  for (const kind of [UTM, CLICK_ID]) {
    for (const [k, v] of all) {
      if (!kind.test(k) || !v || /@|%40/i.test(v) || out.has(k)) continue;
      const value = v.slice(0, MAX_VALUE);
      if (k.length + value.length > room) continue;
      room -= k.length + value.length;
      out.set(k, value);
    }
  }
  return out.toString();
}

// Pages whose path carries a secret or a person's booking: only the first
// segment is kept. app.html keeps its own list for the ones GA must not see.
const PRIVATE = ["audit", "reschedule", "cancel", "calendar"];

/** A path that is safe to store, or undefined for one that is not. */
export function storablePath(pathname: string): string | undefined {
  try {
    const path = decodeURIComponent(pathname);
    const first = path.toLowerCase().split("/").find(Boolean) ?? "";
    if (PRIVATE.includes(first)) return `/${first}`;
    return /@|%/.test(path) ? undefined : pathname;
  } catch {
    return undefined;
  }
}

export function sourceOf(url: URL, referrer: string): LeadSource {
  const source: LeadSource = {};
  const landingPage = storablePath(url.pathname);
  if (landingPage) source.landingPage = landingPage;
  const utm = campaignFields(url.search);
  if (utm) source.utm = utm;
  try {
    const from = new URL(referrer);
    if (from.host !== url.host && /^https?:$/.test(from.protocol)) source.referrer = from.origin;
  } catch {
    // No referrer, or not a URL.
  }
  return source;
}

// What this load decided. It also serves a browser that refuses sessionStorage.
let memory: LeadSource | undefined;

/** What was remembered, or undefined. */
export function readSource(): LeadSource | undefined {
  if (memory) return memory;
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as LeadSource;
  } catch {
    // Blocked, or not ours to parse.
  }
}

/** Called on every full page load. The first touch stays, except that a later
 *  arrival with campaign fields replaces one that had none. */
export function rememberSource(url: URL, referrer: string): void {
  const now = sourceOf(url, referrer);
  const before = readSource();
  if (before && (before.utm || !now.utm)) return;
  memory = now;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(now));
  } catch {
    // `memory` has it.
  }
}
