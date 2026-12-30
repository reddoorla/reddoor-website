import { describe, expect, it } from "vitest";
import { createFixtureAdapter } from "./fixture";
import { CartError } from "./types";
import { FIXTURE_PRODUCTS } from "./fixture-products";

const shop = createFixtureAdapter();
const cards = FIXTURE_PRODUCTS.find((p) => p.handle === "reddoor-playing-cards")!;
const poster = FIXTURE_PRODUCTS.find((p) => p.handle === "door-poster-print")!;
const soldOut = FIXTURE_PRODUCTS.find((p) => !p.availableForSale)!;

describe("the fixture shop", () => {
  it("is never open for checkout", async () => {
    expect(shop.kind).toBe("fixture");
    expect(shop.checkoutOpen).toBe(false);
    const cart = await shop.createCart([{ variantId: cards.variants[0].id, quantity: 1 }]);
    expect(cart.checkoutUrl).toBeNull();
  });

  it("lists every fixture product and finds one by handle", async () => {
    const products = await shop.listProducts();
    expect(products.map((p) => p.handle)).toContain("reddoor-playing-cards");
    expect((await shop.getProduct("reddoor-playing-cards"))?.title).toBe("Reddoor Playing Cards");
    expect(await shop.getProduct("no-such-thing")).toBeNull();
  });

  it("has at least one sold-out product, so the state can be seen", () => {
    expect(soldOut).toBeDefined();
    expect(soldOut.variants.every((v) => !v.availableForSale)).toBe(true);
  });

  it("adds, and adding the same variant again raises that line's quantity", async () => {
    let cart = await shop.createCart([{ variantId: cards.variants[0].id, quantity: 1 }]);
    cart = await shop.addLines(cart.id, [{ variantId: cards.variants[0].id, quantity: 2 }]);
    expect(cart.lines).toHaveLength(1);
    expect(cart.lines[0].quantity).toBe(3);
    expect(cart.totalQuantity).toBe(3);
  });

  it("updates a line's quantity in place instead of adding a line", async () => {
    let cart = await shop.createCart([
      { variantId: cards.variants[0].id, quantity: 1 },
      { variantId: poster.variants[0].id, quantity: 1 },
    ]);
    const cardsLine = cart.lines.find((l) => l.variantId === cards.variants[0].id)!;
    cart = await shop.updateLines(cart.id, [{ lineId: cardsLine.id, quantity: 4 }]);
    expect(cart.lines).toHaveLength(2);
    expect(cart.lines.find((l) => l.id === cardsLine.id)?.quantity).toBe(4);
    // Items, not lines: 4 decks and 1 poster.
    expect(cart.totalQuantity).toBe(5);
    expect(cart.subtotal).toEqual({ amount: "105.00", currencyCode: "USD" });
  });

  it("removes a line, and a quantity of zero removes it too", async () => {
    let cart = await shop.createCart([
      { variantId: cards.variants[0].id, quantity: 1 },
      { variantId: poster.variants[0].id, quantity: 1 },
    ]);
    cart = await shop.removeLines(cart.id, [cart.lines[0].id]);
    expect(cart.lines).toHaveLength(1);
    cart = await shop.updateLines(cart.id, [{ lineId: cart.lines[0].id, quantity: 0 }]);
    expect(cart.lines).toHaveLength(0);
    expect(cart.totalQuantity).toBe(0);
    expect(cart.subtotal.amount).toBe("0.00");
  });

  it("refuses a sold-out variant", async () => {
    await expect(
      shop.createCart([{ variantId: soldOut.variants[0].id, quantity: 1 }]),
    ).rejects.toBeInstanceOf(CartError);
    const cart = await shop.createCart([]);
    await expect(
      shop.addLines(cart.id, [{ variantId: soldOut.variants[0].id, quantity: 1 }]),
    ).rejects.toMatchObject({ code: "SOLD_OUT" });
  });

  it("refuses an unknown variant and a quantity that is not a positive whole number", async () => {
    await expect(shop.createCart([{ variantId: "nope", quantity: 1 }])).rejects.toBeInstanceOf(
      CartError,
    );
    await expect(
      shop.createCart([{ variantId: cards.variants[0].id, quantity: 1.5 }]),
    ).rejects.toBeInstanceOf(CartError);
    await expect(
      shop.createCart([{ variantId: cards.variants[0].id, quantity: -1 }]),
    ).rejects.toBeInstanceOf(CartError);
  });

  it("reads a cart back from its id, and calls a garbled id unknown", async () => {
    const cart = await shop.createCart([{ variantId: cards.variants[0].id, quantity: 2 }]);
    // The id alone carries the cart.
    const again = await shop.getCart(cart.id);
    expect(again?.totalQuantity).toBe(2);
    expect(await shop.getCart("fixture:not-base64!")).toBeNull();
    expect(await shop.getCart("gid://shopify/Cart/abc")).toBeNull();
  });

  it("marks a line whose product has since sold out", async () => {
    // A cart id made before the product sold out still names it.
    const id = `fixture:${Buffer.from(
      JSON.stringify({ lines: [[soldOut.variants[0].id, 1]], note: "" }),
    ).toString("base64url")}`;
    const cart = await shop.getCart(id);
    expect(cart?.lines[0].availableForSale).toBe(false);
  });

  it("merges a hand-made id's repeated lines into one", async () => {
    const id = `fixture:${Buffer.from(
      JSON.stringify({
        lines: Array.from({ length: 100 }, () => [cards.variants[0].id, 2]),
        note: "",
      }),
    ).toString("base64url")}`;
    const cart = await shop.getCart(id);
    expect(cart?.lines).toHaveLength(1);
    expect(cart?.lines[0].quantity).toBe(99);
  });

  it("calls a hand-made id that would come back too long unknown", async () => {
    const raw = Buffer.concat([
      Buffer.from(
        JSON.stringify({
          lines: FIXTURE_PRODUCTS.slice(0, 3).map((p) => [p.variants[0].id, 1]),
        }).slice(0, -1) + ',"note":"',
      ),
      Buffer.alloc(1000, 0xff),
      Buffer.from('"}'),
    ]);
    expect(await shop.getCart(`fixture:${raw.toString("base64url")}`)).toBeNull();
  });

  it("refuses an add that would pass 99 of one item, and keeps the cart as it was (#407)", async () => {
    const cart = await shop.createCart([{ variantId: cards.variants[0].id, quantity: 97 }]);
    const err = await shop
      .addLines(cart.id, [{ variantId: cards.variants[0].id, quantity: 5 }])
      .catch((e) => e);
    expect(err).toBeInstanceOf(CartError);
    expect(err.code).toBe("MAX_QUANTITY");
    expect(err.message).toBe("You can have up to 99 of one item in your cart.");
    expect(err.cart.totalQuantity).toBe(97);
    expect(err.cart.id).toBe(cart.id);
    // Up to the limit is still allowed.
    const full = await shop.addLines(cart.id, [{ variantId: cards.variants[0].id, quantity: 2 }]);
    expect(full.totalQuantity).toBe(99);
  });

  it("keeps the order note", async () => {
    let cart = await shop.createCart([{ variantId: cards.variants[0].id, quantity: 1 }]);
    cart = await shop.updateNote(cart.id, "Gift wrap, please");
    expect((await shop.getCart(cart.id))?.note).toBe("Gift wrap, please");
  });
});
