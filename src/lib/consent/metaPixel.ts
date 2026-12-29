/**
 * Meta Pixel for the MedTech funnel, consent-gated.
 *
 * Tim's pixel ("Reddoor Creative MT", 2026-11-10) belongs on the funnel only:
 * Meta's advice was to install it on the pages that should be tracked, and the
 * operator's call was to consent-gate it on the existing pages rather than move
 * them to a subdomain. So nothing here runs anywhere but `FUNNEL_PATHS`, and
 * nothing loads from Facebook until the visitor accepts.
 *
 * The gate is load-after-accept, the model Gallery Sonder's CookieConsent uses
 * (same storage key, PageView only): before an answer the page has no `fbq` and
 * no request to connect.facebook.net or facebook.com. An answer stands until the
 * visitor takes it back with "Cookie settings" in the footer (withdrawConsent).
 *
 * Two pixel defaults are switched off because they would break "PageView on the
 * funnel, nothing else":
 * - `disablePushState`: fbevents.js otherwise fires its own PageView on every
 *   history.pushState, so after one accepted funnel page every SPA navigation —
 *   to `/`, to a work page — would be tracked.
 *   (It does not cover the Back button: a page the browser restores whole, on
 *   the funnel or off it, still gets a PageView from fbevents.js itself.)
 * - `autoConfig`: otherwise the pixel scrapes clicks and form fields into
 *   automatic events on its own initiative.
 */

export const META_PIXEL_ID = "4257052441251456";

export const META_PIXEL_SRC = "https://connect.facebook.net/en_US/fbevents.js";

/**
 * The MedTech funnel, in order: the landing page, the offer page, the booking
 * page the inquiry hands over to, and the page an unqualified applicant lands
 * on; then the Brand Friction landing page and its survey. Exact paths — `/boise` is another funnel's front door and is not Tim's
 * pixel's to see, and a Prismic preview (`/preview/...`) is an editor, not a
 * visitor.
 */
export const FUNNEL_PATHS: readonly string[] = [
  "/medtech",
  "/brand-friction-audit",
  "/schedule",
  "/not-a-fit",
  // The Brand Friction landing page and its survey (the operator, 2026-12-17:
  // Tim links it from Instagram). It keeps the site footer (siteFooter).
  "/friction-score",
];

export function isFunnelPath(pathname: string): boolean {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return FUNNEL_PATHS.includes(normalized);
}

/** Shared with Gallery Sonder's banner: "true" accepted, "false" rejected. */
export const CONSENT_KEY = "cookieConsent";
export const CONSENT_DATE_KEY = "cookieConsentDate";

export type Consent = "accepted" | "rejected" | null;

/**
 * Storage can throw (private mode, blocked site data); unreadable means
 * unanswered. It is passed as a getter because with site data blocked even
 * READING `window.localStorage` throws, so the access itself has to sit inside
 * the try (the same failure $lib/schedule/handoff.ts guards for sessionStorage).
 */
export function readConsent(storage: () => Pick<Storage, "getItem">): Consent {
  try {
    const v = storage().getItem(CONSENT_KEY);
    if (v === "true") return "accepted";
    if (v === "false") return "rejected";
    return null;
  } catch {
    return null;
  }
}

export function saveConsent(
  storage: () => Pick<Storage, "setItem">,
  accepted: boolean,
  now: Date = new Date(),
): void {
  try {
    const s = storage();
    s.setItem(CONSENT_KEY, String(accepted));
    s.setItem(CONSENT_DATE_KEY, now.toISOString());
  } catch {
    // The answer still applies for this page view; it just won't be remembered.
  }
}

/** The names fbevents.js gives its cookies: the browser's id and the ad click's. */
const META_COOKIES = ["_fbp", "_fbc"];

/**
 * Stop a pixel that is running, or about to, and delete its cookies. Before
 * fbevents.js has run, its calls wait in a queue it replays in order, so the
 * events are taken out and the revoke goes first. Only an Accept grants again
 * (trackFunnelPageView). fbevents.js sets its cookies on the widest domain the
 * browser allows, so every parent domain is tried; the browser ignores the ones
 * that are not ours.
 */
export function stopMetaPixel(win: PixelWindow, doc: Pick<Document, "cookie" | "location">): void {
  const deleteCookies = () => {
    const labels = doc.location.hostname.split(".");
    const domains = ["", ...labels.map((_, i) => `; domain=.${labels.slice(i).join(".")}`)];
    for (const name of META_COOKIES)
      for (const domain of domains) doc.cookie = `${name}=; path=/; max-age=0${domain}`;
    try {
      // Its own copy of the ad click's id.
      localStorage.removeItem("multiFbc");
    } catch {
      // Site data is blocked, so there is none.
    }
  };
  const fbq = win.fbq;
  if (fbq && !fbq.revoked) {
    fbq.revoked = true;
    if (fbq.callMethod) fbq("consent", "revoke");
    else {
      const kept = fbq.queue.filter(([call]) => call !== "track" && call !== "consent");
      fbq.queue = [["consent", "revoke"], ...kept];
    }
    // Meta's settings arrive after its script, and write the click's id again
    // without asking.
    void fbq.settled?.then(() => {
      for (const wait of [0, 2_000, 10_000])
        setTimeout(() => {
          if (fbq.revoked) deleteCookies();
        }, wait);
    });
  }
  deleteCookies();
}

