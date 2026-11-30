import { json } from "@sveltejs/kit";
import * as env from "$app/env/private";
import { pickCommerce } from "$lib/server/shop";
import { CartError, type Cart } from "$lib/shop/types";
import type { RequestHandler } from "./$types";

// The browser's one door to the cart. It never talks to Shopify itself: this
// route holds the private token, so the site's CSP gains no Shopify host and
// the hand-off is a plain `location.assign(cart.checkoutUrl)` (a form posted
// here and redirected would trip `form-action 'self'`).
export const prerender = false;

// A Shopify id is about 100 characters. A fixture cart carries its lines and
// note inside its id, which reaches about 1,600 for every product and a full
// note; 4096 leaves room. Line and variant ids stay short.
const MAX_CART_ID = 4096;
const MAX_ID = 300;
const MAX_NOTE = 1000;

type Action =
  | { action: "get"; cartId: string }
  | { action: "add"; cartId?: string; variantId: string; quantity: number }
  | { action: "update"; cartId: string; lineId: string; quantity: number }
  | { action: "remove"; cartId: string; lineId: string }
  | { action: "note"; cartId: string; note: string };

const isId = (v: unknown): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= MAX_ID;
const isCartId = (v: unknown): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= MAX_CART_ID;
const isQty = (v: unknown, min: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= 99;

function parse(raw: unknown): Action | null {
  if (!raw || typeof raw !== "object") return null;
  const b = raw as Record<string, unknown>;
  switch (b.action) {
    case "get":
      return isCartId(b.cartId) ? { action: "get", cartId: b.cartId } : null;
    case "add":
      if (!isId(b.variantId) || !isQty(b.quantity, 1)) return null;
      if (b.cartId !== undefined && !isCartId(b.cartId)) return null;
      return { action: "add", cartId: b.cartId, variantId: b.variantId, quantity: b.quantity };
    case "update":
      return isCartId(b.cartId) && isId(b.lineId) && isQty(b.quantity, 0)
        ? { action: "update", cartId: b.cartId, lineId: b.lineId, quantity: b.quantity }
        : null;
    case "remove":
      return isCartId(b.cartId) && isId(b.lineId)
        ? { action: "remove", cartId: b.cartId, lineId: b.lineId }
        : null;
    case "note":
      return isCartId(b.cartId) && typeof b.note === "string" && b.note.length <= MAX_NOTE
        ? { action: "note", cartId: b.cartId, note: b.note }
        : null;
    default:
      return null;
  }
}

export const POST: RequestHandler = async ({ request, fetch, getClientAddress }) => {
  let action: Action | null;
  try {
    action = parse(await request.json());
  } catch {
    action = null;
  }
  if (!action)
    return json({ error: { code: "BAD_REQUEST", message: "Bad request." } }, { status: 400 });

  let buyerIp: string | undefined;
  try {
    buyerIp = getClientAddress();
  } catch {
    buyerIp = undefined;
  }
  const shop = pickCommerce(env, { fetch, buyerIp });
  const reply = (cart: Cart | null) =>
    json({ cart, checkoutOpen: shop.checkoutOpen }, { headers: { "cache-control": "no-store" } });

  try {
    switch (action.action) {
      case "get":
        return reply(await shop.getCart(action.cartId));
      case "add": {
        const line = { variantId: action.variantId, quantity: action.quantity };
        // A cart that has expired since the visitor last came by starts afresh.
        const existing = action.cartId ? await shop.getCart(action.cartId) : null;
        return reply(
          existing ? await shop.addLines(existing.id, [line]) : await shop.createCart([line]),
        );
      }
      case "update":
      case "remove":
      case "note": {
        // A cart that has expired (Shopify drops idle carts) answers with no
        // cart, so the browser forgets it instead of showing a dead one.
        const existing = await shop.getCart(action.cartId);
        if (!existing) return reply(null);
        if (action.action === "update") {
          return reply(
            await shop.updateLines(existing.id, [
              { lineId: action.lineId, quantity: action.quantity },
            ]),
          );
        }
        if (action.action === "remove") {
          return reply(await shop.removeLines(existing.id, [action.lineId]));
        }
        return reply(await shop.updateNote(existing.id, action.note));
      }
    }
  } catch (err) {
    if (err instanceof CartError) {
      return json(
        {
          error: { code: err.code, message: err.message },
          cart: err.cart ?? null,
          checkoutOpen: shop.checkoutOpen,
        },
        { status: 409, headers: { "cache-control": "no-store" } },
      );
    }
    console.error("[shop] cart request failed:", err);
    return json(
      {
        error: { code: "UNAVAILABLE", message: "The shop couldn't be reached. Please try again." },
      },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
};
