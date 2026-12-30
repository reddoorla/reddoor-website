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
  /** What the shop said about a change that went through (another line sold out), or "". */
  notice: string;
  /** The note a failed save left unsaved, or null (#409). */
  unsavedNote: string | null;
  /** The shop's message when that note can never be saved as it is, else "". */
  noteRefusal: string;
  /**
   * Counts carts that expired or were replaced by a new one (review round 8):
   * a note field drawn from the cart starts over from the new cart's note.
   */
  cartsReplaced: number;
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

/**
 * Nicole's checkout pages (frames Shop 5 to 9), shown while no store is
 * connected: a walk through the design with every payment, shipping and order
 * step greyed out. Nothing on them reaches Shopify or takes money.
 */
export const CHECKOUT_PREVIEW_PATH = "/shop/checkout";

/**
 * Where Checkout goes: our checkout pages, live, for the Stripe shop (its
 * carts name "/shop/checkout"); Shopify's checkout URL for a Shopify store,
 * kept unused since P1-139; the checkout design pages while no back end takes
 * payment; or null when checkout must not be entered.
 */
export function checkoutTarget(cart: Cart | null, checkoutOpen: boolean): string | null {
  if (!cart || cart.lines.length === 0) return null;
  if (!checkoutOpen) return CHECKOUT_PREVIEW_PATH;
  if (!cart.checkoutUrl) return null;
  if (cart.checkoutUrl === CHECKOUT_PREVIEW_PATH) return CHECKOUT_PREVIEW_PATH;
  return cart.checkoutUrl.startsWith("https://") ? cart.checkoutUrl : null;
}

const UNREACHABLE = "The shop couldn't be reached. Please try again.";

export class CartClient {
  state: CartState = {
    cart: null,
    checkoutOpen: false,
    busy: false,
    error: "",
    notice: "",
    unsavedNote: null,
    noteRefusal: "",
    cartsReplaced: 0,
  };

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
  /** Changes that failed so far; checkout compares it before and after its wait. */
  private failures = 0;
  /** Why the last change failed, when it can never go through as it is; else "". */
  private refusal = "";
  /**
   * Counts pages left (review round 8). A change's message belongs to the page
   * it was made on: one whose reply lands after the visitor has left says
   * nothing on the next page.
   */
  private page = 0;
  /** The page the running change was made on. */
  private jobPage = 0;
  /** An add still waiting or saving, by variant and quantity: a double click joins it. */
  private adding = new Map<string, Promise<boolean>>();

  /**
   * Queues a change. A job resolves to null when it found nothing to send (an
   * untouched note, a line already gone): that leaves the message as it was. `clears` is false for a call that is known
   * before queuing to send nothing, so it does not clear the message either.
   */
  private enqueue(job: () => Promise<boolean | null>, clears = true): Promise<boolean> {
    this.pending += 1;
    // A new action clears the last message; a change that fails while others
    // are queued keeps its own until the visitor acts again.
    this.set(clears ? { busy: true, error: "", notice: "" } : { busy: true });
    const page = this.page;
    const tagged = () => {
      this.jobPage = page;
      return job();
    };
    const run = this.queue.then(tagged, tagged).then(
      (ok) => ok ?? true,
      () => false,
    );
    this.queue = run;
    return run.finally(() => {
      this.pending -= 1;
      if (this.pending === 0) this.set({ busy: false });
    });
  }

