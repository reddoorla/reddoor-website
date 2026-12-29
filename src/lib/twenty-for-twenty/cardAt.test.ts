import { describe, expect, it } from "vitest";
import { cardAt } from "./cardAt";

describe("cardAt", () => {
  it("names the card scrolled to, however the browser rounds the position", () => {
    const wrong: string[] = [];
    for (let count = 2; count <= 30; count++)
      for (const height of [320, 667, 720, 844, 1080, 1440])
        for (const ratio of [1, 1.25, 1.5, 2, 2.625, 3]) {
          // About this much scrolling goes to each card on the page.
          const range = height * 0.55 * count;
          for (let card = 0; card < count; card++) {
            const target = (card / (count - 1)) * range;
            const landed = Math.floor(target * ratio) / ratio;
            if (cardAt(landed / range, count) !== card)
              wrong.push(`card ${card} of ${count} at ${height}px x${ratio}`);
          }
        }
    expect(wrong).toEqual([]);
  });

  it("stays on a card until the next one", () => {
    expect(cardAt(0.49, 3)).toBe(0);
    expect(cardAt(0.5, 3)).toBe(1);
    expect(cardAt(0.98, 3)).toBe(1);
    expect(cardAt(1, 3)).toBe(2);
    expect(cardAt(0, 1)).toBe(0);
  });
});
