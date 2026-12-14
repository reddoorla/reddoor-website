/**
 * The Brand Friction Score's arithmetic, kept out of the certificate component
 * so the band boundaries have one definition and one test.
 *
 * The scorecard (Figma 5573:192) draws its bar as three equal segments, and
 * nothing in the file names the cut points, so the bands are thirds of 0–100.
 * A higher score is less friction (the operator, 2026-12-14): 0–33 high,
 * 34–66 hidden, 67–100 low. BANDS runs left to right along the bar, which
 * fills from the left with the score. When Nicole's quiz settles real cut
 * points, they change here.
 */

export type FrictionBand = "low" | "hidden" | "high";

export const BANDS: readonly { id: FrictionBand; label: string; max: number }[] = [
  { id: "high", label: "High Friction", max: 33 },
  { id: "hidden", label: "Hidden Friction", max: 66 },
  { id: "low", label: "Low Friction", max: 100 },
];

/** A whole number from 0 to 100: what the certificate prints and bands by. */
export function normaliseScore(score: number): number {
  if (Number.isNaN(score)) return 0;
  return Math.min(100, Math.max(0, Math.round(score)));
}

export function frictionBand(score: number): FrictionBand {
  const s = normaliseScore(score);
  return (BANDS.find((b) => s <= b.max) ?? BANDS[BANDS.length - 1]).id;
}

/** How far along the bar the fill runs, as a percentage of the track. */
export function fillPercent(score: number): number {
  return normaliseScore(score);
}

export function bandLabel(band: FrictionBand): string {
  return BANDS.find((b) => b.id === band)?.label ?? "";
}
