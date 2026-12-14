import { describe, expect, it } from "vitest";
import {
  collapseRuns,
  localScale,
  planeOf,
  project,
  scaleFont,
  wrapRuns,
  type Mat3,
  type Run,
} from "./sheet-gl";

const run = (text: string, font = "400 10px x", color = "red"): Run => ({ text, font, color });
// Every character 1 unit wide, at any font: line breaks are then easy to read.
const measure = (text: string) => text.length;
const texts = (lines: Run[][]) => lines.map((l) => l.map((r) => r.text).join(""));

describe("collapseRuns (CSS white-space: normal)", () => {
  it("turns each stretch of whitespace into one space, across runs, and trims the ends", () => {
    const out = collapseRuns([
      run("\n  Prepared by "),
      run("\n "),
      run("Reddoor Creative.", "f2"),
      run(" \n"),
      run(" Saving"),
    ]);
    expect(out.map((r) => r.text).join("")).toBe("Prepared by Reddoor Creative. Saving");
    expect(out.find((r) => r.text === "Reddoor Creative.")?.font).toBe("f2");
  });

  it("drops runs that are only whitespace, and an all-whitespace block is empty", () => {
    expect(collapseRuns([run("   "), run("\n")])).toEqual([]);
  });
});

describe("wrapRuns (greedy line breaking)", () => {
  it("breaks at spaces and drops the space that ends a line", () => {
    expect(texts(wrapRuns([run("Brand Friction Scorecard")], 14, measure))).toEqual([
      "Brand Friction",
      "Scorecard",
    ]);
  });

  it("keeps one line when wrapping is off, however long", () => {
    expect(texts(wrapRuns([run("62 / 100")], 3, measure, { wrap: false }))).toEqual(["62 / 100"]);
  });

  it("lets a long word overflow, unless it may break anywhere", () => {
    expect(texts(wrapRuns([run("Hammersmithson")], 6, measure))).toEqual(["Hammersmithson"]);
    expect(texts(wrapRuns([run("John Hammersmithson")], 6, measure, { anywhere: true }))).toEqual([
      "John",
      "Hammer",
      "smiths",
      "on",
    ]);
  });

  it("keeps each run's style across a break", () => {
    const lines = wrapRuns([run("Prepared by ", "a"), run("Reddoor Creative.", "b")], 12, measure);
    expect(texts(lines)).toEqual(["Prepared by", "Reddoor", "Creative."]);
    expect(lines[1][0].font).toBe("b");
  });
});

describe("scaleFont", () => {
  it("multiplies the size and nothing else", () => {
    expect(scaleFont("normal 700 16.5px pragmatica, helvetica, sans-serif", 2)).toBe(
      "normal 700 33px pragmatica, helvetica, sans-serif",
    );
  });
});

describe("the turn's map", () => {
  // A CSS-like matrix with only the fields planeOf reads.
  const css = (o: Partial<DOMMatrixReadOnly>) =>
    ({
      m11: 1,
      m12: 0,
      m14: 0,
      m21: 0,
      m22: 1,
      m24: 0,
      m41: 0,
      m42: 0,
      m44: 1,
      ...o,
    }) as DOMMatrixReadOnly;

  it("reads translation, rotation and perspective from a 4 × 4 transform's z = 0 plane", () => {
    expect(project(planeOf(css({ m41: 10, m42: -4 })), 1, 2)).toEqual([11, -2]);
    const c = Math.cos(0.3);
    const s = Math.sin(0.3);
    const [x, y] = project(planeOf(css({ m11: c, m12: s, m21: -s, m22: c })), 1, 0);
    expect(x).toBeCloseTo(c, 12);
    expect(y).toBeCloseTo(s, 12);
    // perspective: w grows with x, so far points shrink toward the origin
    const [px] = project(planeOf(css({ m14: 0.001 })), 100, 0);
    expect(px).toBeCloseTo(100 / 1.1, 9);
  });

  it("measures the most a pixel is stretched", () => {
    const scale2: Mat3 = [2, 0, 0, 0, 1, 0, 0, 0, 1];
    expect(localScale(scale2, 100, 50)).toBeCloseTo(2, 9);
    const persp: Mat3 = [1, 0, 0, 0, 1, 0, -0.001, 0, 1]; // near side (large x) is closer
    expect(localScale(persp, 100, 50)).toBeGreaterThan(1.1);
  });
});
