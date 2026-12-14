import { test, expect } from "@playwright/test";

// The MedTech funnel's chrome leads only onward. Tim's MarkUp of 2026-12-14 on
// /brand-friction-audit took Portfolio and About out of the nav and cut the
// footer to "Reddoor Creative", a tagline and the copyright; the operator
// applied both across the funnel (FUNNEL_PATHS in $lib/consent/metaPixel).
// /schedule needs its API stubbed (schedule.spec.ts), so the two Prismic pages
// stand for the funnel here, and /about is the control that keeps the full
// site chrome.

const FUNNEL_PAGES = ["/medtech", "/brand-friction-audit"];

for (const path of FUNNEL_PAGES) {
  test(
    `${path} footer carries Tim's three lines and no site links`,
    { tag: "@smoke" },
    async ({ page }) => {
      await page.goto(path, { waitUntil: "domcontentloaded" });
      const footer = page.locator("footer");
      await expect(footer).toContainText("Saving MedTech brands");
      await expect(footer).toContainText("Reddoor Creative LLC");
      await expect(footer.getByRole("link")).toHaveCount(0);
    },
  );

  // Scoped to the nav: page content may still link out (/medtech's "Our Work").
  test(`${path} nav links to neither Portfolio nor About`, { tag: "@smoke" }, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await page.locator("html[data-hydrated]").waitFor();
    const nav = page.locator("[data-door-nav]");
    await expect(nav.getByRole("link", { name: "Get Started" })).toBeVisible();
    await expect(nav.locator('a[href="/portfolio"], a[href="/about"]')).toHaveCount(0);
  });
}

test("a page outside the funnel keeps the full footer", { tag: "@smoke" }, async ({ page }) => {
  await page.goto("/about", { waitUntil: "domcontentloaded" });
  const footer = page.locator("footer");
  await expect(footer.getByRole("link", { name: "Portfolio" })).toHaveAttribute(
    "href",
    "/portfolio",
  );
  await expect(footer).not.toContainText("Saving MedTech brands");
});
