import { sumMoney, timesMoney } from "./money";
import {
  CartError,
  type Cart,
  type CartLine,
  type CommerceAdapter,
  type LineInput,
  type LineUpdate,
  type Product,
} from "./types";

// A cart carried entirely in its own id (a prefix + base64url JSON of its
// variant keys, quantities and note), so it needs no server memory and survives
// a Netlify function's cold start; every change returns a cart with a new id,
// which the browser keeps. The fixture shop and the Stripe shop both use it:
// Stripe has no cart of its own (P1-139).
//
// The id carries no price. Every read rebuilds the cart from the products the
// caller loads on the server (the fixture file, or Stripe's Products and
// Prices), so whatever the browser sends back, a line is priced, named and
// checked for availability by the server. A product that is no longer listed
// drops out of the cart.
const MAX_QUANTITY = 99;
/**
 * The longest cart id the cart route accepts. The id carries the note as
 * UTF-8, so a note in a script of three-byte characters reaches it before its
 * 1,000-character limit; a change that would pass it is refused, not saved.
 */
export const MAX_CART_ID = 4096;

interface State {
  /** Each line's variant key (keyOf), which a re-priced Stripe product keeps. */
  lines: [key: string, quantity: number][];
  note: string;
}

/** What a cart stores for a variant: its stable key, else its id (#430). */
const keyOf = (variant: Product["variants"][number]) => variant.key ?? variant.id;

/** The variant a cart's stored key, or a browser's variant id, names. */
function findVariant(products: Product[], keyOrId: string) {
  for (const product of products) {
    const variant = product.variants.find((v) => keyOf(v) === keyOrId || v.id === keyOrId);
    if (variant) return { product, variant };
  }
  return null;
}

function checkQuantity(quantity: number, allowZero: boolean) {
  if (!Number.isInteger(quantity) || quantity < (allowZero ? 0 : 1) || quantity > MAX_QUANTITY) {
    throw new CartError("That quantity can't be added.", "INVALID_QUANTITY");
  }
}

export interface CarriedCartConfig {
  kind: CommerceAdapter["kind"];
  checkoutOpen: boolean;
  /** Where Checkout goes: our checkout pages, or null while it is closed. */
  checkoutUrl: string | null;
  /** "fixture:" or "stripe:": what a cart id starts with. */
  prefix: string;
  /** "fixture-line:" or "stripe-line:": what a line id starts with. */
  linePrefix: string;
  /** Every product a cart may hold, read fresh on each call. */
  loadProducts: () => Promise<Product[]>;
}

