import { test, expect } from "@playwright/test";

// /friction-score, the Brand Friction lead-gen landing page (staging only; the
// dev server the suite runs on counts as staging). What is asserted is what a
// visitor or a crawler meets: the headline, buttons that go somewhere real,
// noindex, no route in from the site's own pages, and nothing inside the page
// that scrolls in a box (the operator's style rule, 2026-12-08).
const PATH = "/friction-score";
const CTA = "Get My Friction Score";

test("the headline is the page's level-one heading", { tag: "@smoke" }, async ({ page }) => {
  await page.goto(PATH);
  await expect(
    page.getByRole("heading", { level: 1, name: "Is your brand slowing down your next yes?" }),
  ).toBeVisible();
});

test("the page asks not to be indexed", { tag: "@smoke" }, async ({ page }) => {
  const res = await page.goto(PATH);
  expect(res?.headers()["x-robots-tag"]).toContain("noindex");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
});

test(
  "every Get My Friction Score button leads somewhere real",
  { tag: "@smoke" },
  async ({ page, request }) => {
    await page.goto(PATH);
    const links = page.getByRole("link", { name: CTA });
    expect(await links.count()).toBeGreaterThanOrEqual(3);
    const hrefs = new Set(await links.evaluateAll((els) => els.map((a) => a.getAttribute("href"))));
    for (const href of hrefs) {
      expect(href, "a CTA has a destination").toBeTruthy();
      if (href!.startsWith("#")) {
        await expect(page.locator(href!), `${href} is on the page`).toHaveCount(1);
      } else {
        const res = await request.get(new URL(href!, page.url()).href);
        expect(res.status(), `${href} answers`).toBeLessThan(400);
      }
    }
  },
);

test(
  "the page has the site footer, not the site nav, and its wordmark goes home",
  { tag: "@smoke" },
  async ({ page }) => {
    await page.goto(PATH);
    await expect(page.locator("footer").last()).toBeVisible();
    await expect(page.locator("footer").last().locator('a[href="/portfolio"]')).toBeAttached();
    // The site nav's bars each carry a door link home; outside the footer,
    // the only link home is the page's own wordmark.
    const homeLinksOutsideFooter = await page.evaluate(
      () =>
        [...document.querySelectorAll('a[href="/"]')].filter((a) => !a.closest("footer")).length,
    );
    expect(homeLinksOutsideFooter).toBe(1);
    await expect(page.getByRole("link", { name: "Reddoor Creative" })).toHaveAttribute("href", "/");
  },
);

test(
  "the home page, nav and footer included, does not link to it",
  { tag: "@smoke" },
  async ({ page }) => {
    await page.goto("/");
    // The home page rendered its links (its nav, footer and body), so the
    // absence below is a real absence, not a blank page.
    await expect(page.locator('a[href="/portfolio"]').first()).toBeAttached();
    await expect(page.locator(`a[href*="${PATH}"]`)).toHaveCount(0);
  },
);

test("nothing inside the page scrolls in its own box", { tag: "@smoke" }, async ({ page }) => {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(PATH);
    const scrollers = await page.evaluate(() =>
      [...document.body.querySelectorAll("*")]
        .filter((el) => {
          const cs = getComputedStyle(el);
          const scrolls = (v: string) => v === "auto" || v === "scroll";
          return (
            (scrolls(cs.overflowY) && el.scrollHeight > el.clientHeight) ||
            (scrolls(cs.overflowX) && el.scrollWidth > el.clientWidth)
          );
        })
        .map((el) => el.outerHTML.slice(0, 80)),
    );
    expect(scrollers, `at ${width}px`).toEqual([]);
  }
});
