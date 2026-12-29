import { formatAmount } from "$lib/shop/money";
import type { PackingOrder } from "$lib/shop/stripe";

// The email that tells Reddoor a shop order is paid (the operator, 12-14:
// "let's start on order notification"). Stripe's own payment emails cover the
// whole account, invoices included, and show neither what to pack nor where to
// send it. This one does, and nothing else: the order as Stripe recorded it.
//
// Sent through Resend's API with fetch (no SDK: it is one POST). The site's
// first outgoing email.

/** The shared inbox the studio reads (the operator, 12-14). */
export const ORDER_EMAIL_TO = "info@reddoorla.com";
/** reddoorla.com is verified in Resend (checked 12-14), so any address on it sends. */
export const ORDER_EMAIL_FROM = "Reddoor Shop <shop@reddoorla.com>";

export const RESEND_EMAILS = "https://api.resend.com/emails";

const money = (amount: string) => formatAmount({ amount, currencyCode: "USD" });

/** Everything the buyer typed reaches the HTML as text. */
const esc = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/**
 * What the buyer typed, as indented lines of the text part. Split on every
 * character a mail client may break a line at, so nothing the buyer typed
 * starts a line flush left and passes for one of this email's own sections
 * (review rounds 1 and 2).
 */
export const typed = (s: string) =>
  // The control characters are the point: mail clients break lines at them.
  // eslint-disable-next-line no-control-regex
  s.split(/\r\n|[\n\r\v\f\u0085\u2028\u2029\u001c-\u001e]/).map((l) => `  ${l}`);

export interface OrderEmail {
  subject: string;
  text: string;
  html: string;
}

/**
 * The email for one order. The same order gives the same email, byte for
 * byte: Resend refuses an idempotency key reused with a different body, so
 * nothing here may depend on when it runs.
 */
export function orderEmail(order: PackingOrder): OrderEmail {
  const number = `#${order.number}`;
  const total = money(order.total);
  const subject = `${order.test ? "[Test] " : ""}Shop order ${number} paid: ${total}`;
  const lead = order.test
    ? `Order ${number} was paid in Stripe's test mode. No money moved and there is nothing to send.`
    : `Order ${number} is paid.`;
  const sums: [string, string][] = [
    ["Subtotal", money(order.subtotal)],
    ["Shipping", money(order.shipping)],
    ["Tax", money(order.tax)],
    ["Total", total],
  ];
  const address = order.shippingAddress.length
    ? order.shippingAddress
    : ["No shipping address on the order."];
  const buyer = order.email || "No email on the order.";

  const text = [
    lead,
    "",
    "Items",
    ...order.lines.map((l) => `  ${l.quantity} × ${l.description}  ${money(l.total)}`),
    "",
    ...sums.map(([label, amount]) => `${label}: ${amount}`),
    "",
    "Ship to",
    ...address.flatMap(typed),
    "",
    `Buyer: ${buyer}`,
    ...(order.note ? ["", "Note from the buyer", ...typed(order.note)] : []),
    ...(order.paymentUrl ? ["", `Payment in Stripe: ${order.paymentUrl}`] : []),
    "",
  ].join("\n");

  const cell = "padding:4px 16px 4px 0;vertical-align:top";
  const right = "padding:4px 0;text-align:right;vertical-align:top;white-space:nowrap";
  const heading = "margin:24px 0 4px;font-size:13px;font-weight:bold";
  const html = [
    `<div style="font-family:Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#111">`,
    `<p style="margin:0">${esc(lead)}</p>`,
    `<p style="${heading}">Items</p>`,
    `<table cellpadding="0" cellspacing="0" style="border-collapse:collapse">`,
    ...order.lines.map(
      (l) =>
        `<tr><td style="${cell}">${l.quantity} × ${esc(l.description)}</td><td style="${right}">${esc(money(l.total))}</td></tr>`,
    ),
    ...sums.map(
      ([label, amount], i) =>
        `<tr><td style="${cell}${i === 0 ? ";padding-top:12px" : ""}${label === "Total" ? ";font-weight:bold" : ""}">${label}</td><td style="${right}${i === 0 ? ";padding-top:12px" : ""}${label === "Total" ? ";font-weight:bold" : ""}">${esc(amount)}</td></tr>`,
    ),
    `</table>`,
    `<p style="${heading}">Ship to</p>`,
    `<p style="margin:0">${address.map(esc).join("<br>")}</p>`,
    `<p style="${heading}">Buyer</p>`,
    `<p style="margin:0">${esc(buyer)}</p>`,
    ...(order.note
      ? [
          `<p style="${heading}">Note from the buyer</p>`,
          `<p style="margin:0;white-space:pre-wrap">${esc(order.note)}</p>`,
        ]
      : []),
    ...(order.paymentUrl
      ? [
          `<p style="margin:24px 0 0"><a href="${esc(order.paymentUrl)}">Payment in Stripe</a>: ${esc(order.paymentUrl)}</p>`,
        ]
      : []),
    `</div>`,
  ].join("\n");

  return { subject, text, html };
}

/** Resend did not take the email. Carries what kind of failure, never the email. */
export class OrderEmailError extends Error {
  constructor(
    readonly status: number,
    /** Resend's error type (`validation_error`, …), or "unknown". */
    readonly kind: string,
  ) {
    super(`Resend answered ${status} (${kind})`);
    this.name = "OrderEmailError";
  }
}

export interface SendOptions {
  apiKey: string;
  /**
   * Resend sends one email per key in 24 hours, whatever is retried
   * (resend.com/docs/dashboard/emails/idempotency-keys, read 12-14). Past 24
   * hours the key is forgotten: an event delivered again a day later (Stripe
   * retries for three days, and the dashboard can resend for longer) sends a
   * second email. Resend does not say whether a failed request is kept under
   * its key.
   */
  idempotencyKey: string;
  fetch?: typeof globalThis.fetch;
  signal?: AbortSignal;
}

/** Sends the order's email to Reddoor; throws when Resend does not accept it. */
export async function sendOrderEmail(order: PackingOrder, opts: SendOptions): Promise<void> {
  const doFetch = opts.fetch ?? globalThis.fetch;
  const res = await doFetch(RESEND_EMAILS, {
    method: "POST",
    headers: {
      authorization: `Bearer ${opts.apiKey}`,
      "content-type": "application/json",
      "idempotency-key": opts.idempotencyKey,
    },
    body: JSON.stringify({ from: ORDER_EMAIL_FROM, to: [ORDER_EMAIL_TO], ...orderEmail(order) }),
    signal: opts.signal ?? AbortSignal.timeout(8000),
  });
  if (res.ok) return;
  // Resend's message can quote the request back, and the request is the
  // buyer's name and address: keep only the error's type, and only when it
  // looks like one.
  const name: unknown = (await res.json().catch(() => null))?.name;
  const kind = typeof name === "string" && /^[a-z_]{1,64}$/.test(name) ? name : "unknown";
  throw new OrderEmailError(res.status, kind);
}
