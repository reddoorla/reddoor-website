import { error } from "@sveltejs/kit";
import * as env from "$app/env/private";
import { pickCommerce } from "$lib/server/shop";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ params, fetch, parent, locals }) => {
  const shop = pickCommerce(env, { fetch });
  let product;
  try {
    product = await shop.getProduct(params.handle);
  } catch (err) {
    console.error("[shop] product load failed:", err);
    locals.uncached = true;
    throw error(503, "The shop is temporarily unavailable. Please try again.");
  }
  if (!product) {
    locals.uncached = true;
    throw error(404, "Not found");
  }

  // "You might also be interested in…": two others, the ones in stock first.
  const { products } = await parent();
  const related = products
    .filter((p) => p.handle !== product.handle)
    .sort((a, b) => Number(b.availableForSale) - Number(a.availableForSale))
    .slice(0, 2);

  return {
    product,
    related,
    title: `${product.title} | Reddoor Shop`,
    meta_title: `${product.title} | Reddoor Shop`,
    meta_description: product.description.slice(0, 160) || undefined,
  };
};
