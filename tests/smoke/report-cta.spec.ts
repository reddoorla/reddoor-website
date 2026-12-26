import { test, expect } from "@playwright/test";

// The report's "Start a conversation" buttons, against the committed fixture
// route the gate already renders. That route has no token, so there is no
// report reference: each button books a call tagged as from the audit report,
// and none of them sends a reader to the contact form, a second step (write,
// wait for a reply) where the scheduler books the call at once.
test.describe("report talk-to-us buttons", { tag: "@smoke" }, () => {
  test("every 'Start a conversation' button goes to the scheduler, never /contact", async ({
    page,
  }) => {
    await page.goto("/dev/audit-report");
    await page.locator("html[data-hydrated]").waitFor();
    const links = page.getByRole("link", { name: "Start a conversation" });
    await expect(links.first()).toBeAttached();
    const hrefs = await links.evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
    expect(hrefs.length).toBeGreaterThan(0);
    for (const href of hrefs) {
      expect(href).toMatch(/^\/schedule\?utm_source=audit&utm_medium=report$/);
    }
  });

  // Two of the same button on screen reads as a mistake, and one over the
  // opening asks before the report has said anything.
  test("the floating button is there mid-report, and not over the opening or the closing band", async ({
    page,
  }) => {
    await page.goto("/dev/audit-report");
    await page.locator("html[data-hydrated]").waitFor();
    const floating = page.locator('a:not(#talk a):text-is("Start a conversation")');
    await expect(floating).toHaveCount(0);
    for (const [section, shown] of [
      ["#fixes", true],
      ["#talk", false],
      ["#fixes", true],
      ["h1", false],
    ] as const) {
      // The layout returns a new page to the top, possibly mid-check, so each
      // try scrolls again and counts only if the section is still on screen.
      await expect(async () => {
        const target = page.locator(section).first();
        // The button follows IntersectionObservers, so "not there" means
        // nothing until the browser has run them for this scroll position.
        await target.evaluate(async (el) => {
          el.scrollIntoView({ block: "start", behavior: "instant" });
          await new Promise<void>((seen) => {
            const observer = new IntersectionObserver(() => {
              observer.disconnect();
              requestAnimationFrame(() => seen());
            });
            observer.observe(el);
          });
        });
        expect(await floating.isVisible(), section).toBe(shown);
        await expect(target).toBeInViewport({ timeout: 1 });
      }).toPass({ timeout: 15_000 });
    }
  });
});
