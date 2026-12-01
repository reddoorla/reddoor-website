import { error } from "@sveltejs/kit";
import * as env from "$app/env/private";
import { pickCommerce } from "$lib/server/shop";
import type { LayoutServerLoad } from "./$types";

// Rendered per request (behind the root layout's CDN cache), never
// prerendered: stock changes without a deploy, and connecting a store is only
// setting two variables.
export const prerender = false;

export const load: LayoutServerLoad = async ({ fetch }) => {
  const shop = pickCommerce(env, { fetch });
  let products;
  try {
    products = await shop.listProducts();
  } catch (err) {
    console.error("[shop] product list failed:", err);
    throw error(503, "The shop is temporarily unavailable. Please try again.");
  }
  return {
    products,
    // The root layout draws Nicole's shop header instead of its own here.
    shopChrome: true,
    // Linked from the site's nav and footer since 12-01 (the operator's call),
    // but on the fixture store: no sitemap entry, and kept out of search indexes.
    meta_robots: "noindex, nofollow",
  };
};
