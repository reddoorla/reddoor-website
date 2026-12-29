import { test, expect } from "@playwright/test";
import sharp from "sharp";
import { LOW_ANSWER_TELLS } from "../../src/lib/server/friction-survey-notes";

// /friction-score, the Brand Friction lead-gen landing page and its survey
// pop-up. What is asserted is what a visitor or a crawler meets: the headline,
// buttons that open the survey (or, without JS, reach a note), a page that may
// be indexed, the survey run to a scorecard, no route in from the site's own
// pages, and nothing inside the page that scrolls in a box (the operator's
// style rule, 2026-12-08).
const PATH = "/friction-score";
const CTA = "Get My Friction Score";

test("the headline is the page's level-one heading", { tag: "@smoke" }, async ({ page }) => {
  await page.goto(PATH);
  await expect(
    page.getByRole("heading", { level: 1, name: "Is your brand slowing down your next yes?" }),
  ).toBeVisible();
});

// Launched with the survey: the staging-only gate and its noindex are gone.
test("the page renders and may be indexed", { tag: "@smoke" }, async ({ page }) => {
  const res = await page.goto(PATH);
  expect(res?.status()).toBe(200);
  expect(res?.headers()["x-robots-tag"] ?? "").not.toContain("noindex");
  await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(0);
});

test("every Get My Friction Score button opens the survey", { tag: "@smoke" }, async ({ page }) => {
  await page.goto(PATH);
  const links = page.getByRole("link", { name: CTA });
  const count = await links.count();
  expect(count).toBeGreaterThanOrEqual(3);
  for (let i = 0; i < count; i++) {
    await links.nth(i).click();
    const dialog = page.getByRole("dialog", { name: "Brand Friction Survey" });
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  }
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test(
    "every Get My Friction Score button lands on the page's note",
    { tag: "@smoke" },
    async ({ page }) => {
      await page.goto(PATH);
      const hrefs = new Set(
        await page
          .getByRole("link", { name: CTA })
          .evaluateAll((els) => els.map((a) => a.getAttribute("href"))),
      );
      expect(hrefs.size).toBeGreaterThan(0);
      for (const href of hrefs) {
        expect(href!.startsWith("#"), `${href} is on the page`).toBe(true);
        await expect(page.locator(href!)).toContainText("needs JavaScript");
      }
    },
  );
});

