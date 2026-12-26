import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { SITE_URL } from "./site";
import { CREDENTIAL_PATHS, crossesCredentialBoundary } from "./url/credentialPaths";

/**
 * Analytics measures production, and nothing else — and never a URL that is
 * itself a credential.
 *
 * `app.html` is one file shipped to every environment, so the tag it carries
 * runs under `vite dev`, on every Netlify deploy preview and on staging as
 * readily as on the live site. It loads on the first pointer/key/scroll, which
 * is exactly what the Playwright smoke suite does — so for the 30 days to
 * 2026-09-14 GA4 counted 16,072 users on this property, 15,971 of them on
 * `localhost`, and the maintenance report mailed that out as a 510% rise.
 * Real traffic over the same window was 87, and falling.
 *
 * Some URLs *are* credentials (a report's token, an appointment id), and gtag
 * reads `location.href`, so the tag must also stay away from those. (The other channel that reads the URL
 * automatically, the Referer header, is covered by load.test.ts and the smoke
 * suite's `meta[name="referrer"]` checks.)
 *
 * The tag is an inline script with nothing to import, so these run app.html's
 * inline scripts in a vm against a stub of the few browser globals they touch,
 * and observe what a browser would: whether gtag.js gets requested.
 */
const INLINE_SCRIPTS = [
  ...readFileSync("src/app.html", "utf-8").matchAll(
    /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g,
  ),
]
  .map((m) => m[1]!)
  .filter((s) => s.includes("googletagmanager"));

type Listener = { type: string; fn: () => void };

function open(href: string) {
  const url = new URL(href);
  const location = { hostname: url.hostname, pathname: url.pathname, search: url.search };
  const listeners: Listener[] = [];
  const requested: string[] = [];
  const window = {
    location,
    document: {
      createElement: () => ({}),
      head: { appendChild: (el: { src?: string }) => requested.push(el.src ?? "") },
    },
    addEventListener: (type: string, fn: () => void) => listeners.push({ type, fn }),
    removeEventListener: (type: string, fn: () => void) => {
      const i = listeners.findIndex((l) => l.type === type && l.fn === fn);
      if (i !== -1) listeners.splice(i, 1);
    },
  };
  // In a browser `window` is the global object, so it is the vm's global too.
  const context = createContext(Object.assign(window, { window }));
  for (const script of INLINE_SCRIPTS) runInContext(script, context);

  return {
    /** A client-side navigation: same document, same listeners, new path. */
    navigate: (pathname: string) => {
      location.pathname = pathname;
      location.search = "";
    },
    pointerdown: () => {
      for (const l of listeners.filter((l) => l.type === "pointerdown")) l.fn();
    },
    loadsGA: () =>
      requested.some((src) => new URL(src, url).hostname.endsWith("googletagmanager.com")),
  };
}

describe("the analytics tag only loads on the production host", () => {
  it("measures the canonical origin ($lib/site.ts) on the first interaction, and not before", () => {
    // Not before: $lib/url/stripQueryParams.ts relies on that ordering to get a
    // lead's address out of the URL before gtag can read it.
    const page = open(SITE_URL);
    expect(page.loadsGA()).toBe(false);
    page.pointerdown();
    expect(page.loadsGA()).toBe(true);
  });

  it("measures nothing else — not a laptop, a preview, staging or a lookalike", () => {
    // `staging.reddoorla.com` and `evilreddoorla.com` both end with the
    // production domain; a suffix test would measure them.
    for (const href of [
      "http://localhost:5173/",
      "http://127.0.0.1:4173/",
      "https://deploy-preview-1--reddoorla.netlify.app/",
      "https://staging--reddoorla.netlify.app/",
      "https://reddoorla.netlify.app/",
      "https://staging.reddoorla.com/",
      "https://evilreddoorla.com/",
    ]) {
      const page = open(href);
      page.pointerdown();
      expect(page.loadsGA(), href).toBe(false);
    }
  });
});

describe("analytics must not see a credential-bearing URL", () => {
  it("never loads on a page whose address is a credential", () => {
    for (const href of [
      "https://reddoorla.com/audit/tok",
      "https://reddoorla.com/audit/tok/print",
      // An appointment id moves or cancels the booking (#246).
      "https://reddoorla.com/reschedule/yeNIKuJ12o9bnPIUweNV",
      "https://reddoorla.com/cancel/yeNIKuJ12o9bnPIUweNV",
      "https://reddoorla.com/calendar/yeNIKuJ12o9bnPIUweNV",
      // The internal tool's key, and a client's name and email.
      "https://reddoorla.com/meeting-outcome?k=key&email=a%40b.co&first_name=A",
      // A paid order's session id unlocks the buyer's details (P1-139).
      "https://reddoorla.com/shop/checkout/thank-you?session_id=cs_live_abc",
    ]) {
      const page = open(href);
      page.pointerdown();
      expect(page.loadsGA(), href).toBe(false);
    }
  });

  it("does not load while a visitor's name, email or phone is still in the address", () => {
    const page = open("https://reddoorla.com/schedule?utm_source=crm&email=a%40b.co&phone=1");
    page.pointerdown();
    expect(page.loadsGA()).toBe(false);
    // The page strips them, and measuring starts.
    page.navigate("/schedule");
    page.pointerdown();
    expect(page.loadsGA()).toBe(true);
    const campaign = open("https://reddoorla.com/schedule?utm_source=crm&utm_campaign=email");
    campaign.pointerdown();
    expect(campaign.loadsGA()).toBe(true);
  });

  it("repeats exactly the list the layout uses", () => {
    const inlined = INLINE_SCRIPTS.join("\n").match(/CREDENTIAL_PATHS = (\[[^\]]*\])/)?.[1];
    expect(new Set(runInContext(inlined!, createContext({})))).toEqual(new Set(CREDENTIAL_PATHS));
  });

  it("refuses every credential path, and measures the ordinary pages beside them", () => {
    for (const path of CREDENTIAL_PATHS) {
      const page = open(`https://reddoorla.com${path}`);
      page.pointerdown();
      expect(page.loadsGA(), path).toBe(false);
    }
    // The pages a visitor reaches those from, and the id-less addresses beside
    // them, carry no credential and are measured.
    for (const path of ["/", "/contact", "/schedule", "/reschedule", "/cancel", "/shop/checkout"]) {
      const page = open(`https://reddoorla.com${path}`);
      page.pointerdown();
      expect(page.loadsGA(), path).toBe(true);
      expect(crossesCredentialBoundary(path, "/audit/tok"), path).toBe(true);
      expect(crossesCredentialBoundary("/audit/tok", path), path).toBe(true);
    }
  });

  it("leaves navigation between two ordinary, or two credential, pages alone", () => {
    expect(crossesCredentialBoundary("/", "/contact")).toBe(false);
    expect(crossesCredentialBoundary("/calendar/abc", "/reschedule/abc")).toBe(false);
  });

  it("checks the path the reader is on when gtag would load, not the one they landed on", () => {
    const page = open("https://reddoorla.com/");
    page.navigate("/audit/tok");
    page.pointerdown();
    expect(page.loadsGA()).toBe(false);
  });

  // If the bail latched or removed the listeners, a document that moved on to an
  // ordinary page would never be measured.
  it("bails WITHOUT latching, so analytics still starts if they navigate onward", () => {
    const page = open("https://reddoorla.com/audit/tok");
    page.pointerdown();
    expect(page.loadsGA()).toBe(false);
    page.navigate("/");
    page.pointerdown();
    expect(page.loadsGA()).toBe(true);
  });
});
