import { test, expect, type Page } from "@playwright/test";

// The Related Projects cards on a portfolio page keep their 4/3 shape but grow
// when a title or service list wraps. Every line of text must sit inside its
// card, at the phone width and the tablet width where the cards stack or sit
// side by side.
const PAGE = "/portfolio/uppababy";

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
  for (const width of [390, 900]) {
    test(`every text line sits inside its card at ${width} wide`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(PAGE, { waitUntil: "load" });
      await expect(page.getByRole("heading", { name: "Related Projects" })).toBeAttached();
      const cards = await cardsOnPage(page);
      expect(cards.length).toBeGreaterThan(0);
      for (const card of cards) {
        expect(card.lineBottoms.length).toBeGreaterThan(0);
        for (const bottom of card.lineBottoms) {
          expect(bottom).toBeLessThanOrEqual(card.cardBottom + 0.5);
        }
      }
    });
  }
});
