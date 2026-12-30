import { describe, expect, it } from "vitest";
import { STRIPE_API_VERSION } from "./stripe-js";
import {
  checkoutSessionParams,
  createCheckoutSession,
  createStripeAdapter,
  createStripeClient,
  getPaidOrder,
  loadStripeProducts,
  mapPaidOrder,
  mapStripeProduct,
} from "./stripe";
import {
  INACTIVE_PRODUCT,
  PRICE_CARDS,
  PRICE_DOOR,
  PRICE_POSTER,
  PRICE_INVOICE,
  PRICE_RETIRED,
  PRODUCTS_PAGE,
  SESSION_COMPLETE,
  SESSION_CREATED,
  SESSION_ID,
  SESSION_TAXED,
} from "./stripe-recorded";
import { CartError } from "./types";

interface Call {
  method: string;
  url: URL;
  headers: Record<string, string>;
  body: URLSearchParams;
}

/** A fetch that answers like Stripe from the recorded responses, and logs each call. */
function fakeStripe(products: object = PRODUCTS_PAGE) {
  const calls: Call[] = [];
  const fetch = (async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    calls.push({
      method: init.method ?? "GET",
      url,
      headers: init.headers as Record<string, string>,
      body: new URLSearchParams(String(init.body ?? "")),
    });
    const ok = (body: object) => new Response(JSON.stringify(body), { status: 200 });
    if (url.pathname === "/v1/products") return ok(products);
    if (url.pathname === "/v1/checkout/sessions") return ok(SESSION_CREATED);
    if (url.pathname === `/v1/checkout/sessions/${SESSION_ID}`)
      return ok({ ...SESSION_COMPLETE, line_items: undefined });
    if (url.pathname === `/v1/checkout/sessions/${SESSION_ID}/line_items`) {
      // Stripe pages line items; the second page proves they are all read.
      const all = SESSION_COMPLETE.line_items.data;
      const after = url.searchParams.get("starting_after");
      const data = after ? all.slice(1) : all.slice(0, 1);
      return ok({ object: "list", has_more: !after, data });
    }
    return new Response(
      JSON.stringify({ error: { message: "No such thing", code: "resource_missing" } }),
      {
        status: 404,
      },
    );
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

const KEY = "sk_test_recorded";

/** A hand-made or saved Stripe cart id holding these [key, quantity] lines. */
function cartIdWith(lines: [string, number][]) {
  return "stripe:" + Buffer.from(JSON.stringify({ lines, note: "" })).toString("base64url");
}

/** The keys a Stripe cart id stores, in order. */
function keysIn(cartId: string): string[] {
  const raw = JSON.parse(Buffer.from(cartId.slice("stripe:".length), "base64url").toString("utf8"));
  return raw.lines.map(([key]: [string, number]) => key);
}

describe("the Stripe catalogue", () => {
  it("lists active products tagged for the shop with a usable default price, oldest first, under their handles", async () => {
    const { fetch, calls } = fakeStripe();
    const products = await loadStripeProducts(createStripeClient({ secretKey: KEY, fetch }));
    expect(products.map((p) => p.handle)).toEqual([
      "reddoor-playing-cards",
      "door-poster-print",
      "the-red-door",
    ]);
    const cards = products[0];
    expect(cards.price).toEqual({ amount: "20.00", currencyCode: "USD" });
    expect(cards.variants).toEqual([
      {
        id: PRICE_CARDS,
        key: "prod_PlayingCards",
        title: "Default Title",
        availableForSale: true,
        price: cards.price,
      },
    ]);
    expect(cards.images[0].url).toBe("https://files.stripe.com/links/MDB8YWNjdF8xcards");
    // The archived price's product is never listed.
    expect(products.some((p) => p.variants[0].id === PRICE_RETIRED)).toBe(false);
    // Nor is the account's untagged product, though it is active and priced.
    expect(products.some((p) => p.variants[0].id === PRICE_INVOICE)).toBe(false);
    // One call, asking for active products with their prices expanded.
    expect(calls).toHaveLength(1);
    expect(calls[0].url.searchParams.get("active")).toBe("true");
    expect(calls[0].url.searchParams.getAll("expand[]")).toEqual(["data.default_price"]);
    expect(calls[0].headers.authorization).toBe(`Bearer ${KEY}`);
    expect(calls[0].headers["stripe-version"]).toBe(STRIPE_API_VERSION);
  });

  it("fails a call whose answer can't be read, never treating it as empty", async () => {
    const request = createStripeClient({
      secretKey: KEY,
      fetch: async () => new Response('{"object": "li', { status: 200 }),
    });
    await expect(request("GET", "/v1/products")).rejects.toThrow();
  });

  it("lists a product marked sold out, but not as buyable", async () => {
    const { fetch } = fakeStripe();
    const door = (await loadStripeProducts(createStripeClient({ secretKey: KEY, fetch }))).find(
      (p) => p.variants[0].id === PRICE_DOOR,
    )!;
    expect(door.availableForSale).toBe(false);
    expect(door.variants[0].availableForSale).toBe(false);
  });

  it("never maps an inactive product, or one priced in another currency or by tiers", () => {
    expect(mapStripeProduct(INACTIVE_PRODUCT)).toBeNull();
    const cards = PRODUCTS_PAGE.data[3];
    expect(mapStripeProduct(cards)).not.toBeNull();
    expect(
      mapStripeProduct({ ...cards, default_price: { ...cards.default_price!, currency: "eur" } }),
    ).toBeNull();
    expect(
      mapStripeProduct({ ...cards, default_price: { ...cards.default_price!, unit_amount: null } }),
    ).toBeNull();
    expect(mapStripeProduct({ ...cards, default_price: PRICE_CARDS })).toBeNull();
  });
});

describe("a product the account sells elsewhere", () => {
  // The Stripe account also takes Reddoor's invoices. Only a Product tagged
  // `metadata.shop = "true"` is the shop's (the operator, 12-14).
  const invoicing = PRODUCTS_PAGE.data.find((p) => p.id === "prod_DesignServices")!;

  it("is never mapped unless it is tagged for the shop", () => {
    expect(mapStripeProduct(invoicing)).toBeNull();
    for (const shop of ["false", "TRUE", "yes", "1", ""]) {
      expect(mapStripeProduct({ ...invoicing, metadata: { shop } })).toBeNull();
    }
    expect(mapStripeProduct({ ...invoicing, metadata: { shop: "true" } })).not.toBeNull();
    // A pasted space around the value still counts.
    expect(mapStripeProduct({ ...invoicing, metadata: { shop: " true " } })).not.toBeNull();
  });

  it("has no page, and can't be put in a cart by its price or its product id", async () => {
    const { fetch } = fakeStripe();
    const shop = createStripeAdapter({ secretKey: KEY, fetch });
    expect(await shop.getProduct("prod_DesignServices")).toBeNull();
    for (const variantId of [PRICE_INVOICE, "prod_DesignServices"]) {
      const err = await shop.createCart([{ variantId, quantity: 1 }]).catch((e) => e);
      expect(err).toBeInstanceOf(CartError);
      expect(err.code).toBe("NOT_FOUND");
    }
  });

  it("drops out of a cart that already held it, so it is never charged", async () => {
    const { fetch } = fakeStripe();
    const shop = createStripeAdapter({ secretKey: KEY, fetch });
    // A cart id from before the tag, or made by hand, naming the product.
    const held = (lines: [string, number][]) =>
      "stripe:" + Buffer.from(JSON.stringify({ lines, note: "" })).toString("base64url");
    const only = await shop.getCart(held([["prod_DesignServices", 1]]));
    expect(only?.lines ?? []).toEqual([]);
    const mixed = await shop.getCart(
      held([
        ["prod_DesignServices", 1],
        ["prod_DoorPoster", 1],
      ]),
    );
    expect(mixed?.lines.map((l) => l.variantId)).toEqual([PRICE_POSTER]);
    expect(mixed?.subtotal).toEqual({ amount: "25.00", currencyCode: "USD" });
  });
});

describe("the Stripe shop's cart", () => {
  it("is open for checkout, and Checkout leads to our own checkout pages", async () => {
    const { fetch } = fakeStripe();
    const shop = createStripeAdapter({ secretKey: KEY, fetch });
    expect(shop.kind).toBe("stripe");
    expect(shop.checkoutOpen).toBe(true);
    const cart = await shop.createCart([{ variantId: PRICE_CARDS, quantity: 2 }]);
    expect(cart.id.startsWith("stripe:")).toBe(true);
    expect(cart.checkoutUrl).toBe("/shop/checkout");
    expect(cart.subtotal).toEqual({ amount: "40.00", currencyCode: "USD" });
  });

  it("prices every line from Stripe, whatever the cart id says", async () => {
    const { fetch } = fakeStripe();
    const shop = createStripeAdapter({ secretKey: KEY, fetch });
    // A cart id made by hand with a price in it: the id carries none the shop reads.
    const forged =
      "stripe:" +
      Buffer.from(
        JSON.stringify({ lines: [[PRICE_POSTER, 1]], note: "", price: "0.01", amount: 1 }),
      ).toString("base64url");
    const cart = await shop.getCart(forged);
    expect(cart?.lines[0].price).toEqual({ amount: "25.00", currencyCode: "USD" });
    expect(cart?.subtotal).toEqual({ amount: "25.00", currencyCode: "USD" });
  });

  it("refuses a sold-out product, and an inactive one can't be added at all", async () => {
    const { fetch } = fakeStripe({
      ...PRODUCTS_PAGE,
      data: [...PRODUCTS_PAGE.data, INACTIVE_PRODUCT],
    });
    const shop = createStripeAdapter({ secretKey: KEY, fetch });
    await expect(shop.createCart([{ variantId: PRICE_DOOR, quantity: 1 }])).rejects.toMatchObject({
      code: "SOLD_OUT",
    });
    const inactive = "price_1QcMuGg1800aBcDeFgHiJkLm"; // INACTIVE_PRODUCT's price
    const err = await shop.createCart([{ variantId: inactive, quantity: 1 }]).catch((e) => e);
    expect(err).toBeInstanceOf(CartError);
    expect(err.code).toBe("NOT_FOUND");
    expect(await shop.getProduct("mug")).toBeNull();
  });

  it("keeps a line when its product is re-priced, at the new price (reddoorla/reddoor-website#430)", async () => {
    const before = createStripeAdapter({ secretKey: KEY, fetch: fakeStripe().fetch });
    const saved = await before.createCart([{ variantId: PRICE_CARDS, quantity: 2 }]);
    // Stripe Prices can't be edited: re-pricing is a new default Price on the
    // same Product, with the old one archived.
    const NEW_PRICE = "price_1QcArDs2200aBcDeFgHiJkLm";
    const repriced = {
      ...PRODUCTS_PAGE,
      data: PRODUCTS_PAGE.data.map((p) =>
        p.id === "prod_PlayingCards"
          ? { ...p, default_price: { ...p.default_price, id: NEW_PRICE, unit_amount: 2200 } }
          : p,
      ),
    };
    const after = createStripeAdapter({ secretKey: KEY, fetch: fakeStripe(repriced).fetch });
    const cart = await after.getCart(saved.id);
    expect(cart?.lines).toHaveLength(1);
    expect(cart?.lines[0].quantity).toBe(2);
    // The line names the new Price, which is what checkout sends to Stripe.
    expect(cart?.lines[0].variantId).toBe(NEW_PRICE);
    expect(cart?.subtotal).toEqual({ amount: "44.00", currencyCode: "USD" });
    // The visitor's changes still find the line.
    const lineId = cart!.lines[0].id;
    const updated = await after.updateLines(cart!.id, [{ lineId, quantity: 3 }]);
    expect(updated.lines[0].quantity).toBe(3);
    const added = await after.addLines(cart!.id, [{ variantId: NEW_PRICE, quantity: 1 }]);
    expect(added.lines).toHaveLength(1);
    expect(added.lines[0].quantity).toBe(3);
    const removed = await after.removeLines(cart!.id, [lineId]);
    expect(removed.lines).toHaveLength(0);
  });

  it("reads a cart saved under a Price id under its Product key, and keeps it through a re-price (#436)", async () => {
    const legacy = cartIdWith([[PRICE_CARDS, 2]]);
    const before = createStripeAdapter({ secretKey: KEY, fetch: fakeStripe().fetch });
    const read = await before.getCart(legacy);
    expect(keysIn(read!.id)).toEqual(["prod_PlayingCards"]);
    const NEW_PRICE = "price_1QcArDs2200aBcDeFgHiJkLm";
    const repriced = {
      ...PRODUCTS_PAGE,
      data: PRODUCTS_PAGE.data.map((p) =>
        p.id === "prod_PlayingCards"
          ? { ...p, default_price: { ...p.default_price, id: NEW_PRICE, unit_amount: 2200 } }
          : p,
      ),
    };
    const after = createStripeAdapter({ secretKey: KEY, fetch: fakeStripe(repriced).fetch });
    const cart = await after.getCart(read!.id);
    expect(cart?.lines).toHaveLength(1);
    expect(cart?.lines[0].quantity).toBe(2);
    expect(cart?.lines[0].variantId).toBe(NEW_PRICE);
  });

  it("merges a cart whose two keys name one variant into one line, capped at 99 (#436)", async () => {
    const shop = createStripeAdapter({ secretKey: KEY, fetch: fakeStripe().fetch });
    const cart = await shop.getCart(
      cartIdWith([
        [PRICE_CARDS, 99],
        ["prod_PlayingCards", 99],
      ]),
    );
    expect(cart?.lines).toHaveLength(1);
    expect(cart?.lines[0].quantity).toBe(99);
    expect(cart?.totalQuantity).toBe(99);
    expect(keysIn(cart!.id)).toEqual(["prod_PlayingCards"]);
  });

  it("adds into a legacy line of the same variant, not beside it (#436)", async () => {
    const shop = createStripeAdapter({ secretKey: KEY, fetch: fakeStripe().fetch });
    const cart = await shop.addLines(cartIdWith([[PRICE_CARDS, 2]]), [
      { variantId: PRICE_CARDS, quantity: 1 },
    ]);
    expect(cart.lines).toHaveLength(1);
    expect(cart.lines[0].quantity).toBe(3);
    expect(keysIn(cart.id)).toEqual(["prod_PlayingCards"]);
  });

  it("changes a line named by its old Price id, from a page open since before (#436)", async () => {
    const shop = createStripeAdapter({ secretKey: KEY, fetch: fakeStripe().fetch });
    const legacy = cartIdWith([[PRICE_CARDS, 2]]);
    const lineId = `stripe-line:${PRICE_CARDS}`;
    const updated = await shop.updateLines(legacy, [{ lineId, quantity: 3 }]);
    expect(updated.lines[0].quantity).toBe(3);
    expect((await shop.removeLines(legacy, [lineId])).lines).toHaveLength(0);
  });

  it("reads the catalogue once per request, however many cart calls it makes", async () => {
    const { fetch, calls } = fakeStripe();
    const shop = createStripeAdapter({ secretKey: KEY, fetch });
    const cart = await shop.createCart([{ variantId: PRICE_CARDS, quantity: 1 }]);
    await shop.getCart(cart.id);
    await shop.addLines(cart.id, [{ variantId: PRICE_POSTER, quantity: 1 }]);
    expect(calls).toHaveLength(1);
  });
});

describe("the Checkout Session", () => {
  const opts = {
    returnUrl: "https://reddoorla.com/shop/checkout/thank-you?session_id={CHECKOUT_SESSION_ID}",
    shippingRate: "shr_1QcFlat",
    automaticTax: false,
  };

  async function cartOf(lines: [string, number][], note = "") {
    const { fetch } = fakeStripe();
    const shop = createStripeAdapter({ secretKey: KEY, fetch });
    let cart = await shop.createCart(
      lines.map(([variantId, quantity]) => ({ variantId, quantity })),
    );
    if (note) cart = await shop.updateNote(cart.id, note);
    return cart;
  }

  it("names Stripe Price ids and quantities, never an amount", async () => {
    const cart = await cartOf([
      [PRICE_CARDS, 2],
      [PRICE_POSTER, 1],
    ]);
    // A browser that rewrote its copy of the cart changes nothing sent.
    cart.lines[0].price = { amount: "0.01", currencyCode: "USD" };
    cart.lines[0].lineTotal = { amount: "0.02", currencyCode: "USD" };
    cart.subtotal = { amount: "0.03", currencyCode: "USD" };
    const params = new URLSearchParams(
      checkoutSessionParams(cart, opts).map(([k, v]) => [k, String(v)]),
    );
    expect(params.get("line_items[0][price]")).toBe(PRICE_CARDS);
    expect(params.get("line_items[0][quantity]")).toBe("2");
    expect(params.get("line_items[1][price]")).toBe(PRICE_POSTER);
    expect([...params.keys()].some((k) => /price_data|unit_amount|amount/.test(k))).toBe(false);
    expect(params.get("mode")).toBe("payment");
    expect(params.get("ui_mode")).toBe("elements");
    expect(params.get("shipping_options[0][shipping_rate]")).toBe("shr_1QcFlat");
    expect(params.get("shipping_address_collection[allowed_countries][0]")).toBe("US");
    expect(params.get("return_url")).toBe(opts.returnUrl);
  });

  it("leaves tax off unless the setting turns it on", async () => {
    const cart = await cartOf([[PRICE_CARDS, 1]]);
    const off = new Map(checkoutSessionParams(cart, opts));
    expect(off.get("automatic_tax[enabled]")).toBe(false);
    const on = new Map(checkoutSessionParams(cart, { ...opts, automaticTax: true }));
    expect(on.get("automatic_tax[enabled]")).toBe(true);
  });

  it("keeps every session in dollars: Stripe's local-currency conversion is off", async () => {
    const cart = await cartOf([[PRICE_CARDS, 1]]);
    expect(new Map(checkoutSessionParams(cart, opts)).get("adaptive_pricing[enabled]")).toBe(false);
  });

  it("carries the order note, and refuses an empty cart", async () => {
    const cart = await cartOf([[PRICE_CARDS, 1]], "Gift wrap, please");
    expect(new Map(checkoutSessionParams(cart, opts)).get("metadata[note]")).toBe(
      "Gift wrap, please",
    );
    expect(() => checkoutSessionParams({ ...cart, lines: [] }, opts)).toThrow();
  });

  it("is created with the secret key and returns its client secret", async () => {
    const { fetch, calls } = fakeStripe();
    const cart = await cartOf([[PRICE_CARDS, 1]]);
    const session = await createCheckoutSession(
      createStripeClient({ secretKey: KEY, fetch }),
      cart,
      opts,
    );
    expect(session).toEqual({ id: SESSION_ID, clientSecret: SESSION_CREATED.client_secret });
    expect(calls[0].method).toBe("POST");
    expect(calls[0].body.get("line_items[0][price]")).toBe(PRICE_CARDS);
  });
});

describe("the paid order", () => {
  it("is read from Stripe by session id, with its lines and shipping address", async () => {
    const { fetch, calls } = fakeStripe();
    const order = await getPaidOrder(createStripeClient({ secretKey: KEY, fetch }), SESSION_ID);
    // The session, then both pages of its line items.
    expect(calls.map((c) => c.url.pathname)).toEqual([
      `/v1/checkout/sessions/${SESSION_ID}`,
      `/v1/checkout/sessions/${SESSION_ID}/line_items`,
      `/v1/checkout/sessions/${SESSION_ID}/line_items`,
    ]);
    expect(order).toMatchObject({
      paid: true,
      email: "buyer@example.com",
      subtotal: "65.00",
      shipping: "5.00",
      tax: "0.00",
      total: "70.00",
      lines: [
        { description: "Reddoor Playing Cards", quantity: 2, total: "40.00" },
        { description: "Door Poster Print", quantity: 1, total: "25.00" },
      ],
      shippingAddress: ["Ada Lovelace", "123 Main St", "Suite 4", "Los Angeles, CA 90012", "US"],
    });
    expect(order?.number).toBe(SESSION_ID.slice(-8).toUpperCase());
  });

  it("is null, with no call made, for anything that isn't a session id", async () => {
    const { fetch, calls } = fakeStripe();
    const request = createStripeClient({ secretKey: KEY, fetch });
    for (const id of ["", "pi_123", "cs_test_../../v1/customers", "cs_live_short"]) {
      expect(await getPaidOrder(request, id)).toBeNull();
    }
    expect(calls).toHaveLength(0);
  });

  it("is no order, never a $0.00 one, when Stripe's session carries no total", () => {
    expect(mapPaidOrder({ ...SESSION_COMPLETE, amount_total: null })).toBeNull();
    expect(mapPaidOrder(SESSION_COMPLETE)?.total).toBe("70.00");
    // Nor is a session settled in another currency shown as dollars (round 8).
    expect(mapPaidOrder({ ...SESSION_COMPLETE, currency: "eur" })).toBeNull();
  });

  it("with tax on, each line is shown before tax, so the lines add up to the subtotal", () => {
    const order = mapPaidOrder(SESSION_TAXED);
    expect(order).toMatchObject({
      subtotal: "65.00",
      shipping: "5.00",
      tax: "5.85",
      total: "75.85",
      lines: [
        { description: "Reddoor Playing Cards", quantity: 2, total: "40.00" },
        { description: "Door Poster Print", quantity: 1, total: "25.00" },
      ],
    });
    const cents = (amount: string) => Math.round(Number(amount) * 100);
    const linesTotal = order!.lines.reduce((sum, l) => sum + cents(l.total), 0);
    expect(linesTotal).toBe(cents(order!.subtotal));
  });

  it("is null for a session Stripe doesn't know", async () => {
    const { fetch } = fakeStripe();
    expect(
      await getPaidOrder(
        createStripeClient({ secretKey: KEY, fetch }),
        "cs_test_unknown0000000000",
      ),
    ).toBeNull();
  });
});
