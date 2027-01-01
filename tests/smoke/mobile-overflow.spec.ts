import { test, expect, type Page } from "@playwright/test";
import { measure } from "@reddoorla/maintenance/smoke";

// No page may be wider than a phone or a tablet, and no text a visitor can see
// may run past the right edge. Ported from medical-solutions-of-texas
// tests/smoke/mobile-overflow.spec.ts (reddoorla/medical-solutions-of-texas#100)
// for P1-90 (reddoorla/reddoor-maintenance#1876). On 2026-11-01 the footer's
// nowrap copyright line, about 335px, made every page scroll sideways at every
// width from 320 to 1024px (348px at 320, 1130px at 1024).
//
// The check is the fleet's own, `measure()` in @reddoorla/maintenance
// (src/smoke/measure.ts there says what it counts as cut, and why). It needs a
// plain desktop context at the device width, because Chromium's mobile
// emulation zooms the page out to fit and hides the overflow.
//
// It asserts what a visitor sees, not a design value: no px, class or size of
// the design's appears here, so it sits in the gate. It reads geometry only to
// compare it with the screen's own edge, which no design change can move; that
// is the one use of rects the "@smoke is earned" rule leaves open.
// Every route here is also in global-setup.ts, so none is cold inside a test.
const ROUTES = [
  "/",
  "/about",
  "/contact",
  "/portfolio",
  "/portfolio/rubrik-zero-labs",
  "/medtech",
  "/twenty-for-twenty",
  "/schedule",
  "/boise",
  "/brand-friction-audit",
  "/friction-score",
];
const WIDTHS = [320, 390, 768, 820, 1024, 1440];

async function gotoLoaded(page: Page, path: string) {
  const res = await page.goto(path, { waitUntil: "load" });
  // An unpublished page would otherwise measure the error page and pass.
  expect(res?.ok(), `${path} answered ${res?.status()}`).toBe(true);
  await page.evaluate(() => document.fonts.ready);
}

for (const width of WIDTHS) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 800 } });

    for (const path of ROUTES) {
      test(`${path} has no horizontal overflow`, { tag: "@smoke" }, async ({ page }) => {
        await gotoLoaded(page, path);
        const { scrollWidth, clientWidth, cut } = await measure(page);
        expect(scrollWidth, `page is wider than ${clientWidth}px`).toBeLessThanOrEqual(clientWidth);
        expect(cut, `text cut off at the ${clientWidth}px edge`).toEqual([]);
      });
    }
  });
}
