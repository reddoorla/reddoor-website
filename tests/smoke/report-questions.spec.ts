import { test, expect } from "@playwright/test";

// The opener counts the questions buyers ask first, and the list of them sits in
// a closed section further down: the link has to open it as well as reach it.
test("the opener's link opens the list of buyer questions", { tag: "@smoke" }, async ({ page }) => {
  await page.goto("/dev/audit-report");
  await page.locator("html[data-hydrated]").waitFor();
  const list = page.locator("#buyer-questions").getByRole("button");
  await expect(list).toHaveAttribute("aria-expanded", "false");
  await page.locator('a[href="#buyer-questions"]').press("Enter");
  await expect(list).toHaveAttribute("aria-expanded", "true");
});
