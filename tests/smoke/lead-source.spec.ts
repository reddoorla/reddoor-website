import { test, expect, type Page } from "@playwright/test";

test.use({ timezoneId: "America/Los_Angeles" });

// A visitor lands on a tagged URL and sends a form from another page, whose own
// URL has no tags. Every endpoint is stubbed: none of these may send a lead.
const LANDING = "/about?utm_source=ig&utm_campaign=fall&email=buyer%40example.com";
const SOURCE = {
  landingPage: "/about",
  referrer: "https://news.example",
  utm: "utm_source=ig&utm_campaign=fall",
};

const hydrated = (page: Page) =>
  expect(page.locator("html[data-hydrated]")).toBeAttached({ timeout: 30_000 });

async function land(page: Page) {
  await page.route("**/challenges.cloudflare.com/**", (route) => route.abort());
  await page.goto(LANDING, { referer: "https://news.example/story?reader=1" });
  await hydrated(page);
}

test("the contact form sends the first page's source", { tag: "@smoke" }, async ({ page }) => {
  let posted = "";
  await page.route("**/contact*", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    posted = route.request().postData() ?? "";
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: '{"type":"success","status":200,"data":"[{\\"success\\":1},true]"}',
    });
  });
  await land(page);
  // A link, so the site navigates without a page load.
  await page.evaluate(() =>
    document.querySelector<HTMLAnchorElement>('a[href="/contact"]')!.click(),
  );
  await expect(page).toHaveURL(/\/contact$/);
  await page.locator("#contact-name").fill("Pat Buyer");
  await page.locator("#contact-email").fill("buyer@example.com");
  await page.locator("#contact-phone").fill("310-555-0101");
  await page.locator("#contact-message").fill("Hello");
  await page.locator("form#inquire input[type=submit]").click();
  await expect(page.getByRole("status")).toContainText("on its way");
  expect(JSON.parse(new URLSearchParams(posted).get("source")!)).toEqual(SOURCE);
});

// Kit turns a dropped connection into an `error` result, and applying one
// replaces the page, and the typed message, with the site's error page.
test(
  "a contact send that gets no answer keeps the message and says so",
  { tag: "@smoke" },
  async ({ page }) => {
    await page.route("**/challenges.cloudflare.com/**", (route) => route.abort());
    await page.route("**/contact*", (route) =>
      route.request().method() === "POST" ? route.abort("internetdisconnected") : route.fallback(),
    );
    await page.goto("/contact");
    await hydrated(page);
    await page.locator("#contact-name").fill("Pat Buyer");
    await page.locator("#contact-email").fill("buyer@example.com");
    await page.locator("#contact-phone").fill("310-555-0101");
    await page.locator("#contact-message").fill("Hello");
    await page.locator("form#inquire input[type=submit]").click();
    const alert = page.locator("form#inquire").getByRole("alert");
    await expect(alert).toContainText("couldn’t send");
    await expect(alert).toBeFocused();
    await expect(page.locator("#contact-message")).toHaveValue("Hello");
  },
);

test("the inquiry and the booking send it too", { tag: "@smoke" }, async ({ page }) => {
  const posted: Record<string, unknown>[] = [];
  for (const path of ["**/api/inquiry", "**/api/book"]) {
    await page.route(path, async (route) => {
      posted.push(route.request().postDataJSON());
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: '{"success":true}',
      });
    });
  }
  await page.route("**/api/slots**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: '{"slots":["2026-08-19T09:00:00-06:00"]}',
    }),
  );
  await land(page);

  await page.goto("/dev/a11y-fixtures");
  await hydrated(page);
  await page.getByRole("link", { name: "Open the inquiry modal" }).click();
  await page.locator("#inquiry-email").fill("buyer@example.com");
  await page.getByRole("dialog").getByRole("button", { name: "Inquire Now" }).click();
  await expect.poll(() => posted.length).toBe(1);

  await page.goto("/schedule");
  await hydrated(page);
  await page.getByRole("button", { name: "8:00 AM", exact: true }).click();
  await page.locator("#book-name").fill("Pat Buyer");
  await page.locator("#book-email").fill("buyer@example.com");
  await page.getByRole("button", { name: "Confirm this time" }).click();
  await expect.poll(() => posted.length).toBe(2);
  expect(posted.map((p) => p.source)).toEqual([SOURCE, SOURCE]);
});
