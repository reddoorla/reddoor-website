import { afterEach, describe, expect, it, vi } from "vitest";
import { ssrModule } from "$lib/report/ssr-test-harness";
import type * as Checkout from "./stripe-checkout.svelte";

/* eslint-disable @typescript-eslint/no-explicit-any -- Stripe.js has no types in this repo */
type Any = any;

// The browser's side of paying with Stripe, against a stand-in for Stripe.js.
// Found in the test-mode pass (reddoorla/reddoor-website#432, 12-08): Stripe
// refused every Place Order, because the page passes the buyer's name, email
// and billing address to confirm() while the Payment Element was still set to
// collect them too.

const {
  startStripeCheckout,
  placeStripeOrder,
  sendStripeDetails,
  stopStripeCheckout,
  stripeCheckout,
} = await ssrModule<typeof Checkout>("src/lib/shop/stripe-checkout.svelte.ts");

// Stripe's own text for a key that can't do what the call asked; the buyer must never see it.
const KEY_DETAIL =
  "Permission denied. The provided key 'rk_live_x' does not have the required permissions.";
const FAILED = "Payment couldn't be started. Please try again.";
const NOT_COMPLETED = "Your payment couldn't be completed. Please try again.";

function fakeStripeJs(
  opts: {
    loaded?: unknown;
    confirm?: () => Promise<unknown>;
    updateEmail?: () => Promise<unknown>;
  } = {},
) {
  const createPaymentElement = vi.fn(() => ({ mount: vi.fn() }));
  const expressOn = vi.fn();
  const confirm = vi.fn(
    opts.confirm ?? (async () => ({ type: "error", error: { message: "declined" } })),
  );
  const loaded = opts.loaded ?? {
    type: "success",
    actions: {
      getSession: () => ({ total: { total: { amount: "$28.00" } }, canConfirm: true }),
      confirm,
      updateEmail: opts.updateEmail ?? (async () => ({ type: "success" })),
      updateShippingAddress: async () => ({ type: "success" }),
      updateBillingAddress: async () => ({ type: "success" }),
    },
  };
  const instance = {
    loadActions: async () => loaded,
    on: vi.fn(),
    destroy: vi.fn(),
    createPaymentElement,
    createExpressCheckoutElement: () => ({ on: expressOn, mount: vi.fn() }),
  };
  const Stripe = vi.fn(() => ({ initCheckoutElementsSdk: () => instance }));
  return { Stripe, createPaymentElement, confirm, expressOn };
}

const ADDRESS = {
  firstName: "Test",
  lastName: "Buyer",
  address1: "123 Main St",
  address2: "",
  city: "Los Angeles",
  province: "CA",
  zip: "90012",
  country: "United States",
  phone: "3105550100",
};

async function started(
  opts: {
    loaded?: unknown;
    confirm?: () => Promise<unknown>;
    updateEmail?: () => Promise<unknown>;
    fetch?: Response;
  } = {},
) {
  const fake = fakeStripeJs(opts);
  vi.stubGlobal("window", { Stripe: fake.Stripe });
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        opts.fetch ??
        new Response(
          JSON.stringify({ clientSecret: "cs_test_x_secret_y", publishableKey: "pk_test_x" }),
        ),
    ),
  );
  await startStripeCheckout(
    "stripe:cart",
    { payment: {} as HTMLElement, express: {} as HTMLElement },
    () => null,
  );
  return fake;
}

afterEach(() => {
  stopStripeCheckout();
  vi.unstubAllGlobals();
});

