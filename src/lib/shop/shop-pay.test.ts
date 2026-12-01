import { describe, expect, it } from "vitest";
import { numericVariantId, shopPayUrl } from "./shop-pay";
import type { Cart, CartLine } from "./types";

const usd = (amount: string) => ({ amount, currencyCode: "USD" });

function line(variantId: string, quantity: number, availableForSale = true): CartLine {
  return {
    id: `line-${variantId}`,
    quantity,
    variantId,
    variantTitle: "Default Title",
    productHandle: "p",
    productTitle: "P",
    image: null,
    price: usd("20.0"),
    lineTotal: usd("20.0"),
    availableForSale,
  };
}

function cart(lines: CartLine[], checkoutUrl: string | null): Cart {
  return {
    id: "gid://shopify/Cart/c1",
    lines,
    totalQuantity: lines.reduce((n, l) => n + l.quantity, 0),
    subtotal: usd("20.0"),
    note: "",
    checkoutUrl,
  };
}

const CHECKOUT = "https://reddoor.myshopify.com/cart/c/abc?key=k";

describe("numericVariantId", () => {
  it("turns a Shopify variant gid into its number", () => {
    expect(numericVariantId("gid://shopify/ProductVariant/44012345678901")).toBe("44012345678901");
  });
  it("keeps an id that is already a number", () => {
    expect(numericVariantId("123")).toBe("123");
  });
  it("refuses anything else: another type's gid, the fixture's ids, a gid with a query", () => {
    expect(numericVariantId("gid://shopify/Product/1")).toBeNull();
    expect(numericVariantId("fixture-variant:reddoor-playing-cards")).toBeNull();
    expect(numericVariantId("gid://shopify/ProductVariant/1?x=2")).toBeNull();
    expect(numericVariantId("")).toBeNull();
  });
});

describe("shopPayUrl", () => {
  it("is the store's cart permalink with Shop Pay, one variant:quantity per line", () => {
    const url = shopPayUrl(
      cart(
        [
          line("gid://shopify/ProductVariant/111", 1),
          line("gid://shopify/ProductVariant/222", 3),
          line("gid://shopify/ProductVariant/333", 2),
        ],
        CHECKOUT,
      ),
      true,
    );
    expect(url).toBe("https://reddoor.myshopify.com/cart/111:1,222:3,333:2?payment=shop_pay");
  });

  it("uses the domain Shopify's checkout is on, not a guessed one", () => {
    const url = shopPayUrl(
      cart([line("gid://shopify/ProductVariant/9", 1)], "https://shop.reddoorla.com/cart/c/x"),
      true,
    );
    expect(url).toBe("https://shop.reddoorla.com/cart/9:1?payment=shop_pay");
  });

  it("is null while a cart change is still saving, and back once it lands (review round 1)", () => {
    const c = cart([line("gid://shopify/ProductVariant/1", 1)], CHECKOUT);
    expect(shopPayUrl(c, true, true)).toBeNull();
    expect(shopPayUrl(c, true, false)).toBe(
      "https://reddoor.myshopify.com/cart/1:1?payment=shop_pay",
    );
  });

  it("is null while no store is connected", () => {
    expect(
      shopPayUrl(cart([line("gid://shopify/ProductVariant/1", 1)], CHECKOUT), false),
    ).toBeNull();
    expect(shopPayUrl(cart([line("fixture-variant:x", 1)], null), false)).toBeNull();
  });

  it("is null for an empty cart, no cart, or a cart with a sold-out line", () => {
    expect(shopPayUrl(cart([], CHECKOUT), true)).toBeNull();
    expect(shopPayUrl(null, true)).toBeNull();
    expect(
      shopPayUrl(
        cart(
          [
            line("gid://shopify/ProductVariant/1", 1),
            line("gid://shopify/ProductVariant/2", 1, false),
          ],
          CHECKOUT,
        ),
        true,
      ),
    ).toBeNull();
  });

  it("is null when a line's id or quantity cannot be put in a permalink", () => {
    expect(shopPayUrl(cart([line("fixture-variant:x", 1)], CHECKOUT), true)).toBeNull();
    expect(
      shopPayUrl(cart([line("gid://shopify/ProductVariant/1", 0)], CHECKOUT), true),
    ).toBeNull();
    expect(
      shopPayUrl(cart([line("gid://shopify/ProductVariant/1", 1.5)], CHECKOUT), true),
    ).toBeNull();
  });

  it("never builds on a checkout URL that is missing or not https", () => {
    const lines = [line("gid://shopify/ProductVariant/1", 1)];
    expect(shopPayUrl(cart(lines, null), true)).toBeNull();
    expect(shopPayUrl(cart(lines, "http://reddoor.myshopify.com/cart/c/x"), true)).toBeNull();
    expect(shopPayUrl(cart(lines, "javascript:alert(1)"), true)).toBeNull();
    expect(shopPayUrl(cart(lines, "not a url"), true)).toBeNull();
  });
});
