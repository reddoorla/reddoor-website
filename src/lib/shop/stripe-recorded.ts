// Stripe API responses as Stripe's reference shows them (API 2026-11-18.endive,
// read 2026-12-07), used to test the Stripe adapter with no Stripe account
// (the brief allows none, test mode included). Each one says where it came
// from:
//
//  [shaped]  the reference page's example object, with the fields we read
//            filled in for the shop's products (types and nullability from the
//            field reference): docs.stripe.com/api/products/object,
//            /api/prices/object, /api/checkout/sessions/object;
//  [built]   no page has the example, so it is built from the field reference.
//
// Money is an integer in cents (`unit_amount: 2000` is $20.00), currency
// lowercase.

export const PRICE_CARDS = "price_1QcArDs2000aBcDeFgHiJkLm";
export const PRICE_POSTER = "price_1QcPoSt2500aBcDeFgHiJkLm";
export const PRICE_DOOR = "price_1QcDoOr4000aBcDeFgHiJkLm";
export const PRICE_RETIRED = "price_1QcOlDh1500aBcDeFgHiJkLm";
export const PRICE_INVOICE = "price_1QcInVc0100aBcDeFgHiJkLm";

function price(id: string, product: string, unitAmount: number, extra: object = {}) {
  return {
    id,
    object: "price",
    active: true,
    billing_scheme: "per_unit",
    created: 1765100000,
    currency: "usd",
    custom_unit_amount: null,
    livemode: false,
    lookup_key: null,
    metadata: {},
    nickname: null,
    product,
    recurring: null,
    tax_behavior: "unspecified",
    tiers_mode: null,
    transform_quantity: null,
    type: "one_time",
    unit_amount: unitAmount,
    unit_amount_decimal: String(unitAmount),
    ...extra,
  };
}

function product(id: string, name: string, defaultPrice: object | null, extra: object = {}) {
  return {
    id,
    object: "product",
    active: true,
    created: 1765100000,
    default_price: defaultPrice,
    description: null,
    images: [],
    livemode: false,
    marketing_features: [],
    metadata: {},
    name,
    package_dimensions: null,
    shippable: true,
    statement_descriptor: null,
    tax_code: null,
    unit_label: null,
    updated: 1765100000,
    url: null,
    ...extra,
  };
}

/** [shaped] GET /v1/products?active=true&expand[]=data.default_price, newest first. */
export const PRODUCTS_PAGE = {
  object: "list",
  url: "/v1/products",
  has_more: false,
  data: [
    // A product whose price was archived: listed by Stripe, never by the shop.
    product(
      "prod_RetiredPrice",
      "Old Sticker",
      price(PRICE_RETIRED, "prod_RetiredPrice", 1500, { active: false }),
      { metadata: { shop: "true" } },
    ),
    // Marked sold out by metadata: listed, but can't be bought.
    product("prod_TheRedDoor", "The Red Door", price(PRICE_DOOR, "prod_TheRedDoor", 4000), {
      metadata: { shop: "true", handle: "the-red-door", sold_out: "true" },
    }),
    product("prod_DoorPoster", "Door Poster Print", price(PRICE_POSTER, "prod_DoorPoster", 2500), {
      metadata: { shop: "true", handle: "door-poster-print" },
    }),
    product(
      "prod_PlayingCards",
      "Reddoor Playing Cards",
      price(PRICE_CARDS, "prod_PlayingCards", 2000),
      {
        description: "Custom and one-of-a-kind playing cards.",
        images: ["https://files.stripe.com/links/MDB8YWNjdF8xcards"],
        metadata: { shop: "true", handle: "reddoor-playing-cards" },
      },
    ),
    // Not tagged for the shop: a Product the account uses for an invoice.
    // Active, one-time, USD, and still never the shop's to sell.
    product(
      "prod_DesignServices",
      "Design Services",
      price(PRICE_INVOICE, "prod_DesignServices", 100),
    ),
  ],
};

/**
 * [built] An inactive product, as `active=true` would leave it out but a list
 * without the filter (or a stale cart) would meet it: the shop must never sell
 * it.
 */
export const INACTIVE_PRODUCT = product(
  "prod_Discontinued",
  "Discontinued Mug",
  price("price_1QcMuGg1800aBcDeFgHiJkLm", "prod_Discontinued", 1800),
  { active: false, metadata: { shop: "true", handle: "mug" } },
);

export const SESSION_ID = "cs_test_a1B2c3D4e5F6g7H8i9J0kLmNoPqRsTuVwXyZ";

