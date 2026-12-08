import { afterEach, describe, expect, it, vi } from "vitest";
import { ssrModule } from "$lib/report/ssr-test-harness";
import type * as Checkout from "./stripe-checkout.svelte";

// The browser's side of paying with Stripe, against a stand-in for Stripe.js.
// Found in the test-mode pass (reddoorla/reddoor-website#432, 12-08): Stripe
// refused every Place Order, because the page passes the buyer's name, email
// and billing address to confirm() while the Payment Element was still set to
// collect them too.

const { startStripeCheckout, placeStripeOrder, stopStripeCheckout, stripeCheckout } =
  await ssrModule<typeof Checkout>("src/lib/shop/stripe-checkout.svelte.ts");

function fakeStripeJs() {
  const createPaymentElement = vi.fn(() => ({ mount: vi.fn() }));
  const confirm = vi.fn(async () => ({ type: "error", error: { message: "declined" } }));
  const instance = {
    loadActions: async () => ({
      type: "success",
      actions: {
        getSession: () => ({ total: { total: { amount: "$28.00" } }, canConfirm: true }),
        confirm,
      },
    }),
    on: vi.fn(),
    destroy: vi.fn(),
    createPaymentElement,
    createExpressCheckoutElement: () => ({ on: vi.fn(), mount: vi.fn() }),
  };
  const Stripe = vi.fn(() => ({ initCheckoutElementsSdk: () => instance }));
  return { Stripe, createPaymentElement, confirm };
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

async function started() {
  const fake = fakeStripeJs();
  vi.stubGlobal("window", { Stripe: fake.Stripe });
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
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
