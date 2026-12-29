import { describe, expect, it, vi } from "vitest";

vi.mock("$app/env/private", () => ({
  STRIPE_SECRET_KEY: undefined,
  STRIPE_PUBLISHABLE_KEY: undefined,
  STRIPE_SHIPPING_RATE: undefined,
  STRIPE_AUTOMATIC_TAX: undefined,
}));

const { load } = await import("./+page.server");

const event = (handle: string) =>
  ({
    params: { handle },
    fetch: vi.fn(),
    parent: async () => ({ products: [] }),
    locals: {},
  }) as unknown as Parameters<typeof load>[0];

describe("a product page's load and the CDN (#405)", () => {
  it("keeps a product that isn't there out of it", async () => {
    const e = event("not-published-yet");
    await expect(load(e)).rejects.toMatchObject({ status: 404 });
    expect(e.locals.uncached).toBe(true);
  });

  it("leaves a product's page to it", async () => {
    const e = event("reddoor-playing-cards");
    await load(e);
    expect(e.locals.uncached).toBeUndefined();
  });
});
