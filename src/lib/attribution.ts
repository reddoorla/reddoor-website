// Where a visitor came from, remembered from their first page to the form they
// send. A visitor who lands on an ad's URL and clicks on to /contact has lost
// the ad's tags by then, and document.referrer is only right on the first page.
//
// Kept in sessionStorage, so it lasts as long as the tab. It leaves the browser
// only inside a form the visitor sends (as `source`; $lib/server/lead-source
// checks it on arrival).

const KEY = "reddoor:source";
const MAX_VALUE = 200;

export type LeadSource = {
  /** The first page's path, without its query. */
  landingPage?: string;
  /** The site that linked here, without its query. Never one of our own pages. */
  referrer?: string;
  /** The campaign fields alone, as a query string: "utm_source=x&gclid=y". */
  utm?: string;
};

const CAMPAIGN_FIELD = /^(utm_[a-z_]{1,30}|gclid|gbraid|wbraid|fbclid)$/;

/** The campaign fields of a query string. An allowlist: the CRM's links put a
 *  lead's own email, name and phone in the query, and an "@" is an address
 *  whatever field it sits in. */
export function campaignFields(search: string): string {
  const out = new URLSearchParams();
  for (const [k, v] of new URLSearchParams(search)) {
    if (CAMPAIGN_FIELD.test(k) && v && !v.includes("@") && !out.has(k)) {
      out.set(k, v.slice(0, MAX_VALUE));
    }
  }
  return out.toString();
}

// Pages whose path carries a secret or a person's booking: only the first
// segment is kept. app.html keeps its own list for the ones GA must not see.
const PRIVATE_PATH = /^\/(audit|reschedule|cancel|calendar)\/.*$/;

export function sourceOf(url: URL, referrer: string): LeadSource {
  const source: LeadSource = { landingPage: url.pathname.replace(PRIVATE_PATH, "/$1") };
  const utm = campaignFields(url.search);
  if (utm) source.utm = utm;
  try {
    const from = new URL(referrer);
    if (from.host !== url.host && /^https?:$/.test(from.protocol)) {
      source.referrer = from.origin + from.pathname;
    }
  } catch {
    // No referrer, or not a URL.
  }
  return source;
}

// For a browser that refuses sessionStorage: good until the next full load.
let memory: LeadSource | undefined;

/** What was remembered, or undefined. */
export function readSource(): LeadSource | undefined {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as LeadSource;
  } catch {
    // Blocked, or not ours to parse.
  }
  return memory;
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
