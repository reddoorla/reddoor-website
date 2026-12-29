import { test, expect, type Page } from "@playwright/test";

// Every line of a Related Projects card sits inside the card, when a title or
// a service list wraps (the words of #500, written over whatever two projects
// are live) and when the text is longer than the 4/3 shape holds.
const PAGE = "/portfolio/uppababy";

const TEXTS = [
  ["Safety Signage + Playbook", "Brand, Environmental"],
  ["Safety Signage + Playbook", "Brand, Print, Environmental"],
  ["Freedom Youth Foundation", "Brand, Print, Digital, Environmental"],
  ["Safety Signage + Playbook", "Brand, Print, Digital, Environmental, ".repeat(30)],
];

type Card = {
  top: number;
  bottom: number;
  width: number;
  lines: { top: number; bottom: number }[];
};

function cardsOnPage(page: Page): Promise<Card[]> {
  return page.evaluate(() => {
    const heading = [...document.querySelectorAll("h2")].find(
      (h) => h.textContent?.trim() === "Related Projects",
    );
    const row = heading?.nextElementSibling;
    const cards = [...(row?.children ?? [])].filter((el) =>
      el.querySelector("a[href^='/portfolio/']"),
    );
    return cards.map((card) => {
      const lines: { top: number; bottom: number }[] = [];
      for (const p of card.querySelectorAll("p")) {
        const range = document.createRange();
        range.selectNodeContents(p);
        for (const rect of range.getClientRects()) {
          lines.push({ top: rect.top, bottom: rect.bottom });
        }
      }
      const { top, bottom, width } = card.getBoundingClientRect();
      return { top, bottom, width, lines };
    });
  });
}

test.describe("Related Projects cards, scaffold", () => {
  for (const width of [390, 900, 1280]) {
    test(`every text line sits inside its card at ${width} wide`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(PAGE, { waitUntil: "load" });
      await page.locator("html[data-hydrated]").waitFor();
      await page.evaluate(() => document.fonts.ready);
      for (const [title, services] of TEXTS) {
        await page.evaluate(
          ([title, services]) => {
            const heading = [...document.querySelectorAll("h2")].find(
              (h) => h.textContent?.trim() === "Related Projects",
            );
            for (const a of heading?.nextElementSibling?.querySelectorAll("a") ?? []) {
              const [t, s] = a.querySelectorAll("p");
              t.textContent = title;
              s.textContent = services;
            }
          },
          [title, services],
        );
        const cards = await cardsOnPage(page);
        expect(cards.length).toBeGreaterThan(0);
        for (const card of cards) {
          expect(card.lines.length).toBeGreaterThan(0);
          for (const line of card.lines) {
            expect(line.top, `${title}: ${services}`).toBeGreaterThanOrEqual(card.top - 0.5);
            expect(line.bottom, `${title}: ${services}`).toBeLessThanOrEqual(card.bottom + 0.5);
          }
        }
      }
      // The last text is longer than the 4/3 shape holds, so the cards grew for it.
      for (const card of await cardsOnPage(page)) {
        expect(card.bottom - card.top).toBeGreaterThan((card.width * 3) / 4 + 1);
      }
    });
  }
});
