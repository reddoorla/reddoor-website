import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cartActions, shopCart } from "./cart.svelte";

// returnFocus reads the page; these stand in for the parts it touches.
const main = { isConnected: true, focus: () => {} };
beforeEach(() => {
  vi.stubGlobal("document", { getElementById: () => main, body: {} });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("closing the drawer for a navigation (#408)", () => {
  it("gives no focus target to the page that is taking over, once", () => {
    shopCart.drawerOpen = true;
    cartActions.closeDrawer({ leaving: true });
    expect(shopCart.drawerOpen).toBe(false);
    expect(cartActions.returnFocus()).toBeNull();
    // The flag is spent: the next close returns focus as before.
    shopCart.drawerOpen = true;
    cartActions.closeDrawer();
    expect(cartActions.returnFocus()).toBe(main);
  });

  it("leaves no flag behind when the drawer was not open", () => {
    shopCart.drawerOpen = false;
    cartActions.closeDrawer({ leaving: true });
    shopCart.drawerOpen = true;
    cartActions.closeDrawer();
    expect(cartActions.returnFocus()).toBe(main);
  });
});

describe("reopening the drawer while it slides out (#408)", () => {
  it("lets the next close return focus", async () => {
    vi.stubGlobal("HTMLElement", class {});
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ cart: null })));
    shopCart.drawerOpen = true;
    cartActions.closeDrawer({ leaving: true });
    await cartActions.add("v", 1);
    cartActions.closeDrawer();
    expect(cartActions.returnFocus()).toBe(main);
  });
});

describe("what a change says aloud (#410)", () => {
  const line = (id: string) => ({ id, quantity: 1, productTitle: id });
  const cart = (n: number, notice?: string) => ({
    id: "c",
    lines: [line("a"), line("b")],
    totalQuantity: n,
    note: "",
    ...(notice ? { notice } : {}),
  });

  beforeEach(() => vi.stubGlobal("HTMLElement", class {}));

  it("speaks the shop's notice with the new count, once, though another change was queued behind it", async () => {
    const replies = [cart(3), cart(2, "Shirts sold out."), cart(1)];
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ cart: replies.shift() })));
    await cartActions.add("v", 1);
    const first = cartActions.remove("a", "Cards").then(() => shopCart.announcement);
    const second = cartActions.remove("b", "Poster").then(() => shopCart.announcement);
    expect(await first).toBe("Removed Cards. Shirts sold out. Cart, 2 items.");
    expect(await second).toBe("Removed Poster. Cart, 1 item.");
  });

  it("speaks a notice that comes with a saved note, and nothing for a note alone", async () => {
    const replies = [
      cart(2),
      { ...cart(2), note: "x" },
      { ...cart(1, "Shirts sold out."), note: "y" },
    ];
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ cart: replies.shift() })));
    await cartActions.add("v", 1, "Cards");
    await cartActions.setNote("x");
    expect(shopCart.announcement).toBe("Added Cards. Cart, 2 items.");
    await cartActions.setNote("y");
    expect(shopCart.announcement).toBe("Shirts sold out. Cart, 1 item.");
  });

  it("speaks a notice that comes when Checkout saves the note again", async () => {
    const replies = [
      new Response(JSON.stringify({ cart: cart(1) })),
      new Response("unavailable", { status: 502 }),
      new Response(JSON.stringify({ cart: cart(1) })), // the read-back after a failure
      new Response(JSON.stringify({ cart: { ...cart(0, "Shirts sold out."), lines: [] } })),
    ];
    vi.stubGlobal("fetch", async () => replies.shift());
    await cartActions.add("v", 1, "Shirts");
    await cartActions.setNote("x");
    expect(await cartActions.checkout()).toBe(false);
    await new Promise((spoken) => setTimeout(spoken));
    expect(shopCart.announcement).toBe("Shirts sold out. Cart, 0 items.");
  });

  it.each([
    ["remove", () => cartActions.remove("a", "Cards"), "Removed Cards. "],
    ["step", () => cartActions.step("a", 1, "Cards"), "Cards, 1. "],
    ["add", () => cartActions.add("v", 1, "Cards"), "Added Cards. "],
  ])(
    "keeps the notice of a change (%s) that Checkout was pressed during",
    async (_, change, says) => {
      const replies = [cart(3), cart(2, "Shirts sold out.")];
      vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ cart: replies.shift() })));
      await cartActions.add("v", 1);
      const saving = change();
      await cartActions.checkout();
      await saving;
      await new Promise((spoken) => setTimeout(spoken));
      expect(shopCart.announcement).toBe(`${says}Shirts sold out. Cart, 2 items.`);
    },
  );

  it("speaks the same notice again when a later change brings it again", async () => {
    const replies = [cart(2, "Shirts sold out."), cart(1, "Shirts sold out.")];
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ cart: replies.shift() })));
    await cartActions.remove("a");
    await cartActions.remove("b");
    expect(shopCart.announcement).toBe("Shirts sold out. Cart, 1 item.");
  });
});