describe("the Payment Element", () => {
  it("doesn't collect the name, email or billing address that Nicole's fields already give confirm()", async () => {
    const { createPaymentElement, confirm } = await started();
    expect(stripeCheckout.status).toBe("ready");
    expect(createPaymentElement).toHaveBeenCalledTimes(1);
    const options = (createPaymentElement.mock.calls[0] as unknown[])[0] as {
      fields?: { billingDetails?: Record<string, string> };
    };
    const billing = options?.fields?.billingDetails ?? {};

    await placeStripeOrder({ email: "buyer@example.com", shipping: ADDRESS, billing: null });
    const sent = (confirm.mock.calls[0] as unknown[])[0] as {
      email?: string;
      billingAddress?: { name?: string; address?: object };
    };
    // Every billing detail confirm() is handed is one the element is told not to collect.
    expect(sent.billingAddress?.name).toBe("Test Buyer");
    expect(billing.name).toBe("never");
    expect(sent.email).toBe("buyer@example.com");
    expect(billing.email).toBe("never");
    expect(sent.billingAddress?.address).toMatchObject({
      line1: "123 Main St",
      postal_code: "90012",
    });
    expect(billing.address).toBe("never");
  });

  it("shows a plain line, not Stripe's detail, when the session can't load", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await started({
      loaded: { type: "error", error: { message: KEY_DETAIL } },
    });
    expect(stripeCheckout.status).toBe("failed");
    expect(stripeCheckout.error).toBe(FAILED);
    expect(JSON.stringify(stripeCheckout)).not.toContain("rk_live");
    expect(errors.mock.calls.flat().map(String).join(" ")).toContain("rk_live");
    errors.mockRestore();
  });

  it("shows a plain line, not Stripe's detail, when confirm throws", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await started({
      confirm: async () => {
        throw new Error(KEY_DETAIL);
      },
    });
    const ok = await placeStripeOrder({
      email: "buyer@example.com",
      shipping: ADDRESS,
      billing: null,
    });
    expect(ok).toBe(false);
    expect(stripeCheckout.error).toBe(NOT_COMPLETED);
    expect(errors.mock.calls.flat().map(String).join(" ")).toContain("rk_live");
    errors.mockRestore();
  });

  it("shows a plain line when a wallet's confirm throws", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const { expressOn } = await started({
      confirm: async () => {
        throw new Error(KEY_DETAIL);
      },
    });
    const onConfirm = expressOn.mock.calls.find((c) => c[0] === "confirm")?.[1] as Any;
    const paymentFailed = vi.fn();
    await onConfirm({ paymentFailed });
    expect(stripeCheckout.error).toBe(NOT_COMPLETED);
    expect(paymentFailed).toHaveBeenCalled();
    expect(errors.mock.calls.flat().map(String).join(" ")).toContain("rk_live");
    errors.mockRestore();
  });

  it("shows Stripe's message when a wallet's payment is refused", async () => {
    const { expressOn } = await started();
    const onConfirm = expressOn.mock.calls.find((c) => c[0] === "confirm")?.[1] as Any;
    await onConfirm({ paymentFailed: vi.fn() });
    expect(stripeCheckout.error).toBe("declined");
  });

  it("shows a plain line that fits the review step when handing over the details throws", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await started({
      updateEmail: async () => {
        throw new Error(KEY_DETAIL);
      },
    });
    await sendStripeDetails({ email: "x", shipping: ADDRESS, billing: null });
    expect(stripeCheckout.error).toBe(
      "Your details couldn't be saved. Please go back and press Review Order again.",
    );
    expect(errors.mock.calls.flat().map(String).join(" ")).toContain("rk_live");
    errors.mockRestore();
  });

  it("drops the last try's message when the details are handed over again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let tries = 0;
    await started({
      updateEmail: async () => {
        if (++tries === 1) throw new Error("dropped");
        return { type: "success" };
      },
    });
    await sendStripeDetails({ email: "x", shipping: ADDRESS, billing: null });
    expect(stripeCheckout.error).not.toBe("");
    await sendStripeDetails({ email: "x", shipping: ADDRESS, billing: null });
    expect(tries).toBe(2);
    expect(stripeCheckout.error).toBe("");
  });

  it("gives a line of its own when Stripe returns an error with no message", async () => {
    const { expressOn } = await started({
      updateEmail: async () => ({ type: "error", error: {} }),
      confirm: async () => ({ type: "error", error: {} }),
    });
    await sendStripeDetails({ email: "x", shipping: ADDRESS, billing: null });
    expect(stripeCheckout.error).toBe(
      "Your details couldn't be saved. Please go back and press Review Order again.",
    );
    const onConfirm = expressOn.mock.calls.find((c) => c[0] === "confirm")?.[1] as Any;
    await onConfirm({ paymentFailed: vi.fn() });
    expect(stripeCheckout.error).toBe(NOT_COMPLETED);
  });

  it("logs the status when a start fails with no message to show", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await started({ fetch: new Response("<h1>Bad gateway</h1>", { status: 502 }) });
    expect(stripeCheckout.error).toBe("Payment couldn't be started. Please try again.");
    expect(errors.mock.calls.flat().map(String).join(" ")).toContain("502");
  });

  it("shows our own server's message for a failed start", async () => {
    await started({
      fetch: new Response(JSON.stringify({ error: { message: "Our cart has changed." } }), {
        status: 409,
      }),
    });
    expect(stripeCheckout.status).toBe("failed");
    expect(stripeCheckout.error).toBe("Our cart has changed.");
  });

  it("shows Stripe's message when it refuses the email the visitor typed", async () => {
    await started({
      updateEmail: async () => ({ type: "error", error: { message: "Enter a valid email." } }),
    });
    await sendStripeDetails({ email: "x", shipping: ADDRESS, billing: null });
    expect(stripeCheckout.error).toBe("Enter a valid email.");
  });

  it("drops a decline while the order is placed again", async () => {
    let tries = 0;
    let settle = (_: unknown) => {};
    await started({
      confirm: () =>
        ++tries === 1
          ? Promise.resolve({ type: "error", error: { message: "declined" } })
          : new Promise((resolve) => (settle = resolve)),
    });
    const details = { email: "buyer@example.com", shipping: ADDRESS, billing: null };
    await placeStripeOrder(details);
    expect(stripeCheckout.error).toBe("declined");
    const again = placeStripeOrder(details);
    expect(stripeCheckout.confirming).toBe(true);
    expect(stripeCheckout.error).toBe("");
    settle({ type: "success" });
    await again;
  });

  it("shows Stripe's message when the payment is refused", async () => {
    await started();
    const ok = await placeStripeOrder({
      email: "buyer@example.com",
      shipping: ADDRESS,
      billing: null,
    });
    expect(ok).toBe(false);
    expect(stripeCheckout.error).toBe("declined");
  });
});
