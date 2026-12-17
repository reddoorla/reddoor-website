import { describe, expect, it } from "vitest";
import {
  BANDS,
  frictionBand,
  fillPercent,
  isCompleteAnswers,
  normaliseScore,
  scoreSurvey,
} from "./score";

// The scorecard's bar (Figma 5573:192, "Group 9") is drawn as three equal
// segments: ticks at 0, 245, 490 and 735 of a 735px track. Nothing in the file
// names the cut points, so the bands are thirds of 0–100 (an assumption stated
// in the PR body). A higher score is less friction (the operator, 2026-12-14):
// 0–33 high, 34–66 hidden, 67–100 low.
describe("frictionBand", () => {
  it.each([
    [0, "high"],
    [33, "high"],
    [34, "hidden"],
    [62, "hidden"],
    [66, "hidden"],
    [67, "low"],
    [100, "low"],
  ] as const)("a score of %i is %s friction", (score, band) => {
    expect(frictionBand(score)).toBe(band);
  });

  it("bands a fractional score by the whole number it shows", () => {
    expect(frictionBand(33.4)).toBe("high");
    expect(frictionBand(33.6)).toBe("hidden");
  });

  it("names the bands left to right along the bar, which fills with the score", () => {
    expect(BANDS.map((b) => b.label)).toEqual(["High Friction", "Hidden Friction", "Low Friction"]);
  });
});

describe("normaliseScore", () => {
  it("clamps to 0–100 and rounds", () => {
    expect(normaliseScore(-5)).toBe(0);
    expect(normaliseScore(140)).toBe(100);
    expect(normaliseScore(61.6)).toBe(62);
    expect(normaliseScore(Infinity)).toBe(100);
    expect(normaliseScore(-Infinity)).toBe(0);
  });

  it("treats a missing or non-numeric score as 0 rather than printing NaN", () => {
    expect(normaliseScore(Number.NaN)).toBe(0);
  });
});

describe("fillPercent", () => {
  it("fills the bar in proportion to the score", () => {
    expect(fillPercent(0)).toBe(0);
    expect(fillPercent(62)).toBe(62);
    expect(fillPercent(100)).toBe(100);
  });
});

describe("scoreSurvey", () => {
  const all = (v: number) => Array.from({ length: 18 }, () => v);
  /** Every answer 5, except the three of category index `c` set to `v`. */
  const withCategory = (c: number, v: number) =>
    all(5).map((a, i) => (Math.floor(i / 3) === c ? v : a));

  it("scores every 1 as 0 and every 5 as 100", () => {
    expect(scoreSurvey(all(1)).overall).toBe(0);
    expect(scoreSurvey(all(5)).overall).toBe(100);
    expect(scoreSurvey(all(3)).overall).toBe(50);
  });

  it("is (sum − 18) / 72 × 100, rounded", () => {
    // sum 18 + 1 = 19 → 1/72 → 1.39 → 1; sum 18 + 47 = 65 → 65.28 → 65
    const one = all(1);
    one[0] = 2;
    expect(scoreSurvey(one).overall).toBe(1);
    const mixed = [5, 4, 3, 2, 1, 5, 4, 3, 2, 1, 5, 4, 3, 2, 1, 5, 4, 3];
    // sum 57 → (57 − 18) / 72 = 54.17% → 54
    expect(scoreSurvey(mixed).overall).toBe(54);
  });

  it("a higher answer never lowers the score", () => {
    const low = scoreSurvey(withCategory(2, 2)).overall;
    const high = scoreSurvey(withCategory(2, 4)).overall;
    expect(high).toBeGreaterThan(low);
  });

  it("scores each category over its own three answers, in the doc's order", () => {
    const r = scoreSurvey(withCategory(3, 1));
    expect(r.categories.map((c) => c.label)).toEqual([
      "Message Clarity",
      "Investor Confidence",
      "Clinician Trust",
      "Buyer Readiness",
      "Regulatory Confidence",
      "Visual Consistency",
    ]);
    expect(r.categories.map((c) => c.score)).toEqual([100, 100, 100, 0, 100, 100]);
  });

  it("names the lowest category the Biggest Barrier", () => {
    expect(scoreSurvey(withCategory(4, 2)).biggestBarrier.label).toBe("Regulatory Confidence");
  });

  it("breaks a tie for Biggest Barrier toward the earlier category", () => {
    const tied = all(5).map((a, i) => ((i >= 3 && i < 6) || i >= 15 ? 2 : a));
    expect(scoreSurvey(tied).biggestBarrier.label).toBe("Investor Confidence");
    expect(scoreSurvey(all(3)).biggestBarrier.label).toBe("Message Clarity");
  });

  it("bands the overall score", () => {
    expect(scoreSurvey(all(1)).band).toBe("high");
    expect(scoreSurvey(all(5)).band).toBe("low");
  });

  it.each([
    ["17 answers", all(3).slice(1)],
    ["a 0", [0, ...all(3).slice(1)]],
    ["a 6", [6, ...all(3).slice(1)]],
    ["a fraction", [2.5, ...all(3).slice(1)]],
  ])("refuses %s", (_, answers) => {
    expect(isCompleteAnswers(answers)).toBe(false);
    expect(() => scoreSurvey(answers)).toThrow();
  });
});
