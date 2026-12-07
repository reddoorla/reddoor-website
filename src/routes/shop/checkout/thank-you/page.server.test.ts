import { afterEach, describe, expect, it, vi } from "vitest";
import { SESSION_COMPLETE, SESSION_ID } from "$lib/shop/stripe-recorded";

const keys = vi.hoisted(() => ({ on: false }));
vi.mock("$app/env/private", () => ({
  get STRIPE_SECRET_KEY() {
    return keys.on ? "sk_test_x" : undefined;
  },
  get STRIPE_PUBLISHABLE_KEY() {
    return keys.on ? "pk_test_x" : undefined;
  },
  get STRIPE_SHIPPING_RATE() {
    return keys.on ? "shr_x" : undefined;
  },
  STRIPE_AUTOMATIC_TAX: undefined,
}));

const { load } = await import("./+page.server");

describe("the thank-you page's load", () => {
  it("tells no page it leads to its address, which can carry the session id", async () => {
    const setHeaders = vi.fn();
    const fetch = vi.fn();
    const data = await load({
      url: new URL("https://reddoorla.com/shop/checkout/thank-you?session_id=cs_live_abcdefghijkl"),
      fetch,
      setHeaders,
    } as unknown as Parameters<typeof load>[0]);
    const headers = Object.assign({}, ...setHeaders.mock.calls.map((c) => c[0]));
    expect(headers["referrer-policy"]).toBe("no-referrer");
    // With no Stripe keys there is no order to read, and nobody is asked.
    expect(fetch).not.toHaveBeenCalled();
    expect(data).toMatchObject({ order: null, lookedUp: false });
  });

  afterEach(() => {
    keys.on = false;
  });

  it("shows no order, never the sample thank-you, for a session that isn't finished", async () => {
    keys.on = true;
    // A redirect payment cancelled on the provider's page comes back "open".
    const fetch = vi.fn(async () =>
      Response.json({ ...SESSION_COMPLETE, line_items: undefined, status: "open" }),
    );
    const data = await load({
      url: new URL(`https://reddoorla.com/shop/checkout/thank-you?session_id=${SESSION_ID}`),
      fetch,
      setHeaders: vi.fn(),
    } as unknown as Parameters<typeof load>[0]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(data).toMatchObject({
      order: null,
      lookedUp: true,
      title: "Order Not Placed | Reddoor Shop",
    });
  });
});
