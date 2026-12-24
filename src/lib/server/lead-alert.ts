import * as env from "$app/env/private";
import { ORDER_EMAIL_TO, RESEND_EMAILS, typed } from "$lib/server/order-email";

// Tells Reddoor when something a visitor sent did not get all the way through:
// the store refused it, the CRM did not take it, or it went up without a
// Turnstile token and so sits in the spam bucket. Each of those used to be one
// log line. The email carries what the visitor sent, so the lead is kept even
// when it was stored nowhere.

const FROM = "Reddoor Website <website@reddoorla.com>";

/** Short enough to follow ingest's own 20s timeout inside Netlify's 30s. */
const TIMEOUT_MS = 5_000;

/** Some of these can be set off by a bot's post, and Resend's quota is shared
 *  with the shop's order email. Per warm instance, like leadLimit. */
export const ALERT_LIMIT = 20;
const ALERT_WINDOW_MS = 60 * 60 * 1000;
let sentAt: number[] = [];

export interface LeadAlert {
  /** "contact form", "booking", … */
  form: string;
  /** What went wrong and where the lead is now, in a sentence or two. */
  problem: string;
  email: string;
  name?: string;
  phone?: string;
  company?: string;
  message?: string;
}

/** Everything the visitor typed is indented, so none of it can pass for one of
 *  this email's own lines. */
export function leadAlertText(a: LeadAlert): string {
  const field = (label: string, value?: string) =>
    value?.trim() ? [`${label}:`, ...typed(value.trim())] : [];
  return [
    a.problem,
    "",
    ...field("Email", a.email),
    ...field("Name", a.name),
    ...field("Phone", a.phone),
    ...field("Company", a.company),
    ...field("What they sent", a.message),
    "",
  ].join("\n");
}

/**
 * Emails the alert to Reddoor. Never throws: a failed alert must not change
 * what the visitor is told. Logs only what kind of failure it was, never the
 * lead.
 */
export async function alertLead(a: LeadAlert, fetch: typeof globalThis.fetch): Promise<boolean> {
  try {
    const apiKey = env.RESEND_API_KEY?.trim();
    if (!apiKey) {
      console.error(`[lead-alert] ${a.form}: not sent, RESEND_API_KEY is unset`);
      return false;
    }
    const now = Date.now();
    sentAt = sentAt.filter((t) => t > now - ALERT_WINDOW_MS);
    if (sentAt.length >= ALERT_LIMIT) {
      console.error(`[lead-alert] ${a.form}: not sent, ${ALERT_LIMIT} sent in the last hour`);
      return false;
    }
    sentAt.push(now);
    const res = await fetch(RESEND_EMAILS, {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: FROM,
        to: [ORDER_EMAIL_TO],
        subject: `Check this website lead: ${a.form}`,
        text: leadAlertText(a),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) console.error(`[lead-alert] ${a.form}: Resend answered ${res.status}`);
    return res.ok;
  } catch {
    console.error(`[lead-alert] ${a.form}: could not be sent`);
    return false;
  }
}

/** Tests only. */
export function resetAlertLimit(): void {
  sentAt = [];
}
