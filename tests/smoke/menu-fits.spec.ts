import { test, expect, type Page } from "@playwright/test";

// The menu overlay shows all of its links without scrolling (the operator,
// 2026-12-08: "no native scrollbars within the page"). With Shop added, the
// list overflowed its box, by 1px at 60px type and by a third of the list on a
// short window, and a grey scrollbar sat beside Meet With Us. One size in each
// of the menu's height bands, from a tall desktop down to a short landscape
// window; `rootFontSize` is a visitor's larger browser text size (Chrome's
// "Very large" is 24px), which the menu must not overflow under either.
const SIZES = [
  { width: 1440, height: 900 },
  { width: 1000, height: 700 },
  { width: 1000, height: 600 },
  { width: 1000, height: 520 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 1000, height: 700, rootFontSize: 24 },
];

async function hydrated(page: Page) {
  await page.locator("html[data-hydrated]").waitFor();
}

async function expectEveryLinkInView(page: Page) {
  const dialog = page.getByRole("dialog", { name: "Menu" });
  await expect(dialog).toBeVisible();
  // The 1px overflow this guards against came from Besley's metrics, so measure
  // with the web font in place, not its fallback.
  await page.evaluate(() => document.fonts.ready);
  const besley = await page.evaluate(() =>
    [...document.fonts].some(
      (f) => f.family.replace(/"/g, "") === "Besley" && f.status === "loaded",
    ),
  );
  expect(besley, "Besley has loaded").toBe(true);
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
  for (const { rootFontSize, ...size } of SIZES) {
    const label = `${size.width}x${size.height}${rootFontSize ? `, ${rootFontSize}px text` : ""}`;
    const open = async (page: Page, path: string) => {
      await page.setViewportSize(size);
      await page.goto(path);
      await hydrated(page);
      if (rootFontSize) {
        await page.addStyleTag({ content: `html { font-size: ${rootFontSize}px; }` });
      }
    };

    test(`home menu at ${label}`, async ({ page }) => {
      await open(page, "/");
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
      test(`site menu at ${label}`, async ({ page }) => {
        await open(page, "/about");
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
