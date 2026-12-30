import * as env from "$app/env/private";
import { stripeSettings } from "$lib/server/shop";
import { StripeError, createStripeClient, getPaidOrder, type PaidOrder } from "$lib/shop/stripe";
import type { PageServerLoad } from "./$types";

// Stripe sends the buyer here after paying, with `?session_id=cs_…` (the
// session's return_url, P1-139). The order shown is read from Stripe on this
// server by that id, never taken from the browser. With no id, or no Stripe,
// the page is Nicole's frame Shop 8 as a design preview, as before.
const LOOKUP_BUDGET_MS = 8000;

export const load: PageServerLoad = async ({ url, fetch, setHeaders }) => {
  // Its address can carry the session id, which reads the buyer's details
  // back: no page it leads to is told it (review round 2), as /reschedule
  // and /cancel do for their links.
  setHeaders({ "referrer-policy": "no-referrer" });
  const sessionId = url.searchParams.get("session_id");
  const settings = stripeSettings(env);
  let order: PaidOrder | null = null;
  let lookedUp = false;
  // Stripe couldn't be asked, or answered with something unreadable: the
  // buyer may well have paid, so this never offers to pay again.
  let lookupFailed = false;
  if (sessionId && settings) {
    lookedUp = true;
    // An order page is the buyer's alone: never cached, never indexed.
    setHeaders({ "cache-control": "private, no-store" });
    try {
      order = await getPaidOrder(
        // One deadline for the whole lookup, inside Netlify's 10s, so a slow
        // Stripe ends in "couldn't confirm", not a platform timeout (round 8).
        createStripeClient({
          secretKey: settings.secretKey,
          fetch,
          signal: AbortSignal.timeout(LOOKUP_BUDGET_MS),
        }),
        sessionId,
      );
    } catch (err) {
      // Stripe's message names the session path, and the id unlocks the
      // buyer's details: log only what kind of failure it was.
      const status = err instanceof StripeError ? `${err.status} ${err.code ?? ""}` : "network";
      console.error(`[shop] order lookup failed: ${status}`);
      lookupFailed = true;
    }
  }
  const title = order
    ? "Thank You | Reddoor Shop"
    : lookupFailed
      ? "Order Status | Reddoor Shop"
      : lookedUp
        ? "Order Not Placed | Reddoor Shop"
        : "Order Preview: Thank You | Reddoor Shop";
  return {
    title,
    meta_title: title,
    order,
    lookedUp,
    lookupFailed,
    // The buyer may have paid, so the header leads to no cart (#431).
    shopHeaderCart: !lookupFailed,
  };
};
