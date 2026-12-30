import { createCarriedCartAdapter } from "./carried-cart";
import { fromCents } from "./money";
import type { Cart, CommerceAdapter, Product, ShopImage } from "./types";

// Stripe as the shop's back end (P1-139, the operator 12-07: "convert to
// stripe-only for now, especially since we can control the ui"). Stripe has
// Products and Prices but no cart and no stock count, so:
//
//  - The catalogue is the account's active Products tagged for the shop
//    (`metadata.shop = "true"`), each with its default Price (one-time, USD).
//    The tag is opt-in because the Stripe account also takes Reddoor's
//    invoices: a Product made for an invoice must never appear for sale here
//    because nobody remembered to hide it (the operator, 12-14). A Product's
//    `active` flag also takes it out of the shop; `metadata.sold_out = "true"`
//    keeps it listed but unbuyable, as the fixture shop's Red Door is.
//  - The cart is ours, carried in its own id (carried-cart.ts). It holds
//    Product ids and quantities only (#430); every read re-prices each one
//    from its Product's current default Price.
//  - Paying is a Checkout Session in `ui_mode: "elements"`, whose line items
//    name Stripe Price ids, so the amount charged is Stripe's own Price and
//    never a figure the browser sent.
//
// Every call is made from our server with the secret key; the browser only
// ever sees a session's client secret and the publishable key.

import { STRIPE_API_VERSION } from "./stripe-js";

const API = "https://api.stripe.com";
/** Stripe lists at most 100 per page; the shop sells a handful of things. */
const PAGE = 100;
const MAX_PAGES = 5;

export interface StripeConfig {
  /** The secret key (sk_live_… or sk_test_…), server-side only. */
  secretKey: string;
  fetch?: typeof globalThis.fetch;
  /** One deadline for every call this client makes; else 8s per call. */
  signal?: AbortSignal;
}

/** A Stripe API error, with Stripe's own code when it sent one. */
export class StripeError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "StripeError";
  }
}

type Params = [key: string, value: string | number | boolean][];

/* eslint-disable @typescript-eslint/no-explicit-any -- Stripe's JSON, checked field by field below */
type Json = any;

export function createStripeClient(config: StripeConfig) {
  const doFetch = config.fetch ?? globalThis.fetch;
  return async function request(
    method: "GET" | "POST",
    path: string,
    params: Params = [],
  ): Promise<Json> {
    const form = new URLSearchParams(params.map(([k, v]) => [k, String(v)]));
    const url = method === "GET" && params.length ? `${API}${path}?${form}` : `${API}${path}`;
    const res = await doFetch(url, {
      method,
      headers: {
        authorization: `Bearer ${config.secretKey}`,
        "stripe-version": STRIPE_API_VERSION,
        ...(method === "POST" ? { "content-type": "application/x-www-form-urlencoded" } : {}),
      },
      body: method === "POST" ? form.toString() : undefined,
      signal: config.signal ?? AbortSignal.timeout(8000),
    });
    if (res.ok) {
      // A body cut off (the deadline firing mid-read) or unreadable is a
      // failed call, never an empty answer (review round 9).
      return (await res.json()) as Json;
    }
    // Stripe's message never carries the key; the request id helps support.
    const err = (await res.json().catch(() => null))?.error ?? {};
    throw new StripeError(
      `Stripe ${method} ${path} answered ${res.status}: ${err.message ?? "no message"}`,
      res.status,
      err.code,
    );
  };
}

export type StripeRequest = ReturnType<typeof createStripeClient>;

function image(url: unknown, title: string): ShopImage | null {
  if (typeof url !== "string" || !url.startsWith("https://")) return null;
  // Stripe keeps only the URL; the tiles size images by CSS, as Shopify's
  // images with no recorded size already are.
  return { url, altText: title, width: 0, height: 0 };
}

/**
 * A Stripe Product, with its default Price expanded, as one of the shop's
 * products; null when it can't be sold here at all (inactive, not tagged
 * `metadata.shop = "true"`, no usable price), so it never reaches a page or a
 * cart.
 */
