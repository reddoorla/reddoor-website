import { createFixtureAdapter } from "$lib/shop/fixture";
import { createStripeAdapter } from "$lib/shop/stripe";
import type { CommerceAdapter } from "$lib/shop/types";

export interface ShopEnv {
  STRIPE_SECRET_KEY?: string;
  STRIPE_PUBLISHABLE_KEY?: string;
  STRIPE_SHIPPING_RATE?: string;
  STRIPE_AUTOMATIC_TAX?: string;
}

/** What checkout needs from Stripe, or null until all three are set. */
export interface StripeSettings {
  secretKey: string;
  publishableKey: string;
  shippingRate: string;
  /** Stripe Tax: off unless STRIPE_AUTOMATIC_TAX is exactly "on". */
  automaticTax: boolean;
}

/**
 * Stripe once its secret key, publishable key and shipping rate are all set:
 * a shop that can list products but not show the payment fields, or not
 * charge shipping, is not one to open. Anything less is not Stripe.
 */
export function stripeSettings(env: ShopEnv): StripeSettings | null {
  const secretKey = env.STRIPE_SECRET_KEY?.trim();
  const publishableKey = env.STRIPE_PUBLISHABLE_KEY?.trim();
  const shippingRate = env.STRIPE_SHIPPING_RATE?.trim();
  if (!secretKey || !publishableKey || !shippingRate) return null;
  return {
    secretKey,
    publishableKey,
    shippingRate,
    automaticTax: env.STRIPE_AUTOMATIC_TAX?.trim() === "on",
  };
}

/**
 * Stripe when its variables are set (P1-139), else the fixture shop.
 * Opening the shop is setting them in Netlify and redeploying; no code
 * changes. The Shopify adapter (shopify.ts) stays in the code, unused, "for
 * now" (the operator, 12-07): going back is choosing it here again when
 * SHOPIFY_STORE_DOMAIN and SHOPIFY_STOREFRONT_TOKEN are set, as before P1-139.
 * A store whose checkout is on a domain of its own needs `checkoutHost` passed
 * too, or its checkout URL is dropped and Checkout does nothing (#407).
 */
export function pickCommerce(
  env: ShopEnv,
  opts: { fetch?: typeof globalThis.fetch; signal?: AbortSignal } = {},
): CommerceAdapter {
  const stripe = stripeSettings(env);
  if (stripe) return createStripeAdapter({ secretKey: stripe.secretKey, ...opts });
  return createFixtureAdapter();
}
