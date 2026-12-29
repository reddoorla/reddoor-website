import {
  CartError,
  type Cart,
  type CartLine,
  type CommerceAdapter,
  type Money,
  type Product,
  type ShopImage,
} from "./types";

// Shopify's Storefront API, called from our server with the private token, so
// no token reaches the browser and the site's CSP needs no Shopify host. The
// money Shopify sends is a decimal string in dollars ("20.0"); it is passed
// through as-is and only formatted at the edge.

export const STOREFRONT_API_VERSION = "2026-10";

export interface ShopifyConfig {
  /** "reddoor.myshopify.com"; a leading https:// or trailing slash is tolerated. */
  storeDomain: string;
  /** A private Storefront access token (Headless channel). */
  token: string;
  fetch?: typeof globalThis.fetch;
  /** A host other than the store's that checkout URLs may name (the checkout domain, if it differs). */
  checkoutHost?: string;
  /** The visitor's IP, which Shopify asks for on server-side buyer requests. */
  buyerIp?: string;
  /** One deadline for every call this adapter makes; else 8s per call. */
  signal?: AbortSignal;
}

const MONEY = "amount currencyCode";
const IMAGE = "url altText width height";

const CART = `
  id
  checkoutUrl
  totalQuantity
  note
  cost { subtotalAmount { ${MONEY} } }
  lines(first: 250) {
    edges {
      node {
        id
        quantity
        cost { totalAmount { ${MONEY} } }
        merchandise {
          ... on ProductVariant {
            id
            title
            availableForSale
            price { ${MONEY} }
            image { ${IMAGE} }
            product { handle title }
          }
        }
      }
    }
  }`;

const PRODUCT = `
  handle
  title
  description
  availableForSale
  priceRange { minVariantPrice { ${MONEY} } }
  images(first: 10) { edges { node { ${IMAGE} } } }
  variants(first: 50) {
    edges { node { id title availableForSale price { ${MONEY} } } }
  }`;

const RESULT = `userErrors { field message code } warnings { code message target }`;

const Q = {
  products: `query ShopProducts { products(first: 50) { edges { node { ${PRODUCT} } } } }`,
  product: `query ShopProduct($handle: String!) { product(handle: $handle) { ${PRODUCT} } }`,
  cart: `query ShopCart($id: ID!) { cart(id: $id) { ${CART} } }`,
  cartCreate: `mutation ShopCartCreate($input: CartInput!) { cartCreate(input: $input) { cart { ${CART} } ${RESULT} } }`,
  cartLinesAdd: `mutation ShopCartLinesAdd($cartId: ID!, $lines: [CartLineInput!]!) { cartLinesAdd(cartId: $cartId, lines: $lines) { cart { ${CART} } ${RESULT} } }`,
  cartLinesUpdate: `mutation ShopCartLinesUpdate($cartId: ID!, $lines: [CartLineUpdateInput!]!) { cartLinesUpdate(cartId: $cartId, lines: $lines) { cart { ${CART} } ${RESULT} } }`,
  cartLinesRemove: `mutation ShopCartLinesRemove($cartId: ID!, $lineIds: [ID!]!) { cartLinesRemove(cartId: $cartId, lineIds: $lineIds) { cart { ${CART} } ${RESULT} } }`,
  cartNoteUpdate: `mutation ShopCartNoteUpdate($cartId: ID!, $note: String!) { cartNoteUpdate(cartId: $cartId, note: $note) { cart { ${CART} } ${RESULT} } }`,
};

/* eslint-disable @typescript-eslint/no-explicit-any -- GraphQL JSON, checked field by field below */
type Json = any;

function image(node: Json): ShopImage | null {
  if (!node?.url) return null;
  return {
    url: String(node.url),
    altText: node.altText ?? "",
    width: node.width ?? 0,
    height: node.height ?? 0,
  };
}

function money(node: Json): Money {
  return { amount: String(node.amount), currencyCode: String(node.currencyCode) };
}

