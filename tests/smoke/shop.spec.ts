import { test, expect, type Page } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import { settleAnimations } from "./settle-animations";

// The shop with no store connected (playwright.config.ts unsets the Shopify
// variables): the fixture products, a cart that works end to end, a greyed-out
// Shop Pay, and Nicole's checkout pages with everything that would take money,
// reach a carrier or place an order disabled.

const CARDS = "/shop/reddoor-playing-cards";
const SOLD_OUT = "/shop/the-red-door";
const SHIRT = "/shop/signature-shirt";

const indicator = (page: Page) => page.locator("[data-shop-header] [data-cart-indicator]").first();

async function hydrated(page: Page) {
  await page.locator("html[data-hydrated]").waitFor();
}

const CHECKOUT_PAGES = [
  "/shop/checkout",
  "/shop/checkout/payment",
  "/shop/checkout/review",
  "/shop/checkout/thank-you",
  "/shop/checkout/order",
];

/** One deck in the cart, with the drawer open on it. */
async function addCards(page: Page) {
  await page.goto(CARDS);
  await hydrated(page);
  await page.locator("[data-add-to-cart]").click();
  await expect(page.getByRole("dialog", { name: /your cart/i })).toBeVisible();
}

/** After a client-side navigation, wait for the outgoing page to have gone. */
async function settled(page: Page, selector: string) {
  await expect(page.locator(selector)).toHaveCount(1);
  await expect(page.locator("[data-checkout-page]")).toHaveCount(1);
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

  // The operator's call, 12-01: the site's nav and footer link to the shop.
  test("the site's nav and footer link to the shop", async ({ page }) => {
    await page.goto("/about");
    await hydrated(page);
    await expect(
      page.locator("footer").getByRole("link", { name: "Shop", exact: true }),
    ).toHaveAttribute("href", "/shop");
    await expect(
      page
        .getByRole("navigation", { name: "Main", exact: true })
        .getByRole("link", { name: "Shop", exact: true }),
    ).toHaveAttribute("href", "/shop");
    // The home page draws its own menu over the opening animation, whose mask
    // layer covers the window with reduced motion. The button is above it (#417).
    await page.goto("/");
    await hydrated(page);
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(
      page.getByRole("dialog", { name: "Menu" }).getByRole("link", { name: "Shop", exact: true }),
    ).toBeVisible();
  });

  // #404: the shop's header was drawn inside <main>, so the skip link landed on
  // the nav it is there to pass.
  for (const path of ["/shop", CARDS, "/shop/cart", "/shop/checkout"]) {
    test(`${path}: the skip link lands past the shop's header, a banner`, async ({ page }) => {
      await page.goto(path);
      await hydrated(page);
      const banner = page.getByRole("banner");
      await expect(banner).toHaveCount(1);
      await expect(banner.getByRole("navigation", { name: "Main", exact: true })).toBeVisible();
      await expect(page.locator("#main-content [data-shop-header]")).toHaveCount(0);
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      await expect(page.locator("#main-content")).toBeFocused();
      await page.keyboard.press("Tab");
      expect(
        await page.evaluate(() => !!document.activeElement?.closest("[data-shop-header]")),
      ).toBe(false);
    });
  }

  test("the header follows the visitor from the shop to a product and out again", async ({
    page,
  }) => {
    await page.goto("/shop");
    await hydrated(page);
    const header = page.locator("[data-shop-header]");
    await expect(header).toHaveAttribute("data-shop-header", "overlay");
    await page.locator('[data-product-tile="reddoor-playing-cards"]').click();
    await expect(page).toHaveURL(new RegExp(`${CARDS}$`));
    await expect(header).toHaveCount(1);
    await expect(header).toHaveAttribute("data-shop-header", "bar");
    await header.getByRole("link", { name: "About" }).first().click();
    await expect(page).toHaveURL(/\/about$/);
    await expect(header).toHaveCount(0);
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

      const photo = page.getByRole("img", { name: /T-shirt/ });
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
    // The header sits outside the page the drawer makes inert, so it says so itself.
    await expect(page.locator("[data-shop-header]")).toHaveAttribute("inert");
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
    await expect(page.locator("[data-shop-header]")).not.toHaveAttribute("inert");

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
    // The field says the note is not saved, and points at that line (#409).
    await expect(note).toHaveAttribute("aria-invalid", "true");
    await expect(note).toHaveAccessibleDescription(/isn't saved yet/);
    // Closing the drawer leaves its message behind; the page's own alert
    // under Add to Cart does not take it up.
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-cart-drawer]")).toHaveCount(0);
    // Focus back on Add to Cart means the close has finished; only then is an
    // absent alert evidence (round 8: this check once passed before it had).
    await expect(page.locator("[data-add-to-cart]")).toBeFocused();
    await expect(page.getByRole("alert")).toHaveCount(0);

    // Another page draws another drawer: it still holds the text the line is
    // about, which is the text checkout will send.
    await page.getByRole("link", { name: /Back to shop/ }).click();
    await page.locator(`[data-product-tile="signature-shirt"]`).click();
    await expect(page).toHaveURL(new RegExp(SHIRT));
    await expect(page.locator("[data-add-to-cart]")).toHaveCount(1);
    await page.locator("[data-add-to-cart]").click();
    await expect(note).toHaveValue("Gift wrap, please");
    await expect(note).toHaveAccessibleDescription(/isn't saved yet/);
  });

  test("the cart page's heading gives no item count until the cart has loaded (#410)", async ({
    page,
  }) => {
    await addCards(page);
    // Hold the saved cart's read, so the page is seen while it loads.
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    await page.route("**/api/shop/cart", async (route) => {
      if (route.request().postDataJSON()?.action === "get") await held;
      await route.continue();
    });
    await page.goto("/shop/cart");
    const heading = page.getByRole("heading", { name: /^Your cart/ });
    await expect(page.getByText("Loading your cart…")).toBeVisible();
    await expect(heading).not.toContainText("(");
    release();
    await expect(heading).toContainText("(1 item)");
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

  // P1-139 (the operator, 12-07): the shop moved to Stripe, so Shop Pay and
  // PayPal, which only Shopify's checkout offers, are gone from what a visitor
  // sees: the drawer, the cart page and the payment step. This replaced "with
  // no store connected, Shop Pay is greyed out in the drawer and on the cart
  // page" (#414).
  test("Shop Pay and PayPal are nowhere: not in the drawer, the cart or the payment step", async ({
    page,
  }) => {
    await addCards(page);
    const drawer = page.getByRole("dialog", { name: /your cart/i });
    await expect(drawer.locator("[data-checkout]")).toBeVisible();
    const gone = async () => {
      await expect(page.getByRole("button", { name: /shop pay/i })).toHaveCount(0);
      await expect(page.getByRole("link", { name: /shop pay/i })).toHaveCount(0);
      await expect(page.getByRole("radio", { name: /paypal/i })).toHaveCount(0);
      await expect(page.getByText(/shop pay|paypal/i)).toHaveCount(0);
    };
    await gone();
    await page.goto("/shop/cart");
    await hydrated(page);
    await expect(page.locator("[data-order-summary] [data-checkout]")).toBeVisible();
    await gone();
    await page.goto("/shop/checkout/payment");
    await settled(page, "[data-payment-methods]");
    await expect(page.getByRole("radio", { name: /credit card/i })).toBeVisible();
    await gone();
  });

  // The checkout pages' policy lets Stripe's fields load; a policy belongs to
  // the document, so Checkout must load a new one rather than navigate inside
  // the /shop document, whose policy refuses Stripe (P1-139, review round 1).
  test("Checkout loads the checkout as a new page, under the policy that admits Stripe", async ({
    page,
  }) => {
    await addCards(page);
    await page.goto("/shop/cart");
    await hydrated(page);
    await page.evaluate(
      () => ((window as unknown as { __sameDocument: boolean }).__sameDocument = true),
    );
    const doc = page.waitForResponse(
      (r) => r.request().isNavigationRequest() && new URL(r.url()).pathname === "/shop/checkout",
    );
    await page.locator("[data-order-summary] [data-checkout]").click();
    const response = await doc;
    await expect(page).toHaveURL(/\/shop\/checkout$/);
    expect(await response.headerValue("content-security-policy")).toMatch(
      /script-src[^;]*https:\/\/js\.stripe\.com/,
    );
    expect(
      await page.evaluate(() => (window as unknown as { __sameDocument?: boolean }).__sameDocument),
    ).toBeUndefined();
  });

  // Without Stripe's keys (as in CI and on staging until the operator opens
  // the shop), the payment step draws Nicole's greyed-out fields and loads
  // nothing of Stripe's: no script, no frame, no request (P1-139).
  test("with no Stripe keys, the payment step loads nothing from Stripe", async ({ page }) => {
    const stripeRequests: string[] = [];
    page.on("request", (r) => {
      if (/stripe\.com|link\.com/.test(new URL(r.url()).host)) stripeRequests.push(r.url());
    });
    await addCards(page);
    await page.goto("/shop/checkout/payment");
    await settled(page, "[data-payment-methods]");
    await expect(page.locator("[data-payment-methods]").getByRole("radio").first()).toBeDisabled();
    await expect(page.locator("[data-stripe-payment], [data-stripe-express]")).toHaveCount(0);
    await expect(page.locator('iframe[src*="stripe.com"], script[src*="stripe.com"]')).toHaveCount(
      0,
    );
    expect(stripeRequests).toEqual([]);
  });

  // The review step is the payment page with its URL changed (#434): a new page
  // would lose the card the buyer typed. Stripe.js is a stand-in, which draws a
  // plain field where the card goes. With motion on, because the layout's late
  // scroll to the top of a new page runs only then.
  test("the card typed at the payment step is still there at the review, which stays where it is scrolled", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.setViewportSize({ width: 390, height: 500 });
    await page.route("**/js.stripe.com/**", (r) =>
      r.fulfill({
        contentType: "text/javascript",
        body: `window.Stripe = () => {
          const session = { canConfirm: true, total: { total: { amount: "$20.00" } } };
          const ok = async () => ({ type: "success" });
          const actions = { getSession: () => session, updateEmail: ok, updateShippingAddress: ok, updateBillingAddress: ok };
          const field = (html) => ({ mount: (at) => (at.innerHTML = html), on() {} });
          return { initCheckoutElementsSdk: () => ({
            loadActions: async () => ({ type: "success", actions }), on() {}, destroy() {},
            createPaymentElement: () => field('<input aria-label="Card">'),
            createExpressCheckoutElement: () => field(""),
          }) };
        };`,
      }),
    );
    await page.route("**/api/shop/checkout", (r) =>
      r.fulfill({ json: { clientSecret: "cs_test_x_secret_y", publishableKey: "pk_test_x" } }),
    );
    await page.route("**/api/shop/cart", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), checkoutOpen: true } });
    });
    await addCards(page);
    await page.goto("/shop/checkout");
    await hydrated(page);
    for (const [label, value] of [
      [/^Email Address/, "nicole@example.com"],
      [/^First Name/, "Nicole"],
      [/^Last Name/, "Bella"],
      [/^Phone/, "(619) 555-0100"],
      [/^Street Address/, "208 East Franklin Avenue"],
      [/^Zip Code/, "90245"],
      [/^City/, "El Segundo"],
    ] as const) {
      await page.getByLabel(label).fill(value);
    }
    await page.getByLabel(/^State/).selectOption("CA");
    await page.clock.install();
    await page.getByRole("button", { name: "Next: Payment" }).click();
    const card = page.getByLabel("Card", { exact: true });
    await card.fill("4242");
    await settled(page, "[data-stripe-payment]");
    // The late scroll of this page's own arrival, out of the way.
    await page.clock.runFor(2000);
    await page.getByRole("button", { name: "Review Order" }).click();
    await expect(page).toHaveURL(/\/shop\/checkout\/review$/);
    await expect(page.getByRole("region", { name: "Shipping" })).toBeVisible();
    await expect(card).toHaveValue("4242");
    await page.evaluate(() => scrollTo({ top: 200, behavior: "instant" }));
    await page.clock.runFor(2000);
    expect(await page.evaluate(() => scrollY)).toBe(200);

    // Back to the review from another page is a new page, and starts at its top.
    await page
      .getByRole("region", { name: "Shipping" })
      .getByRole("link", { name: "Edit" })
      .click();
    await expect(page).toHaveURL(/\/shop\/checkout$/);
    // Scrolled once that page's own scroll to the top is over, or it would hide a failure.
    await expect(async () => {
      await page.evaluate(() => scrollTo({ top: 300, behavior: "instant" }));
      await page.clock.runFor(2000);
      expect(await page.evaluate(() => scrollY)).toBe(300);
    }).toPass();
    await page.goBack();
    // The address changes before the page does, so wait for the page.
    await expect(page.getByRole("region", { name: "Shipping" })).toBeAttached();
    await expect
      .poll(async () => {
        await page.clock.runFor(700);
        return page.evaluate(() => scrollY);
      })
      .toBe(0);
  });

  test("with no store connected, Checkout opens the checkout pages, not Shopify", async ({
    page,
  }) => {
    await addCards(page);
    await page.goto("/shop/cart");
    await hydrated(page);
    const navigations: string[] = [];
    page.on("request", (r) => r.isNavigationRequest() && navigations.push(r.url()));
    await page.locator("[data-order-summary] [data-checkout]").click();
    await expect(page).toHaveURL(/\/shop\/checkout$/);
    await expect(page.getByRole("heading", { name: "Order Details", level: 1 })).toBeVisible();
    expect(navigations.every((u) => new URL(u).host === new URL(page.url()).host)).toBe(true);
  });

  test("the walk from the cart to the review, by keyboard, with every integration disabled", async ({
    page,
  }) => {
    await addCards(page);
    await page.goto("/shop/cart");
    await hydrated(page);
    const checkout = page.locator("[data-order-summary] [data-checkout]");
    await checkout.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/shop\/checkout$/);
    await settled(page, "[data-checkout-step]");

    // Shop 5: what the visitor types works; the carrier's rates do not.
    for (const [label, value] of [
      [/^Email Address/, "nicole@example.com"],
      [/^First Name/, "Nicole"],
      [/^Last Name/, "Bella"],
      [/^Phone/, "(619) 555-0100"],
      [/^Street Address/, "208 East Franklin Avenue"],
      [/^Zip Code/, "90245"],
      [/^City/, "El Segundo"],
    ] as const) {
      await page.getByLabel(label).fill(value);
    }
    await page.getByLabel(/^State/).selectOption("CA");
    const methods = page.locator("[data-shipping-methods]");
    await expect(methods.getByRole("radio").first()).toBeVisible();
    for (const radio of await methods.getByRole("radio").all()) await expect(radio).toBeDisabled();
    await expect(methods).toHaveAccessibleDescription(/carrier once the shop opens/);

    const next = page.getByRole("button", { name: "Next: Payment" });
    expect(await next.evaluate((el: HTMLElement) => el.tabIndex)).toBeGreaterThanOrEqual(0);
    await next.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/shop\/checkout\/payment$/);
    await settled(page, "[data-payment-methods]");

    // Shop 6: every payment method and card field is disabled and says why.
    const payment = page.locator("[data-payment-methods]");
    await expect(payment).toHaveAccessibleDescription(/no payment processor is connected/);
    for (const radio of await payment.getByRole("radio").all()) await expect(radio).toBeDisabled();
    const fields = page.locator("[data-payment-field]");
    await expect(fields.first()).toBeVisible();
    for (const field of await fields.all()) await expect(field).toBeDisabled();
    // A billing address the visitor chose to type is checked like Shop 5's
    // (review round 1): left empty, Review Order stays on this page.
    const same = page.getByLabel("Use my shipping address");
    await same.uncheck();
    const review = page.getByRole("button", { name: "Review Order" });
    await review.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByLabel(/^First Name/).last()).toBeFocused();
    await expect(page).toHaveURL(/\/shop\/checkout\/payment$/);
    await same.check();
    await review.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/shop\/checkout\/review$/);
    await settled(page, "[data-place-order]");

    // Shop 7: what was typed, and Place Order disabled.
    await expect(page.getByRole("region", { name: "Shipping" })).toContainText(
      "El Segundo, CA 90245",
    );
    await expect(page.getByRole("region", { name: "Contact Info" })).toContainText(
      "nicole@example.com",
    );
    const place = page.getByRole("button", { name: "Place Order" });
    await expect(place).toBeDisabled();
    await expect(place).toHaveAccessibleDescription(/no order can be placed/);
    const preview = page.getByRole("link", { name: "Preview the next step" });
    expect(await preview.evaluate((el: HTMLElement) => el.tabIndex)).toBeGreaterThanOrEqual(0);

    // Shop 8 and 9, by keyboard too (review round 4).
    await preview.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/shop\/checkout\/thank-you$/);
    await settled(page, "[data-thank-you]");
    // Still what was typed: a full page load on the way here would lose it.
    await expect(page.getByText("El Segundo, CA 90245")).toBeVisible();
    const details = page.getByRole("link", { name: "View Order Details" });
    await details.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/shop\/checkout\/order$/);
  });

  test("Place Order sends nothing and goes nowhere, even with its disabled attribute removed", async ({
    page,
  }) => {
    await addCards(page);
    await page.goto("/shop/checkout/review");
    await hydrated(page);
    const place = page.locator("[data-place-order]");
    await expect(place).toBeDisabled();
    // Prove there is no handler and no form behind it, not only that the
    // browser swallows clicks on a disabled button (review rounds 2 and 3).
    // Svelte 5 keeps an element's delegated handlers in an object under a
    // Symbol key; any other listener is in the browser's own list. The check
    // is proved first on a control that has a handler: Checkout's onclick.
    const handlersOf = (el: Element) =>
      Reflect.ownKeys(el)
        .filter((k): k is symbol => typeof k === "symbol")
        .flatMap((k) => {
          const v = (el as unknown as Record<symbol, unknown>)[k];
          return v && typeof v === "object"
            ? Object.keys(v).filter((n) => typeof (v as Record<string, unknown>)[n] === "function")
            : [];
        });
    await page.goto("/shop/cart");
    await hydrated(page);
    expect(
      await page.locator("[data-order-summary] [data-checkout]").evaluate(handlersOf),
    ).toContain("click");
    await page.goto("/shop/checkout/review");
    await hydrated(page);
    await expect(place).toBeDisabled();
    expect(await place.evaluate((el: HTMLButtonElement) => el.form)).toBeNull();
    expect(await place.evaluate(handlersOf)).toEqual([]);
    const cdp = await page.context().newCDPSession(page);
    const { result } = await cdp.send("Runtime.evaluate", {
      expression: 'document.querySelector("[data-place-order]")',
    });
    const { listeners } = await cdp.send("DOMDebugger.getEventListeners", {
      objectId: result.objectId!,
    });
    expect(listeners.map((l) => l.type)).toEqual([]);
    // And pressed with its disabled attribute removed, it leaves the page as it was.
    await place.evaluate((el: HTMLButtonElement) => (el.disabled = false));
    const before = page.url();
    const requests: string[] = [];
    page.on("request", (r) => requests.push(`${r.method()} ${r.url()}`));
    await place.click();
    await place.press("Enter");
    // One task's yield, not a timed wait: the checks above carry the proof.
    await page.evaluate(() => new Promise((r) => setTimeout(r)));
    expect(page.url()).toBe(before);
    expect(requests).toEqual([]);
  });

  test("the thank-you and order status pages say they are a preview, not an order", async ({
    page,
  }) => {
    await addCards(page);
    await page.goto("/shop/checkout/review");
    await hydrated(page);
    await page.getByRole("link", { name: "Preview the next step" }).click();
    await expect(page).toHaveURL(/\/shop\/checkout\/thank-you$/);
    await settled(page, "[data-thank-you]");
    await expect(page.locator("[data-design-preview]")).toContainText("No order was placed");
    // The heading says so too, for a visitor who jumps straight to it (review round 4).
    await expect(page.getByRole("heading", { level: 1 })).toHaveAccessibleName(/design preview/);
    await page.getByRole("link", { name: "View Order Details" }).click();
    await expect(page).toHaveURL(/\/shop\/checkout\/order$/);
    await settled(page, "[data-design-preview]");
    await expect(page.locator("[data-design-preview]")).toContainText("nothing was charged");
    await expect(page.getByRole("heading", { level: 1 })).toHaveAccessibleName(/design preview/);
  });

  test("a checkout page whose cart cannot be read says so and can try again (review round 1)", async ({
    page,
  }) => {
    await addCards(page);
    let fail = true;
    await page.route("**/api/shop/cart", async (route) => {
      if (fail && route.request().postDataJSON()?.action === "get") {
        await route.fulfill({
          status: 502,
          contentType: "application/json",
          body: JSON.stringify({
            error: { code: "UNAVAILABLE", message: "The shop couldn't be reached." },
          }),
        });
      } else await route.continue();
    });
    await page.goto("/shop/checkout");
    await hydrated(page);
    await expect(page.getByRole("alert")).toContainText("couldn't be reached");
    fail = false;
    await page.getByRole("button", { name: "Try again" }).click();
    // A retry that works hands focus to the page's heading, where the button was.
    await expect(page.getByRole("heading", { name: "Order Details", level: 1 })).toBeFocused();
    await expect(page.locator("[data-order-summary]")).toBeVisible();
  });

  test("a saved cart id the shop refuses does not leave a checkout page loading (review round 2)", async ({
    page,
  }) => {
    await page.goto("/shop");
    await hydrated(page);
    // The route refuses an id longer than any cart's (400 BAD_CART_ID), and
    // the client clears it without a message to show.
    await page.evaluate(() => localStorage.setItem("reddoor-shop-cart", "x".repeat(5000)));
    await page.goto("/shop/checkout");
    await hydrated(page);
    await expect(page.getByRole("alert")).toContainText("couldn't be read");
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.locator("[data-checkout-empty]")).toContainText("nothing to check out");
  });

  test("with an empty cart, the checkout pages say there is nothing to check out", async ({
    page,
  }) => {
    await page.goto("/shop/checkout");
    await hydrated(page);
    await expect(page.locator("[data-checkout-empty]")).toContainText("nothing to check out");
    await expect(page.locator("[data-order-summary]")).toHaveCount(0);
  });

  for (const path of CHECKOUT_PAGES) {
    test(`${path} stays out of search and has no axe violations`, async ({ page }) => {
      await addCards(page);
      const res = await page.goto(path);
      expect(res?.status()).toBe(200);
      await hydrated(page);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
      await expect(page.locator("[data-order-summary]")).toBeVisible();
      await settleAnimations(page);
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length} node(s))`)).toEqual([]);
    });
  }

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