export function mapStripeProduct(node: Json): Product | null {
  if (!node || node.object !== "product" || node.active !== true) return null;
  const price = node.default_price;
  if (!price || typeof price !== "object" || price.active !== true) return null;
  if (price.type !== "one_time" || !Number.isInteger(price.unit_amount)) return null;
  // The cart totals in USD (carried-cart.ts); a price in another currency
  // would be added to dollars as if it were dollars.
  if (String(price.currency).toLowerCase() !== "usd") return null;
  const title = String(node.name ?? "");
  const metadata = (node.metadata ?? {}) as Record<string, string>;
  // Opt-in: an untagged Product is the account's other business, not the shop's.
  if (metadata.shop?.trim() !== "true") return null;
  const handle = metadata.handle?.trim() || String(node.id);
  const available = metadata.sold_out !== "true";
  const money = fromCents(price.unit_amount, "USD");
  return {
    handle,
    title,
    description: String(node.description ?? ""),
    images: ((node.images ?? []) as unknown[])
      .map((url) => image(url, title))
      .filter((i): i is ShopImage => !!i),
    price: money,
    availableForSale: available,
    variants: [
      {
        id: String(price.id),
        // A cart keeps the Product, not the Price: re-pricing gives the
        // Product a new default Price, and the line follows it (#430).
        key: String(node.id),
        title: "Default Title",
        availableForSale: available,
        price: money,
      },
    ],
  };
}

/** Every active Product tagged for the shop with a usable default Price, oldest first. */
export async function loadStripeProducts(request: StripeRequest): Promise<Product[]> {
  const products: Product[] = [];
  let after: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const params: Params = [
      ["active", "true"],
      ["limit", PAGE],
      ["expand[]", "data.default_price"],
    ];
    if (after) params.push(["starting_after", after]);
    const list = await request("GET", "/v1/products", params);
    const data: Json[] = Array.isArray(list?.data) ? list.data : [];
    for (const node of data) {
      const product = mapStripeProduct(node);
      if (product) products.push(product);
    }
    if (!list?.has_more || !data.length) break;
    after = String(data[data.length - 1].id);
  }
  // Stripe lists newest first; the shop shows them in the order they were made.
  products.reverse();
  // Two products given one handle: the first keeps it, the other its id.
  const seen = new Set<string>();
  for (const p of products) {
    if (seen.has(p.handle)) p.handle = p.variants[0].id;
    seen.add(p.handle);
  }
  return products;
}

export function createStripeAdapter(config: StripeConfig): CommerceAdapter {
  const request = createStripeClient(config);
  // One catalogue read per adapter, which lives for one request: a cart change
  // reads the cart and then changes it, and both see the same prices.
  let catalogue: Promise<Product[]> | undefined;
  return createCarriedCartAdapter({
    kind: "stripe",
    checkoutOpen: true,
    checkoutUrl: "/shop/checkout",
    prefix: "stripe:",
    linePrefix: "stripe-line:",
    loadProducts: () => {
      catalogue ??= loadStripeProducts(request).catch((err) => {
        catalogue = undefined;
        throw err;
      });
      return catalogue;
    },
  });
}

export interface SessionOptions {
  /** The thank-you page; Stripe puts the session id where `{CHECKOUT_SESSION_ID}` is. */
  returnUrl: string;
  /** The flat per-order rate, a Shipping Rate id (shr_…). */
  shippingRate: string;
  /** Stripe Tax; off until the operator decides on it (0.5% a sale). */
  automaticTax: boolean;
}

/**
 * The Checkout Session for a cart the server has just rebuilt from Stripe.
 * Line items are Price ids and quantities only: Stripe prices the order from
 * its own Prices, so nothing the browser holds can change what is charged.
 * Throws when the cart holds nothing that can be bought.
 */
