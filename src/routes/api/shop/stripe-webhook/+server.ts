import { json } from "@sveltejs/kit";
import * as env from "$app/env/private";
import { verifyStripeSignature } from "$lib/server/stripe-webhook";
import type { RequestHandler } from "./$types";

// Stripe's word that an order was paid (P1-139). The thank-you page also reads
// the order from Stripe on our server, so a paid order is never only the
// browser's say-so; this is the record that does not depend on the buyer
// coming back to that page. Stripe's dashboard keeps the order itself, and
// sends the buyer's receipt: what this adds is one line per paid order in the
// site's function log, which names the order by its confirmation number and
// its total, and never the buyer. Kept that small on purpose: the shop sells a few things.
//
// Set up in Stripe as a webhook endpoint at /api/shop/stripe-webhook, with a
// snapshot payload, for checkout.session.completed,
// checkout.session.async_payment_succeeded and
// checkout.session.async_payment_failed; its signing secret is
// STRIPE_WEBHOOK_SECRET.
export const prerender = false;

const PAID = new Set(["checkout.session.completed", "checkout.session.async_payment_succeeded"]);

/** The raw body is what Stripe signed; Stripe asks for it untouched. */
const MAX_BODY = 512 * 1024;

export const POST: RequestHandler = async ({ request }) => {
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
    } else {
      console.info(`[shop] order placed, payment pending: ${order} ${total} (${event.id})`);
    }
  } else if (event.type === "checkout.session.async_payment_failed") {
    console.warn(`[shop] order payment failed: ${order} ${total} (${event.id})`);
  }
  // Every signed event is acknowledged, so Stripe does not retry one we ignore.
  return json({ received: true });
};
