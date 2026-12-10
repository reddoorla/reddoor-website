import { describe, expect, it } from "vitest";
import { BANDS, frictionBand, fillPercent, normaliseScore } from "./score";

// The scorecard's bar (Figma 5573:192, "Group 9") is drawn as three equal
// segments: ticks at 0, 245, 490 and 735 of a 735px track. Nothing in the file
// names the cut points, so the bands are thirds of 0–100 (an assumption stated
// in the PR body): 0–33 low, 34–66 hidden, 67–100 high.
describe("frictionBand", () => {
  it.each([
    [0, "low"],
    [33, "low"],
    [34, "hidden"],
    [62, "hidden"],
    [66, "hidden"],
    [67, "high"],
    [100, "high"],
  ] as const)("a score of %i is %s friction", (score, band) => {
    expect(frictionBand(score)).toBe(band);
  });

  it("bands a fractional score by the whole number it shows", () => {
    expect(frictionBand(33.4)).toBe("low");
    expect(frictionBand(33.6)).toBe("hidden");
  });

  it("names the bands with the design's labels, left to right", () => {
    expect(BANDS.map((b) => b.label)).toEqual(["Low Friction", "Hidden Friction", "High Friction"]);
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
