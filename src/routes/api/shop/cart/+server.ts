import { json } from "@sveltejs/kit";
import * as env from "$app/env/private";
import { takeCartSlot } from "$lib/server/leadLimit";
import { pickCommerce } from "$lib/server/shop";
import { MAX_CART_ID } from "$lib/shop/carried-cart";
import { CartError, type Cart } from "$lib/shop/types";
import type { RequestHandler } from "./$types";

// The browser's one door to the cart. It never talks to Shopify itself: this
// route holds the private token, so the site's CSP gains no Shopify host and
// the hand-off is a plain `location.assign(cart.checkoutUrl)` (a form posted
// here and redirected would trip `form-action 'self'`).
export const prerender = false;

// A Shopify cart id is about 100 characters; a fixture cart carries its lines
// and note inside its id, up to MAX_CART_ID (fixture.ts refuses a change that
// would pass it). Line and variant ids stay short.
const MAX_ID = 300;
// The whole request, every Storefront call in it, inside Netlify's 10s limit.
const REQUEST_BUDGET_MS = 8000;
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
  typeof v === "string" &&
  v.length > 0 &&
  v.length <= (v.startsWith("gid://") ? MAX_ID : MAX_CART_ID);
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
  // Before any parsing: a client making changes faster than a person could is
  // asked to wait, and keeps its cart (#406). No address, no limit.
  let ip: string | null = null;
  try {
    ip = getClientAddress();
  } catch {
    ip = null;
  }
  if (ip && !takeCartSlot(ip)) {
    return json(
      {
        error: {
          code: "RATE_LIMITED",
          message: "That's a lot of changes at once. Please wait a few minutes and try again.",
        },
      },
      { status: 429, headers: { "cache-control": "no-store" } },
    );
  }
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    raw = null;
  }
  // A cart id the route will not take is named apart from other bad requests:
  // it is the one refusal after which the browser should forget its saved cart.
  const cartId = (raw as { cartId?: unknown } | null)?.cartId;
  if (cartId !== undefined && !isCartId(cartId)) {
    return json({ error: { code: "BAD_CART_ID", message: "Bad request." } }, { status: 400 });
  }
  const action = parse(raw);
  if (!action)
    return json({ error: { code: "BAD_REQUEST", message: "Bad request." } }, { status: 400 });

  const shop = pickCommerce(env, {
    fetch,
    signal: AbortSignal.timeout(REQUEST_BUDGET_MS),
  });
  const reply = (cart: Cart | null, extra: Record<string, unknown> = {}) =>
    json(
      { cart, checkoutOpen: shop.checkoutOpen, ...extra },
      { headers: { "cache-control": "no-store" } },
    );

  try {
    switch (action.action) {
      case "get":
        return reply(await shop.getCart(action.cartId));
      case "add": {
        const line = { variantId: action.variantId, quantity: action.quantity };
        // A cart that has expired since the visitor last came by starts afresh.
        const existing = action.cartId ? await shop.getCart(action.cartId) : null;
        if (existing) return reply(await shop.addLines(existing.id, [line]));
        // `replaced` tells the browser its saved cart is gone, so a note that
        // failed on it is not sent to the new one (review round 8).
        return reply(await shop.createCart([line]), action.cartId ? { replaced: true } : {});
      }
      case "update":
      case "remove":
      case "note": {
        // A cart that has expired (Shopify drops idle carts) answers with no
        // cart, so the browser forgets it instead of showing a dead one.
        const existing = await shop.getCart(action.cartId);
        if (!existing) {
          return json(
            {
              error: {
                code: "CART_NOT_FOUND",
                message: "Your cart had expired. Please try again.",
              },
              cart: null,
              checkoutOpen: shop.checkoutOpen,
            },
            { status: 409, headers: { "cache-control": "no-store" } },
          );
        }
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
    // A Shopify cart id carries its secret key; never let one reach the logs.
    const detail = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    console.error("[shop] cart request failed:", detail.replace(/gid:\/\/\S+/g, "gid://…"));
    return json(
      {
        error: { code: "UNAVAILABLE", message: "The shop couldn't be reached. Please try again." },
      },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
};