export function createCarriedCartAdapter(config: CarriedCartConfig): CommerceAdapter {
  const { prefix: PREFIX, linePrefix: LINE } = config;

  function encode(state: State): string {
    return PREFIX + Buffer.from(JSON.stringify(state)).toString("base64url");
  }

  function decode(cartId: string): State | null {
    if (!cartId.startsWith(PREFIX)) return null;
    try {
      const raw = JSON.parse(
        Buffer.from(cartId.slice(PREFIX.length), "base64url").toString("utf8"),
      );
      if (!raw || !Array.isArray(raw.lines) || typeof raw.note !== "string") return null;
      // A hand-made id may repeat a key; it becomes one line, as in a real cart.
      // (Two different keys for one variant stay two lines: reddoorla/reddoor-website#436.)
      const merged = new Map<string, number>();
      for (const l of raw.lines) {
        if (!Array.isArray(l) || typeof l[0] !== "string" || !Number.isInteger(l[1])) continue;
        if (l[1] <= 0 || l[1] > MAX_QUANTITY) continue;
        merged.set(l[0], Math.min((merged.get(l[0]) ?? 0) + l[1], MAX_QUANTITY));
      }
      const state = { lines: [...merged], note: raw.note.slice(0, 1000) };
      // A hand-made id whose bytes were not UTF-8 grows when re-encoded (each bad
      // byte becomes a three-byte U+FFFD); one that would come back too long is
      // not a cart this shop made.
      if (encode(state).length > MAX_CART_ID) return null;
      return state;
    } catch {
      return null;
    }
  }

  function build(products: Product[], state: State): Cart {
    const lines: CartLine[] = [];
    for (const [key, quantity] of state.lines) {
      const found = findVariant(products, key);
      if (!found) continue; // a product removed from the file drops out of old carts
      const { product, variant } = found;
      lines.push({
        id: `${LINE}${key}`,
        quantity,
        // The variant's id now (a Stripe line: the Product's default Price
        // today), which is what checkout charges.
        variantId: variant.id,
        variantTitle: variant.title,
        productHandle: product.handle,
        productTitle: product.title,
        image: product.images[0] ?? null,
        price: variant.price,
        lineTotal: timesMoney(variant.price, quantity),
        availableForSale: variant.availableForSale,
      });
    }
    return {
      id: encode(state),
      lines,
      totalQuantity: lines.reduce((n, l) => n + l.quantity, 0),
      subtotal: sumMoney(
        lines.map((l) => l.lineTotal),
        "USD",
      ),
      note: state.note,
      checkoutUrl: config.checkoutUrl,
    };
  }

  /** The cart after a change, or a refusal (with the cart as it was) if its id would be too long. */
  function commit(products: Product[], before: State, after: State): Cart {
    if (encode(after).length > MAX_CART_ID) {
      throw new CartError(
        "Your cart is too large to save. Please shorten the order note.",
        "CART_TOO_LARGE",
        build(products, before),
      );
    }
    return build(products, after);
  }

  function stateOf(cartId: string): State {
    const state = decode(cartId);
    if (!state) throw new CartError("Your cart could not be found.", "CART_NOT_FOUND");
    return state;
  }

  function add(products: Product[], state: State, inputs: LineInput[]): State {
    const lines = state.lines.map(([v, q]) => [v, q] as [string, number]);
    for (const { variantId, quantity } of inputs) {
      checkQuantity(quantity, false);
      const found = findVariant(products, variantId);
      if (!found) throw new CartError("That item isn't in the shop.", "NOT_FOUND");
      if (!found.variant.availableForSale) {
        throw new CartError(`${found.product.title} is sold out.`, "SOLD_OUT");
      }
      const key = keyOf(found.variant);
      const existing = lines.find(([k]) => findVariant(products, k)?.variant === found.variant);
      if (existing) existing[1] = Math.min(existing[1] + quantity, MAX_QUANTITY);
      else lines.push([key, quantity]);
    }
    return { ...state, lines };
  }

  const load = config.loadProducts;
  const lineKey = (lineId: string) =>
    lineId.startsWith(LINE) ? lineId.slice(LINE.length) : lineId;

  return {
    kind: config.kind,
    checkoutOpen: config.checkoutOpen,
    async listProducts() {
      return load();
    },
    async getProduct(handle) {
      return (await load()).find((p) => p.handle === handle) ?? null;
    },
    async createCart(lines) {
      const empty = { lines: [], note: "" };
      const products = await load();
      return commit(products, empty, add(products, empty, lines));
    },
    async getCart(cartId) {
      const state = decode(cartId);
      return state ? build(await load(), state) : null;
    },
    async addLines(cartId, lines) {
      const before = stateOf(cartId);
      const products = await load();
      return commit(products, before, add(products, before, lines));
    },
    async updateLines(cartId, updates: LineUpdate[]) {
      const state = stateOf(cartId);
      let lines = [...state.lines];
      for (const { lineId, quantity } of updates) {
        checkQuantity(quantity, true);
        const key = lineKey(lineId);
        if (!lines.some(([k]) => k === key)) {
          throw new CartError("That item is no longer in your cart.", "LINE_NOT_FOUND");
        }
        lines =
          quantity === 0
            ? lines.filter(([k]) => k !== key)
            : lines.map(([k, q]) => [k, k === key ? quantity : q]);
      }
      return commit(await load(), state, { ...state, lines });
    },
    async removeLines(cartId, lineIds) {
      const state = stateOf(cartId);
      const drop = new Set(lineIds.map(lineKey));
      return build(await load(), { ...state, lines: state.lines.filter(([v]) => !drop.has(v)) });
    },
    async updateNote(cartId, note) {
      const before = stateOf(cartId);
      return commit(await load(), before, { ...before, note: note.slice(0, 1000) });
    },
  };
}
