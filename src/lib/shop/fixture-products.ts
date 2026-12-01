import type { Product } from "./types";

// PLACEHOLDERS. Every name, price, description and photo below is copied from
// Nicole's Figma prototype ("Retail Design", file FwaZy5Jz0JsbJjJRvytnmY) so
// the pages can be built and tested before a Shopify store exists. None of it
// is confirmed: what Reddoor sells, at what price, is Erik's to say. Once a
// store is connected (SHOPIFY_STORE_DOMAIN and SHOPIFY_STOREFRONT_TOKEN set),
// the products come from Shopify and this file is used only by tests and local
// development.
//
// The photos are Nicole's mockups from frame "Shop 1": the playing cards, the
// poster, the shirt (hanging and worn, so one product shows the gallery's
// arrows) and the mug. She drew the hat and The Red Door as grey boxes, and the
// site draws them the same way (`images: []`) until real photos arrive. The Red
// Door is sold out because the frames show it so, which keeps that state
// visible on staging.

const usd = (amount: string) => ({ amount, currencyCode: "USD" });

function product(
  handle: string,
  title: string,
  price: string,
  opts: { description?: string; images?: Product["images"]; soldOut?: boolean } = {},
): Product {
  const available = !opts.soldOut;
  return {
    handle,
    title,
    description: opts.description ?? "",
    images: opts.images ?? [],
    price: usd(price),
    availableForSale: available,
    variants: [
      {
        id: `fixture-variant:${handle}`,
        title: "Default Title",
        availableForSale: available,
        price: usd(price),
      },
    ],
  };
}

export const FIXTURE_PRODUCTS: Product[] = [
  product("reddoor-playing-cards", "Reddoor Playing Cards", "20.00", {
    // Nicole's product-page copy (frame "Shop 2"), unconfirmed.
    description:
      "Custom and one-of-a-kind, these cards are inspired by our roots—Los Angeles and San Antonio. Each face card is specifically designed to honor an important figure from our town, while all number cards are made for optimal readability and gameplay.",
    images: [
      {
        url: "/shop/placeholder/playing-cards.jpg",
        altText: "Reddoor playing cards spread on a red and black patterned cloth",
        width: 1024,
        height: 683,
        placeholder: true,
      },
    ],
  }),
  product("door-poster-print", "Door Poster Print", "25.00", {
    images: [
      {
        url: "/shop/placeholder/door-poster.jpg",
        altText: "A framed yellow poster mockup hanging on a wall above a bench",
        width: 1588,
        height: 1600,
        placeholder: true,
      },
    ],
  }),
  product("signature-shirt", "Signature Shirt", "20.00", {
    images: [
      {
        url: "/shop/placeholder/signature-shirt-worn.jpg",
        altText: "A man wearing a cream Reddoor T-shirt against a grey wall",
        width: 1600,
        height: 1067,
        placeholder: true,
      },
      {
        url: "/shop/placeholder/signature-shirt-hanging.jpg",
        altText: "A cream Reddoor T-shirt on a hanger against a pale pink wall",
        width: 1600,
        height: 1067,
        placeholder: true,
      },
    ],
  }),
  product("yeti-mug", "Yeti Mug", "20.00", {
    images: [
      {
        url: "/shop/placeholder/yeti-mug.jpg",
        altText: "A dark red Yeti mug engraved with the Reddoor door mark",
        width: 1600,
        height: 1134,
        placeholder: true,
      },
    ],
  }),
  product("reddoor-hat", "Reddoor Hat", "20.00"),
  product("the-red-door", "The Red Door", "20.00", { soldOut: true }),
];
