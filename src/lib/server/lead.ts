import type { Cookies } from "@sveltejs/kit";
import { isFunnelPath, type ContactField } from "$lib/consent/metaPixel";
import { metaCookies, sendMetaEvent } from "$lib/server/metaCapi";
import { takeLeadSlot } from "$lib/server/leadLimit";
import { SITE_URL } from "$lib/site";
import * as env from "$app/env/private";

// Shared by the funnel's form endpoints (/api/inquiry, /api/friction-survey):
// moved here from the inquiry endpoint unchanged when the survey needed them.

// Answers land in a newline-joined ingest message. A raw newline in a label or
// value could forge a whole line of that message (e.g. a fake "SMS consent:
// yes"), so collapse every newline to a space before the value is trusted —
// the CRM option strings and the website field never contain one legitimately.
export const oneLine = (s: string) => s.replace(/[\r\n\v\f\u0085\u2028\u2029]+/g, " ").trim();

// crypto.randomUUID() on the client; the same bound the pixel endpoint uses.
const LEAD_EVENT_ID = /^[A-Za-z0-9-]{8,64}$/;

/**
 * The browser's Lead tag (`metaLead`), when it is well formed and accepted.
 * Anything else is undefined and ignored: a visitor cannot fix a bad tag, so it
 * is never a 400.
 */
export function readLeadEventId(tag: unknown): string | undefined {
  if (typeof tag !== "object" || tag === null) return undefined;
  const { eventId, consent } = tag as Record<string, unknown>;
  if (consent !== "accepted") return undefined;
  return typeof eventId === "string" && LEAD_EVENT_ID.test(eventId) ? eventId : undefined;
}

/** Details a link filled in and the visitor left alone (`untouchedPrefill`). */
function isPrefilled(tag: unknown, field: ContactField): boolean {
  const prefilled = (tag as { prefilled?: unknown } | null)?.prefilled;
  return Array.isArray(prefilled) && prefilled.includes(field);
}

// Meta keeps a click for 90 days.
const CLICK_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

/**
 * When the visitor landed (`landedAt`, ms), which is when they clicked the ad if
 * the address still carries its id. The browser's word, so a time that cannot be
 * one is dropped and the send time stands in.
 */
function readLandedAt(tag: unknown): number | undefined {
  const at = (tag as { landedAt?: unknown } | null)?.landedAt;
  const now = Date.now();
  return Number.isInteger(at) && (at as number) <= now && (at as number) > now - CLICK_MAX_AGE_MS
    ? (at as number)
    : undefined;
}

export type LeadInput = {
  tag: unknown;
  sourceUrl: string;
  url: URL;
  userAgent: string | undefined;
  clientIp: string | undefined;
  /** The handler's Turnstile token, as forwarded to ingest (undefined when absent). */
  turnstileToken: string | undefined;
  email: string;
  phone: string;
  cookies: Cookies;
  fetch: typeof fetch;
};

/**
 * The server copy of the browser's Lead for a completed application (see
 * $lib/consent/metaPixel `trackLead`). The source must be a funnel page on this
 * origin, as the browser's page was, and a request with no user agent is not a
 * browser's. A Turnstile token must be present: central ingest stores a
 * tokenless submission as spam (`turnstile-required-absent`), so a Lead for one
 * was never a real applicant. This checks only that a token string is there,
 * not that it verified, so a forger can send any string. A valid `_fbp` cookie
 * is required too, and it is just as forgeable: a forger can set one. A
 * malformed `_fbp` is dropped by metaCookies, so it counts as absent. The
 * per-IP limit (takeLeadSlot, keyed by client via limitKey) bounds how many
 * Leads one client can cause; a request with no client address sends none,
 * since it cannot be limited. The limit runs after every other check so a
 * rejected post spends no slot. Sends nothing when any check fails; the
 * application itself is never affected. The operator accepted these in-site
 * guards; the real fix is reddoorla/reddoor-maintenance#2027.
 *
 * Only the live site sends one: a test application on a preview is not a Lead,
 * whatever token the preview was given.
 *
 * True when every check passed, and then the browser fires its half too. It
 * stays true when Meta could not be reached, since the browser's is then the
 * only one Meta gets.
 */
export async function sendLead(lead: LeadInput): Promise<boolean> {
  const eventId = readLeadEventId(lead.tag);
  if (!eventId || !lead.userAgent || !lead.turnstileToken) return false;
  let source: URL;
  try {
    source = new URL(lead.sourceUrl || `${lead.url.origin}${lead.url.pathname}`);
  } catch {
    return false;
  }
  if (lead.url.origin !== SITE_URL) return false;
  if (source.origin !== lead.url.origin || !isFunnelPath(source.pathname)) return false;

  const cookies = metaCookies((n) => lead.cookies.get(n), source, readLandedAt(lead.tag));
  if (!cookies.fbp) return false;
  if (!lead.clientIp || !takeLeadSlot(lead.clientIp)) return false;

  await sendMetaEvent(
    {
      eventName: "Lead",
      eventId,
      eventSourceUrl: source.origin + source.pathname,
      ip: lead.clientIp,
      userAgent: lead.userAgent,
      ...cookies,
      // Possibly somebody else's: the Lead still counts, without them.
      email: isPrefilled(lead.tag, "email") ? "" : lead.email,
      phone: isPrefilled(lead.tag, "phone") ? "" : lead.phone,
    },
    {
      fetch: lead.fetch,
      token: env.META_CAPI_ACCESS_TOKEN,
      testEventCode: env.META_CAPI_TEST_EVENT_CODE,
    },
  );
  return true;
}
