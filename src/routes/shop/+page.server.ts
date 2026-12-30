import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async () => ({
  title: "Shop | Reddoor Creative",
  meta_title: "Shop | Reddoor Creative",
  meta_description: "Limited-edition Reddoor merch.",
  // White, over the masthead; every other shop page has the bar.
  shopHeaderVariant: "overlay" as const,
});
