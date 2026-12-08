import { afterEach, describe, expect, it, vi } from "vitest";
import { createStripeAdapter } from "$lib/shop/stripe";
import { PRICE_CARDS, PRICE_DOOR, PRODUCTS_PAGE, SESSION_CREATED } from "$lib/shop/stripe-recorded";

const envMock = vi.hoisted(() => ({
  STRIPE_SECRET_KEY: undefined as string | undefined,
  STRIPE_PUBLISHABLE_KEY: undefined as string | undefined,
  STRIPE_SHIPPING_RATE: undefined as string | undefined,
  STRIPE_WEBHOOK_SECRET: undefined as string | undefined,
  STRIPE_AUTOMATIC_TAX: undefined as string | undefined,
}));
vi.mock("$app/env/private", () => envMock);

const { POST } = await import("./+server");

function fakeStripe() {
  const posted: URLSearchParams[] = [];
  const fetch = (async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    if (url.pathname === "/v1/products") return Response.json(PRODUCTS_PAGE);
    if (url.pathname === "/v1/checkout/sessions" && init.method === "POST") {
      posted.push(new URLSearchParams(String(init.body)));
      return Response.json(SESSION_CREATED);
    }
    return Response.json({ error: { message: "no" } }, { status: 404 });
  }) as typeof globalThis.fetch;
  return { fetch, posted };
}

function call(body: unknown, fetch: typeof globalThis.fetch) {
  const request = new Request("https://reddoorla.com/api/shop/checkout", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return POST({ request, fetch, url: new URL(request.url) } as unknown as Parameters<
    typeof POST
  >[0]);
}

function open() {
  envMock.STRIPE_SECRET_KEY = "sk_test_x";
  envMock.STRIPE_PUBLISHABLE_KEY = "pk_test_x";
  envMock.STRIPE_SHIPPING_RATE = "shr_flat";
}

afterEach(() => {
  for (const k of Object.keys(envMock) as (keyof typeof envMock)[]) envMock[k] = undefined;
});

describe("POST /api/shop/checkout", () => {
  it("with no Stripe keys, starts nothing and calls nobody", async () => {
    const { fetch, posted } = fakeStripe();
    const spy = vi.fn(fetch);
    const res = await call({ cartId: "stripe:e30" }, spy);
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("CLOSED");
    expect(spy).not.toHaveBeenCalled();
    expect(posted).toHaveLength(0);
  });

  it("prices the session from Stripe, ignoring any price the browser sends", async () => {
    open();
    const { fetch, posted } = fakeStripe();
    const cart = await createStripeAdapter({ secretKey: "sk", fetch }).createCart([
      { variantId: PRICE_CARDS, quantity: 3 },
    ]);
    const res = await call(
      { cartId: cart.id, subtotal: "0.01", lines: [{ variantId: PRICE_CARDS, price: "0.01" }] },
      fetch,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      clientSecret: SESSION_CREATED.client_secret,
      publishableKey: "pk_test_x",
    });
    expect(posted).toHaveLength(1);
    const sent = posted[0];
    expect(sent.get("line_items[0][price]")).toBe(PRICE_CARDS);
    expect(sent.get("line_items[0][quantity]")).toBe("3");
    expect([...sent.keys()].some((k) => /price_data|amount/.test(k))).toBe(false);
    expect(sent.get("shipping_options[0][shipping_rate]")).toBe("shr_flat");
    expect(sent.get("automatic_tax[enabled]")).toBe("false");
    expect(sent.get("return_url")).toBe(
      "https://reddoorla.com/shop/checkout/thank-you?session_id={CHECKOUT_SESSION_ID}",
    );
  });

  it("refuses an empty or unknown cart, and one holding a sold-out line", async () => {
    open();
    const { fetch, posted } = fakeStripe();
    expect((await call({ cartId: "stripe:nonsense" }, fetch)).status).toBe(409);
    expect((await call({}, fetch)).status).toBe(400);
    const soldOut =
      "stripe:" +
      Buffer.from(JSON.stringify({ lines: [[PRICE_DOOR, 1]], note: "" })).toString("base64url");
    const res = await call({ cartId: soldOut }, fetch);
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("SOLD_OUT");
    expect(posted).toHaveLength(0);
  });
});
