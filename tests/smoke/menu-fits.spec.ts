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
  { width: 800, height: 1000 },
  { width: 1000, height: 700 },
  { width: 1000, height: 600 },
  { width: 1000, height: 545 },
  { width: 1000, height: 520 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 1000, height: 700, rootFontSize: 24 },
];

// Below 383px of height the menu leaves its centred box: the links sit under
// the header, and when header and links together are taller than the window
// (below about 300px) the overlay itself scrolls. A laptop window at 400% zoom
// is this short: 1366x650 is about 341x162, where the capped list was once an
// 8px strip with no link in sight. A visitor must reach every link by wheel or
// touch, and see each one whole once focused. 667x375 is in this tier and fits
// without scrolling; 360x200 is short enough that the old capped box could not
// hold even one whole link.
const SHORT_SIZES = [
  { width: 341, height: 162 },
  { width: 360, height: 200 },
  { width: 667, height: 375 },
];

async function hydrated(page: Page) {
  await page.locator("html[data-hydrated]").waitFor();
}

async function expectEveryLinkInView(page: Page) {
  const dialog = page.getByRole("dialog", { name: "Menu" });
  await expect(dialog).toBeVisible();
  // The 1px overflow this guards against came from the web font's metrics, so
  // measure once fonts have settled. If a font fails to load, the fallback is
  // measured, which must fit too.
  await page.evaluate(() => document.fonts.ready);
  // The list is the parent of the menu's last link (the first is the logo).
  // A red here after a nav link is added or renamed means the list's spacing
  // needs re-tuning for the new count, not that the link should go.
  const list = dialog.getByRole("link").last().locator("xpath=..");
  const links = list.getByRole("link");
  // Nothing to scroll: the list's content fits its box.
  const overflow = await list.evaluate((el) => el.scrollHeight - el.clientHeight);
  expect(overflow, "the menu's links fit without scrolling").toBeLessThanOrEqual(0);
  // And each link is wholly visible, not cut off by the box or the viewport.
  for (const link of await links.all()) {
    await expect(link).toBeInViewport({ ratio: 1 });
  }
}

async function expectEveryLinkReachable(page: Page) {
  const dialog = page.getByRole("dialog", { name: "Menu" });
  await expect(dialog).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const links = dialog.getByRole("link").last().locator("xpath=..").getByRole("link");
  // By wheel (or touch, which scrolls the same box): the last link comes into
  // view. The overlay slides in, so wheel once it is wholly in place.
  await expect(dialog).toBeInViewport({ ratio: 1 });
  const box = (await page.viewportSize())!;
  await page.mouse.move(box.width / 2, box.height / 2);
  await page.mouse.wheel(0, 1000);
  await expect(links.last()).toBeInViewport({ ratio: 1 });
  // By keyboard: each link, once focused, is wholly seen.
  for (const link of await links.all()) {
    await link.focus();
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

test.describe("menu overlay reaches every link on a very short window", { tag: "@smoke" }, () => {
  for (const size of SHORT_SIZES) {
    const label = `${size.width}x${size.height}`;

    test(`home menu at ${label}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto("/");
      await hydrated(page);
      await page.getByRole("button", { name: "Open menu" }).last().focus();
      await page.keyboard.press("Enter");
      await expectEveryLinkReachable(page);
    });

    test(`site menu at ${label}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto("/about");
      await hydrated(page);
      await page.getByRole("button", { name: "Open menu" }).locator("visible=true").first().click();
      await expectEveryLinkReachable(page);
    });
  }

  // An industry page outside the MedTech funnel, whose menu has two links and
  // a Get Started button last. (/medtech, which #439 names, has no menu now.)
  test("industry menu at 360x225", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 225 });
    await page.goto("/boise");
    await hydrated(page);
    await page.getByRole("button", { name: "Open menu" }).locator("visible=true").first().click();
    await expectEveryLinkReachable(page);
  });
});
