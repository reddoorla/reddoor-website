import { test, expect, type Page } from "@playwright/test";

// The root layout moves two things of its own accord: the header and the page
// fade (Svelte transitions, which run as JS animations no CSS can switch off),
// and the scroll position, which it returns to the top after a navigation.

const FIXTURE = "/dev/a11y-fixtures";

const hydrated = (page: Page) =>
  expect(page.locator("html[data-hydrated]")).toBeAttached({ timeout: 30_000 });

const scrollY = (page: Page) => page.evaluate(() => window.scrollY);

/** Scrolls to the middle of the 20 for 20 deck, and returns the position. */
const intoDeck = (page: Page) =>
  page.evaluate(() => {
    const deck = document.querySelector<HTMLElement>("[data-deck]")!;
    scrollTo({ top: deck.offsetTop + deck.offsetHeight / 2, behavior: "instant" });
    return window.scrollY;
  });

/** Client-side navigation, by a link the page's own router handles. */
async function follow(page: Page, href: string) {
  await page.evaluate((to) => {
    const link = document.createElement("a");
    link.href = to;
    document.querySelector("main")!.append(link);
    link.click();
  }, href);
  await expect(page).toHaveURL(new RegExp(`${href}(#|$)`));
}

test.describe("the layout under a motion preference", { tag: "@smoke" }, () => {
  /** Names of the layout's own parts that were animated, as they are. */
  async function animated(page: Page, reducedMotion: "reduce" | "no-preference") {
    await page.emulateMedia({ reducedMotion });
    await page.addInitScript(() => {
      const seen: string[] = ((window as unknown as { __animated: string[] }).__animated = []);
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (frames, options) {
        const duration = typeof options === "number" ? options : Number(options?.duration ?? 0);
        if (duration > 0) {
          if (this.matches("[data-page-transition]")) seen.push("page");
          // The bars that hold the wordmark, whichever of them is showing.
          else if (this.parentElement?.matches("[data-page-transition]")) seen.push("header");
        }
        return animate.call(this, frames, options);
      };
    });
    await page.goto(FIXTURE);
    await hydrated(page);
    await page.evaluate(() => scrollTo({ top: 1500, behavior: "instant" }));
    // The bar that stays on screen while the page scrolls.
    await expect(
      page.getByRole("link", { name: "Reddoor Creative", exact: true }).last(),
    ).toBeInViewport();
    await follow(page, "/contact");
    await expect(page.locator("[data-page-transition]")).toHaveCount(1);
    return page.evaluate(() => [
      ...new Set((window as unknown as { __animated: string[] }).__animated),
    ]);
  }

  test("nothing flies or fades for a visitor who asked for less motion", async ({ page }) => {
    expect(await animated(page, "reduce")).toEqual([]);
  });

  // The homepage's button is above the picture that covers its hero (#417), so
  // it has to leave with the hero: the layout's nav is there from then on.
  test("past the homepage's hero there is one menu button, and it opens", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await hydrated(page);
    const open = page.getByRole("button", { name: "Open menu" });
    const wordmark = page.getByRole("link", { name: "Reddoor Creative", exact: true });
    await expect(open).toHaveCount(1);
    await expect(wordmark).toHaveCount(0);
    await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
    await expect(wordmark.first()).toBeAttached();
    await expect(open).toHaveCount(1);
    await open.click();
    await expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible();
  });

  // The menu does not stop the page scrolling under it, so the button that
  // opened it can be gone when it closes.
  for (const width of [1280, 390])
    test(`the homepage's menu closed past the hero gives focus to the nav (${width})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/");
      await hydrated(page);
      await page.getByRole("button", { name: "Open menu" }).press("Enter");
      const menu = page.getByRole("dialog", { name: "Menu" });
      await expect(menu.getByRole("button", { name: "Close menu" })).toBeFocused();
      await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
      await expect(
        page.getByRole("link", { name: "Reddoor Creative", exact: true }).first(),
      ).toBeAttached();
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
      const nav = page.getByRole("navigation", { name: "Main", exact: true });
      await expect(nav.locator(":focus")).toHaveCount(1);
    });

  // The homepage has a menu of its own; every other page uses the layout's.
  for (const path of ["/", "/about"])
    test(`the menu on ${path} opens at once for them too`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      const slides = async (reducedMotion: "reduce" | "no-preference") => {
        await page.emulateMedia({ reducedMotion });
        await page.goto(path);
        await hydrated(page);
        // The homepage's own button and the layout's are both there for a
        // moment, while the layout's leaves.
        const open = page.getByRole("button", { name: "Open menu" });
        await expect(open).toHaveCount(1);
        await open.press("Enter");
        const menu = page.getByRole("dialog", { name: "Menu" });
        // Fully in place, so a slide has been and gone by now.
        await expect(menu).toBeInViewport({ ratio: 1 });
        return page.evaluate(() =>
          (window as unknown as { __animated: string[] }).__animated.includes("menu"),
        );
      };
      await page.addInitScript(() => {
        const seen: string[] = ((window as unknown as { __animated: string[] }).__animated = []);
        const animate = Element.prototype.animate;
        Element.prototype.animate = function (frames, options) {
          const duration = typeof options === "number" ? options : Number(options?.duration ?? 0);
          if (duration > 0 && this.matches('[role="dialog"]')) seen.push("menu");
          return animate.call(this, frames, options);
        };
      });
      expect(await slides("reduce")).toBe(false);
      expect(await slides("no-preference"), "the control").toBe(true);
    });

  test("the header flies and the page fades for everyone else", async ({ page }) => {
    expect((await animated(page, "no-preference")).sort()).toEqual(["header", "page"]);
  });
});

test.describe("the layout's return to the top", { tag: "@smoke" }, () => {
  // With motion allowed, the return waits for the old page to fade out. The
  // clock is Playwright's, so the wait is skipped rather than slept through.
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.clock.install();
  });

  test("a visitor who scrolls as the page loads is left where they are", async ({ page }) => {
    await page.goto(FIXTURE);
    await page.evaluate(async () => {
      while (!document.documentElement.dataset.hydrated) await new Promise(requestAnimationFrame);
      scrollTo({ top: 1500, behavior: "instant" });
    });
    await page.clock.fastForward(2000);
    expect(await scrollY(page)).toBeGreaterThan(0);
  });

  // The deck writes a card's hash into the address as it scrolls. Under reduced
  // motion it mounts while the page is still where the last one was left.
  test("the 20 for 20 deck starts at the top under reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(FIXTURE);
    await hydrated(page);
    await page.evaluate(() => {
      const room = document.createElement("div");
      room.style.height = "8000px";
      document.querySelector("main")!.append(room);
      scrollTo({ top: 2500, behavior: "instant" });
    });
    await follow(page, "/twenty-for-twenty");
    // The deck itself, not the error page a failed mount leaves at the top.
    await expect(page.getByRole("heading", { level: 1, name: "20 for 20" })).toBeAttached();
    await expect.poll(() => scrollY(page)).toBe(0);
    await expect(page).toHaveURL(/\/twenty-for-twenty$/);

    // The deck wrote the address as it mounted; Back must still find the page.
    await follow(page, "/contact");
    await expect(page.getByRole("heading", { level: 1, name: "20 for 20" })).toHaveCount(0);
    await page.goBack();
    await expect(page.getByRole("heading", { level: 1, name: "20 for 20" })).toBeAttached();
  });

  test("a card's address reached from further down the page opens that card", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(FIXTURE);
    await hydrated(page);
    // The card's own address, as the deck writes it.
    await follow(page, "/twenty-for-twenty");
    await expect(page.getByRole("heading", { level: 1, name: "20 for 20" })).toBeAttached();
    let at = 0;
    await expect(async () => {
      at = await intoDeck(page);
      await expect(page).toHaveURL(/#\d+-/, { timeout: 500 });
    }).toPass();
    const card = new URL(page.url()).hash;
    await follow(page, FIXTURE);
    await page.evaluate(() => {
      const room = document.createElement("div");
      room.style.height = "8000px";
      document.querySelector("main")!.append(room);
      scrollTo({ top: 1500, behavior: "instant" });
    });
    await page.goBack();
    await expect(page.getByRole("heading", { level: 1, name: "20 for 20" })).toBeAttached();
    await expect.poll(() => scrollY(page)).toBeGreaterThan(at - 720);
    expect(new URL(page.url()).hash).toBe(card);
  });

  test("a page reached by a link starts at the top, and an in-page link followed at once holds", async ({
    page,
  }) => {
    await page.goto(FIXTURE);
    await hydrated(page);
    await page.evaluate(() => scrollTo({ top: 1500, behavior: "instant" }));
    await follow(page, "/contact");
    await page.clock.fastForward(2000);
    await expect.poll(() => scrollY(page)).toBe(0);

    await follow(page, FIXTURE);
    await page.evaluate(() => {
      const target = document.createElement("div");
      target.id = "further-down";
      target.textContent = "Further down";
      target.style.marginTop = "1500px";
      document.querySelector("main")!.append(target);
      location.hash = "further-down";
    });
    await expect(page.locator("#further-down")).toBeInViewport();
    await page.clock.fastForward(2000);
    await expect(page.locator("#further-down")).toBeInViewport();
  });
});

// The page being left fades out above the new one. Chrome holds the reader's place
// when it goes; Safari does not, so that help is switched off here.
test(
  "Back to a card opens that card where the browser does not hold the place",
  { tag: "@smoke" },
  async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/twenty-for-twenty");
    await hydrated(page);
    await page.addStyleTag({ content: "* { overflow-anchor: none !important; }" });
    let at = 0;
    await expect(async () => {
      at = await intoDeck(page);
      await expect(page).toHaveURL(/#\d+-/, { timeout: 500 });
    }).toPass();
    const card = new URL(page.url()).hash;
    await follow(page, FIXTURE);
    await expect(page.locator("[data-page-transition]")).toHaveCount(1);
    await page.goBack();
    await expect(page.getByRole("heading", { level: 1, name: "20 for 20" })).toBeAttached();
    await expect(page.locator("[data-page-transition]")).toHaveCount(1);
    // At most where the reader was, and not back at the top.
    await expect.poll(() => scrollY(page)).toBeLessThanOrEqual(at);
    expect(await scrollY(page)).toBeGreaterThan(at - 720);
    await expect(page).toHaveURL(new RegExp(`${card}$`));
  },
);

// Outside the group above: its clock also hides the browser's own record of how
// the page was reached, which the layout reads.
test(
  "a visitor who scrolls before the page's script runs is left there too",
  { tag: "@smoke" },
  async ({ page }) => {
    // Reduced motion, so that a reset would be a jump and not a slow scroll that
    // is still under way when the position is read.
    await page.emulateMedia({ reducedMotion: "reduce" });
    // Hold the app's entry back until the visitor has scrolled.
    let release = () => {};
    const scrolled = new Promise<void>((resolve) => (release = resolve));
    await page.route(
      /\/client\/entry\/start|\/client\/app\.js|\/runtime\/client\/entry/,
      async (route) => {
        await scrolled;
        await route.continue();
      },
    );
    await page.goto(FIXTURE, { waitUntil: "commit" });
    await expect
      .poll(() =>
        page.evaluate(() => {
          scrollTo({ top: 1500, behavior: "instant" });
          return window.scrollY;
        }),
      )
      .toBeGreaterThan(0);
    await expect(page.locator("html[data-hydrated]")).toHaveCount(0);
    release();
    await hydrated(page);
    expect(await scrollY(page)).toBeGreaterThan(0);
  },
);
