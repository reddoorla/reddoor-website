import { test, expect, type Page } from "@playwright/test";

// /dev/screen-width-fixture renders the real ScreenWidthImage slice. These
// measure the boxes the CSS draws, which the unit tests cannot: they read the
// values the slice emits, not whether the classes that use them still apply.
const FIXTURE = "/dev/screen-width-fixture";

// The fixture's photos are remote; answer them with a blank image of each
// photo's size so the boxes take their natural shape.
const SIZES: [string, number, number][] = [
  ["photo-1497366216548", 1920, 1080],
  ["photo-1560250097", 3840, 2160],
  ["photo-1491975474562", 1200, 1600],
];

async function openFixture(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.context().route("**/images.unsplash.com/**", (route) => {
    const url = route.request().url();
    const [, w, h] = SIZES.find(([id]) => url.includes(id)) ?? ["", 1920, 1080];
    const body = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#2a2f33"/></svg>`;
    return route.fulfill({ status: 200, contentType: "image/svg+xml", body });
  });
  await page.goto(FIXTURE, { waitUntil: "load" });
  await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
}

const box = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const r = el.getBoundingClientRect();
      return {
        width: r.width,
        height: r.height,
        top: r.top + window.scrollY,
        bottom: r.bottom + window.scrollY,
      };
    });

test.describe("ScreenWidthImage, scaffold", () => {
  for (const width of [767, 390]) {
    test(`a cropped photo takes the crop's shape at ${width} wide`, async ({ page }) => {
      await openFixture(page, width);
      const img = await box(page, '[data-fixture-slice="cropped"] img');
      // The author's crop is square.
      expect(img.width / img.height).toBeCloseTo(1, 1);
    });
  }

  for (const width of [768, 1280]) {
    test(`a cropped photo keeps its own shape at ${width} wide`, async ({ page }) => {
      await openFixture(page, width);
      const img = await box(page, '[data-fixture-slice="cropped"] img');
      // The 1920x1080 photo's own shape.
      expect(img.width / img.height).toBeCloseTo(1920 / 1080, 1);
    });
  }

  for (const width of [1280, 390]) {
    test(`a pinned photo holds for its own drawn height at ${width} wide`, async ({ page }) => {
      await openFixture(page, width);
      const photo = await box(page, '[data-fixture-slice="pinned-tall"] [data-pinned] img');
      const spacer = await box(
        page,
        '[data-fixture-slice="pinned-tall"] [aria-hidden="true"][style*="height"]',
      );
      expect(Math.abs(spacer.height - photo.height)).toBeLessThanOrEqual(1);
    });

    test(`the next photo scrolls over a pinned one that stands still at ${width} wide`, async ({
      page,
    }) => {
      await openFixture(page, width);
      // From the scroll position where the pinned photo has stopped, half its
      // own height further on.
      const [held, moved, by] = await page.evaluate(async () => {
        const photo = document.querySelector<HTMLElement>(
          '[data-fixture-slice="pinned-tall"] [data-pinned]',
        )!;
        const next = document.querySelector('[data-fixture-slice="tall-next"] img')!;
        const tops = () => [photo, next].map((el) => el.getBoundingClientRect().top);
        const stop = Number.parseFloat(getComputedStyle(photo).top);
        const from = scrollY + tops()[0] - stop;
        const step = photo.offsetHeight / 2;
        scrollTo({ top: from, behavior: "instant" });
        const before = tops();
        scrollTo({ top: from + step, behavior: "instant" });
        const after = tops();
        return [after[0] - before[0], after[1] - before[1], step];
      });
      expect(Math.abs(held)).toBeLessThanOrEqual(1);
      expect(Math.abs(moved + by)).toBeLessThanOrEqual(1);
    });
  }

  test("a pinned photo whose next photo is too short on a phone scrolls normally there", async ({
    page,
  }) => {
    await openFixture(page, 390);
    const pinned = await box(page, '[data-fixture-slice="pinned-short"]');
    const next = await box(page, '[data-fixture-slice="short-on-phone"]');
    expect(await page.locator('[data-fixture-slice="pinned-short"] [data-pinned]').count()).toBe(1);
    const spacer = await box(
      page,
      '[data-fixture-slice="pinned-short"] [aria-hidden="true"][style*="height"]',
    );
    expect(spacer.height).toBe(0);
    expect(Math.abs(next.top - pinned.bottom)).toBeLessThanOrEqual(1);
  });

  test("the same pinned photo still holds at 1280 wide", async ({ page }) => {
    await openFixture(page, 1280);
    const pinned = await box(page, '[data-fixture-slice="pinned-short"]');
    const next = await box(page, '[data-fixture-slice="short-on-phone"]');
    const spacer = await box(
      page,
      '[data-fixture-slice="pinned-short"] [aria-hidden="true"][style*="height"]',
    );
    expect(spacer.height).toBeGreaterThan(0);
    expect(next.top).toBeLessThan(pinned.bottom);
  });
});
