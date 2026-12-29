import * as env from "$app/env/private";
import { ORDER_EMAIL_TO, RESEND_EMAILS, typed } from "$lib/server/order-email";

// Tells Reddoor when something a visitor sent did not get all the way through:
// the store refused it, the CRM did not take it, or ingest held it back and so
// it is in the store alone. Each of those used to be one
// log line. The email carries what the visitor sent, so the lead is kept even
// when it was stored nowhere.

const FROM = "Reddoor Website <website@reddoorla.com>";

/** Short enough to follow ingest's own 20s timeout inside Netlify's 30s. */
const TIMEOUT_MS = 5_000;

/** Some of these can be set off by a bot's post, and Resend's quota is shared
 *  with the shop's order email. Per warm instance, like leadLimit. */
export const ALERT_LIMIT = 20;
/** For what ingest held back, which any forged post can set off. A budget of its
 *  own, so those posts cannot use up the alerts for a lead stored nowhere. */
export const HELD_ALERT_LIMIT = 10;
const ALERT_WINDOW_MS = 60 * 60 * 1000;
let sentAt: number[] = [];
let heldSentAt: number[] = [];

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
  /** Ingest judged it and held it back (see heldBack). */
  held?: boolean;
}

/**
 * What to say of a stored submission that got no CRM record because ingest did
 * not pass it (passedIngest in lead.ts). A real person can be behind each case:
 * the spam filter takes some ordinary links for spam, and some browsers block
 * Turnstile. `held` is false when ingest gave no verdict, which no visitor can
 * cause.
 */
export function heldBack(
  what: "inquiry" | "application" | "survey",
  verdict: { spam?: boolean; turnstile?: boolean },
): { problem: string; held: boolean } {
  // An application's step one may have reached the CRM, which then chases a
  // person who "didn't finish" (docs/inquiry-funnel.md) until it is told.
  const byHand =
    what === "application"
      ? 'If it reads like a real person, look them up in the CRM: step one may have added them as not finished. Add what they sent and the tag "application completed" by hand.'
      : "If it reads like a real person, add them to the CRM by hand.";
  if (verdict.spam === undefined || verdict.turnstile === undefined) {
    return {
      problem: `The submissions store took this ${what} without checking it, so it may not be listed there yet. It did not go to the CRM. ${byHand}`,
      held: false,
    };
  }
  const why = verdict.turnstile
    ? `The spam filter caught this ${what}, though the visitor passed the Turnstile check.`
    : `The Turnstile check could not be confirmed for this ${what}.`;
  return {
    problem: `${why} It is in the submissions store (look under spam too) and did not go to the CRM. ${byHand}`,
    held: true,
  };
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
    const kept = (a.held ? heldSentAt : sentAt).filter((t) => t > now - ALERT_WINDOW_MS);
    const limit = a.held ? HELD_ALERT_LIMIT : ALERT_LIMIT;
    if (kept.length >= limit) {
      console.error(`[lead-alert] ${a.form}: not sent, ${limit} sent in the last hour`);
      return false;
    }
    kept.push(now);
    if (a.held) heldSentAt = kept;
    else sentAt = kept;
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
  heldSentAt = [];
}
