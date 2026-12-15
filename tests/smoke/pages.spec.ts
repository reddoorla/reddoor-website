import { test, expect, type Page, type ConsoleMessage } from "@playwright/test";

// Console messages we don't care about. Add patterns here only after seeing
// them in CI and confirming they aren't actionable. Patterns are matched
// against both the message text and the offending resource URL — Chromium's
// "Failed to load resource" text omits the URL, so URL matching is what
// actually catches third-party network noise.
const ALLOWED_CONSOLE_PATTERNS: RegExp[] = [
  // Vimeo iframe embeds + their CDN telemetry endpoints (lensflare, arclight,
  // i.vimeocdn) occasionally 403 from cloud IPs due to bot detection.
  /vimeo/i,
  // Turnstile (Cloudflare) telemetry occasionally surfaces in console.
  /turnstile|challenges\.cloudflare/i,
];

function attachConsoleWatcher(page: Page, extraAllowed: RegExp[] = []) {
  const errors: string[] = [];
  const allowed = [...ALLOWED_CONSOLE_PATTERNS, ...extraAllowed];
  const isAllowed = (s: string) => !!s && allowed.some((re) => re.test(s));

  page.on("console", (msg: ConsoleMessage) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    const url = msg.location()?.url ?? "";
    if (isAllowed(text) || isAllowed(url)) return;
    errors.push(`[console.error] ${text}${url ? ` (${url})` : ""}`);
  });

  page.on("pageerror", (err) => {
    if (isAllowed(err.message)) return;
    errors.push(`[pageerror] ${err.message}`);
  });

  return errors;
}

// "/medtech" and "/boise" are `industry` documents, not `page`s — they exercise
// the page→industry fallback in the [uid] route, and a second one catches
// rendering that is coupled to the first document's content rather than to
// its type.
const ROUTES = [
  "/",
  "/about",
  "/portfolio",
  "/twenty-for-twenty",
  "/contact",
  "/medtech",
  "/boise",
];

for (const path of ROUTES) {
  test(`${path} loads with no console errors`, { tag: "@smoke" }, async ({ page }) => {
    const errors = attachConsoleWatcher(page);
    const response = await page.goto(path, { waitUntil: "domcontentloaded" });
    expect(response?.status(), `HTTP status for ${path}`).toBe(200);
    // Wait for hydration markers — the layout footer is shared across pages.
    await expect(page.locator("footer")).toBeVisible();
    expect(errors, `console errors on ${path}`).toEqual([]);
  });
}

test("portfolio detail page loads with no console errors", { tag: "@smoke" }, async ({ page }) => {
  const errors = attachConsoleWatcher(page);
  await page.goto("/portfolio", { waitUntil: "domcontentloaded" });
  const firstProjectHref = await page
    .locator('a[href^="/portfolio/"]')
    .evaluateAll((els) =>
      els
        .map((el) => (el as HTMLAnchorElement).getAttribute("href"))
        .find((href) => href && href !== "/portfolio" && !href.includes("#")),
    );
  expect(firstProjectHref, "found a portfolio detail link").toBeTruthy();

  const response = await page.goto(firstProjectHref!, {
    waitUntil: "domcontentloaded",
  });
  expect(response?.status(), `HTTP status for ${firstProjectHref}`).toBe(200);
  await expect(page.locator("h1").first()).toBeVisible();
  expect(errors, `console errors on ${firstProjectHref}`).toEqual([]);
});

test(
  "layout survives a missing screen.orientation (old iOS Safari)",
  { tag: "@smoke" },
  async ({ browser }) => {
    // On some iOS Safari versions `screen.orientation` is undefined. The layout's
    // LandscapeModal read `screen.orientation.type` unguarded, so it threw inside
    // a Svelte $effect — which kills the effect scheduler for the whole page.
    // Simulate that environment (landscape phone, orientation API absent) and
    // assert the page still mounts cleanly with no thrown error.
    const context = await browser.newContext({
      viewport: { width: 844, height: 390 }, // a phone held in landscape
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 13_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.0 Mobile/15E148 Safari/604.1",
    });
    try {
      const page = await context.newPage();
      await page.addInitScript(() => {
        try {
          Object.defineProperty(window.screen, "orientation", {
            configurable: true,
            get: () => undefined,
          });
        } catch {
          /* platform won't let us override it; test still loads the page */
        }
      });
      const errors = attachConsoleWatcher(page);
      const response = await page.goto("/", { waitUntil: "domcontentloaded" });
      expect(response?.status()).toBe(200);
      // The footer is SSR markup, so its visibility says nothing about hydration.
      // Wait for the layout's onMount hydration marker — by then the $effect that
      // reads screen.orientation has run (effects flush before onMount), so any
      // throw has already been captured.
      await expect(page.locator("html[data-hydrated]")).toBeAttached({ timeout: 10_000 });
      expect(errors, "no error from unguarded screen.orientation access").toEqual([]);
    } finally {
      await context.close();
    }
  },
);

test("404 page renders the custom error component", { tag: "@smoke" }, async ({ page }) => {
  // The browser logs a top-level "Failed to load resource: 404" for the page
  // itself — that's expected on a 404 route, not a bug. Allow it locally.
  const errors = attachConsoleWatcher(page, [/Failed to load resource.*404/i]);
  const response = await page.goto("/portfolio/this-uid-does-not-exist", {
    waitUntil: "domcontentloaded",
  });
  expect(response?.status()).toBe(404);
  // The designed page's own copy. The giant "404" is CSS-generated decoration
  // now, so it is not text a locator can find — and "404" was never a safe
  // assertion anyway: the plain fallback page printed "Error 404" too.
  await expect(page.getByText("Nothing to see here")).toBeVisible();
  expect(errors).toEqual([]);
});