test(
  "the survey runs from the intro to the visitor's own scorecard",
  { tag: "@smoke" },
  async ({ page }) => {
    let posted: Record<string, unknown> | undefined;
    await page.route("**/api/friction-survey", async (route) => {
      posted = route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: '{"success":true}',
      });
    });
    await page.route("**/challenges.cloudflare.com/**", (route) => route.abort());
    await page.goto(`${PATH}?utm_source=ig`);
    await page.getByRole("link", { name: CTA }).first().click();
    // The dialog is named by each screen's heading, so it is found by role
    // alone once open.
    await expect(page.getByRole("dialog", { name: "Brand Friction Survey" })).toBeVisible();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Get Started" }).click();

    // Next without an answer is refused, and says why.
    await dialog.getByRole("button", { name: "Next Question" }).click();
    await expect(dialog.getByRole("alert")).toBeVisible();

    // 1 everywhere, then 5 for the last three: (15 + 15 − 18) / 72 = 16.7, so 17.
    for (let i = 1; i <= 18; i++) {
      await expect(
        dialog.getByRole("heading", { name: new RegExp(`Statement ${i} of 18`) }),
      ).toBeVisible();
      await dialog.getByRole("radio", { name: i > 15 ? /^5 / : /^1 / }).check();
      await dialog.getByRole("button", { name: i < 18 ? "Next Question" : "Finish" }).click();
    }

    await expect(
      dialog.getByRole("heading", { name: "Your Brand Friction Scorecard is ready." }),
    ).toBeVisible();
    await dialog.getByLabel("First name").fill("Ada");
    await dialog.getByLabel("Email").fill("ada@example.com");
    await dialog.getByLabel("Company", { exact: false }).first().fill("Lovelace Medical");
    await dialog.getByLabel("Your role").selectOption("Founder or CEO");
    await dialog.getByRole("button", { name: "Show my Scorecard" }).click();

    await expect(
      dialog.getByRole("heading", { name: "Your Brand Friction Scorecard" }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("img", { name: /17 out of 100.*Ada, Lovelace Medical/ }),
    ).toBeAttached();
    // Five categories tie at 0; the Biggest Barrier is the earliest of them.
    await expect(dialog.getByText(/^Biggest Barrier$/).first()).toBeVisible();
    await expect(dialog.locator("li", { hasText: "Biggest Barrier" })).toContainText(
      "Message Clarity",
    );
    expect(posted?.answers).toEqual([...Array(15).fill(1), 5, 5, 5]);
    expect(String(posted?.sourceUrl)).toContain("utm_source=ig");
    expect(posted?.source).toEqual({ landingPage: PATH, utm: "utm_source=ig" });

    // What a low answer tells Reddoor is for Reddoor only (Tim, 2026-12-14).
    const html = await page.content();
    for (const tell of Object.values(LOW_ANSWER_TELLS)) expect(html).not.toContain(tell);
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

// The sheet is drawn with WebGL below 1.5× (gl-gate.ts) and stays HTML where
// WebGL2 is missing. Each test first waits for the sheet's script to ask for
// a WebGL2 context, so it reads the sheet after its decision, not before.
test.describe("the sheet's WebGL path", () => {
  test.use({ deviceScaleFactor: 1 });

  test("without WebGL2 the HTML certificate stays", { tag: "@smoke" }, async ({ page }) => {
    await page.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (
        this: HTMLCanvasElement,
        kind: string,
        ...rest: unknown[]
      ) {
        if (kind !== "webgl2")
          return (get as (...a: unknown[]) => unknown).call(this, kind, ...rest);
        const g = globalThis as { __gl2?: number };
        g.__gl2 = (g.__gl2 ?? 0) + 1;
        return null;
      } as typeof get;
    });
    await page.goto(PATH);
    await page.waitForFunction(() => ((globalThis as { __gl2?: number }).__gl2 ?? 0) > 0);
    await expect(page.locator(".sheet")).not.toHaveAttribute("data-gl");
    await expect(page.locator("canvas[data-sheet-gl]")).toHaveCount(0);
  });

  test("with WebGL2 the certificate is drawn on a canvas", { tag: "@smoke" }, async ({ page }) => {
    await page.goto(PATH);
    const webgl2 = await page.evaluate(
      () => document.createElement("canvas").getContext("webgl2") !== null,
    );
    test.skip(!webgl2, "this browser has no WebGL2");
    await expect(page.locator(".sheet")).toHaveAttribute("data-gl", "", { timeout: 15_000 });
    await expect(page.locator("canvas[data-sheet-gl]")).toBeAttached();
  });
});

// Scaffold tier (untagged): a ghost card's words reach the page only through
// CSS (FrictionScorecard's ghost mode). Each ghost's ::before shows its
// data-text, and the footer's ::after shows its data-after (#453).
test("a ghost card's pseudo-element content is its data-text", async ({ page }) => {
  await page.goto(PATH);
  const ghosts = await page.locator(".sheet .ghost[data-text]").evaluateAll((els) =>
    els.map((el) => ({
      text: el.getAttribute("data-text") ?? "",
      after: el.getAttribute("data-after"),
      before: getComputedStyle(el, "::before").content,
      tail: getComputedStyle(el, "::after").content,
    })),
  );
  expect(ghosts.length).toBeGreaterThan(0);
  for (const g of ghosts) {
    expect(g.before, g.text).toBe(JSON.stringify(g.text));
    if (g.after !== null) expect(g.tail, g.text).toBe(JSON.stringify(g.after));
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
      // The bodies of every script the page loads. The GL module's shader
      // source is in one of them only if the module was requested.
      const scripts: Promise<string>[] = [];
      page.on("response", (r) => {
        if (r.request().resourceType() === "script") scripts.push(r.text().catch(() => ""));
      });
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
      // Positive control on the 1× sibling: the module's source does arrive.
      const requested = (await Promise.all(scripts)).some((b) => b.includes("u_shadowAlpha"));
      expect(requested, "the GL module was requested").toBe(gl);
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
