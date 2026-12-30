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
      lookupFailed: false,
      shopHeaderCart: true,
      title: "Order Not Placed | Reddoor Shop",
    });
  });

  it("never says a paid order failed when Stripe can't be read: no retry is offered", async () => {
    keys.on = true;
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const answers = [
      // Stripe down or rate-limited.
      async () => Response.json({ error: { message: "busy" } }, { status: 500 }),
      // A finished session whose total can't be read.
      async (u: string) =>
        u.includes("/line_items")
          ? Response.json({ object: "list", has_more: false, data: [] })
          : Response.json({ ...SESSION_COMPLETE, line_items: undefined, amount_total: null }),
    ];
    for (const answer of answers) {
      const data = await load({
        url: new URL(`https://reddoorla.com/shop/checkout/thank-you?session_id=${SESSION_ID}`),
        fetch: vi.fn(async (input: RequestInfo | URL) => answer(String(input))),
        setHeaders: vi.fn(),
      } as unknown as Parameters<typeof load>[0]);
      expect(data).toMatchObject({
        order: null,
        lookedUp: true,
        lookupFailed: true,
        shopHeaderCart: false,
      });
    }
    // The log names the kind of failure only, never the session.
    expect(error.mock.calls.flat().join(" ")).not.toContain("cs_test_");
    error.mockRestore();
  });

  it("reads the order inside one deadline, and a session in another currency is never shown as dollars", async () => {
    keys.on = true;
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const signals: (AbortSignal | null | undefined)[] = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      signals.push(init?.signal);
      return String(input).includes("/line_items")
        ? Response.json({ object: "list", has_more: false, data: [] })
        : Response.json({ ...SESSION_COMPLETE, line_items: undefined, currency: "eur" });
    });
    const data = await load({
      url: new URL(`https://reddoorla.com/shop/checkout/thank-you?session_id=${SESSION_ID}`),
      fetch,
      setHeaders: vi.fn(),
    } as unknown as Parameters<typeof load>[0]);
    // The session and its line items, both under the one budget.
    expect(signals).toHaveLength(2);
    expect(signals[0]).toBeInstanceOf(AbortSignal);
    expect(signals[1]).toBe(signals[0]);
    expect(data).toMatchObject({
      order: null,
      lookedUp: true,
      lookupFailed: true,
      shopHeaderCart: false,
    });
    error.mockRestore();
  });
});
