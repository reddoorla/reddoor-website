import { json } from "@sveltejs/kit";
import * as env from "$app/env/private";
import { OrderEmailError, sendOrderEmail } from "$lib/server/order-email";
import { verifyStripeSignature } from "$lib/server/stripe-webhook";
import { StripeError, createStripeClient, getPackingOrder } from "$lib/shop/stripe";
import type { RequestHandler } from "./$types";

// Stripe's word that an order was paid (P1-139). The thank-you page also reads
// the order from Stripe on our server, so a paid order is never only the
// browser's say-so; this is the record that does not depend on the buyer
// coming back to that page. Stripe's dashboard keeps the order itself, and
// sends the buyer's receipt: what this adds is one line per paid order in the
// site's function log, which names the order by its confirmation number and
// its total, and never the buyer. Kept that small on purpose: the shop sells a few things.
//
// A paid order also sends Reddoor one email with what to pack and where to
// send it (order-email.ts; the operator, 12-14). The order is read from Stripe
// by the session's id, as the thank-you page reads it: the event carries no
// line items. Three rules hold it together:
//
//  - Only the shop's own sessions. The account also takes Reddoor's invoices,
//    so a paid session can be a Payment Link or a subscription: those are
//    acknowledged and never emailed (review round 1). Which it is, is read
//    from Stripe with the order, never from the event: the event is written
//    in the endpoint's API version, which names the fields that tell them
//    apart differently (stripe.ts, `isShopSession`).
//  - One email per order. Stripe delivers an event again when we fail or are
//    slow, so the send carries a Resend idempotency key made from the session
//    id: the retry, and the second paid event a delayed method can bring, are
//    the same key. Resend keeps a key for 24 hours, so a delivery repeated a
//    day later can send a second email.
//  - A failed send answers 5xx, so Stripe delivers the order again (for up to
//    three days in live mode); the key is what makes that safe.
//  - No RESEND_API_KEY is not a failure: the shop takes orders without email.
//
// Set up in Stripe as a webhook endpoint at /api/shop/stripe-webhook, with a
// snapshot payload, for checkout.session.completed,
// checkout.session.async_payment_succeeded and
// checkout.session.async_payment_failed; its signing secret is
// STRIPE_WEBHOOK_SECRET.
export const prerender = false;

const PAID = new Set(["checkout.session.completed", "checkout.session.async_payment_succeeded"]);

/**
 * One deadline for reading the order and sending the email, inside Netlify's
 * 10s: a slow Stripe or Resend ends in our 5xx and a retry, not a platform
 * timeout.
 */
const NOTIFY_BUDGET_MS = 8000;

/** The raw body is what Stripe signed; Stripe asks for it untouched. */
const MAX_BODY = 512 * 1024;

/**
 * Emails Reddoor the paid order. Returns the status to answer Stripe with when
 * it could not, or null when there is nothing to retry. `order` is the
 * confirmation number, all the log may say of an order.
 */
async function notifyReddoor(
  sessionId: string,
  order: string,
  eventId: string,
  fetch: typeof globalThis.fetch,
): Promise<number | null> {
  const apiKey = env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    console.warn(`[shop] order email not sent, RESEND_API_KEY is unset: ${order} (${eventId})`);
    return null;
  }
  const secretKey = env.STRIPE_SECRET_KEY?.trim();
  if (!secretKey) {
    console.error(`[shop] order email failed: ${order} (${eventId}): STRIPE_SECRET_KEY is unset`);
    return 503;
  }
  try {
    const signal = AbortSignal.timeout(NOTIFY_BUDGET_MS);
    const packing = await getPackingOrder(
      createStripeClient({ secretKey, fetch, signal }),
      sessionId,
    );
    if (packing === "not-shop") {
      console.info(`[shop] not a shop checkout, no order email: ${order} (${eventId})`);
      return null;
    }
    // The email goes out on Stripe's record of the order, not the event's.
    if (!packing?.paid) {
      console.error(
        `[shop] order email failed: ${order} (${eventId}): Stripe ${packing ? "does not show the order paid" : "has no such order"}`,
      );
      return 502;
    }
    await sendOrderEmail(packing, {
      apiKey,
      idempotencyKey: `shop-order/${sessionId}`,
      fetch,
      signal,
    });
    console.info(`[shop] order email sent: ${order} (${eventId})`);
    return null;
  } catch (err) {
    // Stripe's message names the session, Resend's can quote the email, and
    // either reads the buyer back: log only what kind of failure it was.
    const what =
      err instanceof StripeError
        ? `Stripe ${err.status} ${err.code ?? ""}`.trim()
        : err instanceof OrderEmailError
          ? `Resend ${err.status} ${err.kind}`
          : "network";
    console.error(`[shop] order email failed: ${order} (${eventId}): ${what}`);
    return 502;
  }
}

export const POST: RequestHandler = async ({ request, fetch }) => {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY) return json({ error: "too large" }, { status: 413 });
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ error: "too large" }, { status: 413 });
  const check = verifyStripeSignature(
    raw,
    request.headers.get("stripe-signature"),
    env.STRIPE_WEBHOOK_SECRET?.trim(),
  );
  if (!check.ok) {
    console.warn(`[shop] stripe webhook refused: ${check.reason}`);
    // No secret set is our fault, not the sender's: Stripe retries a 5xx.
    return json({ error: "signature" }, { status: check.reason === "no-secret" ? 503 : 400 });
  }
  const { event } = check;
  const session = (event.data.object ?? {}) as {
    id?: unknown;
    payment_status?: unknown;
    amount_total?: unknown;
    currency?: unknown;
  };
  // The session id reads the buyer's details back from the thank-you page,
  // so the log names the order by its confirmation number only (round 2).
  const order = `#${String(session.id ?? "")
    .slice(-8)
    .toUpperCase()}`;
  const total =
    typeof session.amount_total === "number"
      ? `${(session.amount_total / 100).toFixed(2)} ${String(session.currency ?? "").toUpperCase()}`
      : "unknown total";
  if (PAID.has(event.type)) {
    // `completed` comes before the money for a delayed method: only "paid" is paid.
    if (session.payment_status === "paid") {
      console.info(`[shop] order paid: ${order} ${total} (${event.id})`);
      const failed = await notifyReddoor(String(session.id ?? ""), order, event.id, fetch);
      // Stripe delivers again on a 5xx; the idempotency key keeps that to one email.
      if (failed) return json({ error: "order email" }, { status: failed });
    } else {
      console.info(`[shop] order placed, payment pending: ${order} ${total} (${event.id})`);
    }
  } else if (event.type === "checkout.session.async_payment_failed") {
    console.warn(`[shop] order payment failed: ${order} ${total} (${event.id})`);
  }
  // Every signed event is acknowledged, so Stripe does not retry one we ignore.
  return json({ received: true });
};
