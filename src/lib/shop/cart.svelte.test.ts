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