export function checkoutSessionParams(cart: Cart, opts: SessionOptions): Params {
  const lines = cart.lines.filter((l) => l.availableForSale && l.quantity > 0);
  if (!lines.length || lines.length !== cart.lines.length) {
    throw new Error("The cart has nothing that can be bought, or holds a sold-out line.");
  }
  const params: Params = [
    ["mode", "payment"],
    ["ui_mode", "elements"],
    ["return_url", opts.returnUrl],
    ["shipping_options[0][shipping_rate]", opts.shippingRate],
    ["shipping_address_collection[allowed_countries][0]", "US"],
    ["automatic_tax[enabled]", opts.automaticTax],
    // Every session in USD: the thank-you page shows dollars and refuses any
    // other currency, so Stripe's local-currency conversion stays off
    // (review round 9).
    ["adaptive_pricing[enabled]", false],
  ];
  lines.forEach((line, i) => {
    params.push([`line_items[${i}][price]`, line.variantId]);
    params.push([`line_items[${i}][quantity]`, line.quantity]);
  });
  // The order note, for whoever packs the order; Stripe caps a value at 500.
  if (cart.note.trim()) params.push(["metadata[note]", cart.note.trim().slice(0, 500)]);
  return params;
}

export async function createCheckoutSession(
  request: StripeRequest,
  cart: Cart,
  opts: SessionOptions,
): Promise<{ id: string; clientSecret: string }> {
  const session = await request("POST", "/v1/checkout/sessions", checkoutSessionParams(cart, opts));
  if (typeof session?.client_secret !== "string" || typeof session?.id !== "string") {
    throw new StripeError("Stripe returned a session with no client secret.", 502);
  }
  return { id: session.id, clientSecret: session.client_secret };
}

/** What the thank-you page shows: the order as Stripe recorded it. */
export interface PaidOrder {
  /** A short number to quote: the session id's last eight characters. */
  number: string;
  paid: boolean;
  email: string;
  lines: { description: string; quantity: number; total: string }[];
  subtotal: string;
  shipping: string;
  tax: string;
  total: string;
  shippingAddress: string[];
}

const usd = (cents: unknown) => fromCents(Number.isInteger(cents) ? (cents as number) : 0, "USD");

