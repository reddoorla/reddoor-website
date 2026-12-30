import { describe, expect, it, vi } from "vitest";
import { resetLeadLimit } from "$lib/server/leadLimit";

vi.mock("$app/env/private", () => ({
  STRIPE_SECRET_KEY: undefined,
  STRIPE_PUBLISHABLE_KEY: undefined,
  STRIPE_SHIPPING_RATE: undefined,
  STRIPE_WEBHOOK_SECRET: undefined,
  STRIPE_AUTOMATIC_TAX: undefined,
}));

const { POST } = await import("./+server");

type Body = Record<string, unknown>;

async function call(body: Body | string) {
  const request = new Request("http://localhost/api/shop/cart", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a minimal RequestEvent
  const res = await POST({ request, getClientAddress: () => "203.0.113.7" } as any);
  return { status: res.status, body: await res.json() };
}

const CARDS = "fixture-variant:reddoor-playing-cards";
const SOLD_OUT = "fixture-variant:the-red-door";

describe("POST /api/shop/cart, with no store connected", () => {
  it("adds to a new cart and says checkout is not open", async () => {
    const { status, body } = await call({ action: "add", variantId: CARDS, quantity: 2 });
    expect(status).toBe(200);
    expect(body.checkoutOpen).toBe(false);
    expect(body.cart.totalQuantity).toBe(2);
    expect(body.cart.checkoutUrl).toBeNull();
  });

  it("updates, removes and reads back through the same cart", async () => {
    let { body } = await call({ action: "add", variantId: CARDS, quantity: 1 });
    const lineId = body.cart.lines[0].id;
    ({ body } = await call({ action: "update", cartId: body.cart.id, lineId, quantity: 5 }));
    expect(body.cart.lines).toHaveLength(1);
    expect(body.cart.totalQuantity).toBe(5);
    ({ body } = await call({ action: "get", cartId: body.cart.id }));
    expect(body.cart.totalQuantity).toBe(5);
    ({ body } = await call({ action: "remove", cartId: body.cart.id, lineId }));
    expect(body.cart.totalQuantity).toBe(0);
  });

  it("refuses a sold-out variant with a message a visitor can read", async () => {
    const { status, body } = await call({ action: "add", variantId: SOLD_OUT, quantity: 1 });
    expect(status).toBe(409);
    expect(body.error.code).toBe("SOLD_OUT");
    expect(body.error.message).toMatch(/sold out/i);
  });

  it("says when an add started a new cart because the saved one is gone (review round 8)", async () => {
    let { body } = await call({ action: "add", variantId: CARDS, quantity: 1 });
    expect(body.replaced).toBeUndefined();
    ({ body } = await call({ action: "add", cartId: body.cart.id, variantId: CARDS, quantity: 1 }));
    expect(body.replaced).toBeUndefined();
    ({ body } = await call({
      action: "add",
      cartId: "fixture:garbage",
      variantId: CARDS,
      quantity: 1,
    }));
    expect(body.cart.totalQuantity).toBe(1);
    expect(body.replaced).toBe(true);
  });

  it("refuses a 100th of one item with a message, and answers with the cart as it was (#407)", async () => {
    const { body } = await call({ action: "add", variantId: CARDS, quantity: 97 });
    const before = body.cart;
    const res = await call({ action: "add", cartId: before.id, variantId: CARDS, quantity: 5 });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("MAX_QUANTITY");
    expect(res.body.error.message).toBe("You can have up to 99 of one item in your cart.");
    expect(res.body.cart.id).toBe(before.id);
    expect(res.body.cart.totalQuantity).toBe(97);
  });

  it("asks a client making too many changes to wait, and keeps the cart (#406)", async () => {
    resetLeadLimit();
    try {
      const { body } = await call({ action: "add", variantId: CARDS, quantity: 1 });
      for (let i = 1; i < 300; i++) await call({ action: "get", cartId: body.cart.id });
      const request = new Request("http://localhost/api/shop/cart", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "get", cartId: body.cart.id }),
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a minimal RequestEvent
      const res = await POST({ request, getClientAddress: () => "203.0.113.7" } as any);
      expect(res.status).toBe(429);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(await res.json()).toEqual({
        error: {
          code: "RATE_LIMITED",
          message: "That's a lot of changes at once. Please wait a few minutes and try again.",
        },
      });
      // A request with no client address is not counted at all.
      const noAddress = () => {
        throw new Error("no address");
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a minimal RequestEvent
      const anonymous = await POST({ request, getClientAddress: noAddress } as any);
      expect(anonymous.status).toBe(200);
    } finally {
      resetLeadLimit();
    }
  });

  it("answers an unknown cart with an empty cart, not an error", async () => {
    const { status, body } = await call({ action: "get", cartId: "fixture:garbage" });
    expect(status).toBe(200);
    expect(body.cart).toBeNull();
  });

  it("round-trips the largest cart a visitor can build: every product and a full note", async () => {
    let { body } = await call({ action: "add", variantId: CARDS, quantity: 99 });
    for (const handle of ["door-poster-print", "signature-shirt", "yeti-mug", "reddoor-hat"]) {
      ({ body } = await call({
        action: "add",
        cartId: body.cart.id,
        variantId: `fixture-variant:${handle}`,
        quantity: 99,
      }));
    }
    ({ body } = await call({ action: "note", cartId: body.cart.id, note: "n".repeat(1000) }));
    const res = await call({ action: "get", cartId: body.cart.id });
    expect(res.status).toBe(200);
    expect(res.body.cart.lines).toHaveLength(5);
    expect(res.body.cart.note).toHaveLength(1000);
  });

  it("refuses a note that would make the cart too large to carry, and keeps the cart", async () => {
    let { body } = await call({ action: "add", variantId: CARDS, quantity: 1 });
    for (const handle of ["door-poster-print", "signature-shirt", "yeti-mug", "reddoor-hat"]) {
      ({ body } = await call({
        action: "add",
        cartId: body.cart.id,
        variantId: `fixture-variant:${handle}`,
        quantity: 1,
      }));
    }
    // 1000 characters, three bytes each: the id would pass the limit.
    const res = await call({ action: "note", cartId: body.cart.id, note: "店".repeat(1000) });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("CART_TOO_LARGE");
    expect(res.body.cart.totalQuantity).toBe(5);
    // A long note in Latin script still fits.
    const ok = await call({ action: "note", cartId: body.cart.id, note: "é".repeat(1000) });
    expect(ok.status).toBe(200);
    expect((await call({ action: "get", cartId: ok.body.cart.id })).body.cart.note).toHaveLength(
      1000,
    );
  });

  it("answers a change to a cart that no longer exists as CART_NOT_FOUND, with no cart", async () => {
    for (const body of [
      { action: "update", cartId: "fixture:garbage", lineId: "x", quantity: 2 },
      { action: "remove", cartId: "fixture:garbage", lineId: "x" },
      { action: "note", cartId: "fixture:garbage", note: "hi" },
    ]) {
      const res = await call(body);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe("CART_NOT_FOUND");
      expect(res.body.cart).toBeNull();
    }
  });

  it("names a refused cart id apart from other bad requests", async () => {
    let res = await call({ action: "get", cartId: "x".repeat(4097) });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("BAD_CART_ID");
    res = await call({ action: "get", cartId: "gid://shopify/Cart/" + "x".repeat(400) });
    expect(res.body.error.code).toBe("BAD_CART_ID");
    res = await call({ action: "note", cartId: "fixture:abc", note: "n".repeat(1001) });
    expect(res.body.error.code).toBe("BAD_REQUEST");
  });

  it("rejects a malformed request", async () => {
    expect((await call("not json")).status).toBe(400);
    expect((await call({ action: "explode" })).status).toBe(400);
    expect((await call({ action: "add", variantId: CARDS, quantity: "2" })).status).toBe(400);
    expect((await call({ action: "add", variantId: 7, quantity: 1 })).status).toBe(400);
    expect((await call({ action: "update", cartId: "x", lineId: "y" })).status).toBe(400);
    expect((await call({ action: "note", cartId: "x", note: "n".repeat(1001) })).status).toBe(400);
  });
});
