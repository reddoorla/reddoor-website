import { describe, expect, it, vi } from "vitest";
import { createShopifyAdapter, STOREFRONT_API_VERSION } from "./shopify";
import { CartError } from "./types";
import * as rec from "./storefront-recorded";

interface Call {
  url: string;
  headers: Record<string, string>;
  query: string;
  variables: Record<string, unknown>;
}

/** A fetch that answers with one recorded response per call, and records what was sent. */
function fakeFetch(...responses: unknown[]) {
  const calls: Call[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    calls.push({
      url: String(input),
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      query: body.query,
      variables: body.variables ?? {},
    });
    const next = responses.shift();
    if (next instanceof Response) return next;
    return new Response(JSON.stringify(next), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  return { fetch: fetch as typeof globalThis.fetch, calls };
}

function adapter(...responses: unknown[]) {
  const f = fakeFetch(...responses);
  return {
    shop: createShopifyAdapter({
      storeDomain: "reddoor-test.myshopify.com",
      // The recorded carts were issued by the exam store's checkout (#407).
      checkoutHost: "exam.myshopify.com",
      token: "shpat_test",
      fetch: f.fetch,
      buyerIp: "203.0.113.7",
    }),
    calls: f.calls,
  };
}

describe("the Shopify Storefront adapter", () => {
  it("posts to the versioned Storefront endpoint with the private token", async () => {
    const { shop, calls } = adapter(rec.productsQuery);
    await shop.listProducts();
    expect(STOREFRONT_API_VERSION).toBe("2026-10");
    expect(calls[0].url).toBe("https://reddoor-test.myshopify.com/api/2026-10/graphql.json");
    expect(calls[0].headers["shopify-storefront-private-token"]).toBe("shpat_test");
    expect(calls[0].headers["shopify-storefront-buyer-ip"]).toBe("203.0.113.7");
    expect(calls[0].headers["content-type"]).toBe("application/json");
    expect(shop.kind).toBe("shopify");
    expect(shop.checkoutOpen).toBe(true);
  });

  it("accepts a bare store domain or one with https://", async () => {
    const f = fakeFetch(rec.productsQuery);
    const shop = createShopifyAdapter({
      storeDomain: "https://reddoor-test.myshopify.com/",
      token: "t",
      fetch: f.fetch,
    });
    await shop.listProducts();
    expect(f.calls[0].url).toBe("https://reddoor-test.myshopify.com/api/2026-10/graphql.json");
  });

  it("maps a product's price from `price`, in dollars, never from compareAtPrice", async () => {
    const { shop } = adapter(rec.productQuery);
    const product = await shop.getProduct("reddoor-playing-cards");
    expect(product?.price).toEqual({ amount: "20.0", currencyCode: "USD" });
    expect(product?.variants[0].price).toEqual({ amount: "20.0", currencyCode: "USD" });
    expect(product?.images[0]).toMatchObject({ width: 800, height: 600, altText: "Playing cards" });
  });

  it("asks for the product by its handle and returns null for one Shopify doesn't publish", async () => {
    const { shop, calls } = adapter(rec.productQueryMissing);
    expect(await shop.getProduct("no-such-thing")).toBeNull();
    expect(calls[0].variables).toEqual({ handle: "no-such-thing" });
  });

  it("lists products with their sold-out state", async () => {
    const { shop } = adapter(rec.productsQuery);
    const products = await shop.listProducts();
    expect(products.map((p) => [p.handle, p.availableForSale])).toEqual([
      ["reddoor-playing-cards", true],
      ["the-red-door", false],
    ]);
    expect(products[1].variants[0].availableForSale).toBe(false);
  });

  it("creates a cart with the lines and maps it, price from the line's variant", async () => {
    const { shop, calls } = adapter(rec.cartCreate);
    const cart = await shop.createCart([{ variantId: rec.VARIANT_CARDS, quantity: 1 }]);
    expect(calls[0].query).toMatch(/cartCreate/);
    expect(calls[0].variables).toEqual({
      input: { lines: [{ merchandiseId: rec.VARIANT_CARDS, quantity: 1 }] },
    });
    expect(cart.id).toBe(rec.CART_ID);
    expect(cart.checkoutUrl).toMatch(/^https:\/\/[^/]+\.myshopify\.com\/cart\/c\//);
    expect(cart.lines).toHaveLength(1);
    expect(cart.lines[0]).toMatchObject({
      id: rec.LINE_CARDS,
      quantity: 1,
      variantId: rec.VARIANT_CARDS,
      productHandle: "reddoor-playing-cards",
      productTitle: "Reddoor Playing Cards",
      price: { amount: "20.0", currencyCode: "USD" },
      lineTotal: { amount: "20.0", currencyCode: "USD" },
      availableForSale: true,
    });
    expect(cart.subtotal).toEqual({ amount: "20.0", currencyCode: "USD" });
    expect(cart.note).toBe("");
  });

  it("adds lines and counts items, not lines", async () => {
    const { shop, calls } = adapter(rec.cartLinesAdd);
    const cart = await shop.addLines(rec.CART_ID, [{ variantId: rec.VARIANT_POSTER, quantity: 2 }]);
    expect(calls[0].query).toMatch(/cartLinesAdd/);
    expect(calls[0].variables).toEqual({
      cartId: rec.CART_ID,
      lines: [{ merchandiseId: rec.VARIANT_POSTER, quantity: 2 }],
    });
    expect(cart.lines).toHaveLength(2);
    expect(cart.totalQuantity).toBe(3);
  });

  it("updates a line by its line id, through cartLinesUpdate, not cartLinesAdd", async () => {
    const { shop, calls } = adapter(rec.cartLinesUpdate);
    const cart = await shop.updateLines(rec.CART_ID, [{ lineId: rec.LINE_CARDS, quantity: 3 }]);
    expect(calls[0].query).toMatch(/cartLinesUpdate/);
    expect(calls[0].query).not.toMatch(/cartLinesAdd/);
    expect(calls[0].variables).toEqual({
      cartId: rec.CART_ID,
      lines: [{ id: rec.LINE_CARDS, quantity: 3 }],
    });
    expect(cart.lines).toHaveLength(1);
    expect(cart.lines[0].quantity).toBe(3);
  });

  it("reads up to 250 lines, and counts the items on the lines it read (#407)", async () => {
    const wrong = structuredClone(rec.cartLinesAdd);
    wrong.data.cartLinesAdd.cart.totalQuantity = 999;
    const { shop, calls } = adapter(wrong);
    const cart = await shop.addLines(rec.CART_ID, [{ variantId: rec.VARIANT_POSTER, quantity: 2 }]);
    expect(calls[0].query).toContain("lines(first: 250)");
    expect(cart.lines.reduce((n, l) => n + l.quantity, 0)).toBe(3);
    expect(cart.totalQuantity).toBe(3);
  });

  it("calls a checkout URL on a host it does not know unknown, and names only that host (#407)", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const odd = structuredClone(rec.cartLinesAdd);
      odd.data.cartLinesAdd.cart.checkoutUrl = "https://evil.example/cart/c/SECRETKEY";
      const { shop } = adapter(odd);
      const cart = await shop.addLines(rec.CART_ID, [
        { variantId: rec.VARIANT_POSTER, quantity: 1 },
      ]);
      expect(cart.checkoutUrl).toBeNull();
      expect(err).toHaveBeenCalledTimes(1);
      const logged = err.mock.calls[0].join(" ");
      expect(logged).toContain("evil.example");
      expect(logged).not.toContain("SECRETKEY");
    } finally {
      err.mockRestore();
    }
  });

  it("keeps a checkout URL on the configured checkout host", async () => {
    const onCheckout = structuredClone(rec.cartLinesAdd);
    const url = "https://checkout.reddoor.example/cart/c/abc";
    onCheckout.data.cartLinesAdd.cart.checkoutUrl = url;
    const f = fakeFetch(onCheckout);
    const shop = createShopifyAdapter({
      storeDomain: "reddoor-test.myshopify.com",
      checkoutHost: "checkout.reddoor.example",
      token: "t",
      fetch: f.fetch,
    });
    const cart = await shop.addLines(rec.CART_ID, [{ variantId: rec.VARIANT_POSTER, quantity: 1 }]);
    expect(cart.checkoutUrl).toBe(url);
  });

  it("removes lines by line id", async () => {
    const { shop, calls } = adapter(rec.cartLinesRemove);
    const cart = await shop.removeLines(rec.CART_ID, [rec.LINE_POSTER]);
    expect(calls[0].query).toMatch(/cartLinesRemove/);
    expect(calls[0].variables).toEqual({ cartId: rec.CART_ID, lineIds: [rec.LINE_POSTER] });
    expect(cart.lines.map((l) => l.id)).toEqual([rec.LINE_CARDS]);
  });

  it("refuses a sold-out variant: Shopify's warning becomes a refusal, and its zero-quantity line is not shown", async () => {
    const { shop } = adapter(rec.cartLinesAddSoldOut);
    const attempt = shop.addLines(rec.CART_ID, [{ variantId: rec.VARIANT_SOLD_OUT, quantity: 1 }]);
    await expect(attempt).rejects.toBeInstanceOf(CartError);
    const err = (await attempt.catch((e) => e)) as CartError;
    expect(err.code).toBe("SOLD_OUT");
    // The cart Shopify left behind travels with the refusal, without the dead line.
    expect(err.cart?.lines.map((l) => l.id)).toEqual([rec.LINE_CARDS]);
    expect(err.cart?.totalQuantity).toBe(1);
  });

  // Round 6: Shopify re-checks stock on every line, so a warning can name a
  // line the change never touched. Only a warning on a changed line refuses.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const warnedAbout = (recorded: any, name: string, target: string) => {
    const copy = structuredClone(recorded);
    copy.data[name].warnings = [
      { code: "MERCHANDISE_OUT_OF_STOCK", target, message: "The product is already sold out." },
    ];
    return copy;
  };

  it("adds a product even when Shopify warns about another line in the cart", async () => {
    const { shop } = adapter(warnedAbout(rec.cartLinesAdd, "cartLinesAdd", rec.LINE_SOLD_OUT));
    const cart = await shop.addLines(rec.CART_ID, [{ variantId: rec.VARIANT_POSTER, quantity: 2 }]);
    expect(cart.lines.map((l) => l.variantId)).toContain(rec.VARIANT_POSTER);
  });

  it("changes a line even when Shopify warns about another line", async () => {
    const { shop } = adapter(
      warnedAbout(rec.cartLinesUpdate, "cartLinesUpdate", rec.LINE_SOLD_OUT),
    );
    const cart = await shop.updateLines(rec.CART_ID, [{ lineId: rec.LINE_CARDS, quantity: 3 }]);
    expect(cart.lines[0].quantity).toBe(3);
  });

  it("refuses a change when Shopify warns about the line being changed", async () => {
    const { shop } = adapter(warnedAbout(rec.cartLinesUpdate, "cartLinesUpdate", rec.LINE_CARDS));
    await expect(
      shop.updateLines(rec.CART_ID, [{ lineId: rec.LINE_CARDS, quantity: 3 }]),
    ).rejects.toMatchObject({ code: "SOLD_OUT" });
  });

  it("removes a line and saves a note even when Shopify warns about another line", async () => {
    const removed = adapter(warnedAbout(rec.cartLinesRemove, "cartLinesRemove", rec.LINE_SOLD_OUT));
    const cart = await removed.shop.removeLines(rec.CART_ID, [rec.LINE_POSTER]);
    expect(cart.lines.map((l) => l.id)).toEqual([rec.LINE_CARDS]);
    const noted = adapter(warnedAbout(rec.cartNoteUpdate, "cartNoteUpdate", rec.LINE_SOLD_OUT));
    await expect(noted.shop.updateNote(rec.CART_ID, "Gift wrap")).resolves.toBeTruthy();
  });

  it("says so when a line the change did not touch sold out and Shopify took it out (review round 7)", async () => {
    // The sold-out line was already in the cart; the visitor changed the cards.
    const { shop } = adapter(rec.cartLinesAddSoldOut);
    const cart = await shop.addLines(rec.CART_ID, [{ variantId: rec.VARIANT_CARDS, quantity: 1 }]);
    expect(cart.lines.map((l) => l.id)).toEqual([rec.LINE_CARDS]);
    expect(cart.notice).toMatch(/The Red Door/);
    expect(cart.notice).toMatch(/sold out/i);
  });

  it("takes the zero-quantity line out of the cart Shopify holds, and keeps the notice (#410)", async () => {
    const { shop, calls } = adapter(rec.cartLinesAddSoldOut, rec.cartLinesRemove);
    const cart = await shop.addLines(rec.CART_ID, [{ variantId: rec.VARIANT_CARDS, quantity: 1 }]);
    expect(calls).toHaveLength(2);
    expect(calls[1].query).toMatch(/cartLinesRemove/);
    expect(calls[1].variables).toEqual({ cartId: rec.CART_ID, lineIds: [rec.LINE_SOLD_OUT] });
    expect(cart.lines.map((l) => l.id)).toEqual([rec.LINE_CARDS]);
    expect(cart.notice).toMatch(/sold out/i);
  });

  it("takes a refused add's zero-quantity line out too, so no later change reports it (#410)", async () => {
    const { shop, calls } = adapter(rec.cartLinesAddSoldOut, rec.cartLinesRemove);
    await expect(
      shop.addLines(rec.CART_ID, [{ variantId: rec.VARIANT_SOLD_OUT, quantity: 1 }]),
    ).rejects.toMatchObject({ code: "SOLD_OUT" });
    expect(calls).toHaveLength(2);
    expect(calls[1].variables).toEqual({ cartId: rec.CART_ID, lineIds: [rec.LINE_SOLD_OUT] });
  });

  it("keeps the change when the clean-up call fails (#410)", async () => {
    const { shop } = adapter(rec.cartLinesAddSoldOut, new Response("unavailable", { status: 502 }));
    const cart = await shop.addLines(rec.CART_ID, [{ variantId: rec.VARIANT_CARDS, quantity: 1 }]);
    expect(cart.lines.map((l) => l.id)).toEqual([rec.LINE_CARDS]);
    expect(cart.notice).toMatch(/sold out/i);
  });

  it("carries no notice when Shopify warns about nothing", async () => {
    const { shop } = adapter(rec.cartLinesAdd);
    const cart = await shop.addLines(rec.CART_ID, [{ variantId: rec.VARIANT_POSTER, quantity: 2 }]);
    expect(cart.notice).toBeUndefined();
  });

  it("turns a userError into a refusal carrying Shopify's code", async () => {
    const { shop } = adapter(rec.cartLinesUpdateUserError);
    await expect(
      shop.updateLines(rec.CART_ID, [{ lineId: "gid://shopify/CartLine/x", quantity: 2 }]),
    ).rejects.toMatchObject({ code: "INVALID_MERCHANDISE_LINE" });
  });

  it("reads a cart back, and calls an unknown one null", async () => {
    const first = adapter(rec.cartQuery);
    expect((await first.shop.getCart(rec.CART_ID))?.totalQuantity).toBe(1);
    expect(first.calls[0].variables).toEqual({ id: rec.CART_ID });
    const missing = adapter(rec.cartQueryMissing);
    expect(await missing.shop.getCart(rec.CART_ID)).toBeNull();
  });

  it("does not send a fixture cart's id to Shopify", async () => {
    const { shop, calls } = adapter();
    expect(await shop.getCart("fixture:eyJsaW5lcyI6W119")).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("updates the order note", async () => {
    const { shop, calls } = adapter(rec.cartNoteUpdate);
    const cart = await shop.updateNote(rec.CART_ID, "Gift wrap, please");
    expect(calls[0].variables).toEqual({ cartId: rec.CART_ID, note: "Gift wrap, please" });
    expect(cart.note).toBe("Gift wrap, please");
  });

  it("throws (not a refusal) on a GraphQL error or a failed request, without leaking the token", async () => {
    let { shop } = adapter(rec.graphqlError);
    const err = await shop.listProducts().catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(CartError);
    expect(String(err.message)).not.toContain("shpat_test");
    ({ shop } = adapter(new Response("Unauthorized", { status: 401 })));
    await expect(shop.listProducts()).rejects.toThrow(/401/);
  });
});
