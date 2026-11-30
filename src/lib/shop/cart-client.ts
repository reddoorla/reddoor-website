import type { Cart } from "./types";

// The browser's side of the cart, in plain TypeScript so it can be tested
// without Svelte. `cart.svelte.ts` wraps one instance in $state for the pages.
// The cart's id lives in localStorage; the cart itself is always read back
// from /api/shop/cart, so the header's count after a reload is the shop's.

export const CART_STORAGE_KEY = "reddoor-shop-cart";

export interface CartState {
  cart: Cart | null;
  /** False until a store is connected. */
  checkoutOpen: boolean;
  busy: boolean;
  /** A message for the visitor about the last change, or "". */
  error: string;
  /** Set when checkout was pressed while the shop is not open yet. */
  notOpen: boolean;
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

interface Deps {
  fetch: typeof globalThis.fetch;
  storage: Store | null;
  onChange?: (state: CartState) => void;
}

/** Items, not lines: two decks on one line are two. */
export function itemCount(cart: Cart | null): number {
  return cart?.totalQuantity ?? 0;
}

/** Shopify's checkout URL, or null when checkout must not be entered. */
export function checkoutTarget(cart: Cart | null, checkoutOpen: boolean): string | null {
  if (!checkoutOpen || !cart || cart.lines.length === 0 || !cart.checkoutUrl) return null;
  return cart.checkoutUrl.startsWith("https://") ? cart.checkoutUrl : null;
}

const UNREACHABLE = "The shop couldn't be reached. Please try again.";

export class CartClient {
  state: CartState = { cart: null, checkoutOpen: false, busy: false, error: "", notOpen: false };

  constructor(private deps: Deps) {}

  private set(patch: Partial<CartState>) {
    this.state = { ...this.state, ...patch };
    this.deps.onChange?.(this.state);
  }

  private savedId(): string | null {
    try {
      return this.deps.storage?.getItem(CART_STORAGE_KEY) ?? null;
    } catch {
      return null;
    }
  }

  private save(cart: Cart | null) {
    try {
      if (cart) this.deps.storage?.setItem(CART_STORAGE_KEY, cart.id);
      else this.deps.storage?.removeItem(CART_STORAGE_KEY);
    } catch {
      // Private windows can refuse storage; the cart still works for this page.
    }
  }

  private async send(body: Record<string, unknown>): Promise<boolean> {
    this.set({ busy: true, error: "" });
    try {
      const res = await this.deps.fetch("/api/shop/cart", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!data) throw new Error(`cart answered ${res.status}`);
      // A saved id the shop refuses or no longer knows is dropped, so one bad
      // id can never pin the cart: the next add starts a new one.
      const code = data.error?.code;
      if (!res.ok && (code === "BAD_REQUEST" || code === "CART_NOT_FOUND") && !data.cart) {
        this.save(null);
        this.set({
          cart: null,
          busy: false,
          error: body.action === "get" ? "" : "Your cart had expired. Please try again.",
        });
        return false;
      }
      const cart: Cart | null = data.cart ?? (res.ok ? null : this.state.cart);
      if (res.ok || data.cart) this.save(cart);
      this.set({
        cart,
        checkoutOpen: !!data.checkoutOpen,
        busy: false,
        error: res.ok ? "" : (data.error?.message ?? UNREACHABLE),
      });
      return res.ok;
    } catch {
      this.set({ busy: false, error: UNREACHABLE });
      return false;
    }
  }

  async load(): Promise<void> {
    const cartId = this.savedId();
    if (cartId) await this.send({ action: "get", cartId });
  }

  add(variantId: string, quantity: number): Promise<boolean> {
    const cartId = this.state.cart?.id ?? this.savedId();
    return this.send(
      cartId
        ? { action: "add", cartId, variantId, quantity }
        : { action: "add", variantId, quantity },
    );
  }

  setQuantity(lineId: string, quantity: number): Promise<boolean> {
    const cartId = this.state.cart?.id;
    if (!cartId) return Promise.resolve(false);
    return this.send({ action: "update", cartId, lineId, quantity });
  }

  remove(lineId: string): Promise<boolean> {
    const cartId = this.state.cart?.id;
    if (!cartId) return Promise.resolve(false);
    return this.send({ action: "remove", cartId, lineId });
  }

  setNote(note: string): Promise<boolean> {
    const cartId = this.state.cart?.id;
    if (!cartId || note === this.state.cart?.note) return Promise.resolve(true);
    return this.send({ action: "note", cartId, note });
  }

  /** Hands off to Shopify, or, with no store connected, says the shop is not open yet. */
  checkout(navigate: (url: string) => void): boolean {
    const url = checkoutTarget(this.state.cart, this.state.checkoutOpen);
    if (!url) {
      this.set({ notOpen: !this.state.checkoutOpen });
      return false;
    }
    navigate(url);
    return true;
  }
}
