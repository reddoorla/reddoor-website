/**
 * The certificate's bow (Tim's "envelope", 2026-12-14), shared by the two ways
 * the sheet is drawn: the HTML strips that the server renders
 * (FrictionScorecardSheet) and the WebGL mesh that replaces them on the client
 * (sheet-gl.ts). Both read SAG and drop() from here, so the two cannot bend
 * differently.
 */

/** The drop at the middle of the long edges, as a fraction of the width.
    Fitted to the outline of Tim's PNG (alpha > 250) through the hero's own
    transform chain. */
export const SAG = 0.0106;

/** The certificate's design size (Figma 5573:192). */
export const DESIGN_W = 997;
export const DESIGN_H = 721;

/** The drop at x (0 to 1 across the sheet), in units of SAG: a parabola, 1 at
    the middle and nothing at the short edges, which stay straight. */
export const drop = (x: number) => 1 - (2 * x - 1) ** 2;

/**
 * The mesh WebGL draws: `columns` vertical quads across the sheet, as two
 * triangles each, in texture coordinates (u, v), 0 to 1 over the flat
 * certificate. The vertex shader moves each vertex down by SAG * drop(u) of
 * the width. A column's top and bottom move by the same amount, so a column
 * needs no rows. With 64 columns a chord is off the parabola by SAG / 64² of
 * the width, under a thousandth of a pixel at the hero's size.
 */
export function bowMesh(columns = 64): Float32Array {
  const out = new Float32Array(columns * 12);
  for (let i = 0; i < columns; i++) {
    const u0 = i / columns;
    const u1 = (i + 1) / columns;
    out.set([u0, 0, u1, 0, u0, 1, u1, 0, u1, 1, u0, 1], i * 12);
  }
  return out;
}

/** Where (u, v) of the flat certificate lands on the bowed sheet, in units of
    the sheet's width: what the vertex shader computes, for tests and for
    sizing the canvas. */
export function bowPoint(u: number, v: number): [number, number] {
  return [u, (v * DESIGN_H) / DESIGN_W + SAG * drop(u)];
}
