// What the visitor types on the checkout design pages (frames Shop 5 and 6):
// contact, shipping address and billing choice. Held in this tab's memory
// only, never stored and never sent anywhere, so a reload starts it over.
// Nothing that would reach a processor, a carrier or Shopify is kept here:
// the payment fields are disabled and have no value to keep.

import { emptyAddress, type Address } from "./address";

export type { Address };

export const checkoutDraft: {
  email: string;
  shipping: Address;
  billingSameAsShipping: boolean;
  billing: Address;
} = $state({
  email: "",
  shipping: emptyAddress(),
  billingSameAsShipping: true,
  billing: emptyAddress(),
});
