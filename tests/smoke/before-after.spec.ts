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

  test("names both images", async ({ page }) => {
    await gotoHydrated(page);
    const box = page.locator("[data-before-after]");
    await expect(
      box.getByRole("img", { name: "The old Roalson Interests site on an iMac" }),
    ).toBeAttached();
    await expect(
      box.getByRole("img", { name: "The new Roalson Interests site on an iMac" }),
    ).toBeAttached();
  });

  test("moves with the keyboard", async ({ page }) => {
    await gotoHydrated(page);
    const handle = slider(page);
    await handle.focus();
    const value = async (): Promise<number> => Number(await handle.getAttribute("aria-valuenow"));
    const start = await value();
    await page.keyboard.press("ArrowRight");
    await expect.poll(value).toBeGreaterThan(start);
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await expect.poll(value).toBeLessThan(start);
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

  test("follows a mouse drag", async ({ page }) => {
    await gotoHydrated(page);
    const r = await page
      .locator("[data-before-after]")
      .evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect);
    const y = r.top + r.height / 4;
    await page.mouse.move(r.left + r.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(r.left + r.width * 0.2, y, { steps: 5 });
    await page.mouse.up();
    const handle = slider(page);
    await expect
      .poll(async () => Number(await handle.getAttribute("aria-valuenow")))
      .toBeLessThan(30);
    await expect(handle).toBeFocused();
    expect(await handle.evaluate((el) => el.matches(":focus-visible"))).toBe(false);
  });

  test("the divider decides which image is seen", async ({ page }) => {
    await gotoHydrated(page);
    const sideAt = (fraction: number) =>
      page.locator("[data-before-after]").evaluate((el, f) => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width * f, r.top + r.height * 0.1);
        return hit?.closest("[data-before-after-side]")?.getAttribute("data-before-after-side");
      }, fraction);
    await expect.poll(() => sideAt(0.25)).toBe("before");
    await expect.poll(() => sideAt(0.75)).toBe("after");
    await slider(page).focus();
    await page.keyboard.press("Home");
    await expect.poll(() => sideAt(0.25)).toBe("after");
    await page.keyboard.press("End");
    await expect.poll(() => sideAt(0.75)).toBe("before");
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

  type TouchType = "touchStart" | "touchMove" | "touchEnd";

  async function touchSurface(page: Page) {
    await gotoHydrated(page);
    await page.waitForTimeout(1000);
    await page.locator("[data-before-after]").scrollIntoViewIfNeeded();
    const r = await page
      .locator("[data-before-after]")
      .evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect);
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: TouchType, x: number, y: number) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }],
      });
    return { r, touch };
  }

  test("a touch drag moves the divider", async ({ page }) => {
    const { r, touch } = await touchSurface(page);
    const y = r.top + r.height / 4;
    await touch("touchStart", r.left + r.width / 2, y);
    await touch("touchMove", r.left + r.width * 0.4, y);
    await touch("touchMove", r.left + r.width * 0.3, y);
    await touch("touchMove", r.left + r.width * 0.2, y);
    await touch("touchEnd", r.left + r.width * 0.2, y);
    await expect(slider(page)).toHaveAttribute("aria-valuenow", "20");
  });

  test("a vertical touch scroll leaves the divider alone", async ({ page }) => {
    const { r, touch } = await touchSurface(page);
    const x = r.left + r.width * 0.15;
    const y = r.top + r.height * 0.6;
    const scrolledFrom = await page.evaluate(() => scrollY);
    await touch("touchStart", x, y);
    for (let step = 1; step <= 10; step++) await touch("touchMove", x, y - step * 20);
    await touch("touchEnd", x, y - 200);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(scrolledFrom);
    await expect(slider(page)).toHaveAttribute("aria-valuenow", "50");
    await expect(slider(page)).not.toBeFocused();
  });

  test("a tap moves the divider to the tap", async ({ page }) => {
    const { r, touch } = await touchSurface(page);
    const y = r.top + r.height / 4;
    await touch("touchStart", r.left + r.width * 0.3, y);
    await touch("touchEnd", r.left + r.width * 0.3, y);
    await expect(slider(page)).toHaveAttribute("aria-valuenow", "30");
  });

  test("a vertical swipe that starts on the handle scrolls the page", async ({ page }) => {
    const { touch } = await touchSurface(page);
    const h = await slider(page).evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect);
    const x = h.left + h.width / 2;
    const y = h.top + h.height / 2;
    const scrolledFrom = await page.evaluate(() => scrollY);
    await touch("touchStart", x, y);
    for (let step = 1; step <= 10; step++) await touch("touchMove", x, y - step * 20);
    await touch("touchEnd", x, y - 200);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(scrolledFrom);
    await expect(slider(page)).toHaveAttribute("aria-valuenow", "50");
    await expect(slider(page)).not.toBeFocused();
  });

  test("a scroll that starts sideways puts the divider back", async ({ page }) => {
    const { r, touch } = await touchSurface(page);
    const x = r.left + r.width * 0.15;
    const y = r.top + r.height * 0.6;
    const scrolledFrom = await page.evaluate(() => scrollY);
    await touch("touchStart", x, y);
    await touch("touchMove", x + 8, y + 3);
    for (let step = 1; step <= 10; step++) await touch("touchMove", x + 8, y + 3 - step * 20);
    await touch("touchEnd", x + 8, y - 197);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(scrolledFrom);
    await expect(slider(page)).toHaveAttribute("aria-valuenow", "50");
    await expect(slider(page)).not.toBeFocused();
  });
});
