import { test, expect } from "@playwright/test";
import { EDIT_STUB, seed, tokenFor } from "./edit-stub";

// Edit mode is exercised against the real page, because the whole mechanism is
// DOM text-matching: a unit test would assert that a function returns a list,
// which is not the thing that can break. What can break is the list failing to
// meet the markup.
//
// It runs against the local stand-in for maintenance (edit-stub.ts), or against
// a real report when E2E_AUDIT_TOKEN is set. That run needs its key as well, and
// fails without one: these tests guard a security contract, and a skip in the
// gate reads as a pass (#249).
const LIVE_TOKEN = process.env.E2E_AUDIT_TOKEN;
const KEY = LIVE_TOKEN ? (process.env.E2E_REPORT_EDIT_KEY ?? "") : EDIT_STUB.editKey;

test.describe("edit mode", { tag: "@smoke" }, () => {
  let TOKEN = "";

  test.beforeEach(async ({ request }, info) => {
    expect(KEY, "E2E_AUDIT_TOKEN is set, so E2E_REPORT_EDIT_KEY must be too").not.toBe("");
    TOKEN = LIVE_TOKEN ?? tokenFor("mode", info);
    // Approved, so that the report itself is public and only editing is not.
    if (!LIVE_TOKEN) await seed(request, TOKEN, { approved: true });
  });

  // The control for the two below: if the report route itself were broken,
  // "nothing is editable" would pass for the wrong reason.
  test("the report itself renders", async ({ page }) => {
    const res = await page.goto(`/audit/${TOKEN}`);
    expect(res?.status()).toBe(200);
    await expect(page.locator("main")).not.toBeEmpty();
  });

  test("the report is not editable without the cookie", async ({ page }) => {
    await page.goto(`/audit/${TOKEN}`);
    await expect(page.locator(".rd-edit-bar")).toHaveCount(0);
    await expect(page.locator("[contenteditable=true]")).toHaveCount(0);
  });

  test("the edit address 404s without a key", async ({ page }) => {
    const res = await page.goto(`/audit/${TOKEN}/edit`);
    expect(res?.status()).toBe(404);
  });

  test("with the key, lines become editable and the count is shown", async ({ page }) => {
    await page.goto(`/audit/${TOKEN}/edit?k=${KEY}`);
    // The key is exchanged for a cookie and redirected out of the URL, so the
    // address bar must no longer carry it.
    await expect(page).toHaveURL(new RegExp(`/audit/${TOKEN}/edit$`));
    await expect(page.locator(".rd-edit-bar")).toContainText("lines editable");
    await expect(page.locator("[contenteditable=true]").first()).toBeVisible();
  });

  // The design's central property: the address you edit at must not be one
  // paste away from handing a prospect the ability to rewrite their own audit.
  // Asserted in a REAL browser, on the URL a browser actually displays, because
  // the server 303's Location header was measured carrying the key on a Netlify
  // preview and the client-side scrub is what closes that.
  test("the key never remains in the address bar", async ({ page }) => {
    await page.goto(`/audit/${TOKEN}/edit?k=${KEY}`);
    expect(page.url()).not.toContain(KEY);
    expect(page.url()).not.toContain("k=");
    // And it must not be recoverable with one Back press either.
    await page.goBack().catch(() => {});
    expect(page.url()).not.toContain(KEY);
  });

  test("nor where the host puts it back on the redirect, as Netlify does", async ({ page }) => {
    await page.goto(`/audit/${TOKEN}/edit?k=${KEY}`);
    await expect(page.locator(".rd-edit-bar")).toBeVisible();
    // Netlify carries the query across our redirect, so the editor renders at an
    // address that still holds the key and only the page itself can clear it.
    const bare = new URL(`/audit/${TOKEN}/edit`, page.url()).href;
    await page.route(`${bare}?k=*`, async (route) =>
      route.fulfill({ response: await route.fetch({ url: bare }) }),
    );
    const arrived = await page.goto(`${bare}?k=${KEY}`);
    expect(arrived?.url()).toContain(KEY);
    await expect(page.locator(".rd-edit-bar")).toBeVisible();
    await expect(page).toHaveURL(bare);
  });

  test("a wrong key 404s even though a valid one exists", async ({ page }) => {
    const res = await page.goto(`/audit/${TOKEN}/edit?k=definitely-not-the-key`);
    expect(res?.status()).toBe(404);
  });
});
