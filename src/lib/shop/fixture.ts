import { FIXTURE_PRODUCTS } from "./fixture-products";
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

// The shop with no store behind it. Products come from fixture-products.ts.
// A cart is carried entirely in its own id ("fixture:" + base64url JSON), so it
// needs no server memory and survives a Netlify function's cold start; every
// change returns a cart with a new id, which the browser keeps.

const PREFIX = "fixture:";
const MAX_QUANTITY = 99;

interface State {
  lines: [variantId: string, quantity: number][];
  note: string;
}

function encode(state: State): string {
  return PREFIX + Buffer.from(JSON.stringify(state)).toString("base64url");
}

function decode(cartId: string): State | null {
  if (!cartId.startsWith(PREFIX)) return null;
  try {
    const raw = JSON.parse(Buffer.from(cartId.slice(PREFIX.length), "base64url").toString("utf8"));
    if (!raw || !Array.isArray(raw.lines) || typeof raw.note !== "string") return null;
    const lines = raw.lines.filter(
      (l: unknown): l is [string, number] =>
        Array.isArray(l) &&
        typeof l[0] === "string" &&
        Number.isInteger(l[1]) &&
        l[1] > 0 &&
        l[1] <= MAX_QUANTITY,
    );
    return { lines, note: raw.note.slice(0, 1000) };
  } catch {
    return null;
  }
}

function findVariant(products: Product[], variantId: string) {
  for (const product of products) {
    const variant = product.variants.find((v) => v.id === variantId);
    if (variant) return { product, variant };
  }
  return null;
}

function checkQuantity(quantity: number, allowZero: boolean) {
  if (!Number.isInteger(quantity) || quantity < (allowZero ? 0 : 1) || quantity > MAX_QUANTITY) {
    throw new CartError("That quantity can't be added.", "INVALID_QUANTITY");
  }
}

export function createFixtureAdapter(products: Product[] = FIXTURE_PRODUCTS): CommerceAdapter {
  function build(state: State): Cart {
    const lines: CartLine[] = [];
    for (const [variantId, quantity] of state.lines) {
      const found = findVariant(products, variantId);
      if (!found) continue; // a product removed from the file drops out of old carts
      const { product, variant } = found;
      lines.push({
        id: `fixture-line:${variantId}`,
        quantity,
        variantId,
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
      checkoutUrl: null,
    };
  }

  function stateOf(cartId: string): State {
    const state = decode(cartId);
    if (!state) throw new CartError("Your cart could not be found.", "CART_NOT_FOUND");
    return state;
  }

  function add(state: State, inputs: LineInput[]): State {
    const lines = state.lines.map(([v, q]) => [v, q] as [string, number]);
    for (const { variantId, quantity } of inputs) {
      checkQuantity(quantity, false);
      const found = findVariant(products, variantId);
      if (!found) throw new CartError("That item isn't in the shop.", "NOT_FOUND");
      if (!found.variant.availableForSale) {
        throw new CartError(`${found.product.title} is sold out.`, "SOLD_OUT");
      }
      const existing = lines.find(([v]) => v === variantId);
      if (existing) existing[1] = Math.min(existing[1] + quantity, MAX_QUANTITY);
      else lines.push([variantId, quantity]);
    }
    return { ...state, lines };
  }

  return {
    kind: "fixture",
    checkoutOpen: false,
    async listProducts() {
      return products;
    },
    async getProduct(handle) {
      return products.find((p) => p.handle === handle) ?? null;
    },
    async createCart(lines) {
      return build(add({ lines: [], note: "" }, lines));
    },
    async getCart(cartId) {
      const state = decode(cartId);
      return state ? build(state) : null;
    },
    async addLines(cartId, lines) {
      return build(add(stateOf(cartId), lines));
    },
    async updateLines(cartId, updates: LineUpdate[]) {
      const state = stateOf(cartId);
      let lines = [...state.lines];
      for (const { lineId, quantity } of updates) {
        checkQuantity(quantity, true);
        const variantId = lineId.replace(/^fixture-line:/, "");
        if (!lines.some(([v]) => v === variantId)) {
          throw new CartError("That item is no longer in your cart.", "LINE_NOT_FOUND");
        }
        lines =
          quantity === 0
            ? lines.filter(([v]) => v !== variantId)
            : lines.map(([v, q]) => [v, v === variantId ? quantity : q]);
      }
      return build({ ...state, lines });
    },
    async removeLines(cartId, lineIds) {
      const state = stateOf(cartId);
      const drop = new Set(lineIds.map((id) => id.replace(/^fixture-line:/, "")));
      return build({ ...state, lines: state.lines.filter(([v]) => !drop.has(v)) });
    },
    async updateNote(cartId, note) {
      return build({ ...stateOf(cartId), note: note.slice(0, 1000) });
    },
  };
}