/** Take the answer back, so that the bar asks again, and stop the pixel. */
export function withdrawConsent(
  storage: () => Pick<Storage, "removeItem">,
  win: PixelWindow,
  doc: Pick<Document, "cookie" | "location">,
): void {
  try {
    const s = storage();
    s.removeItem(CONSENT_KEY);
    s.removeItem(CONSENT_DATE_KEY);
  } catch {
    // Nothing could be stored, so nothing is.
  }
  stopMetaPixel(win, doc);
}

type FbqFn = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[][];
  push: FbqFn;
  loaded: boolean;
  version: string;
  disablePushState?: boolean;
  /** Set by stopMetaPixel; a new Accept grants again. */
  revoked?: boolean;
  /** Resolves once fbevents.js has loaded or failed (blocked, offline). */
  settled?: Promise<"load" | "error">;
};

export type PixelWindow = {
  fbq?: FbqFn;
  _fbq?: FbqFn;
  addEventListener?: (type: "pagehide", fn: () => void) => void;
  removeEventListener?: (type: "pagehide", fn: () => void) => void;
};

/**
 * Meta's bootstrap, typed: define the `fbq` queue, add fbevents.js, init the
 * pixel with automatic events off. Idempotent — a second call only returns the
 * existing queue. Does not track; the caller sends the PageView.
 */
export function ensureMetaPixel(win: PixelWindow, doc: Document): FbqFn {
  if (win.fbq) return win.fbq;

  const fbq = ((...args: unknown[]) => {
    if (fbq.callMethod) fbq.callMethod(...args);
    else fbq.queue.push(args);
  }) as FbqFn;
  fbq.push = fbq;
  fbq.loaded = true;
  fbq.version = "2.0";
  fbq.queue = [];
  fbq.disablePushState = true;
  win.fbq = fbq;
  if (!win._fbq) win._fbq = fbq;

  const script = doc.createElement("script");
  script.async = true;
  script.src = META_PIXEL_SRC;
  fbq.settled = new Promise((resolve) => {
    script.addEventListener("load", () => resolve("load"));
    script.addEventListener("error", () => resolve("error"));
  });
  doc.head.appendChild(script);

  fbq("set", "autoConfig", false, META_PIXEL_ID);
  fbq("init", META_PIXEL_ID);
  return fbq;
}

/**
 * What a CRM link carries about its recipient. The pixel reports the page's full
 * address, so no page view goes out while any of these is in it.
 */
export const CONTACT_PARAMS = [
  "email",
  "full_name",
  "name",
  "first_name",
  "last_name",
  "phone",
] as const;

export function hasContactParams(href: string): boolean {
  const params = new URL(href).searchParams;
  return CONTACT_PARAMS.some((k) => params.has(k));
}

/** What the browser posts to /api/meta-event for the Conversions API copy. */
export type ServerEventBody = {
  event_name: string;
  event_id: string;
  event_source_url: string;
  landedAt: number;
  consent: "accepted";
};

export const SERVER_EVENT_ENDPOINT = "/api/meta-event";

/**
 * One id per event, shared by the pixel (`eventID`) and the server
 * (`event_id`), so Meta keeps one of the pair. randomUUID is missing on plain
 * http (`vite:devHost` on a phone) and before Safari 15.4, so it falls back to
 * getRandomValues, which is there on both.
 */
function newEventId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

