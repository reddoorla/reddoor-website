/**
 * The certificate's bow (Tim's "envelope", 2026-12-14), shared by the two ways
 * the sheet is drawn: the HTML strips that the server renders
 * (FrictionScorecardSheet) and the WebGL mesh that replaces them on the client
 * (sheet-gl.ts). Both read SAG from here; the strips and sheet-gl's canvas
 * sizing call drop(), and sheet-gl's vertex shader holds its own GLSL copy
 * of drop() (keep the two the same).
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

/** One of the shadows the sheet casts on the desk: a polygon in design units
    (DESIGN_W × DESIGN_H, the sheet's own plane, bow included), blurred by
    `blur` percent of the sheet's width (CSS blur's standard deviation, in
    cqw) and laid down at `opacity`. */
export interface Ground {
  points: [number, number][];
  blur: number;
  opacity: number;
}

/**
 * A shadow's outline. Measured off Tim's PNG, whose shadow is black at
 * partial alpha: none on the top and left edges, a long soft one all along
 * the right edge, and on the bottom edge almost nothing at the middle, where
 * the sheet touches the desk, widening to the right edge's toward both
 * corners, where it lifts. Along the top and bottom the shape follows the
 * paper's bow, so its inset holds; the bottom also rises toward the middle by
 * `rise`, cubed so that the lift stays near the middle and the corners keep
 * the right edge's shadow, and the middle's shadow is hidden under the paper.
 */
export function groundOutline(inset: {
  top: number;
  right: number;
  left: number;
  bottom: number;
  rise: number;
}): [number, number][] {
  const W = DESIGN_W;
  const H = DESIGN_H;
  const pts: [number, number][] = [];
  const xAt = (x: number) => inset.left + x * (W - inset.left - inset.right);
  for (let i = 0; i <= 16; i++) {
    const x = i / 16;
    pts.push([xAt(x), inset.top + SAG * W * drop(x)]);
  }
  for (let i = 16; i >= 0; i--) {
    const x = i / 16;
    pts.push([xAt(x), H - inset.bottom + SAG * W * drop(x) - inset.rise * drop(x) ** 3]);
  }
  return pts;
}

/** The two shadows, near and tight then far and wide: the right edge's two
    fitted falloffs, blur 12.8px and 54px on a 649.5px sheet. */
export const GROUNDS: Ground[] = [
  {
    points: groundOutline({ top: 45, right: 12, left: 49, bottom: 4, rise: 55 }),
    blur: 1.97,
    opacity: 1,
  },
  {
    points: groundOutline({ top: 160, right: 46, left: 177, bottom: 30, rise: 185 }),
    blur: 8.3,
    opacity: 0.275,
  },
];

/** Where (u, v) of the flat certificate lands on the bowed sheet, in units of
    the sheet's width: what the vertex shader computes, written in JS for the
    tests (the shader itself cannot run under them). */
export function bowPoint(u: number, v: number): [number, number] {
  return [u, (v * DESIGN_H) / DESIGN_W + SAG * drop(u)];
}
