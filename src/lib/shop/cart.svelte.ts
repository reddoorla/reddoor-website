import { CartClient, type CartState } from "./cart-client";

// The one cart every shop component reads. Module-level $state, the same shape
// as `isInHero.svelte.ts`. The logic lives in cart-client.ts, which is tested.

export const shopCart: CartState & { drawerOpen: boolean; loaded: boolean } = $state({
  cart: null,
  checkoutOpen: false,
  busy: false,
  error: "",
  notOpen: false,
  drawerOpen: false,
  loaded: false,
});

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
  /** Adds, then opens the drawer to show it. */
  async add(variantId: string, quantity: number) {
    const ok = await get().add(variantId, quantity);
    if (ok) shopCart.drawerOpen = true;
    return ok;
  },
  setQuantity: (lineId: string, quantity: number) => get().setQuantity(lineId, quantity),
  remove: (lineId: string) => get().remove(lineId),
  setNote: (note: string) => get().setNote(note),
  checkout: () => get().checkout((url) => window.location.assign(url)),
  openDrawer() {
    shopCart.drawerOpen = true;
  },
  closeDrawer() {
    shopCart.drawerOpen = false;
  },
};
