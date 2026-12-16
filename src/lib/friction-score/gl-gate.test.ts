import { describe, expect, it } from "vitest";
import { drawsGL } from "./gl-gate";

// The GL sheet draws only on 1× screens; every denser screen keeps the HTML
// sheet (the operator, 2026-12-14).
describe("drawsGL", () => {
  it("draws on a 1× screen, and a 1× screen zoomed a little", () => {
    expect(drawsGL(1)).toBe(true);
    expect(drawsGL(1.25)).toBe(true);
  });

  it("keeps the HTML on retina desktops and phones", () => {
    for (const dpr of [1.5, 2, 2.625, 3, 4]) expect(drawsGL(dpr), String(dpr)).toBe(false);
  });

  it("keeps the HTML when the ratio is not a usable number", () => {
    for (const dpr of [0, -1, Number.NaN, Number.POSITIVE_INFINITY])
      expect(drawsGL(dpr), String(dpr)).toBe(false);
  });
});
