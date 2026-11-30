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

  // Changes run one at a time. A fixture cart gets a new id with every change,
  // and a Shopify cart's last response must be its latest state, so each
  // request is built when its turn comes, from the cart the previous one left.
  // A click while another change is saving is queued, never dropped.
  private queue: Promise<unknown> = Promise.resolve();
  private pending = 0;

  private enqueue(job: () => Promise<boolean>): Promise<boolean> {
    this.pending += 1;
    this.set({ busy: true });
    const run = this.queue.then(job, job);
    this.queue = run.catch(() => undefined);
    return run.finally(() => {
      this.pending -= 1;
      if (this.pending === 0) this.set({ busy: false });
    });
  }

  private async send(body: Record<string, unknown>): Promise<boolean> {
    this.set({ error: "" });
    try {
      const res = await this.deps.fetch("/api/shop/cart", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!data) throw new Error(`cart answered ${res.status}`);
      // Only a cart id the shop refuses or no longer knows drops the saved
      // cart, so one bad id can never pin it and no other refusal empties it.
      const code = data.error?.code;
      if (!res.ok && (code === "BAD_CART_ID" || code === "CART_NOT_FOUND") && !data.cart) {
        this.save(null);
        this.set({
          cart: null,
          error: body.action === "get" ? "" : "Your cart had expired. Please try again.",
        });
        return false;
      }
      const cart: Cart | null = data.cart ?? (res.ok ? null : this.state.cart);
      if (res.ok || data.cart) this.save(cart);
      this.set({
        cart,
        checkoutOpen: !!data.checkoutOpen,
        error: res.ok ? "" : (data.error?.message ?? UNREACHABLE),
      });
      return res.ok;
    } catch {
      this.set({ error: UNREACHABLE });
      return false;
    }
  }

  load(): Promise<boolean> {
    return this.enqueue(async () => {
      const cartId = this.savedId();
      return cartId ? this.send({ action: "get", cartId }) : true;
    });
  }

  add(variantId: string, quantity: number): Promise<boolean> {
    return this.enqueue(() => {
      const cartId = this.state.cart?.id ?? this.savedId();
      return this.send(
        cartId
          ? { action: "add", cartId, variantId, quantity }
          : { action: "add", variantId, quantity },
      );
    });
  }

  setQuantity(lineId: string, quantity: number): Promise<boolean> {
    return this.enqueue(async () => {
      const cartId = this.state.cart?.id;
      if (!cartId) return false;
      return this.send({ action: "update", cartId, lineId, quantity });
    });
  }

  /** One press of + or -, applied to the line as it stands when its turn comes. */
  adjustQuantity(lineId: string, by: number): Promise<boolean> {
    return this.enqueue(async () => {
      const cart = this.state.cart;
      const line = cart?.lines.find((l) => l.id === lineId);
      if (!cart || !line) return false;
      const quantity = Math.min(99, Math.max(1, line.quantity + by));
      if (quantity === line.quantity) return true;
      return this.send({ action: "update", cartId: cart.id, lineId, quantity });
    });
  }

  remove(lineId: string): Promise<boolean> {
    return this.enqueue(async () => {
      const cartId = this.state.cart?.id;
      if (!cartId) return false;
      return this.send({ action: "remove", cartId, lineId });
    });
  }

  setNote(note: string): Promise<boolean> {
    return this.enqueue(async () => {
      const cartId = this.state.cart?.id;
      if (!cartId || note === this.state.cart?.note) return true;
      return this.send({ action: "note", cartId, note });
    });
  }

  /**
   * Hands off to Shopify once every pending change has saved (a note typed a
   * moment ago goes with the order), or, with no store connected, says the
   * shop is not open yet.
   */
  async checkout(navigate: (url: string) => void): Promise<boolean> {
    await this.queue;
    const url = checkoutTarget(this.state.cart, this.state.checkoutOpen);
    if (!url) {
      this.set({ notOpen: !this.state.checkoutOpen });
      return false;
    }
    navigate(url);
    return true;
  }
}
