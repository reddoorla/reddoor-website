import { test, expect, type Page } from "@playwright/test";

// Every line of a Related Projects card sits inside the card, when a title or
// a service list wraps (the words of #500, written over whatever two projects
// are live) and when the text is longer than the 4/3 shape holds.
const PAGE = "/portfolio/uppababy";

const TEXTS = [
  ["Safety Signage + Playbook", "Brand, Environmental"],
  ["Safety Signage + Playbook", "Brand, Print, Environmental"],
  ["Freedom Youth Foundation", "Brand, Print, Digital, Environmental"],
  ["Safety Signage + Playbook", "Brand, Print, Digital, Environmental, ".repeat(8)],
];

type Card = { cardBottom: number; lineBottoms: number[] };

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
      const lineBottoms: number[] = [];
      for (const p of card.querySelectorAll("p")) {
        const range = document.createRange();
        range.selectNodeContents(p);
        for (const rect of range.getClientRects()) lineBottoms.push(rect.bottom);
      }
      return { cardBottom: card.getBoundingClientRect().bottom, lineBottoms };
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
          expect(card.lineBottoms.length).toBeGreaterThan(0);
          for (const bottom of card.lineBottoms) {
            expect(bottom, `${title}: ${services}`).toBeLessThanOrEqual(card.cardBottom + 0.5);
          }
        }
      }
    });
  }
});