  private async send(body: Record<string, unknown>): Promise<boolean> {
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
      const here = this.jobPage === this.page;
      if (!res.ok) this.failures += 1;
      const passing = !code || code === "UNAVAILABLE" || code === "RATE_LIMITED";
      this.refusal = res.ok || passing ? "" : (data.error?.message ?? "");
      if (!res.ok && (code === "BAD_CART_ID" || code === "CART_NOT_FOUND") && !data.cart) {
        this.save(null);
        // A note that failed on the old cart does not follow into a new one.
        this.setUnsaved(null);
        this.set({
          cart: null,
          cartsReplaced: this.state.cartsReplaced + 1,
          error: body.action === "get" || !here ? "" : "Your cart had expired. Please try again.",
        });
        return false;
      }
      const cart: Cart | null = data.cart ?? (res.ok ? null : this.state.cart);
      if (res.ok || data.cart) this.save(cart);
      // The shop started a new cart because the saved one had gone: a note
      // that failed on the old one goes with it, unseen (review round 8).
      const replaced = res.ok && data.replaced === true;
      if (replaced) this.setUnsaved(null);
      this.set({
        cart,
        cartsReplaced: this.state.cartsReplaced + (replaced ? 1 : 0),
        // A failed reply may not say; checkout keeps what it last knew.
        checkoutOpen:
          typeof data.checkoutOpen === "boolean" ? data.checkoutOpen : this.state.checkoutOpen,
        // A change that went through may still carry the shop's notice (another
        // line sold out): it shows like a message but is not a failure.
        error: !here
          ? this.state.error
          : res.ok
            ? this.state.error
            : (data.error?.message ?? UNREACHABLE),
        // A notice is not a failure, so it does not go in `error` (#410).
        notice: !here ? this.state.notice : res.ok ? (cart?.notice ?? this.state.notice) : "",
      });
      // An upstream failure may have applied the change; a refusal that sends
      // no cart may mean the cart changed elsewhere (a line removed in another
      // tab). Either way, read it back.
      // A rate limit says so in words and keeps the cart: no read-back (#406).
      if (!res.ok && code !== "RATE_LIMITED" && (code === "UNAVAILABLE" || !data.cart))
        await this.refresh(body);
      return res.ok;
    } catch {
      this.failures += 1;
      this.refusal = "";
      if (this.jobPage === this.page) this.set({ error: UNREACHABLE });
      await this.refresh(body);
      return false;
    }
  }

  /**
   * After a change that failed upstream, read the cart back: Shopify may have
   * applied it before the request timed out, and a second click would then
   * apply it twice. The failure's message stays on screen.
   */
  private async refresh(failed: Record<string, unknown>) {
    const cartId = this.state.cart?.id;
    if (failed.action === "get" || !cartId) return;
    try {
      const res = await this.deps.fetch("/api/shop/cart", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "get", cartId }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.cart) {
        this.save(data.cart);
        this.set({ cart: data.cart });
      }
    } catch {
      // Still unreachable: the cart on screen stays as it was.
    }
  }

  load(): Promise<boolean> {
    return this.enqueue(async () => {
      const cartId = this.savedId();
      return cartId ? this.send({ action: "get", cartId }) : true;
    });
  }

  add(variantId: string, quantity: number): Promise<boolean> {
    const key = `${variantId}\u0000${quantity}`;
    const already = this.adding.get(key);
    if (already) return already;
    const run = this.enqueue(() => {
      const cartId = this.state.cart?.id ?? this.savedId();
      return this.send(
        cartId
          ? { action: "add", cartId, variantId, quantity }
          : { action: "add", variantId, quantity },
      );
    }).finally(() => this.adding.delete(key));
    this.adding.set(key, run);
    return run;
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
    const step = () => {
      const cart = this.state.cart;
      const line = cart?.lines.find((l) => l.id === lineId);
      if (!cart || !line) return null;
      const quantity = Math.min(99, Math.max(1, line.quantity + by));
      return quantity === line.quantity ? null : { cartId: cart.id, quantity };
    };
    return this.enqueue(
      async () => {
        // The line was removed while this press waited, or is at its limit:
        // nothing to change.
        const next = step();
        return next ? this.send({ action: "update", lineId, ...next }) : null;
      },
      this.pending > 0 || step() !== null,
    );
  }

  remove(lineId: string): Promise<boolean> {
    return this.enqueue(async () => {
      const cartId = this.state.cart?.id;
      if (!cartId) return false;
      return this.send({ action: "remove", cartId, lineId });
    });
  }

  setNote(note: string): Promise<boolean> {
    const unchanged = () => !this.state.cart || note === this.state.cart.note;
    return this.enqueue(
      async () => {
        const cartId = this.state.cart?.id;
        if (!cartId) return null;
        if (unchanged()) {
          this.setUnsaved(null);
          return null;
        }
        return this.sendNote(cartId, note);
      },
      // Leaving the note field untouched is not a change.
      this.pending > 0 || !unchanged(),
    );
  }

  /** Leaving the page or the drawer: its message stays behind. */
  dismissError() {
    if (this.state.error || this.state.notice) this.set({ error: "", notice: "" });
  }

  private async sendNote(cartId: string, note: string): Promise<boolean> {
    const ok = await this.send({ action: "note", cartId, note });
    // A note refused because the cart expired goes with that cart, and one the
    // read-back finds in the cart was saved after all.
    const { cart } = this.state;
    this.setUnsaved(ok || !cart || cart.note === note ? null : note);
    return ok;
  }

  /**
   * Publishes the note a failed save left unsaved: the field shows it, and
   * checkout saves it again before leaving (review round 6, #409).
   */
  private setUnsaved(note: string | null) {
    this.set({ unsavedNote: note, noteRefusal: note === null ? "" : this.refusal });
  }

  /** Leaving the page: its message, and any still to come from its changes, stay behind. */
  leavePage() {
    this.abandonPresses();
    this.dismissError();
  }

  /**
   * A link off the site: a Checkout press still waiting for a save does not open
   * checkout (#415). The message stays, for a visitor who comes back (#416).
   */
  abandonPresses() {
    this.page += 1;
  }

  /**
   * Opens checkout once every pending change has saved (a note typed a moment
   * ago goes with the order): our checkout pages, live with Stripe connected
   * or as the design walk-through without it.
   */
  async checkout(navigate: (url: string) => void): Promise<boolean> {
    const page = this.page;
    if (!(await this.settleBeforeLeaving())) return false;
    // The visitor left this page while a save waited: the press was theirs
    // on that page, and the next one does not open checkout (#415).
    if (this.page !== page) return false;
    // A line that sold out while the cart sat open is not checked out (#408).
    const gone = this.state.cart?.lines.find((l) => !l.availableForSale);
    if (gone) {
      this.set({ error: `${gone.productTitle} is sold out. Please remove it to check out.` });
      return false;
    }
    const url = checkoutTarget(this.state.cart, this.state.checkoutOpen);
    if (!url) return false;
    navigate(url);
    return true;
  }

  /**
   * Forgets the saved cart once its order exists (P1-139), paid or still
   * processing: the thank-you page calls it, once per order, after Stripe
   * has said so. Waits for any change still saving.
   */
  async forget(): Promise<void> {
    await this.queue;
    this.save(null);
    this.setUnsaved(null);
    this.set({ cart: null });
  }

  /** Waits for every pending change; false when one failed after the press. */
  private async settleBeforeLeaving(): Promise<boolean> {
    // Decided by what the visitor could see when they pressed: a failure whose
    // message appears only after the press (a change still saving) holds it,
    // so they read the message before leaving for a checkout that would not
    // include the change. Every press made while it saved is held alike. A
    // press made with the message already on screen goes ahead, and a press
    // is never held without a message to show why.
    // Failures are counted, not compared by message: two failures in a row say
    // the same thing (review round 6).
    const seen = this.failures;
    // A note whose save failed goes again, and is waited for like any change.
    // Which note is read when its turn comes, not at the press: leaving the
    // field for Checkout queues the newer note first, and it must win (round 7).
    if (this.state.unsavedNote !== null) {
      void this.enqueue(async () => {
        const note = this.state.unsavedNote;
        const cartId = this.state.cart?.id;
        if (note === null || !cartId) return null;
        return this.sendNote(cartId, note);
      });
    }
    await this.queue;
    return !(this.state.error && this.failures !== seen);
  }
}
