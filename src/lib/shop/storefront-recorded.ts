// Storefront API responses as Shopify's documentation shows them (version
// 2026-10, read 2026-11-30), used to test the Shopify adapter without a store.
// Each one says where it came from:
//
//  [copied]  the JSON is on the page named, verbatim apart from whitespace;
//  [shaped]  the page shows the wrapper and ids, and the fields our queries ask
//            for are filled in from the field reference (types, nullability);
//  [built]   no page has an example, so it is built from the field reference.
//
// Shopify's guide pages also carry older JSON with numeric money and
// `cost.total` keys; none of that is used here. In 2026-10 a `Decimal` is a
// string in major units: "20.0" is twenty dollars.

const CART_ID = "gid://shopify/Cart/hWN8vJv5sY3LtBqR2cXk7mZ1?key=6f1e2d3c4b5a69788796a5b4c3d2e1f0";
const LINE_CARDS =
  "gid://shopify/CartLine/0c5f7a4e-2b1d-4e8f-9a3c-6d2b8e1f4a7c?cart=hWN8vJv5sY3LtBqR2cXk7mZ1";
const LINE_POSTER =
  "gid://shopify/CartLine/8ecc247c-0578-490d-b522-a12412dfc628?cart=hWN8vJv5sY3LtBqR2cXk7mZ1";
const LINE_SOLD_OUT =
  "gid://shopify/CartLine/1a44a5cb-82dc-4eae-a99e-548b6f9146c2?cart=hWN8vJv5sY3LtBqR2cXk7mZ1";
export const VARIANT_CARDS = "gid://shopify/ProductVariant/1234567890";
export const VARIANT_POSTER = "gid://shopify/ProductVariant/2";
export const VARIANT_SOLD_OUT = "gid://shopify/ProductVariant/3";
export { CART_ID, LINE_CARDS, LINE_POSTER, LINE_SOLD_OUT };

const CHECKOUT_URL = "https://exam.myshopify.com/cart/c/29567c413f68cf5e8c1cb623954f3a28";

const cardsMerchandise = {
  id: VARIANT_CARDS,
  title: "Default Title",
  availableForSale: true,
  // A sale price: compareAtPrice is the struck-through "was" price and must
  // never be shown as the price.
  compareAtPrice: { amount: "30.0", currencyCode: "USD" },
  price: { amount: "20.0", currencyCode: "USD" },
  product: { handle: "reddoor-playing-cards", title: "Reddoor Playing Cards" },
  image: {
    url: "https://cdn.shopify.com/s/files/1/0003/2595/3821/products/draft58.jpg?v=1773111786",
    altText: null,
    width: 800,
    height: 600,
  },
};

const posterMerchandise = {
  id: VARIANT_POSTER,
  title: "Default Title",
  availableForSale: true,
  compareAtPrice: null,
  price: { amount: "25.0", currencyCode: "USD" },
  product: { handle: "door-poster-print", title: "Door Poster Print" },
  image: null,
};

const soldOutMerchandise = {
  id: VARIANT_SOLD_OUT,
  title: "Default Title",
  availableForSale: false,
  compareAtPrice: null,
  price: { amount: "20.0", currencyCode: "USD" },
  product: { handle: "the-red-door", title: "The Red Door" },
  image: null,
};

const line = (
  id: string,
  quantity: number,
  merchandise: typeof cardsMerchandise | typeof posterMerchandise,
  total: string,
) => ({
  node: {
    id,
    quantity,
    merchandise,
    cost: { totalAmount: { amount: total, currencyCode: "USD" } },
  },
});

const cart = (
  lines: ReturnType<typeof line>[],
  totalQuantity: number,
  subtotal: string,
  note: string | null = null,
) => ({
  id: CART_ID,
  checkoutUrl: CHECKOUT_URL,
  totalQuantity,
  note,
  cost: {
    subtotalAmount: { amount: subtotal, currencyCode: "USD" },
    totalAmount: { amount: subtotal, currencyCode: "USD" },
  },
  lines: { edges: lines },
});

/** [shaped] cartCreate: wrapper and ids from shopify.dev/docs/api/storefront/latest/queries/cart; money style from the same page ("100.0"). */
export const cartCreate = {
  data: {
    cartCreate: {
      cart: cart([line(LINE_CARDS, 1, cardsMerchandise, "20.0")], 1, "20.0"),
      userErrors: [],
      warnings: [],
    },
  },
};

/** [shaped] cartLinesAdd: a second product joins; two lines, three items. */
export const cartLinesAdd = {
  data: {
    cartLinesAdd: {
      cart: cart(
        [
          line(LINE_CARDS, 1, cardsMerchandise, "20.0"),
          line(LINE_POSTER, 2, posterMerchandise, "50.0"),
        ],
        3,
        "70.0",
      ),
      userErrors: [],
      warnings: [],
    },
  },
};

/**
 * [shaped] cartLinesAdd with a sold-out variant, from
 * shopify.dev/docs/storefronts/headless/building-with-the-storefront-api/cart/cart-warnings:
 * the mutation succeeds with no userErrors, the sold-out line stays in the cart
 * at quantity 0, and a MERCHANDISE_OUT_OF_STOCK warning targets that line. The
 * warning object is [copied] from that page.
 */