/** [shaped] POST /v1/checkout/sessions with ui_mode=elements: the fields we read. */
export const SESSION_CREATED = {
  id: SESSION_ID,
  object: "checkout.session",
  client_secret: `${SESSION_ID}_secret_fidwbEhqYWAnPCd3dWxxYmxsZmxsYGJk`,
  mode: "payment",
  ui_mode: "elements",
  status: "open",
  payment_status: "unpaid",
  amount_subtotal: 6500,
  amount_total: 7000,
  currency: "usd",
};

export const PAYMENT_INTENT = "pi_3QcPaYiNt0aBcDeFgHiJkLm";

/** [shaped] GET /v1/checkout/sessions/{id}?expand[]=line_items once paid. */
export const SESSION_COMPLETE = {
  id: SESSION_ID,
  object: "checkout.session",
  mode: "payment",
  ui_mode: "elements",
  status: "complete",
  payment_status: "paid",
  livemode: false,
  payment_intent: PAYMENT_INTENT,
  amount_subtotal: 6500,
  amount_total: 7000,
  currency: "usd",
  customer_email: null,
  customer_details: {
    address: null,
    email: "buyer@example.com",
    name: "Ada Lovelace",
    phone: null,
    tax_exempt: "none",
    tax_ids: [],
  },
  collected_information: {
    shipping_details: {
      name: "Ada Lovelace",
      address: {
        city: "Los Angeles",
        country: "US",
        line1: "123 Main St",
        line2: "Suite 4",
        postal_code: "90012",
        state: "CA",
      },
    },
  },
  shipping_cost: {
    amount_subtotal: 500,
    amount_tax: 0,
    amount_total: 500,
    shipping_rate: "shr_1QcFlat",
  },
  total_details: { amount_discount: 0, amount_shipping: 500, amount_tax: 0 },
  metadata: { note: "Gift wrap, please" },
  line_items: {
    object: "list",
    has_more: false,
    url: `/v1/checkout/sessions/${SESSION_ID}/line_items`,
    data: [
      {
        id: "li_1",
        object: "item",
        amount_subtotal: 4000,
        amount_total: 4000,
        currency: "usd",
        description: "Reddoor Playing Cards",
        quantity: 2,
        price: { id: PRICE_CARDS, object: "price", unit_amount: 2000, currency: "usd" },
      },
      {
        id: "li_2",
        object: "item",
        amount_subtotal: 2500,
        amount_total: 2500,
        currency: "usd",
        description: "Door Poster Print",
        quantity: 1,
        price: { id: PRICE_POSTER, object: "price", unit_amount: 2500, currency: "usd" },
      },
    ],
  },
};

/**
 * [built] SESSION_COMPLETE with Stripe Tax on at 9%: each line carries its tax
 * (360 on the cards, 225 on the poster, the shipping untaxed), so the total is
 * 6500 + 500 + 585. No page shows a tax-on session, and this is not a recorded
 * one: it is built from the field reference (a line's amount_total is after
 * tax; amount_subtotal is before it; total_details.amount_tax sums the tax).
 */
export const SESSION_TAXED = {
  ...SESSION_COMPLETE,
  amount_total: 7585,
  total_details: { amount_discount: 0, amount_shipping: 500, amount_tax: 585 },
  line_items: {
    ...SESSION_COMPLETE.line_items,
    data: [
      {
        ...SESSION_COMPLETE.line_items.data[0],
        amount_subtotal: 4000,
        amount_tax: 360,
        amount_total: 4360,
      },
      {
        ...SESSION_COMPLETE.line_items.data[1],
        amount_subtotal: 2500,
        amount_tax: 225,
        amount_total: 2725,
      },
    ],
  },
};

/** [shaped] A `checkout.session.completed` event (snapshot payload). */
export function completedEvent(object: object = { ...SESSION_COMPLETE, line_items: undefined }) {
  return {
    id: "evt_1QcEvEnT0aBcDeFgHiJkLm",
    object: "event",
    api_version: "2026-11-18.endive",
    created: 1765130000,
    livemode: false,
    pending_webhooks: 1,
    type: "checkout.session.completed",
    data: { object },
  };
}

// Resend's answers to POST /emails, as its reference shows them
// (resend.com/docs/api-reference/emails/send-email and /errors, read
// 2026-12-14). No test reaches Resend.

/** [shaped] 200: the email was accepted. */
export const RESEND_SENT = { id: "49a3999c-0ce1-4ea6-ab68-afcd6dc2e794" };

/** [built] An error body: `name` is the error's type in the errors reference. */
export const RESEND_ERROR = {
  statusCode: 500,
  name: "application_error",
  message: "An unexpected error occurred.",
};
