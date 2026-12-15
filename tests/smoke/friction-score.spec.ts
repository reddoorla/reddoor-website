import { test, expect } from "@playwright/test";
import sharp from "sharp";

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

// Scaffold tier (untagged): the GL sheet draws only on 1× screens; on denser
// ones the HTML sheet stays and the GL is never set up (gl-gate.ts, the
// operator's split of 2026-12-14). It needs WebGL2 in the browser, so it stays
// out of the gate.
for (const [dpr, gl] of [
  [1, true],
  [2, false],
  [3, false],
] as const) {
  test(`at ${dpr}x the certificate is drawn ${gl ? "with WebGL" : "as HTML"}`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1200 },
      deviceScaleFactor: dpr,
    });
    try {
      const page = await context.newPage();
      await page.addInitScript(() => {
        (globalThis as { __gl2?: number }).__gl2 = 0;
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (
          this: HTMLCanvasElement,
          kind: string,
          ...rest: unknown[]
        ) {
          if (kind === "webgl2") (globalThis as { __gl2?: number }).__gl2! += 1;
          return (get as (...a: unknown[]) => unknown).call(this, kind, ...rest);
        } as typeof get;
      });
      await page.goto(PATH);
      const sheet = page.locator(".sheet");
      if (gl) {
        await expect(sheet).toHaveAttribute("data-gl", "", { timeout: 15_000 });
      } else {
        await page.waitForLoadState("networkidle");
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(1500);
        await expect(sheet).not.toHaveAttribute("data-gl");
        await expect(page.locator("canvas[data-sheet-gl]")).toHaveCount(0);
        expect(await page.evaluate(() => (globalThis as { __gl2?: number }).__gl2)).toBe(0);
      }
    } finally {
      await context.close();
    }
  });
}

// Scaffold tier (untagged; it needs WebGL2): the GL draws the logo even when
// the logo arrives after everything else (#472). Before the logo loads its
// <img> is 0×0, and a draw that measured it then left the white card empty.
// The logo is released a fixed 1.5s after the GL mounts and the fonts are in:
// the window in which a draw without it would have happened.
test("the WebGL certificate draws a logo that loads late", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1200 },
    deviceScaleFactor: 1,
  });
  try {
    const page = await context.newPage();
    // The logo is held until the page's fonts are in and the WebGL has had
    // time to draw without it, then released.
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    await page.route(/sample-logo-medtech/, async (route) => {
      // Only the image: the dev server also serves the import as a module,
      // and holding that holds the page's hydration.
      if (route.request().resourceType() === "image") await held;
      await route.continue();
    });
    // Counts WebGL2 contexts: the GL's module has loaded and mounted once one
    // is asked for, so the release below comes after its first draw began.
    await page.addInitScript(() => {
      (globalThis as { __gl2?: number }).__gl2 = 0;
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (
        this: HTMLCanvasElement,
        kind: string,
        ...rest: unknown[]
      ) {
        if (kind === "webgl2") (globalThis as { __gl2?: number }).__gl2! += 1;
        return (get as (...a: unknown[]) => unknown).call(this, kind, ...rest);
      } as typeof get;
    });
    // Not "load": that waits for the held logo.
    await page.goto(PATH, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => ((globalThis as { __gl2?: number }).__gl2 ?? 0) > 0, null, {
      timeout: 20_000,
    });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(1500);
    release();
    await expect(page.locator(".sheet")).toHaveAttribute("data-gl", "", { timeout: 20_000 });
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll(".sheet .logo img")].every(
          (i) => (i as HTMLImageElement).complete,
        ),
      null,
      { timeout: 20_000 },
    );
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(1000);
    const box = await page.locator(".sheet .strip .logo").first().boundingBox();
    expect(box).not.toBeNull();
    // The middle of the card: the logo's dark ink, not a uniform white card.
    const png = await page.screenshot({
      clip: {
        x: box!.x + box!.width / 4,
        y: box!.y + box!.height / 4,
        width: box!.width / 2,
        height: box!.height / 2,
      },
    });
    const { channels } = await sharp(png).greyscale().stats();
    expect(channels[0].min, "darkest grey in the logo card's middle").toBeLessThan(150);
  } finally {
    await context.close();
  }
});

// And a logo that never loads leaves the HTML sheet, which shows the browser's
// own broken-image fallback, rather than a WebGL card drawn without it. This
// checks the fallback only: it cannot tell a draw that rejected from one still
// waiting (sheet-gl.test.ts's imagesSettled tests pin that it settles).
test("a logo that fails to load leaves the HTML certificate", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1200 },
    deviceScaleFactor: 1,
  });
  try {
    const page = await context.newPage();
    await page.route(/sample-logo-medtech/, (route) =>
      route.request().resourceType() === "image"
        ? route.fulfill({ status: 404, body: "" })
        : route.continue(),
    );
    await page.goto(PATH);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(3000);
    await expect(page.locator(".sheet")).not.toHaveAttribute("data-gl");
  } finally {
    await context.close();
  }
});

// Scaffold tier (untagged; computed style): the HTML sheet's ink is plain on a
// desktop and roughened (#scorecard-ink) on phones and tablets (the operator,
// 2026-12-14: "Drop filter on desktop"). A desktop is a fine pointer that
// hovers, at least 1024 px wide.
for (const [name, options, plain] of [
  ["a retina desktop", { viewport: { width: 1440, height: 1200 }, deviceScaleFactor: 2 }, true],
  ["a 1× desktop", { viewport: { width: 1280, height: 1200 }, deviceScaleFactor: 1 }, true],
  [
    "a desktop window under 1024",
    { viewport: { width: 900, height: 1100 }, deviceScaleFactor: 2 },
    false,
  ],
  [
    "a phone",
    { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
    false,
  ],
  [
    "a tablet in landscape",
    {
      viewport: { width: 1180, height: 820 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    },
    false,
  ],
] as const) {
  test(`on ${name} the HTML certificate's ink is ${plain ? "plain" : "roughened"}`, async ({
    browser,
  }) => {
    const context = await browser.newContext(options);
    try {
      const page = await context.newPage();
      await page.goto(PATH);
      // Every printed element of the first strip (not the paper, the logo or the filter's own svg).
      const filters = await page
        .locator(".sheet .strip")
        .first()
        .locator(".scorecard > :not(.paper, .ink-filter, .logo)")
        .evaluateAll((els) => els.map((el) => getComputedStyle(el).filter));
      expect(filters.length).toBeGreaterThan(0);
      for (const filter of filters) {
        if (plain) expect(filter).toBe("none");
        else expect(filter).toContain("scorecard-ink");
      }
    } finally {
      await context.close();
    }
  });
}
