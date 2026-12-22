import { test, expect, type Page } from "@playwright/test";

const FIXTURE = "/dev/a11y-fixtures";

const svg = (fill: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900"><rect width="1200" height="900" fill="${fill}"/></svg>`;

async function gotoHydrated(page: Page): Promise<void> {
  await page
    .context()
    .route("**/images.prismic.io/**", (route) =>
      route.fulfill({ status: 200, contentType: "image/svg+xml", body: svg("#2a2f33") }),
    );
  await page.goto(FIXTURE, { waitUntil: "load" });
  await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
  await page.locator("[data-before-after]").scrollIntoViewIfNeeded();
}

const slider = (page: Page) => page.getByRole("slider", { name: "Before and After comparison" });

test.describe("Before/after slider", { tag: "@smoke" }, () => {
  test("is a named slider that starts in the middle", async ({ page }) => {
    await gotoHydrated(page);
    await expect(slider(page)).toHaveAttribute("aria-valuenow", "50");
    await expect(slider(page)).toHaveAttribute("aria-valuemin", "0");
    await expect(slider(page)).toHaveAttribute("aria-valuemax", "100");
    await expect(slider(page)).toHaveAttribute("aria-valuetext", "50% Before, 50% After");
  });

  test("moves with the keyboard", async ({ page }) => {
    await gotoHydrated(page);
    const handle = slider(page);
    await handle.focus();
    await page.keyboard.press("ArrowRight");
    await expect(handle).toHaveAttribute("aria-valuenow", "55");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await expect(handle).toHaveAttribute("aria-valuenow", "45");
    await page.keyboard.press("End");
    await expect(handle).toHaveAttribute("aria-valuenow", "100");
    await page.keyboard.press("Home");
    await expect(handle).toHaveAttribute("aria-valuenow", "0");
  });

  test("shows a focus ring when reached by keyboard", async ({ page }) => {
    await gotoHydrated(page);
    const handle = slider(page);
    await handle.focus();
    await page.keyboard.press("ArrowRight");
    await expect(handle).toBeFocused();
    expect(await handle.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe("none");
  });

  test("follows a mouse press anywhere on the image", async ({ page }) => {
    await gotoHydrated(page);
    const box = page.locator("[data-before-after]");
    const width = await box.evaluate((el) => el.clientWidth);
    await box.click({ position: { x: 4, y: 20 } });
    await expect(slider(page)).toHaveAttribute("aria-valuenow", /^[0-9]$/);
    await box.click({ position: { x: width - 4, y: 20 } });
    await expect(slider(page)).toHaveAttribute("aria-valuenow", /^(9[1-9]|100)$/);
  });

  test("has no scrollbar of its own", async ({ page }) => {
    await gotoHydrated(page);
    const overflow = await page.locator("[data-before-after]").evaluate((el) => ({
      x: el.scrollWidth - el.clientWidth,
      y: el.scrollHeight - el.clientHeight,
      style: getComputedStyle(el).overflow,
    }));
    expect(overflow.x).toBeLessThanOrEqual(0);
    expect(overflow.y).toBeLessThanOrEqual(0);
    expect(["auto", "scroll"]).not.toContain(overflow.style);
  });
});

test.describe("Before/after slider, scaffold", () => {
  test.use({ hasTouch: true });

  test("a touch drag moves the divider", async ({ page }) => {
    await gotoHydrated(page);
    const r = await page
      .locator("[data-before-after]")
      .evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect);
    const y = r.top + r.height / 4;
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: string, x: number) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }],
      });
    await touch("touchStart", r.left + r.width / 2);
    await touch("touchMove", r.left + r.width * 0.4);
    await touch("touchMove", r.left + r.width * 0.3);
    await touch("touchMove", r.left + r.width * 0.2);
    await touch("touchEnd", r.left + r.width * 0.2);
    await expect(slider(page)).toHaveAttribute("aria-valuenow", "20");
  });

  test("the divider decides which image is seen", async ({ page }) => {
    await gotoHydrated(page);
    const sideAt = (fraction: number) =>
      page.locator("[data-before-after]").evaluate((el, f) => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width * f, r.top + r.height * 0.1);
        return hit?.closest("[data-before-after-side]")?.getAttribute("data-before-after-side");
      }, fraction);
    expect(await sideAt(0.25)).toBe("before");
    expect(await sideAt(0.75)).toBe("after");
    await slider(page).focus();
    await page.keyboard.press("Home");
    expect(await sideAt(0.25)).toBe("after");
    await page.keyboard.press("End");
    expect(await sideAt(0.75)).toBe("before");
  });
});
