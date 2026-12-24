import { test, expect } from "@playwright/test";

// This server is neither staging nor a preview, so it stands for production:
// a noindex here would take the site out of Google. The other builds are in
// src/lib/components/SearchTags.test.ts.
test("public pages are indexable, each under one address", { tag: "@smoke" }, async ({ page }) => {
  for (const [path, canonical] of [
    ["/", "https://reddoorla.com/"],
    ["/about?utm_source=ig", "https://reddoorla.com/about"],
    ["/preview/about", "https://reddoorla.com/about"],
    ["/contact", "https://reddoorla.com/contact"],
  ]) {
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await expect(page.locator('link[rel="canonical"]'), path).toHaveAttribute("href", canonical);
    await expect(page.locator('meta[name="robots"]'), path).toHaveCount(0);
  }
});

test(
  "a page kept out of search, and an error, name no address",
  { tag: "@smoke" },
  async ({ page }) => {
    for (const path of ["/not-a-fit", "/definitely-not-a-real-page-xyz"]) {
      await page.goto(path, { waitUntil: "domcontentloaded" });
      await expect(page.locator('link[rel="canonical"]'), path).toHaveCount(0);
    }
    await page.goto("/not-a-fit", { waitUntil: "domcontentloaded" });
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, follow");
  },
);