function mapProduct(node: Json): Product {
  return {
    handle: node.handle,
    title: node.title,
    description: node.description ?? "",
    availableForSale: !!node.availableForSale,
    price: money(node.priceRange.minVariantPrice),
    images: (node.images?.edges ?? [])
      .map((e: Json) => image(e.node))
      .filter((i: ShopImage | null): i is ShopImage => !!i),
    variants: (node.variants?.edges ?? []).map((e: Json) => ({
      id: e.node.id,
      title: e.node.title,
      availableForSale: !!e.node.availableForSale,
      price: money(e.node.price),
    })),
  };
}

function mapCart(node: Json, checkoutHosts: string[]): Cart {
  const lines: CartLine[] = (node.lines?.edges ?? [])
    .map((e: Json) => e.node)
    // A line Shopify zeroed because its product sold out stays in the cart at
    // quantity 0 (the cart-warnings guide); a visitor never sees it.
    .filter((l: Json) => l.quantity > 0 && l.merchandise?.id)
    .map((l: Json) => ({
      id: l.id,
      quantity: l.quantity,
      variantId: l.merchandise.id,
      variantTitle: l.merchandise.title,
      productHandle: l.merchandise.product.handle,
      productTitle: l.merchandise.product.title,
      image: image(l.merchandise.image),
      price: money(l.merchandise.price),
      lineTotal: money(l.cost.totalAmount),
      availableForSale: !!l.merchandise.availableForSale,
    }));
  return {
    id: node.id,
    lines,
    // The items on the lines read, so the count and the lines agree (#407).
    totalQuantity: lines.reduce((n, l) => n + l.quantity, 0),
    subtotal: money(node.cost.subtotalAmount),
    note: node.note ?? "",
    checkoutUrl: checkoutUrlOf(node.checkoutUrl, checkoutHosts),
  };
}

const STOCK_WARNINGS: Record<string, [code: string, message: string]> = {
  MERCHANDISE_OUT_OF_STOCK: ["SOLD_OUT", "That item has sold out."],
  MERCHANDISE_NOT_ENOUGH_STOCK: ["NOT_ENOUGH_STOCK", "There aren't that many left."],
};

/** What to tell the visitor about a line the change did not touch. */
const STOCK_NOTICES: Record<string, (title: string) => string> = {
  MERCHANDISE_OUT_OF_STOCK: (title) => `${title} sold out and was taken out of your cart.`,
  MERCHANDISE_NOT_ENOUGH_STOCK: (title) =>
    `Fewer of ${title} are left, so your cart now holds fewer.`,
};

const hostOf = (domain: string) =>
  domain
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "");

/**
 * The checkout URL when it is on the store's host or the configured checkout
 * host, else null: a URL on any other host is never handed to the visitor
 * (#407). Only the host is logged, never the URL, whose path carries the cart.
 */
function checkoutUrlOf(raw: unknown, hosts: string[]): string | null {
  if (typeof raw !== "string" || !raw) return null;
  let host: string;
  try {
    host = new URL(raw).host;
  } catch {
    console.error("[shop] checkout URL unreadable");
    return null;
  }
  if (hosts.includes(host)) return raw;
  console.error(`[shop] checkout URL on an unexpected host: ${host}`);
  return null;
}

