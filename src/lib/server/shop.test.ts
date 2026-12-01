import { describe, expect, it } from "vitest";
import { pickCommerce } from "./shop";

describe("which shop answers", () => {
  it("is the fixture shop, closed for checkout, until both Shopify variables are set", () => {
    for (const env of [
      {},
      { SHOPIFY_STORE_DOMAIN: "reddoor.myshopify.com" },
      { SHOPIFY_STOREFRONT_TOKEN: "t" },
      { SHOPIFY_STORE_DOMAIN: " ", SHOPIFY_STOREFRONT_TOKEN: "t" },
    ]) {
      const shop = pickCommerce(env);
      expect(shop.kind).toBe("fixture");
      expect(shop.checkoutOpen).toBe(false);
    }
  });

  it("is Shopify, open for checkout, once both are set", () => {
    const shop = pickCommerce({
      SHOPIFY_STORE_DOMAIN: "reddoor.myshopify.com",
      SHOPIFY_STOREFRONT_TOKEN: "t",
    });
    expect(shop.kind).toBe("shopify");
    expect(shop.checkoutOpen).toBe(true);
  });
});
