import { describe, expect, it, vi } from "vitest";

vi.mock("$app/env/private", () => ({
  STRIPE_SECRET_KEY: "sk_test_x",
  STRIPE_PUBLISHABLE_KEY: "pk_test_x",
  STRIPE_SHIPPING_RATE: "shr_x",
  STRIPE_AUTOMATIC_TAX: undefined,
}));

const { load } = await import("./+layout.server");

function event(pathname: string) {
  return {
    // Stripe can't be reached.
    fetch: vi.fn(async () => {
      throw new TypeError("fetch failed");
    }),
    url: new URL(`https://reddoorla.com${pathname}`),
    locals: {},
    // The path must be read tracked: untracked, SvelteKit would keep the
    // thank-you page's empty catalogue for the rest of the shop (round 9).
    untrack: () => {
      throw new Error("the layout must not untrack the path");
    },
  } as unknown as Parameters<typeof load>[0];
}

describe("the shop layout's load, when the catalogue can't be read", () => {
  it("lets a buyer who has just paid reach the thank-you page", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const data = await load(event("/shop/checkout/thank-you"));
    expect(data).toMatchObject({ products: [], shopChrome: true });
    error.mockRestore();
  });

  it("is still a 503 on every page that shows the catalogue", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const path of ["/shop", "/shop/cart", "/shop/checkout", "/shop/checkout/payment"]) {
      const e = event(path);
      await expect(load(e)).rejects.toMatchObject({ status: 503 });
      // And the CDN is told not to keep it (#405).
      expect(e.locals.uncached).toBe(true);
    }
    error.mockRestore();
  });
});