export function createShopifyAdapter(config: ShopifyConfig): CommerceAdapter {
  const host = hostOf(config.storeDomain);
  const checkoutHosts = [host, config.checkoutHost && hostOf(config.checkoutHost)].filter(
    (h): h is string => !!h,
  );
  const endpoint = `https://${host}/api/${STOREFRONT_API_VERSION}/graphql.json`;
  const doFetch = config.fetch ?? globalThis.fetch;

  async function request(query: string, variables: Record<string, unknown> = {}): Promise<Json> {
    const headers: Record<string, string> = {
      "content-type": "application/json",
      "shopify-storefront-private-token": config.token,
    };
    if (config.buyerIp) headers["shopify-storefront-buyer-ip"] = config.buyerIp;
    const res = await doFetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({ query, variables }),
      // A slow Storefront API must not hold the function to Netlify's limit.
      signal: config.signal ?? AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`Shopify Storefront API answered ${res.status}`);
    const body = await res.json();
    if (body.errors?.length) {
      throw new Error(
        `Shopify Storefront API error: ${body.errors.map((e: Json) => e.message).join("; ")}`,
      );
    }
    return body.data;
  }

  /**
   * `touched` names the cart lines this change made or changed. Shopify checks
   * stock on every line, so a stock warning can name a line the visitor did not
   * touch (one that sold out while it sat in the cart); only a warning on a
   * touched line, or one naming no line, refuses the change.
   */
  async function mutate(
    name: keyof typeof Q,
    variables: Record<string, unknown>,
    touched: (rawLines: Json[]) => string[] = () => [],
  ): Promise<Cart> {
    const payload = (await request(Q[name], variables))[name];
    const [userError] = payload.userErrors ?? [];
    if (userError) {
      throw new CartError(userError.message, userError.code ?? "INVALID");
    }
    if (!payload.cart) throw new CartError("Your cart could not be found.", "CART_NOT_FOUND");
    let cart = mapCart(payload.cart, checkoutHosts);
    const rawLines: Json[] = (payload.cart.lines?.edges ?? []).map((e: Json) => e.node);
    const changed = new Set(touched(rawLines));
    const notices: string[] = [];
    let refused: [code: string, message: string] | null = null;
    for (const warning of payload.warnings ?? []) {
      const stock = STOCK_WARNINGS[warning.code];
      if (!stock) continue;
      if (!warning.target || changed.has(warning.target)) {
        refused = stock;
        break;
      }
      // Another line sold out or ran short while it sat in the cart: the
      // change stands, and the visitor is told what Shopify did (round 7).
      const title = rawLines.find((l) => l.id === warning.target)?.merchandise?.product?.title;
      notices.push(STOCK_NOTICES[warning.code](title ?? "An item"));
    }
    // Shopify keeps a line it zeroed, at quantity 0, until it is removed: take
    // it out now, so the cart Shopify holds is the one the visitor sees (#410).
    // The change's own notice or refusal stays; a failed clean-up is not the visitor's.
    const zeroed = rawLines.filter((l) => l.quantity === 0).map((l) => l.id);
    if (zeroed.length) {
      try {
        const removed = (
          await request(Q.cartLinesRemove, { cartId: payload.cart.id, lineIds: zeroed })
        ).cartLinesRemove;
        if (removed?.cart && !removed.userErrors?.length)
          cart = mapCart(removed.cart, checkoutHosts);
      } catch {
        // The cart without the line is what the visitor sees either way.
      }
    }
    if (refused) throw new CartError(refused[1], refused[0], cart);
    return notices.length ? { ...cart, notice: notices.join(" ") } : cart;
  }

  /** The lines, as Shopify returned them, that hold one of these variants. */
  const linesOf = (variantIds: string[]) => (rawLines: Json[]) =>
    rawLines.filter((l) => variantIds.includes(l.merchandise?.id)).map((l) => l.id);

  const isShopifyCart = (id: string) => id.startsWith("gid://shopify/Cart/");

  return {
    kind: "shopify",
    checkoutOpen: true,
    async listProducts() {
      const data = await request(Q.products);
      return data.products.edges.map((e: Json) => mapProduct(e.node));
    },
    async getProduct(handle) {
      const data = await request(Q.product, { handle });
      return data.product ? mapProduct(data.product) : null;
    },
    createCart(lines) {
      return mutate(
        "cartCreate",
        {
          input: {
            lines: lines.map((l) => ({ merchandiseId: l.variantId, quantity: l.quantity })),
          },
        },
        linesOf(lines.map((l) => l.variantId)),
      );
    },
    async getCart(cartId) {
      if (!isShopifyCart(cartId)) return null;
      const data = await request(Q.cart, { id: cartId });
      return data.cart ? mapCart(data.cart, checkoutHosts) : null;
    },
    addLines(cartId, lines) {
      return mutate(
        "cartLinesAdd",
        {
          cartId,
          lines: lines.map((l) => ({ merchandiseId: l.variantId, quantity: l.quantity })),
        },
        linesOf(lines.map((l) => l.variantId)),
      );
    },
    updateLines(cartId, lines) {
      return mutate(
        "cartLinesUpdate",
        { cartId, lines: lines.map((l) => ({ id: l.lineId, quantity: l.quantity })) },
        () => lines.map((l) => l.lineId),
      );
    },
    removeLines(cartId, lineIds) {
      return mutate("cartLinesRemove", { cartId, lineIds });
    },
    updateNote(cartId, note) {
      return mutate("cartNoteUpdate", { cartId, note });
    },
  };
}
