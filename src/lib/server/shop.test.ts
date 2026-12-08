import { describe, expect, it } from "vitest";
import { pickCommerce, stripeSettings } from "./shop";

const ALL = {
  STRIPE_SECRET_KEY: "sk_test_x",
  STRIPE_PUBLISHABLE_KEY: "pk_test_x",
  STRIPE_SHIPPING_RATE: "shr_x",
};

describe("which shop answers", () => {
  it("is the fixture shop, closed for checkout, until every Stripe variable is set", () => {
    const partial = [
      {},
      { STRIPE_SECRET_KEY: "sk_test_x" },
      { STRIPE_PUBLISHABLE_KEY: "pk_test_x" },
      { STRIPE_SHIPPING_RATE: "shr_x" },
      { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_PUBLISHABLE_KEY: "pk_test_x" },
      { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_SHIPPING_RATE: "shr_x" },
      { STRIPE_PUBLISHABLE_KEY: "pk_test_x", STRIPE_SHIPPING_RATE: "shr_x" },
      { ...ALL, STRIPE_SECRET_KEY: " " },
      // The Shopify adapter stays in the code, unused: its variables pick nothing.
      { SHOPIFY_STORE_DOMAIN: "reddoor.myshopify.com", SHOPIFY_STOREFRONT_TOKEN: "t" },
    ];
    for (const env of partial) {
      const shop = pickCommerce(env);
      expect(shop.kind, JSON.stringify(env)).toBe("fixture");
      expect(shop.checkoutOpen).toBe(false);
      expect(stripeSettings(env)).toBeNull();
    }
  });

  it("is Stripe, open for checkout, once all three are set", () => {
    const shop = pickCommerce(ALL);
    expect(shop.kind).toBe("stripe");
    expect(shop.checkoutOpen).toBe(true);
  });

  it("charges no tax unless STRIPE_AUTOMATIC_TAX is exactly on", () => {
    expect(stripeSettings(ALL)?.automaticTax).toBe(false);
    expect(stripeSettings({ ...ALL, STRIPE_AUTOMATIC_TAX: "true" })?.automaticTax).toBe(false);
    expect(stripeSettings({ ...ALL, STRIPE_AUTOMATIC_TAX: "on" })?.automaticTax).toBe(true);
  });
});
