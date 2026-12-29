import { describe, expect, it, vi } from "vitest";
import { render } from "svelte/server";
import { ssr } from "$lib/report/ssr-test-harness";

// The thank-you page as rendered, for the header cart (reddoorla/reddoor-website#431).
// The unit config has no Svelte plugin, so each component that matters is
// compiled by the harness; the cart's runes module and the parts of the page
// this test doesn't look at are stood in for.
vi.mock("$lib/shop/cart.svelte", () => ({
  shopCart: { cart: { lines: [], totalQuantity: 2 }, loadFailed: false, busy: false, error: "" },
  cartActions: { forget: () => Promise.resolve(), load: () => Promise.resolve() },
}));
vi.mock("$lib/shop/checkout-draft.svelte", () => ({ checkoutDraft: {} }));
vi.mock("@lucide/svelte", () => ({ ShoppingBag: () => {} }));
vi.mock("$lib/components/shop/checkout/CheckoutSummary.svelte", () => ({ default: () => {} }));
vi.mock("$lib/components/shop/checkout/DraftLines.svelte", () => ({ default: () => {} }));
vi.mock("$lib/components/shop/checkout/PreviewBanner.svelte", () => ({ default: () => {} }));
vi.mock("$lib/components/shop/CartIndicator.svelte", async () => ({
  default: await ssr("src/lib/components/shop/CartIndicator.svelte"),
}));
vi.mock("$lib/components/shop/checkout/CheckoutShell.svelte", async () => ({
  default: await ssr("src/lib/components/shop/checkout/CheckoutShell.svelte"),
}));

const Page = await ssr<{ data: Record<string, unknown> }>(
  "src/routes/shop/checkout/thank-you/+page.svelte",
);
// Drawn by the root layout, with what `shopHeaderFrom` makes of the page data.
const { shopHeaderFrom } = await import("$lib/shop/shop-header");
const Header = await ssr<{ variant: string; cart: boolean }>(
  "src/lib/components/shop/ShopHeader.svelte",
);

const ORDER = {
  number: "NMVK2RWQ",
  paid: true,
  email: "buyer@example.com",
  lines: [{ description: "Reddoor Playing Cards", quantity: 1, total: "20.00" }],
  subtotal: "20.00",
  shipping: "8.00",
  tax: "0.00",
  total: "28.00",
  shippingAddress: ["Test Buyer", "123 Main St", "Los Angeles, CA 90012", "US"],
};

const html = (data: Record<string, unknown>) => {
  const all = { order: null, lookedUp: false, lookupFailed: false, ...data };
  // `shopHeaderCart` as the load sets it (page.server.test).
  const drawn = shopHeaderFrom({ shopHeader: Header, shopHeaderCart: !all.lookupFailed })!;
  const header = render(Header, { props: { variant: drawn.variant, cart: drawn.cart } }).body;
  return header + render(Page, { props: { data: all } }).body;
};

describe("the thank-you page's header cart", () => {
  it("is not offered while the order can't be confirmed, so the buyer isn't led to pay twice", () => {
    const page = html({ lookedUp: true, lookupFailed: true });
    expect(page).toContain("data-order-unconfirmed");
    expect(page).not.toContain("data-cart-indicator");
    expect(page).not.toContain('href="/shop/cart"');
  });

  it("is still there for a confirmed order and for one that didn't go through", () => {
    const paid = html({ lookedUp: true, order: ORDER });
    expect(paid).toContain("data-thank-you");
    expect(paid).toContain("data-cart-indicator");
    const notPlaced = html({ lookedUp: true });
    expect(notPlaced).toContain("data-cart-indicator");
  });
});
