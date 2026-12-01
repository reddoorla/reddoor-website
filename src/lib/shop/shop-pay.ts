import type { Cart } from "./types";

// "Buy with Shop Pay" from a headless shop: Shopify's cart permalink with
// `payment=shop_pay`, which opens Shop Pay with the lines given
// (shopify.dev, "Create cart permalinks"). Hydrogen's ShopPayButton builds the
// same link. The permalink starts a new Shopify cart from these lines, so the
// cart's note does not go with it: Shop Pay is the express way out, and the
// note rides only the regular Checkout.

const VARIANT_GID = /^gid:\/\/shopify\/ProductVariant\/(\d+)$/;

/** A Shopify variant's numeric id, from its gid or as given; null for anything else. */
export function numericVariantId(id: string): string | null {
  if (/^\d+$/.test(id)) return id;
  return VARIANT_GID.exec(id)?.[1] ?? null;
}

/**
 * The Shop Pay permalink for the cart, or null when Shop Pay must not be
 * offered: no store connected, an empty cart, a sold-out line, or anything
 * that cannot be put in the link faithfully. The domain is the one Shopify's
 * own checkout URL is on, so it is never guessed.
 *
 * Null too while a cart change is still saving (`busy`): the cart here is the
 * last one the shop confirmed, so a link built mid-save would open Shop Pay
 * without the change the visitor just made. Checkout waits for the save;
 * Shop Pay is a plain link and cannot, so it is held until the save lands
 * (review round 1).
 */
export function shopPayUrl(cart: Cart | null, checkoutOpen: boolean, busy = false): string | null {
  if (busy || !checkoutOpen || !cart || cart.lines.length === 0 || !cart.checkoutUrl) return null;
  let origin: string;
  try {
    const checkout = new URL(cart.checkoutUrl);
    if (checkout.protocol !== "https:") return null;
    origin = checkout.origin;
  } catch {
    return null;
  }
  const items: string[] = [];
  for (const line of cart.lines) {
    const id = numericVariantId(line.variantId);
    if (!line.availableForSale || !id) return null;
    if (!Number.isInteger(line.quantity) || line.quantity < 1) return null;
    items.push(`${id}:${line.quantity}`);
  }
  return `${origin}/cart/${items.join(",")}?payment=shop_pay`;
}