export const cartLinesAddSoldOut = {
  data: {
    cartLinesAdd: {
      cart: cart(
        [
          line(LINE_CARDS, 1, cardsMerchandise, "20.0"),
          line(LINE_SOLD_OUT, 0, soldOutMerchandise, "0.0"),
        ],
        1,
        "20.0",
      ),
      warnings: [
        {
          code: "MERCHANDISE_OUT_OF_STOCK",
          target: LINE_SOLD_OUT,
          message: "The product 'Merchandise Title' is already sold out.",
        },
      ],
      userErrors: [],
    },
  },
};

/** [shaped] cartLinesUpdate: the cards line goes from 1 to 3, still one line (shopify.dev cart/manage guide, "cartLinesUpdate"). */
export const cartLinesUpdate = {
  data: {
    cartLinesUpdate: {
      cart: cart([line(LINE_CARDS, 3, cardsMerchandise, "60.0")], 3, "60.0"),
      userErrors: [],
      warnings: [],
    },
  },
};

/** [shaped] cartLinesRemove: the poster line removed (cart-warnings guide, "cartLinesRemove"). */
export const cartLinesRemove = {
  data: {
    cartLinesRemove: {
      cart: cart([line(LINE_CARDS, 1, cardsMerchandise, "20.0")], 1, "20.0"),
      userErrors: [],
      warnings: [],
    },
  },
};

/** [built] cartLinesUpdate refused: CartErrorCode INVALID_MERCHANDISE_LINE ("Merchandise line was not found in cart."). */
export const cartLinesUpdateUserError = {
  data: {
    cartLinesUpdate: {
      cart: null,
      userErrors: [
        {
          field: ["lines", "0", "id"],
          message: "Merchandise line was not found in cart.",
          code: "INVALID_MERCHANDISE_LINE",
        },
      ],
      warnings: [],
    },
  },
};

/** [built] cartNoteUpdate: no page has an example. */
export const cartNoteUpdate = {
  data: {
    cartNoteUpdate: {
      cart: cart([line(LINE_CARDS, 1, cardsMerchandise, "20.0")], 1, "20.0", "Gift wrap, please"),
      userErrors: [],
      warnings: [],
    },
  },
};

/** [shaped] cart(id:): the 2026-10 queries/cart example, with our fields. */
export const cartQuery = { data: { cart: cartCreate.data.cartCreate.cart } };

/** [built] cart(id:) for an unknown or expired cart: the return type is nullable; the docs show no example. */
export const cartQueryMissing = { data: { cart: null } };

const cardsProduct = {
  id: "gid://shopify/Product/1",
  handle: "reddoor-playing-cards",
  title: "Reddoor Playing Cards",
  description: "Custom and one-of-a-kind playing cards.",
  availableForSale: true,
  priceRange: { minVariantPrice: { amount: "20.0", currencyCode: "USD" } },
  images: {
    edges: [
      {
        node: {
          url: "https://cdn.shopify.com/s/files/1/0003/2595/3821/products/draft58.jpg?v=1773111786",
          altText: "Playing cards",
          width: 800,
          height: 600,
        },
      },
    ],
  },
  variants: {
    edges: [
      {
        node: {
          id: VARIANT_CARDS,
          title: "Default Title",
          availableForSale: true,
          price: { amount: "20.0", currencyCode: "USD" },
          compareAtPrice: { amount: "30.0", currencyCode: "USD" },
          selectedOptions: [{ name: "Title", value: "Default Title" }],
        },
      },
    ],
  },
};

const soldOutProduct = {
  id: "gid://shopify/Product/3",
  handle: "the-red-door",
  title: "The Red Door",
  description: "",
  availableForSale: false,
  priceRange: { minVariantPrice: { amount: "20.0", currencyCode: "USD" } },
  images: { edges: [] },
  variants: {
    edges: [
      {
        node: {
          id: VARIANT_SOLD_OUT,
          title: "Default Title",
          availableForSale: false,
          price: { amount: "20.0", currencyCode: "USD" },
          compareAtPrice: null,
          selectedOptions: [{ name: "Title", value: "Default Title" }],
        },
      },
    ],
  },
};

/** [built] product(handle:) with variants; money as on queries/product ("90.0"). A product with images not hosted by Shopify has null width and height. */
export const productQuery = { data: { product: cardsProduct } };

/** [copied in kind] product(handle:) for an unpublished product returns null (queries/product shows `"alarmClock": null`). */
export const productQueryMissing = { data: { product: null } };

/** [built] products(first:). */
export const productsQuery = {
  data: { products: { edges: [{ node: cardsProduct }, { node: soldOutProduct }] } },
};

/** [built] A top-level GraphQL error, as any GraphQL endpoint returns for a malformed query or a bad token. */
export const graphqlError = { errors: [{ message: "Field 'nope' doesn't exist on type 'Cart'" }] };
