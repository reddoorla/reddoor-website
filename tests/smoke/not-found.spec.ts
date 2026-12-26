import { test, expect } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import { settleAnimations } from "./settle-animations";

// Two segments, so the miss lands on the root error page and not on the [uid]
// route. The giant "404" behind the page is the one thing axe cannot judge
// here; error-page.test.ts keeps it out of the text.
test("the 404 page has no accessibility violations", { tag: "@smoke" }, async ({ page }) => {
  const res = await page.goto("/this/path-does-not-exist");
  expect(res?.status()).toBe(404);
  await expect(page.locator("html[data-hydrated]")).toBeAttached({ timeout: 30_000 });
  await settleAnimations(page);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
});