export function mapPaidOrder(session: Json): PaidOrder | null {
  if (!session || session.object !== "checkout.session") return null;
  if (session.status !== "complete") return null;
  // No total from Stripe is no order to show, never a "$0.00" (review round 4).
  if (!Number.isInteger(session.amount_total)) return null;
  // Amounts are shown as dollars: a session settled in another currency
  // (Adaptive Pricing) is not shown as if it were (review round 8).
  if (String(session.currency).toLowerCase() !== "usd") return null;
  const details =
    session.collected_information?.shipping_details ?? session.shipping_details ?? null;
  const a = details?.address ?? {};
  const cityLine = [a.city, [a.state, a.postal_code].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");
  return {
    number: String(session.id).slice(-8).toUpperCase(),
    paid: session.payment_status === "paid",
    email: String(session.customer_details?.email ?? session.customer_email ?? ""),
    lines: ((session.line_items?.data ?? []) as Json[]).map((l) => ({
      description: String(l.description ?? ""),
      quantity: Number(l.quantity ?? 0),
      // Before tax, as the subtotal is: amount_total adds the line's tax (#461).
      total: usd(l.amount_subtotal).amount,
    })),
    subtotal: usd(session.amount_subtotal).amount,
    shipping: usd(session.total_details?.amount_shipping ?? session.shipping_cost?.amount_total)
      .amount,
    tax: usd(session.total_details?.amount_tax).amount,
    total: usd(session.amount_total).amount,
    shippingAddress: [details?.name, a.line1, a.line2, cityLine, a.country].filter(
      (s): s is string => typeof s === "string" && s.trim() !== "",
    ),
  };
}

/**
 * What whoever packs the order needs on top of the thank-you page's order
 * (the order email). Kept apart from PaidOrder, which is sent to the buyer's
 * browser as page data: the payment's dashboard link has no business there.
 */
export interface PackingOrder extends PaidOrder {
  /** The buyer's order note (`metadata.note`), or "". */
  note: string;
  /** The payment in Stripe's dashboard, or null when the session names none. */
  paymentUrl: string | null;
  /** A test-mode order: nothing was paid and there is nothing to send. */
  test: boolean;
}

/**
 * A Checkout Session the shop made: one-time payment, on our own pages
 * (`checkoutSessionParams`). The Stripe account also takes Reddoor's invoices,
 * so a paid session can be a Payment Link or a subscription that has nothing
 * to pack; the catalogue opts in by tag for the same reason.
 *
 * Only for a session read through this file's client, at STRIPE_API_VERSION.
 * Stripe names `ui_mode` by API version: the same shop session is "elements"
 * here and "custom" in a webhook event, because the live endpoint is on the
 * account's default version, 2018-02-05 (measured 12-14 on order #XITAU3ZD).
 * Judged on the event, every real order would read as not the shop's.
 */
export function isShopSession(session: Json): boolean {
  return session?.mode === "payment" && session?.ui_mode === "elements";
}

export function mapPackingOrder(session: Json): PackingOrder | null {
  const order = mapPaidOrder(session);
  if (!order) return null;
  // The session carries its PaymentIntent as an id, or as the object when a
  // caller expanded it. The link is built from that id alone: no extra read,
  // so no permission beyond reading Checkout Sessions.
  const intent = session.payment_intent;
  const id = typeof intent === "string" ? intent : intent?.id;
  const test = session.livemode !== true;
  return {
    ...order,
    note: typeof session.metadata?.note === "string" ? session.metadata.note.trim() : "",
    paymentUrl:
      typeof id === "string" && /^pi_[A-Za-z0-9_]{6,200}$/.test(id)
        ? `https://dashboard.stripe.com/${test ? "test/" : ""}payments/${id}`
        : null,
    test,
  };
}

/**
 * A Checkout Session read from Stripe by id, with every line item when it is
 * complete; null when the id is not a session's or Stripe has no such session.
 */
async function readSession(request: StripeRequest, sessionId: string): Promise<Json | null> {
  if (!/^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(sessionId)) return null;
  try {
    const path = `/v1/checkout/sessions/${encodeURIComponent(sessionId)}`;
    const session = await request("GET", path);
    if (!session || session.status !== "complete") return session ?? null;
    // Expanding line_items gives Stripe's first ten; read them all instead.
    const data: Json[] = [];
    let after: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const params: Params = [["limit", PAGE]];
      if (after) params.push(["starting_after", after]);
      const list = await request("GET", `${path}/line_items`, params);
      const items: Json[] = Array.isArray(list?.data) ? list.data : [];
      data.push(...items);
      if (!list?.has_more || !items.length) break;
      after = String(items[items.length - 1].id);
    }
    return { ...session, line_items: { data } };
  } catch (err) {
    if (err instanceof StripeError && err.status === 404) return null;
    throw err;
  }
}

function orderFrom<T>(session: Json | null, map: (session: Json) => T | null): T | null {
  const order = map(session);
  // A finished session we can't read is not "no order": the buyer may have
  // paid, so it is a failed lookup, never "didn't go through" (review round 5).
  if (!order && session?.status === "complete") {
    throw new StripeError("A complete session carried no total.", 502);
  }
  return order;
}

/** The session behind a thank-you page, or null when it isn't a finished one. */
export async function getPaidOrder(
  request: StripeRequest,
  sessionId: string,
): Promise<PaidOrder | null> {
  return orderFrom(await readSession(request, sessionId), mapPaidOrder);
}

/**
 * The same order, read the same way, with what the order email adds; or
 * "not-shop" for a session the shop did not make, whatever else it holds (a
 * Payment Link in another currency is not a failed read).
 */
export async function getPackingOrder(
  request: StripeRequest,
  sessionId: string,
): Promise<PackingOrder | "not-shop" | null> {
  const session = await readSession(request, sessionId);
  if (session && !isShopSession(session)) return "not-shop";
  return orderFrom(session, mapPackingOrder);
}
