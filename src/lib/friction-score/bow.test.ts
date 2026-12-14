import { describe, expect, it } from "vitest";
import { DESIGN_H, DESIGN_W, SAG, bowMesh, bowPoint, drop } from "./bow";

describe("the bow", () => {
  it("drops the middle by SAG of the width and leaves the short edges straight", () => {
    expect(drop(0)).toBe(0);
    expect(drop(1)).toBe(0);
    expect(drop(0.5)).toBe(1);
    // a parabola, not a tent: a quarter of the way across it has dropped 3/4
    expect(drop(0.25)).toBeCloseTo(0.75, 12);
    expect(bowPoint(0.5, 0)[1]).toBeCloseTo(SAG, 12);
    expect(bowPoint(0, 1)).toEqual([0, DESIGN_H / DESIGN_W]);
  });

  it("moves a column's top and bottom by the same amount", () => {
    for (const u of [0.1, 0.37, 0.5, 0.92]) {
      expect(bowPoint(u, 1)[1] - bowPoint(u, 0)[1]).toBeCloseTo(DESIGN_H / DESIGN_W, 12);
    }
  });
});

describe("the mesh WebGL bends", () => {
  const columns = 64;
  const mesh = bowMesh(columns);
  const vertices = Array.from({ length: mesh.length / 2 }, (_, i) => [
    mesh[i * 2],
    mesh[i * 2 + 1],
  ]);

  it("covers the whole certificate, edge to edge", () => {
    const us = vertices.map(([u]) => u);
    const vs = vertices.map(([, v]) => v);
    expect(Math.min(...us)).toBe(0);
    expect(Math.max(...us)).toBe(1);
    expect(new Set(vs)).toEqual(new Set([0, 1]));
  });

  it("is two triangles per column, whose areas sum to the certificate's", () => {
    expect(vertices.length).toBe(columns * 6);
    let area = 0;
    for (let t = 0; t < vertices.length; t += 3) {
      const [[ax, ay], [bx, by], [cx, cy]] = vertices.slice(t, t + 3);
      area += Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2;
    }
    expect(area).toBeCloseTo(1, 6);
  });

  it("follows the parabola to well under a pixel at the hero's 650px", () => {
    // The worst chord error is at a column's middle.
    const worst = Math.max(
      ...Array.from({ length: columns }, (_, i) => {
        const u0 = i / columns;
        const u1 = (i + 1) / columns;
        const chord = (bowPoint(u0, 0)[1] + bowPoint(u1, 0)[1]) / 2;
        return Math.abs(bowPoint((u0 + u1) / 2, 0)[1] - chord);
      }),
    );
    expect(worst * 650).toBeLessThan(0.01);
  });
});
