import { createCarriedCartAdapter } from "./carried-cart";
import { FIXTURE_PRODUCTS } from "./fixture-products";
import type { CommerceAdapter, Product } from "./types";

export { MAX_CART_ID } from "./carried-cart";

// The shop with no store behind it. Products come from fixture-products.ts and
// the cart is carried in its own id (carried-cart.ts). Checkout stays closed.
export function createFixtureAdapter(products: Product[] = FIXTURE_PRODUCTS): CommerceAdapter {
  return createCarriedCartAdapter({
    kind: "fixture",
    checkoutOpen: false,
    checkoutUrl: null,
    prefix: "fixture:",
    linePrefix: "fixture-line:",
    loadProducts: async () => products,
  });
}
