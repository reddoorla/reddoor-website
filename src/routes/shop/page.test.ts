import { describe, expect, it, vi } from "vitest";
import { render } from "svelte/server";
import { ssr } from "$lib/report/ssr-test-harness";

// The shop's own page, with nothing for sale and with something (#455). Its
// header reads the cart, which is not what is under test.
vi.mock("$lib/components/shop/ShopHeader.svelte", () => ({ default: () => {} }));

const Page = await ssr<{ data: { products: unknown[] } }>("src/routes/shop/+page.svelte");
const page = (products: unknown[]) => render(Page, { props: { data: { products } } }).body;
const EMPTY = "Nothing for sale right now. Check back soon.";

describe("the shop page", () => {
  it("says so when nothing is for sale", () => {
    expect(page([])).toContain(EMPTY);
  });

  it("lists the products, and no such line, when there are some", () => {
    const html = page([
      {
        handle: "cards",
        title: "Playing Cards",
        images: [],
        price: { amount: "20.00", currencyCode: "USD" },
        availableForSale: true,
      },
    ]);
    expect(html).toContain('href="/shop/cards"');
    expect(html).not.toContain(EMPTY);
  });
});
