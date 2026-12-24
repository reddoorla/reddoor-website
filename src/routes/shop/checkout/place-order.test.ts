import { describe, expect, it, vi } from "vitest";
import { renderText, ssr } from "$lib/report/ssr-test-harness";

// The two places an order can be placed from: the review step of the payment
// page (live, with Stripe) and the review page (the shop without a processor).
// Until a privacy notice and conditions of use exist, neither may tell a buyer
// they agree to them: /privacy, /privacy-policy and /terms all answered 404
// while checkout cited both (F08-18).
type Snippets = { children?: (p: unknown) => void; summary?: (p: unknown) => void };
const { hollow, passThrough } = vi.hoisted(() => ({
  hollow: () => ({ default: () => {} }),
  passThrough: () => ({
    default: (p: unknown, props: Snippets) => {
      props.children?.(p);
      props.summary?.(p);
    },
  }),
}));

vi.mock("$app/navigation", () => ({ goto: () => {}, pushState: () => {} }));
vi.mock("$app/state", () => ({ page: { state: { checkoutStep: "review" } } }));
vi.mock("$lib/shop/cart.svelte", () => ({
  shopCart: { cart: { id: "cart_1", lines: [] }, checkoutOpen: true, loaded: true },
}));
vi.mock("$lib/shop/checkout-draft.svelte", () => ({
  checkoutDraft: {
    email: "buyer@example.com",
    billingSameAsShipping: true,
    billing: {},
    shipping: { address1: "123 Main St", city: "Los Angeles", zip: "90012" },
  },
}));
vi.mock("$lib/shop/stripe-checkout.svelte", () => ({
  stripeCheckout: { status: "ready", error: "", totals: null, canConfirm: true, confirming: false },
}));
vi.mock("$lib/components/shop/checkout/CheckoutShell.svelte", passThrough);
vi.mock("$lib/components/shop/checkout/CheckoutSummary.svelte", passThrough);
vi.mock("$lib/components/shop/checkout/AddressFields.svelte", hollow);
vi.mock("$lib/components/shop/checkout/CheckoutField.svelte", hollow);
vi.mock("$lib/components/shop/checkout/DraftLines.svelte", hollow);
vi.mock("$lib/components/shop/checkout/NotOpen.svelte", hollow);
vi.mock("$lib/components/shop/checkout/ReviewDetails.svelte", hollow);
vi.mock("$lib/components/shop/checkout/ReviewSection.svelte", hollow);

describe("placing an order", () => {
  for (const step of ["payment", "review"]) {
    it(`cites no policy the site does not have, on the ${step} page`, async () => {
      const Page = await ssr(`src/routes/shop/checkout/${step}/+page.svelte`);
      const text = renderText(Page, {});
      // The step under test is the one with the button.
      expect(text).toContain("Place Order");
      expect(text).not.toMatch(/you agree|privacy (notice|policy)|conditions of use|terms of/i);
    });
  }
});
