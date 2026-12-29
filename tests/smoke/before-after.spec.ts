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
    const box = page.locator("[data-before-after]");
    const width = await box.evaluate((el) => el.clientWidth);
    await box.hover({ position: { x: width / 2, y: 20 } });
    await page.mouse.down();
    await box.hover({ position: { x: width * 0.2, y: 20 } });
    await page.mouse.up();
    const handle = slider(page);
    await expect
      .poll(async () => Number(await handle.getAttribute("aria-valuenow")))
      .toBeLessThan(30);
    await expect(handle).toBeFocused();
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

const shown = (page: Page): Promise<number> =>
  page
    .locator("[data-before-after]")
    .evaluate((el) =>
      Number.parseFloat((el as HTMLElement).style.getPropertyValue("--ba-position")),
    );

const reported = async (page: Page): Promise<number> =>
  Number(await slider(page).getAttribute("aria-valuenow"));

test.describe("Before/after slider glide", { tag: "@nightly" }, () => {
  const LONGER_THAN_A_GLIDE = 2000;

  async function pausedSurface(page: Page, reducedMotion: "reduce" | "no-preference") {
    await page.emulateMedia({ reducedMotion });
    await gotoHydrated(page);
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 5000);
    const box = page.locator("[data-before-after]");
    const width = await box.evaluate((el) => el.clientWidth);
    const at = (percent: number) => ({ position: { x: (width * percent) / 100, y: 20 } });
    return { box, at };
  }

  test("a click glides there, and reports the target at once", async ({ page }) => {
    const { box, at } = await pausedSurface(page, "no-preference");
    await box.click(at(80));
    expect(await reported(page)).toBe(80);
    expect(await shown(page)).toBe(50);
    await page.clock.runFor(100);
    const partWay = await shown(page);
    expect(partWay).toBeGreaterThan(50);
    expect(partWay).toBeLessThan(79);
    await page.clock.runFor(LONGER_THAN_A_GLIDE);
    expect(await shown(page)).toBeCloseTo(80, 0);
  });

  test("a drag from the handle is 1:1 from its first move", async ({ page }) => {
    const { box, at } = await pausedSurface(page, "no-preference");
    await box.hover(at(50));
    await page.mouse.down();
    for (const percent of [55, 62, 48]) {
      await box.hover(at(percent));
      expect(await shown(page)).toBeCloseTo(percent, 0);
    }
    await page.mouse.up();
  });

  test("a drag that starts mid-glide catches up without a jump, then is 1:1", async ({ page }) => {
    const { box, at } = await pausedSurface(page, "no-preference");
    await box.hover(at(80));
    await page.mouse.down();
    await page.clock.runFor(60);
    const beforeMove = await shown(page);
    await box.hover(at(78));
    expect(await shown(page)).toBeCloseTo(beforeMove, 5);
    await page.clock.runFor(17);
    const afterMove = await shown(page);
    expect(afterMove).toBeGreaterThan(beforeMove);
    expect(afterMove).toBeLessThan(78);
    await page.clock.runFor(LONGER_THAN_A_GLIDE);
    expect(await shown(page)).toBeCloseTo(78, 0);
    await box.hover(at(30));
    expect(await shown(page)).toBeCloseTo(30, 0);
    await page.mouse.up();
  });

  test("a second click and a key take over from where the divider is", async ({ page }) => {
    const { box, at } = await pausedSurface(page, "no-preference");
    await box.click(at(90));
    await page.clock.runFor(60);
    const partWay = await shown(page);
    await box.click(at(10));
    expect(await shown(page)).toBeCloseTo(partWay, 5);
    await page.clock.runFor(17);
    const turned = await shown(page);
    expect(turned).toBeLessThan(partWay);
    expect(turned).toBeGreaterThan(10);
    await page.keyboard.press("ArrowRight");
    const stepped = await shown(page);
    expect(stepped).toBeGreaterThan(turned);
    expect(await reported(page)).toBe(Math.round(stepped));
    await page.clock.runFor(17);
    expect(await shown(page)).toBe(stepped);
    await page.clock.runFor(LONGER_THAN_A_GLIDE);
    expect(await shown(page)).toBe(stepped);
  });

  test("a second press as the handle glides in still takes the divider to the pointer", async ({
    page,
  }) => {
    const { box } = await pausedSurface(page, "no-preference");
    const r = await box.evaluate((el) => {
      el.scrollIntoView({ block: "end", behavior: "instant" });
      return el.getBoundingClientRect().toJSON() as DOMRect;
    });
    const grip = (await slider(page).boundingBox())!;
    await page.mouse.click(r.left + r.width * 0.9, grip.y + grip.height / 2);
    const target = await reported(page);
    // The handle is under the pointer before the divider has arrived.
    for (let frame = 0; frame < 60 && target - (await shown(page)) > 2; frame++) {
      await page.clock.runFor(16);
    }
    expect(target - (await shown(page))).toBeLessThan(2);
    expect(target - (await shown(page))).toBeGreaterThan(0.2);
    await page.mouse.down();
    await page.mouse.up();
    await page.clock.runFor(LONGER_THAN_A_GLIDE);
    expect(await shown(page)).toBeCloseTo(90, 0);
  });

  test("a click moves it at once under reduced motion", async ({ page }) => {
    const { box, at } = await pausedSurface(page, "reduce");
    await box.click(at(80));
    expect(await shown(page)).toBeCloseTo(80, 0);
  });

  test.describe("by touch", () => {
    test.use({ hasTouch: true });

    test("a touch the browser cancels mid-glide puts the divider back at once", async ({
      page,
    }) => {
      const { box } = await pausedSurface(page, "no-preference");
      const r = await box.evaluate((el) => {
        el.scrollIntoView({ block: "center", behavior: "instant" });
        return el.getBoundingClientRect().toJSON() as DOMRect;
      });
      const x = r.left + r.width * 0.15;
      const y = r.top + r.height / 2;
      const cdp = await page.context().newCDPSession(page);
      const touch = (type: "touchStart" | "touchMove" | "touchCancel", at?: number) =>
        cdp.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: at === undefined ? [] : [{ x: at, y }],
        });
      await touch("touchStart", x);
      await touch("touchMove", x + 20);
      await touch("touchMove", x + 24);
      await expect.poll(() => reported(page)).toBeLessThan(30);
      await page.clock.runFor(34);
      expect(await shown(page)).toBeLessThan(50);
      await touch("touchCancel");
      await expect.poll(() => reported(page)).toBe(50);
      expect(await shown(page)).toBe(50);
      await page.clock.runFor(LONGER_THAN_A_GLIDE);
      expect(await shown(page)).toBe(50);
    });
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

  test("the divider decides which image is seen", async ({ page }) => {
    await gotoHydrated(page);
    const sideAt = (fraction: number) =>
      page.locator("[data-before-after]").evaluate((el, f) => {
        const r = el.getBoundingClientRect();
        // Past the middle: focus scrolls the top of a slider this tall off screen.
        const hit = document.elementFromPoint(r.left + r.width * f, r.top + r.height * 0.6);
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

  test("a tap on the handle, off its centre, leaves the divider where it is", async ({ page }) => {
    const { touch } = await touchSurface(page);
    const h = await slider(page).evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect);
    const x = h.left + h.width * 0.8;
    const y = h.top + h.height / 2;
    await touch("touchStart", x, y);
    await touch("touchEnd", x, y);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(0))));
    expect(await reported(page)).toBe(50);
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

test.describe("Before/after handle grip, scaffold", () => {
  const centre = (page: Page) =>
    slider(page).evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });

  /** Presses the handle `off` px right of its centre; gives the centre before the press. */
  async function grip(page: Page, off: number) {
    await gotoHydrated(page);
    await slider(page).scrollIntoViewIfNeeded();
    const at = await centre(page);
    await page.mouse.move(at.x + off, at.y);
    await page.mouse.down();
    return at;
  }

  test("a press off the handle's centre does not jump the divider", async ({ page }) => {
    const at = await grip(page, 12);
    await expect(page.locator("[data-before-after]")).toHaveClass(/cursor-grabbing/);
    expect((await centre(page)).x).toBeCloseTo(at.x, 0);
    await page.mouse.up();
    expect((await centre(page)).x).toBeCloseTo(at.x, 0);
  });

  test("a drag after a grip moves the divider as far as the pointer", async ({ page }) => {
    const at = await grip(page, 12);
    await page.mouse.move(at.x + 12 + 50, at.y, { steps: 5 });
    await page.mouse.up();
    expect((await centre(page)).x).toBeCloseTo(at.x + 50, 0);
  });

  test("a press elsewhere after a grip goes to the pointer", async ({ page }) => {
    await grip(page, 12);
    await page.mouse.up();
    // The grip's offset must not carry over: a click at 80% reports exactly 80.
    const box = page.locator("[data-before-after]");
    const width = await box.evaluate((el) => el.clientWidth);
    await box.click({ position: { x: width * 0.8, y: 20 } });
    await expect(slider(page)).toHaveAttribute("aria-valuenow", "80");
  });
});
