import { test, expect, type Page } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import { settleAnimations } from "./settle-animations";

// The shop with no store connected (playwright.config.ts unsets the Shopify
// variables): the fixture products, a cart that works end to end, and a
// checkout that says it is not open yet and goes nowhere.

const CARDS = "/shop/reddoor-playing-cards";
const SOLD_OUT = "/shop/the-red-door";
const SHIRT = "/shop/signature-shirt";

const indicator = (page: Page) => page.locator("[data-shop-header] [data-cart-indicator]").first();

async function hydrated(page: Page) {
  await page.locator("html[data-hydrated]").waitFor();
}

test.describe("shop", { tag: "@smoke" }, () => {
  test("lists the products, with the sold-out one marked, and stays out of search", async ({
    page,
  }) => {
    const res = await page.goto("/shop");
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: "Shop", level: 1 })).toBeVisible();
    await expect(page.locator('[data-product-tile="reddoor-playing-cards"]')).toContainText(
      "$20.00 USD",
    );
    await expect(page.locator('[data-product-tile="the-red-door"]')).toContainText("SOLD OUT");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  });

  // Holds only until the operator opens the shop: adding the nav link is his
  // call, and this test is meant to be updated in that PR.
  test("the live site's pages carry no link to the shop", async ({ page }) => {
    await page.goto("/");
    await hydrated(page);
    await expect(page.locator('a[href^="/shop"]')).toHaveCount(0);
  });

  // The way back from a product to the shop (P1-135 follow-up): the header's
  // logo goes home, so without this a product page is a dead end.
  for (const path of [CARDS, SOLD_OUT]) {
    test(`${path} links back to the shop, by keyboard`, async ({ page }) => {
      await page.goto(path);
      await hydrated(page);
      const back = page.getByRole("link", { name: "Back to shop" });
      // focus() reaches an element Tab skips, so check Tab can reach it too.
      expect(await back.evaluate((el: HTMLElement) => el.tabIndex)).toBeGreaterThanOrEqual(0);
      await back.focus();
      await expect(back).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/\/shop$/);
      await expect(page.getByRole("heading", { name: "Shop", level: 1 })).toBeVisible();
    });
  }

  // #412: on a phone the photo sits above Add to Cart, so Tab must reach the
  // photo's buttons first. Before the fix they came last, after the buttons
  // under them. The shirt has two photos, so its arrows show.
  test.describe("a product with two photos, on a phone", () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test("Tab reaches the photo's buttons before Add to Cart, and they change the photo", async ({
      page,
    }) => {
      await page.goto(SHIRT);
      await hydrated(page);
      await page.getByRole("link", { name: "Back to shop" }).focus();
      const stops: string[] = [];
      for (let i = 0; i < 20; i++) {
        await page.keyboard.press("Tab");
        const name = await page.evaluate(
          () =>
            document.activeElement?.getAttribute("aria-label") ??
            document.activeElement?.textContent?.trim() ??
            "",
        );
        stops.push(name);
        if (name === "Add to Cart") break;
      }
      expect(stops).toContain("Next photo");
      expect(stops).toContain("Add to Cart");
      expect(stops.indexOf("Next photo")).toBeLessThan(stops.indexOf("Add to Cart"));

      const photo = page.locator("section img[alt]:not([alt=''])").first();
      const before = await photo.getAttribute("src");
      await page.getByRole("button", { name: "Next photo" }).click();
      await expect(photo).not.toHaveAttribute("src", before ?? "");
    });
  });

  test("an unknown product is a 404", async ({ page }) => {
    const res = await page.goto("/shop/no-such-product");
    expect(res?.status()).toBe(404);
  });

  test("add, change quantity, reload, remove: the cart and its count follow", async ({ page }) => {
    await page.goto(CARDS);
    await hydrated(page);
    await expect(indicator(page)).toHaveAttribute("aria-label", "Cart, 0 items");

    await page.getByRole("button", { name: "Increase quantity" }).click();
    await page.locator("[data-add-to-cart]").click();

    const drawer = page.getByRole("dialog", { name: /your cart/i });
    await expect(drawer).toBeVisible();
    await expect(drawer.locator("[data-cart-line]")).toHaveCount(1);
    await expect(drawer.locator("[data-quantity]")).toHaveText("2");
    // Items, not lines: one line of two decks reads 2.
    await expect(indicator(page)).toHaveAttribute("aria-label", "Cart, 2 items");

    // Raising the quantity updates the line; it does not add a second one.
    await drawer.getByRole("button", { name: "Increase quantity" }).click();
    await expect(drawer.locator("[data-quantity]")).toHaveText("3");
    await expect(drawer.locator("[data-cart-line]")).toHaveCount(1);
    await expect(indicator(page)).toHaveAttribute("aria-label", "Cart, 3 items");
    await drawer.getByRole("button", { name: "Close cart" }).click();
    await expect(drawer).toBeHidden();

    // The count survives a reload.
    await page.reload();
    await hydrated(page);
    await expect(indicator(page)).toHaveAttribute("aria-label", "Cart, 3 items");

    // The cart page shows the line and the subtotal.
    await indicator(page).click();
    await expect(page).toHaveURL(/\/shop\/cart$/);
    await expect(page.getByRole("heading", { name: "Order Summary" })).toBeVisible();
    await expect(page.locator("[data-subtotal]")).toHaveText("$60.00");

    // Remove empties it.
    await page.getByRole("button", { name: "Remove Reddoor Playing Cards" }).click();
    await expect(page.locator("[data-cart-empty]")).toBeVisible();
    await expect(indicator(page)).toHaveAttribute("aria-label", "Cart, 0 items");
  });

  test("the keyboard keeps its place through cart changes, and the drawer hands focus back", async ({
    page,
  }) => {
    await page.goto(CARDS);
    await hydrated(page);
    const add = page.locator("[data-add-to-cart]");
    await add.focus();
    await page.keyboard.press("Enter");
    const drawer = page.getByRole("dialog", { name: /your cart/i });
    await expect(drawer).toBeVisible();

    const plus = drawer.getByRole("button", { name: "Increase quantity" });
    await plus.focus();
    await page.keyboard.press("Enter");
    await expect(drawer.locator("[data-quantity]")).toHaveText("2");
    await expect(plus).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(drawer.locator("[data-quantity]")).toHaveText("3");
    await expect(plus).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(add).toBeFocused();
  });

  test("a note typed and then a quantity change both reach the cart", async ({ page }) => {
    await page.goto(CARDS);
    await hydrated(page);
    await page.locator("[data-add-to-cart]").click();
    const drawer = page.getByRole("dialog", { name: /your cart/i });
    await drawer.getByLabel("Add note to your order:").fill("Gift wrap, please");
    // The click blurs the note, which starts saving it; the + waits its turn.
    await drawer.getByRole("button", { name: "Increase quantity" }).click();
    await expect(drawer.locator("[data-quantity]")).toHaveText("2");
    await expect(indicator(page)).toHaveAttribute("aria-label", "Cart, 2 items");

    await page.reload();
    await hydrated(page);
    await expect(indicator(page)).toHaveAttribute("aria-label", "Cart, 2 items");
    await page.locator("[data-add-to-cart]").click();
    await expect(
      page.getByRole("dialog", { name: /your cart/i }).getByLabel("Add note to your order:"),
    ).toHaveValue("Gift wrap, please");
  });

  test("on the cart page, focus stays in the cart: after an upsell's drawer and after Remove", async ({
    page,
  }) => {
    await page.goto(CARDS);
    await hydrated(page);
    await page.locator("[data-add-to-cart]").click();
    // The cart id is saved when the add's reply lands; leave only after that.
    await expect(indicator(page)).toHaveAttribute("aria-label", "Cart, 1 item");
    await page.goto("/shop/cart");
    await hydrated(page);
    const heading = page.locator("[data-cart-scope] [data-cart-heading]");

    // The upsell's card goes away once its product is in the cart, so focus
    // comes back to the cart's heading, not the top of the page.
    const upsell = page.getByRole("button", { name: /^Add to Cart: / }).first();
    await upsell.focus();
    await page.keyboard.press("Enter");
    const drawer = page.getByRole("dialog", { name: /your cart/i });
    await expect(drawer).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(heading).toBeFocused();

    await page.getByRole("button", { name: "Remove Reddoor Playing Cards" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("[data-cart-scope] [data-cart-line]")).toHaveCount(1);
    await expect(heading).toBeFocused();
  });

  test("in the drawer, each upsell added hands focus to the cart's heading, the last one too", async ({
    page,
  }) => {
    await page.goto(CARDS);
    await hydrated(page);
    await page.locator("[data-add-to-cart]").click();
    const drawer = page.getByRole("dialog", { name: /your cart/i });
    const heading = drawer.locator("[data-cart-heading]");
    const upsells = drawer.getByRole("button", { name: /^Add to Cart: / });
    await expect(upsells).not.toHaveCount(0);
    let added = 1;
    while ((await upsells.count()) > 0) {
      added += 1;
      await upsells.first().focus();
      await page.keyboard.press("Enter");
      await expect(indicator(page)).toHaveAttribute("aria-label", `Cart, ${added} items`);
      await expect(heading).toBeFocused();
    }
    // Every product but the sold-out one is in the cart now.
    expect(added).toBeGreaterThan(2);
  });

  test("the drawer opens without motion when the visitor asks for reduced motion", async ({
    page,
  }) => {
    await page.goto(CARDS);
    await hydrated(page);
    await page.locator("[data-add-to-cart]").click();
    const drawer = page.locator("[data-cart-drawer]");
    await drawer.waitFor();
    const running = await drawer.evaluate(
      (el) =>
        el.getAnimations().filter((a) => a.playState === "running").length +
        (el.previousElementSibling?.getAnimations().filter((a) => a.playState === "running")
          .length ?? 0),
    );
    expect(running).toBe(0);
  });

  test("a cart error stays on its page, not the next one", async ({ page }) => {
    await page.goto(CARDS);
    await hydrated(page);
    await page.locator("[data-add-to-cart]").click();
    // The cart id is saved when the add's reply lands; leave only after that.
    await expect(indicator(page)).toHaveAttribute("aria-label", "Cart, 1 item");
    await page.goto("/shop/cart");
    await hydrated(page);
    await page.route("**/api/shop/cart", async (route) => {
      if (route.request().postDataJSON()?.action === "remove") {
        await route.fulfill({
          status: 502,
          contentType: "application/json",
          body: JSON.stringify({
            error: { code: "UNAVAILABLE", message: "The shop couldn't be reached." },
          }),
        });
      } else await route.continue();
    });
    await page.getByRole("button", { name: "Remove Reddoor Playing Cards" }).click();
    await expect(page.getByRole("alert")).toContainText("couldn't be reached");
    await page.locator("[data-cart-scope] [data-cart-line] a").first().click();
    await expect(page).toHaveURL(new RegExp(`${CARDS}$`));
    await expect(page.locator("[data-add-to-cart]")).toHaveCount(1);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test.describe("with JavaScript off", () => {
    test.use({ javaScriptEnabled: false, viewport: { width: 390, height: 800 } });
    for (const path of ["/shop", CARDS, "/shop/cart"]) {
      test(`${path} says the shop needs JavaScript, where nothing covers it`, async ({ page }) => {
        await page.goto(path);
        const notice = page.getByText(/needs JavaScript/);
        await expect(notice).toBeVisible();
        // A trial click fails when another element (the header) is on top.
        await notice.click({ trial: true, timeout: 2000 });
      });
    }

    test("a product page's link back to the shop works", async ({ page }) => {
      await page.goto(CARDS);
      await page.getByRole("link", { name: "Back to shop" }).click();
      await expect(page).toHaveURL(/\/shop$/);
      await expect(page.getByRole("heading", { name: "Shop", level: 1 })).toBeVisible();
    });
  });

  test("an add that lands after the visitor has moved on does not open the drawer there", async ({
    page,
  }) => {
    await page.goto(CARDS);
    await hydrated(page);
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    await page.route("**/api/shop/cart", async (route) => {
      if (route.request().postDataJSON()?.action === "add") await held;
      await route.continue();
    });
    await page.locator("[data-add-to-cart]").click();
    const tile = page.locator("[data-product-tile]").first();
    await tile.click();
    await expect(page).not.toHaveURL(new RegExp(`${CARDS}$`));
    await hydrated(page);
    release();
    await expect(indicator(page)).toHaveAttribute("aria-label", "Cart, 1 item");
    await expect(page.locator("[data-cart-drawer]")).toHaveCount(0);
  });

  test("a double click adds once", async ({ page }) => {
    await page.goto(CARDS);
    await hydrated(page);
    await page.locator("[data-add-to-cart]").dblclick();
    await expect(page.getByRole("dialog", { name: /your cart/i })).toBeVisible();
    await expect(indicator(page)).toHaveAttribute("aria-label", "Cart, 1 item");
  });

  test("the button says Adding… only for its own add, not while the cart loads", async ({
    page,
  }) => {
    await page.goto(CARDS);
    await hydrated(page);
    await page.locator("[data-add-to-cart]").click();
    await expect(indicator(page)).toHaveAttribute("aria-label", "Cart, 1 item");

    // Hold the saved cart's read on the next visit.
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    await page.route("**/api/shop/cart", async (route) => {
      if (route.request().postDataJSON()?.action === "get") await held;
      await route.continue();
    });
    await page.reload();
    await hydrated(page);
    await expect(page.locator("[data-add-to-cart]")).toHaveText("Add to Cart");
    release();
    await expect(indicator(page)).toHaveAttribute("aria-label", "Cart, 1 item");
  });

  test("a note the shop fails to save stays in the field, with a message", async ({ page }) => {
    await page.goto(CARDS);
    await hydrated(page);
    await page.locator("[data-add-to-cart]").click();
    const drawer = page.getByRole("dialog", { name: /your cart/i });
    await page.route("**/api/shop/cart", async (route) => {
      if (route.request().postDataJSON()?.action === "note") {
        await route.fulfill({
          status: 502,
          contentType: "application/json",
          body: JSON.stringify({
            error: { code: "UNAVAILABLE", message: "The shop couldn't be reached." },
          }),
        });
      } else await route.continue();
    });
    const note = drawer.getByLabel("Add note to your order:");
    await note.fill("Gift wrap, please");
    await drawer.getByRole("button", { name: "Close cart" }).focus();
    await expect(drawer.getByRole("alert")).toContainText("couldn't be reached");
    await expect(note).toHaveValue("Gift wrap, please");
    // Closing the drawer leaves its message behind; the page's own alert
    // under Add to Cart does not take it up.
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-cart-drawer]")).toHaveCount(0);
    // Focus back on Add to Cart means the close has finished; only then is an
    // absent alert evidence (round 8: this check once passed before it had).
    await expect(page.locator("[data-add-to-cart]")).toBeFocused();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("a note save that fails after the drawer has closed leaves its message behind", async ({
    page,
  }) => {
    await page.goto(CARDS);
    await hydrated(page);
    await page.locator("[data-add-to-cart]").click();
    const drawer = page.getByRole("dialog", { name: /your cart/i });
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    await page.route("**/api/shop/cart", async (route) => {
      if (route.request().postDataJSON()?.action === "note") {
        await held;
        await route.fulfill({
          status: 502,
          contentType: "application/json",
          body: JSON.stringify({
            error: { code: "UNAVAILABLE", message: "The shop couldn't be reached." },
          }),
        });
      } else await route.continue();
    });
    await drawer.getByLabel("Add note to your order:").fill("Gift wrap, please");
    // Escape closes the drawer; leaving the field starts the save, held here.
    const saving = page.waitForRequest((r) => r.postDataJSON()?.action === "note");
    await page.keyboard.press("Escape");
    await saving;
    await expect(page.locator("[data-cart-drawer]")).toHaveCount(0);
    // The failure lands after the close, and the cart is read back.
    const readBack = page.waitForResponse((r) => r.request().postDataJSON()?.action === "get");
    release();
    await readBack;
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("a link in the drawer leaves the drawer behind", async ({ page }) => {
    await page.goto(CARDS);
    await hydrated(page);
    await page.locator("[data-add-to-cart]").click();
    const drawer = page.getByRole("dialog", { name: /your cart/i });
    await drawer.getByRole("link", { name: "View cart" }).click();
    await expect(page).toHaveURL(/\/shop\/cart$/);
    await expect(page.locator("[data-cart-drawer]")).toHaveCount(0);
  });

  test("a saved cart the shop refuses does not pin the cart", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("reddoor-shop-cart", "x".repeat(5000)));
    await page.goto(CARDS);
    await hydrated(page);
    await expect(indicator(page)).toHaveAttribute("aria-label", "Cart, 0 items");
    await page.locator("[data-add-to-cart]").click();
    await expect(indicator(page)).toHaveAttribute("aria-label", "Cart, 1 item");
  });

  test("a cart the first read could not reach is read again on the next page (review round 8)", async ({
    page,
  }) => {
    await page.goto(CARDS);
    await hydrated(page);
    await page.locator("[data-add-to-cart]").click();
    await expect(indicator(page)).toHaveAttribute("aria-label", "Cart, 1 item");
    let failed = false;
    await page.route("**/api/shop/cart", async (route) => {
      if (!failed && route.request().postDataJSON()?.action === "get") {
        failed = true;
        await route.fulfill({
          status: 502,
          contentType: "application/json",
          body: JSON.stringify({
            error: { code: "UNAVAILABLE", message: "The shop couldn't be reached." },
          }),
        });
      } else await route.continue();
    });
    const firstRead = page.waitForResponse((r) => r.request().postDataJSON()?.action === "get");
    await page.reload();
    await hydrated(page);
    await firstRead;
    await indicator(page).click();
    await expect(page).toHaveURL(/\/shop\/cart$/);
    await expect(indicator(page)).toHaveAttribute("aria-label", "Cart, 1 item");
    await expect(page.locator("[data-cart-scope] [data-cart-line]")).toHaveCount(1);
  });

  test("an add that fails after the visitor has moved on leaves no message there (review round 8)", async ({
    page,
  }) => {
    await page.goto(CARDS);
    await hydrated(page);
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    await page.route("**/api/shop/cart", async (route) => {
      if (route.request().postDataJSON()?.action === "add") {
        await held;
        await route.fulfill({
          status: 502,
          contentType: "application/json",
          body: JSON.stringify({
            error: { code: "UNAVAILABLE", message: "The shop couldn't be reached." },
          }),
        });
      } else await route.continue();
    });
    const adding = page.waitForRequest((r) => r.postDataJSON()?.action === "add");
    await page.locator("[data-add-to-cart]").click();
    await adding;
    await page.locator("[data-product-tile]").first().click();
    await expect(page).not.toHaveURL(new RegExp(`${CARDS}$`));
    await hydrated(page);
    const answered = page.waitForResponse((r) => r.request().postDataJSON()?.action === "add");
    release();
    await answered;
    // Give a message the chance to render, then make sure there is none.
    await expect(page.locator("[data-add-to-cart]")).toHaveCount(1);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("after the cart expires under a note, the note field shows the new cart's note (review round 8)", async ({
    page,
  }) => {
    await page.goto(CARDS);
    await hydrated(page);
    await page.locator("[data-add-to-cart]").click();
    const drawer = page.getByRole("dialog", { name: /your cart/i });
    await page.route("**/api/shop/cart", async (route) => {
      if (route.request().postDataJSON()?.action === "note") {
        await route.fulfill({
          status: 409,
          contentType: "application/json",
          body: JSON.stringify({
            error: { code: "CART_NOT_FOUND", message: "Your cart had expired. Please try again." },
          }),
        });
      } else await route.continue();
    });
    const note = drawer.getByLabel("Add note to your order:");
    await note.fill("Gift wrap, please");
    await drawer.getByRole("button", { name: "Close cart" }).focus();
    await expect(drawer.getByRole("alert")).toContainText("expired");
    // The emptied cart hides the field; an add from the drawer brings it back.
    await drawer
      .locator("[data-cart-scope] button", { hasText: /add to cart/i })
      .first()
      .click();
    await expect(drawer.locator("[data-cart-line]")).toHaveCount(1);
    await expect(note).toHaveValue("");
  });

  test("with no store connected, checkout stays put and says the shop is not open", async ({
    page,
  }) => {
    await page.goto(CARDS);
    await hydrated(page);
    await page.locator("[data-add-to-cart]").click();
    await expect(page.getByRole("dialog", { name: /your cart/i })).toBeVisible();

    await page.goto("/shop/cart");
    await hydrated(page);
    await expect(page.locator("[data-order-summary]")).toBeVisible();
    const before = page.url();
    const requests: string[] = [];
    page.on("request", (r) => r.isNavigationRequest() && requests.push(r.url()));

    await page.locator("[data-order-summary] [data-checkout]").click();
    await expect(page.locator("[data-order-summary] [data-not-open]")).toContainText(
      /isn't open yet/,
    );
    expect(page.url()).toBe(before);
    expect(requests).toEqual([]);
  });

  test("a sold-out product cannot be added, on the page or through the cart route", async ({
    page,
    request,
  }) => {
    await page.goto(SOLD_OUT);
    await hydrated(page);
    await expect(page.locator("[data-product-price]")).toHaveText("SOLD OUT");
    await expect(page.locator("[data-add-to-cart]")).toBeDisabled();

    const res = await request.post("/api/shop/cart", {
      data: { action: "add", variantId: "fixture-variant:the-red-door", quantity: 1 },
    });
    expect(res.status()).toBe(409);
    expect((await res.json()).error.code).toBe("SOLD_OUT");
  });

  for (const [name, path] of [
    ["shop page", "/shop"],
    ["product page", CARDS],
    ["sold-out product page", SOLD_OUT],
    ["product page with a photo gallery", SHIRT],
  ] as const) {
    test(`${name} has no axe violations`, async ({ page }) => {
      await page.goto(path);
      await hydrated(page);
      await settleAnimations(page);
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length} node(s))`)).toEqual([]);
    });
  }

  test("the cart page and the open drawer have no axe violations", async ({ page }) => {
    await page.goto(CARDS);
    await hydrated(page);
    await page.locator("[data-add-to-cart]").click();
    await expect(page.getByRole("dialog", { name: /your cart/i })).toBeVisible();
    await settleAnimations(page);
    let { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length} node(s))`)).toEqual([]);

    await page.goto("/shop/cart");
    await hydrated(page);
    await expect(page.locator("[data-order-summary]")).toBeVisible();
    await settleAnimations(page);
    ({ violations } = await new AxeBuilder({ page }).analyze());
    expect(violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length} node(s))`)).toEqual([]);
  });
});
