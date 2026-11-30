import { createFixtureAdapter } from "$lib/shop/fixture";
import { createShopifyAdapter } from "$lib/shop/shopify";
import type { CommerceAdapter } from "$lib/shop/types";

interface ShopEnv {
  SHOPIFY_STORE_DOMAIN?: string;
  SHOPIFY_STOREFRONT_TOKEN?: string;
}

/**
 * Shopify when both variables are set, else the fixture shop. Connecting a
 * store is setting those two in Netlify and redeploying; no code changes.
 */
export function pickCommerce(
  env: ShopEnv,
  opts: { fetch?: typeof globalThis.fetch; buyerIp?: string } = {},
): CommerceAdapter {
  const storeDomain = env.SHOPIFY_STORE_DOMAIN?.trim();
  const token = env.SHOPIFY_STOREFRONT_TOKEN?.trim();
  if (storeDomain && token) {
    return createShopifyAdapter({ storeDomain, token, fetch: opts.fetch, buyerIp: opts.buyerIp });
  }
  return createFixtureAdapter();
}