/** Fire-and-forget; `keepalive` lets it finish if the visitor leaves. */
function postServerEvent(body: ServerEventBody): void {
  try {
    void fetch(SERVER_EVENT_ENDPOINT, {
      method: "POST",
      keepalive: true,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => {});
  } catch {
    // Measurement never breaks the page.
  }
}

/**
 * One PageView for the funnel page now showing, in the browser and (with the
 * same event id) on the server. Only an "accepted" answer sends either: the
 * server endpoint checks the same value again.
 */
export function trackFunnelPageView(
  win: PixelWindow,
  doc: Document,
  consent: Consent,
  send: (body: ServerEventBody) => void = postServerEvent,
): void {
  if (consent !== "accepted") return;
  const eventId = newEventId();
  const fbq = ensureMetaPixel(win, doc);
  if (fbq.revoked) {
    fbq.revoked = false;
    // A revoke at the head of a queue not yet replayed would hold up everything
    // behind it, the grant included, so there it is taken out instead.
    if (fbq.callMethod) fbq("consent", "grant");
    else fbq.queue = fbq.queue.filter(([call]) => call !== "consent");
  }
  fbq("track", "PageView", {}, { eventID: eventId });
  // Meta gets origin and path; the click id is the one query value the server
  // needs (for fbc). A CRM link's name, email and phone never leave the page.
  const here = new URL(doc.location.href);
  const fbclid = here.searchParams.get("fbclid");
  const body: ServerEventBody = {
    event_name: "PageView",
    event_id: eventId,
    event_source_url:
      here.origin + here.pathname + (fbclid ? `?fbclid=${encodeURIComponent(fbclid)}` : ""),
    landedAt: landedAt(),
    consent,
  };
  // Once: when the cookies are there, or as the visitor leaves before that.
  let posted = false;
  const post = () => {
    win.removeEventListener?.("pagehide", post);
    // The answer may have been taken back during the wait.
    if (posted || fbq.revoked) return;
    posted = true;
    send(body);
  };
  win.addEventListener?.("pagehide", post);
  void whenCookiesWritten(doc, fbq.settled).then(post);
}

const SCRIPT_WAIT_MAX_MS = 5000;
const FBP_WAIT_STEP_MS = 100;
const FBP_WAIT_MAX_MS = 2000;
const hasFbp = (doc: Document) => /(?:^|;\s*)_fbp=/.test(doc.cookie ?? "");

/**
 * The server copy should carry Meta's _fbp/_fbc cookies, and fbevents.js
 * writes them only after it has loaded AND fetched the pixel's config: on the
 * deploy preview (2026-11-10, real fbevents.js) a post sent at load time went
 * 53ms after Accept with no _fb cookie, while both existed seconds later. So
 * after a load, wait (bounded) for _fbp; after a blocked script, no cookie is
 * coming and it posts at once. Some networks drop the request instead of
 * refusing it, and then neither event ever fires, so that wait is bounded too.
 * An `fbq` that something else defined has no `settled`: taken as loaded.
 */
async function whenCookiesWritten(
  doc: Document,
  settled: Promise<"load" | "error"> | undefined,
): Promise<void> {
  const gaveUp = new Promise<"error">((r) => setTimeout(() => r("error"), SCRIPT_WAIT_MAX_MS));
  if ((await Promise.race([settled ?? "load", gaveUp])) !== "load") return;
  for (let waited = 0; waited < FBP_WAIT_MAX_MS && !hasFbp(doc); waited += FBP_WAIT_STEP_MS) {
    await new Promise((r) => setTimeout(r, FBP_WAIT_STEP_MS));
  }
}

/**
 * The Lead tag for a submitted application, decided before the post so the
 * server gets the same id the pixel will. Null off the funnel or without an
 * accepted answer: then the post carries no tag and no Lead is fired anywhere.
 */
export function prepareLead(pathname: string, consent: Consent): { eventId: string } | null {
  if (!isFunnelPath(pathname) || consent !== "accepted") return null;
  return { eventId: newEventId() };
}

/**
 * When this page was landed on, for the server: an ad's click id becomes Meta's
 * `fbc`, which carries the time of the click, not of the form (#354).
 */
export const landedAt = (): number => Math.round(performance.timeOrigin);

/**
 * A Lead tag decided earlier in the form, if the visitor still agrees now: they
 * may have closed the form and taken their answer back since.
 */
export function stillAgreed<T>(tag: T, consent: Consent): T | null {
  return consent === "accepted" ? tag : null;
}

/** A contact detail that Meta matches on. */
export type ContactField = "email" | "phone";

/**
 * Which details are still the ones a link filled in. Our follow-up links carry
 * the recipient's, and a forwarded one is opened by somebody else, so Meta gets
 * only what this visitor typed (the operator, 2026-12-26, #356).
 */
export function untouchedPrefill(
  link: Partial<Record<ContactField, string>>,
  now: Record<ContactField, string>,
): ContactField[] {
  const same = {
    email: (v: string) => v.trim().toLowerCase(),
    // With or without the country code, as Meta's copy is normalised.
    phone: (v: string) => v.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, ""),
  };
  return (["email", "phone"] as const).filter((f) => {
    const filled = same[f](link[f] ?? "");
    return filled !== "" && filled === same[f](now[f]);
  });
}

/**
 * The browser's Lead, once the application is in. It fires for a "No" at the
 * budget gate too: a Lead is a submitted application. `consent` is the answer as
 * it stands now, since the visitor may have taken it back while the post was on
 * its way. Measurement never breaks the form, so any failure here is swallowed.
 */
export function trackLead(
  win: PixelWindow,
  doc: Document,
  eventId: string,
  consent: Consent,
): void {
  if (consent !== "accepted" || win.fbq?.revoked) return;
  try {
    const fbq = ensureMetaPixel(win, doc);
    fbq("track", "Lead", {}, { eventID: eventId });
  } catch {
    // Measurement never breaks the form.
  }
}
