import { json } from "@sveltejs/kit";
import * as env from "$app/env/private";
import { stripeSettings } from "$lib/server/shop";
import { MAX_CART_ID } from "$lib/shop/carried-cart";
import {
  createCheckoutSession,
  createStripeAdapter,
  createStripeClient,
  StripeError,
} from "$lib/shop/stripe";
import type { RequestHandler } from "./$types";

// Starts paying for a cart (P1-139): the payment step posts the cart's id
// here, and gets back a Stripe Checkout Session's client secret, which loads
// Stripe's payment fields on our own page. The cart is rebuilt on this server
// from Stripe's Products and Prices, and the session names Price ids only, so
// the browser sends nothing that can change what is charged: no price, no
// total, no line it could not have added through the cart.
export const prerender = false;

const REQUEST_BUDGET_MS = 8000;
const headers = { "cache-control": "no-store" };

const refuse = (status: number, code: string, message: string) =>
  json({ error: { code, message } }, { status, headers });

export const POST: RequestHandler = async ({ request, fetch, url }) => {
  const settings = stripeSettings(env);
  if (!settings) return refuse(409, "CLOSED", "The shop isn't open yet.");

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    raw = null;
  }
  const cartId = (raw as { cartId?: unknown } | null)?.cartId;
  if (typeof cartId !== "string" || !cartId || cartId.length > MAX_CART_ID) {
    return refuse(400, "BAD_REQUEST", "Bad request.");
  }

  const signal = AbortSignal.timeout(REQUEST_BUDGET_MS);
  const shop = createStripeAdapter({ secretKey: settings.secretKey, fetch, signal });
  try {
    const cart = await shop.getCart(cartId);
    if (!cart || cart.lines.length === 0) {
      return refuse(409, "EMPTY_CART", "Your cart is empty.");
    }
    if (cart.lines.some((l) => !l.availableForSale)) {
      return refuse(409, "SOLD_OUT", "Something in your cart has sold out. Please remove it.");
    }
    const session = await createCheckoutSession(
      createStripeClient({ secretKey: settings.secretKey, fetch, signal }),
      cart,
      {
        // Stripe fills in the session id; the thank-you page reads the order by it.
        returnUrl: `${url.origin}/shop/checkout/thank-you?session_id={CHECKOUT_SESSION_ID}`,
        shippingRate: settings.shippingRate,
        automaticTax: settings.automaticTax,
      },
    );
    return json(
      { clientSecret: session.clientSecret, publishableKey: settings.publishableKey },
      { headers },
    );
  } catch (err) {
    const detail =
      err instanceof StripeError
        ? `${err.status} ${err.code ?? ""} ${err.message}`
        : err instanceof Error
          ? `${err.name}: ${err.message}`
          : String(err);
    console.error("[shop] checkout session failed:", detail);
    return refuse(502, "UNAVAILABLE", "Payment couldn't be started. Please try again.");
  }
};
