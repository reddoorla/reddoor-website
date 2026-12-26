import { test, expect, type Page } from "@playwright/test";

// The root layout moves two things of its own accord: the header and the page
// fade (Svelte transitions, which run as JS animations no CSS can switch off),
// and the scroll position, which it returns to the top after a navigation.

const FIXTURE = "/dev/a11y-fixtures";

const hydrated = (page: Page) =>
  expect(page.locator("html[data-hydrated]")).toBeAttached({ timeout: 30_000 });

/** Client-side navigation, by a link the page's own router handles. */
async function follow(page: Page, href: string) {
  await page.evaluate((to) => {
    const link = document.createElement("a");
    link.href = to;
    document.querySelector("main")!.append(link);
    link.click();
  }, href);
  await expect(page).toHaveURL(new RegExp(`${href}$`));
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

  const scrollY = (page: Page) => page.evaluate(() => window.scrollY);

  test("a visitor who scrolls as the page loads is left where they are", async ({ page }) => {
    await page.goto(FIXTURE);
    await page.evaluate(async () => {
      while (!document.documentElement.dataset.hydrated) await new Promise(requestAnimationFrame);
      scrollTo({ top: 1500, behavior: "instant" });
    });
    await page.clock.fastForward(2000);
    expect(await scrollY(page)).toBe(1500);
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