test(
  "a path with two segments gets the same 404 page as a path with one",
  { tag: "@smoke" },
  async ({ page }) => {
    // No route matches `/a/b` unless it is portfolio, showcase, audit or preview,
    // so this lands on the ROOT error boundary — which used to be a plain
    // "Error 404 / Back to home" page while single-segment misses got the
    // designed one. Assert on the designed page's own copy, not on "404": the
    // plain page said "Error 404" too, which is how the split went unnoticed.
    const errors = attachConsoleWatcher(page, [/Failed to load resource.*404/i]);
    const response = await page.goto("/this/path-does-not-exist", {
      waitUntil: "domcontentloaded",
    });
    expect(response?.status()).toBe(404);
    await expect(page.getByText("Nothing to see here")).toBeVisible();
    await expect(page.getByText("Enjoy our most recent work")).toBeVisible();
    await expect(page).toHaveTitle(/Page not found/i);
    expect(errors).toEqual([]);
  },
);

test(
  "/twenty-for-twenty supports anchor links to specific cards",
  { tag: "@nightly" },
  async ({ page }) => {
    const errors = attachConsoleWatcher(page);

    // Inbound: hash by number only should jump into the card stack.
    await page.goto("/twenty-for-twenty#02", { waitUntil: "domcontentloaded" });
    await expect(page.locator("footer")).toBeVisible();
    // The hash is resolved in a mount effect that lands just before the layout
    // stamps data-hydrated, which under load is well past 5s from DOMContentLoaded.
    await expect(page.locator("html[data-hydrated]")).toBeAttached({ timeout: 30_000 });
    await page.waitForFunction(() => window.scrollY > 100, { timeout: 5000 }).catch(() => {});

    const viewportHeight = page.viewportSize()?.height ?? 720;
    const scrollY1 = await page.evaluate(() => window.scrollY);
    expect(scrollY1, "card-2 hash should produce non-zero scroll").toBeGreaterThan(100);

    // Outbound: scroll 1 viewport further into the card stack — hash should
    // advance to a card number higher than 2. The scroll handler writes the hash
    // via replaceState on frame timing, so poll instead of a fixed settle.
    await page.evaluate((dy) => window.scrollBy(0, dy), viewportHeight);
    await expect
      .poll(
        async () => {
          const hash = await page.evaluate(() => location.hash);
          const m = hash.match(/^#(\d+)/);
          return m ? Number(m[1]) : -1;
        },
        { message: "hash should advance past card 2", timeout: 10_000 },
      )
      .toBeGreaterThan(2);

    // Bogus hash should not throw and should not scroll to a card position.
    // Leave the document first so the next goto is a full inbound navigation,
    // then come back with the bogus hash.
    await page.goto("about:blank");
    await page.goto("/twenty-for-twenty#99-nonexistent", {
      waitUntil: "domcontentloaded",
    });
    const scrollY2 = await page.evaluate(() => window.scrollY);
    expect(scrollY2, "bogus hash should leave page at top").toBeLessThan(50);

    expect(errors, "console errors on /twenty-for-twenty").toEqual([]);
  },
);

test(
  "/twenty-for-twenty lands on a card from its hash and ignores a bogus one",
  { tag: "@smoke" },
  async ({ page }) => {
    const errors = attachConsoleWatcher(page);

    await page.goto("/twenty-for-twenty#02", { waitUntil: "domcontentloaded" });
    // The page resolves its hash in a mount effect, which runs before the
    // layout's onMount stamps data-hydrated, so hydration is the signal to wait
    // on. DOMContentLoaded is not: with the CPU throttled 8x the hash scroll
    // lands about 9s after it, past the whole of a default 5s poll started there.
    await expect(page.locator("html[data-hydrated]")).toBeAttached({ timeout: 30_000 });
    await expect
      .poll(() => page.evaluate(() => window.scrollY), {
        message: "card-2 hash should produce non-zero scroll",
      })
      .toBeGreaterThan(100);

    // Leave the document first: a goto that differs only in the hash would be a
    // same-document fragment navigation, not a full inbound one. about:blank does
    // that without loading a second site page (and its images) on the dev server.
    await page.goto("about:blank");
    await page.goto("/twenty-for-twenty#99-nonexistent", { waitUntil: "domcontentloaded" });
    // The hash is resolved in an effect that has run by the time the layout
    // marks hydration, so a scroll it caused would already show.
    await expect(page.locator("html[data-hydrated]")).toBeAttached({ timeout: 30_000 });
    expect(
      await page.evaluate(() => window.scrollY),
      "bogus hash should leave page at top",
    ).toBeLessThan(50);

    expect(errors, "console errors on /twenty-for-twenty").toEqual([]);
  },
);

// P1-150: what a search engine or a buyer's assistant reads about the studio.
// The Organization block must parse, say the studio builds websites, and link
// the GitHub org; the home page must have a non-empty <title> naming Reddoor.
// Copy may change, so this asserts the facts a reader relies on, not wording.
test(
  "home page carries a parseable Organization JSON-LD that names web work and links GitHub",
  { tag: "@smoke" },
  async ({ page }) => {
    await page.goto("/");
    const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
    const orgs = blocks
      .map((text) => JSON.parse(text) as Record<string, unknown>)
      .filter((block) => block["@type"] === "Organization");
    expect(orgs.length).toBeGreaterThan(0);
    const org = orgs[0];
    expect(org.sameAs).toContain("https://github.com/reddoorla");
    expect(org.knowsAbout).toEqual(expect.arrayContaining(["Website design"]));
    expect(String(org.description)).toMatch(/website/i);
    await expect(page).toHaveTitle(/Reddoor/);
  },
);
