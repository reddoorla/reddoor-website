import { CartClient, type CartState } from "./cart-client";

// The one cart every shop component reads. Module-level $state, the same shape
// as `isInHero.svelte.ts`. The logic lives in cart-client.ts, which is tested.

export const shopCart: CartState & {
  drawerOpen: boolean;
  loaded: boolean;
  /** Read by the shop layout's live region after each change. */
  announcement: string;
} = $state({
  cart: null,
  checkoutOpen: false,
  busy: false,
  error: "",
  notOpen: false,
  drawerOpen: false,
  loaded: false,
  announcement: "",
});

// The control that opened the drawer, for focus to return to on close. Read
// before the request starts, while it still has focus.
let opener: HTMLElement | null = null;

function announce(prefix = "") {
  const n = shopCart.cart?.totalQuantity ?? 0;
  const count = `Cart, ${n} ${n === 1 ? "item" : "items"}.`;
  shopCart.announcement = shopCart.error ? shopCart.error : `${prefix}${count}`;
}

let client: CartClient | null = null;

function storage() {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function get(): CartClient {
  client ??= new CartClient({
    fetch: (...args) => fetch(...args),
    storage: storage(),
    onChange: (state) => Object.assign(shopCart, state),
  });
  return client;
}

export const cartActions = {
  async load() {
    if (shopCart.loaded) return;
    shopCart.loaded = true;
    await get().load();
  },
  /** Adds, then opens the drawer to show it. Ignored while a change is saving. */
  async add(variantId: string, quantity: number, title = "") {
    if (shopCart.busy) return false;
    if (!shopCart.drawerOpen && document.activeElement instanceof HTMLElement) {
      opener = document.activeElement;
    }
    const ok = await get().add(variantId, quantity);
    if (ok) shopCart.drawerOpen = true;
    announce(ok && title ? `Added ${title}. ` : "");
    return ok;
  },
  async setQuantity(lineId: string, quantity: number) {
    if (shopCart.busy) return false;
    const ok = await get().setQuantity(lineId, quantity);
    announce();
    return ok;
  },
  async remove(lineId: string, title = "") {
    if (shopCart.busy) return false;
    const ok = await get().remove(lineId);
    announce(ok && title ? `Removed ${title}. ` : "");
    return ok;
  },
  setNote: (note: string) => get().setNote(note),
  checkout: () => get().checkout((url) => window.location.assign(url)),
  openDrawer() {
    shopCart.drawerOpen = true;
  },
  closeDrawer() {
    shopCart.drawerOpen = false;
  },
  /** Where focus goes when the drawer closes: its opener, or the page's main. */
  returnFocus(): HTMLElement | null {
    const target = opener?.isConnected ? opener : document.getElementById("main-content");
    opener = null;
    return target;
  },
};
