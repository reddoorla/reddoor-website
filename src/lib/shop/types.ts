// The shop's own shapes. Every back end (the fixture file, Stripe's Products
// and Prices, and Shopify's Storefront API, kept unused since P1-139) is mapped
// into these, so a page or the cart never sees which
// one answered.

/** A price as Shopify sends it: a decimal string in major units ("20.0" is twenty dollars). */
export interface Money {
  amount: string;
  currencyCode: string;
}

export interface ShopImage {
  url: string;
  altText: string;
  width: number;
  height: number;
  /** True when the image stands in for a product photo nobody has supplied yet. */
  placeholder?: boolean;
}

export interface Variant {
  id: string;
  /**
   * What a carried cart stores for this variant, when `id` can change under
   * it: a Stripe line is the Product's id, because re-pricing a Product gives
   * it a new default Price id (reddoorla/reddoor-website#430). Else the id.
   */
  key?: string;
  title: string;
  availableForSale: boolean;
  price: Money;
}

export interface Product {
  handle: string;
  title: string;
  description: string;
  images: ShopImage[];
  variants: Variant[];
  /** The lowest variant price. */
  price: Money;
  /** False when no variant can be bought. */
  availableForSale: boolean;
}

export interface CartLine {
  id: string;
  quantity: number;
  variantId: string;
  variantTitle: string;
  productHandle: string;
  productTitle: string;
  image: ShopImage | null;
  price: Money;
  lineTotal: Money;
  availableForSale: boolean;
}

export interface Cart {
  id: string;
  lines: CartLine[];
  /** Items, not lines: two decks on one line count as two. */
  totalQuantity: number;
  subtotal: Money;
  note: string;
  /**
   * Where Checkout goes: Shopify's checkout (an https URL), our own checkout
   * pages for the Stripe shop ("/shop/checkout"), or null while no back end
   * takes payment.
   */
  checkoutUrl: string | null;
  /**
   * Set when a change went through but Shopify took another line out or
   * lowered it for stock: what the visitor should be told (review round 7).
   */
  notice?: string;
}

export interface LineInput {
  variantId: string;
  quantity: number;
}

export interface LineUpdate {
  lineId: string;
  quantity: number;
}

/** A refusal the visitor should read, such as a variant that has sold out. */
export class CartError extends Error {
  constructor(
    message: string,
    readonly code: string,
    /** The cart as the back end left it, when the change went through in part. */
    readonly cart?: Cart,
  ) {
    super(message);
    this.name = "CartError";
  }
}

export interface CommerceAdapter {
  /** "stripe", "shopify" or "fixture": which back end answered. */
  readonly kind: "stripe" | "shopify" | "fixture";
  /** False until a store is connected: checkout shows its "not open yet" state. */
  readonly checkoutOpen: boolean;
  listProducts(): Promise<Product[]>;
  getProduct(handle: string): Promise<Product | null>;
  createCart(lines: LineInput[]): Promise<Cart>;
  /** Null when the cart is unknown or has expired. */
  getCart(cartId: string): Promise<Cart | null>;
  addLines(cartId: string, lines: LineInput[]): Promise<Cart>;
  updateLines(cartId: string, lines: LineUpdate[]): Promise<Cart>;
  removeLines(cartId: string, lineIds: string[]): Promise<Cart>;
  updateNote(cartId: string, note: string): Promise<Cart>;
}
