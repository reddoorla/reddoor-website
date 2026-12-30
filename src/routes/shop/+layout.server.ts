import { error } from "@sveltejs/kit";
import * as env from "$app/env/private";
import { pickCommerce } from "$lib/server/shop";
import type { LayoutServerLoad } from "./$types";

// Rendered per request (behind the root layout's CDN cache), never
// prerendered: stock changes without a deploy, and connecting a store is only
// setting two variables.
export const prerender = false;

// The thank-you page needs no catalogue (its order comes from Stripe's
// session), and a buyer who has just paid must reach it while the catalogue
// can't be read: it says it couldn't confirm the order, never "unavailable"
// (P1-139, review round 8).
const NEEDS_NO_CATALOGUE = "/shop/checkout/thank-you";

export const load: LayoutServerLoad = async ({ fetch, url, locals }) => {
  const shop = pickCommerce(env, { fetch });
  let products;
  try {
    products = await shop.listProducts();
  } catch (err) {
    console.error("[shop] product list failed:", err);
    locals.uncached = true;
    // Read only on a failed run, and tracked: a normal run tracks nothing,
    // and a failed one runs again on the next navigation, so leaving the
    // thank-you page never keeps its empty catalogue (review round 9).
    if (url.pathname === NEEDS_NO_CATALOGUE) {
      return { products: [], shopChrome: true, meta_robots: "noindex, nofollow" };
    }
    throw error(503, "The shop is temporarily unavailable. Please try again.");
  }
  return {
    products,
    // The root layout draws Nicole's shop header instead of its own here.
    shopChrome: true,
    // Linked from the site's nav and footer (the operator, 12-01), but kept out
    // of search indexes and the sitemap until it is opened on purpose.
    meta_robots: "noindex, nofollow",
  };
};
