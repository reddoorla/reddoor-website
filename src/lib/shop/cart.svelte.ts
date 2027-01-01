import { tick } from "svelte";
import { CartClient, type CartState } from "./cart-client";

// The one cart every shop component reads. Module-level $state, the same shape
// as `isInHero.svelte.ts`. The logic lives in cart-client.ts, which is tested.

export const shopCart: CartState & {
  drawerOpen: boolean;
  loaded: boolean;
  /** Read by the shop layout's live region after each change. */
  announcement: string;
  /** The variant an add is under way for, so only its button says "Adding…". */
  adding: string | null;
  /**
   * The last read of the saved cart failed, with or without a message (a
   * refused id leaves none): the checkout pages offer Try again instead of
   * "Loading…" for good. Cleared only by a read that succeeds, so the page
   * does not swap its Try again away mid-retry (review round 2).
   */
  loadFailed: boolean;
} = $state({
  cart: null,
  checkoutOpen: false,
  busy: false,
  error: "",
  notice: "",
  unsavedNote: null,
  noteRefusal: "",
  cartsReplaced: 0,
  drawerOpen: false,
  loaded: false,
  announcement: "",
  adding: null,
  loadFailed: false,
});

// The control that opened the drawer, for focus to return to on close, and
// the list it sat in, for when that control has gone (an upsell whose product
// is now in the cart). Read before the request starts, while it has focus.
let opener: HTMLElement | null = null;
let openerScope: HTMLElement | null = null;
// Counts closes (Escape, the close button, a navigation): an add whose reply
// lands after one opens no drawer, since the visitor has moved on.
let closes = 0;
// Set by a close for a navigation: the page taking over is where focus goes,
// so the next returnFocus() gives none (#408). Spent by that call.
let leaving = false;
// The shop's notice, once spoken: a change queued behind the one that brought it
// leaves it on screen, and must not say it again.
let spokenNotice = "";

// Speaks each successful change once. An error is not repeated here: the
// inline message beside the cart already has role="alert".
function announce(ok: boolean, prefix = "") {
  if (!ok) return;
  const n = shopCart.cart?.totalQuantity ?? 0;
  const notice = shopCart.notice && shopCart.notice !== spokenNotice ? `${shopCart.notice} ` : "";
  spokenNotice = shopCart.notice;
  shopCart.announcement = `${prefix}${notice}Cart, ${n} ${n === 1 ? "item" : "items"}.`;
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
    onChange: (state) => {
      if (!state.notice) spokenNotice = "";
      Object.assign(shopCart, state);
    },
  });
  return client;
}

/** A saved note says nothing itself; the shop's notice with it has to be heard. */
function speakNotice() {
  if (shopCart.notice && shopCart.notice !== spokenNotice) announce(true);
}

export const cartActions = {
  /**
   * Reads the saved cart once. A read that failed is tried again on the next
   * call (each navigation makes one), so a cart the shop could not reach is
   * never left looking empty for the rest of the visit (review round 8).
   */
  async load() {
    if (shopCart.loaded) return;
    shopCart.loaded = true;
    const ok = await get().load();
    shopCart.loadFailed = !ok;
    if (!ok) shopCart.loaded = false;
  },
  /** Adds, then opens the drawer to show it. A click while another change saves waits its turn. */
  async add(variantId: string, quantity: number, title = "") {
    const from = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const wasOpen = shopCart.drawerOpen;
    const closesBefore = closes;
    if (!wasOpen && from) {
      opener = from;
      openerScope = from.closest<HTMLElement>("[data-cart-scope]");
    }
    shopCart.adding = variantId;
    const ok = await get().add(variantId, quantity);
    if (shopCart.adding === variantId) shopCart.adding = null;
    if (ok && closes === closesBefore) {
      shopCart.drawerOpen = true;
      // Reopened while it was still sliding out: that close is over.
      leaving = false;
    }
    announce(ok, title ? `Added ${title}. ` : "");
    // An upsell added from inside the drawer: its card is replaced by the next
    // product's, or goes. Focus moves to the drawer's heading, not <body>.
    if (wasOpen && from) {
      await tick();
      if (!from.isConnected) {
        document.querySelector<HTMLElement>("[data-cart-drawer] [data-cart-heading]")?.focus();
      }
    }
    return ok;
  },
  /** One press of + (1) or - (-1) on a cart line; says the line's new quantity. */
  async step(lineId: string, by: number, title = "") {
    const ok = await get().adjustQuantity(lineId, by);
    const line = shopCart.cart?.lines.find((l) => l.id === lineId);
    announce(ok, line && title ? `${title}, ${line.quantity}. ` : "");
    return ok;
  },
  async remove(lineId: string, title = "") {
    const ok = await get().remove(lineId);
    announce(ok, title ? `Removed ${title}. ` : "");
    return ok;
  },
  /**
   * Saves the order note. A save that fails once the drawer has closed (closing
   * blurs the field, so the save can start after the close) leaves its message
   * behind with the drawer; the note is saved again at checkout.
   */
  async setNote(note: string) {
    const ok = await get().setNote(note);
    speakNotice();
    if (!ok && !shopCart.drawerOpen) get().dismissError();
    return ok;
  },
  /** The paid order's cart is done with: the next visit starts afresh. */
  forget: () => get().forget(),
  /**
   * Checkout is always a full page load, never a client-side one (P1-139,
   * review round 1): the checkout pages' security headers, which let
   * Stripe's payment fields load and allow Apple Pay and Google Pay, belong
   * to the document, so a document first loaded at /shop or /shop/cart would
   * keep its own policy and refuse Stripe.js on the payment step.
   */
  async checkout() {
    const left = await get().checkout((url) => window.location.assign(url));
    // The press saves an unsaved note again, and the shop can answer with a notice.
    // A change it waited for speaks for itself, just after this: the last word wins.
    setTimeout(speakNotice);
    return left;
  },
  /** Closes the drawer; its message stays behind with it. */
  closeDrawer(options?: { leaving?: boolean }) {
    closes += 1;
    if (!shopCart.drawerOpen) return;
    shopCart.drawerOpen = false;
    if (options?.leaving) leaving = true;
    get().dismissError();
  },
  /** On leaving a page: its cart message, and any its changes have yet to give, do not follow the visitor. */
  leavePage() {
    // A failed read belongs to the page it failed on: the next page shows its
    // own read's "Loading", not the old failure (review round 3).
    shopCart.loadFailed = false;
    get().leavePage();
  },
  /** On following a link off the site: a Checkout press still waiting does not open checkout. */
  abandonPresses: () => get().abandonPresses(),
  /** Where focus goes when the drawer closes: its opener, else its list's heading, else main. */
  returnFocus(): HTMLElement | null | undefined {
    if (leaving) {
      leaving = false;
      opener = null;
      openerScope = null;
      return null;
    }
    const target = opener?.isConnected
      ? opener
      : ((openerScope?.isConnected
          ? openerScope.querySelector<HTMLElement>("[data-cart-heading]")
          : null) ??
        document.getElementById("main-content") ??
        undefined);
    opener = null;
    openerScope = null;
    return target;
  },
};
