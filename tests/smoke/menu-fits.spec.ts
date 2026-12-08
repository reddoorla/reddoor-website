import { test, expect, type Page } from "@playwright/test";

// The menu overlay shows all of its links without scrolling (the operator,
// 2026-12-08: "no native scrollbars within the page"). With Shop added, the
// list overflowed its box, by 1px at 60px type and by a third of the list on a
// short window, and a grey scrollbar sat beside Meet With Us. These sizes cover
// each of the menu's height tiers: a tall desktop, a short laptop, a phone, and
// a short landscape window.
const SIZES = [
  { width: 1440, height: 900 },
  { width: 1000, height: 700 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
];

async function hydrated(page: Page) {
  await page.locator("html[data-hydrated]").waitFor();
}

async function expectEveryLinkInView(page: Page) {
  const dialog = page.getByRole("dialog", { name: "Menu" });
  await expect(dialog).toBeVisible();
  const list = dialog.getByRole("link", { name: "Portfolio" }).locator("xpath=..");
  const links = list.getByRole("link");
  // Nothing to scroll: the list's content fits its box.
  const overflow = await list.evaluate((el) => el.scrollHeight - el.clientHeight);
  expect(overflow, "the menu's links fit without scrolling").toBeLessThanOrEqual(0);
  // And each link is wholly visible, not cut off by the box or the viewport.
  for (const link of await links.all()) {
    await expect(link).toBeInViewport({ ratio: 1 });
  }
}

test.describe("menu overlay fits its links", { tag: "@smoke" }, () => {
  for (const size of SIZES) {
    test(`home menu at ${size.width}x${size.height}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto("/");
      await hydrated(page);
      // By keyboard: with reduced motion the opening animation's mask covers
      // the button (#417). Below the desktop breakpoint the site nav's button
      // is in the page too; the opening animation's comes after it.
      await page.getByRole("button", { name: "Open menu" }).last().focus();
      await page.keyboard.press("Enter");
      await expectEveryLinkInView(page);
    });

    // The site nav's menu opens only below the desktop breakpoint, where its
    // links are inline.
    if (size.width < 1024) {
      test(`site menu at ${size.width}x${size.height}`, async ({ page }) => {
        await page.setViewportSize(size);
        await page.goto("/about");
        await hydrated(page);
        await page
          .getByRole("button", { name: "Open menu" })
          .locator("visible=true")
          .first()
          .click();
        await expectEveryLinkInView(page);
      });
    }
  }
});
