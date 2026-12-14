import { describe, expect, it } from "vitest";
import { BANDS, frictionBand, fillPercent, normaliseScore } from "./score";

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
