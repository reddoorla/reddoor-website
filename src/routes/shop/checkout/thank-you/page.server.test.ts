import { describe, expect, it, vi } from "vitest";

vi.mock("$app/env/private", () => ({
  STRIPE_SECRET_KEY: undefined,
  STRIPE_PUBLISHABLE_KEY: undefined,
  STRIPE_SHIPPING_RATE: undefined,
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
});
