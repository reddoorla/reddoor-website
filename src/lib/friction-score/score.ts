import { CATEGORIES, STATEMENTS, type CategoryId } from "./survey";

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

// ---- The Brand Friction Survey ---------------------------------------------
// 18 answers on one 1–5 scale, where a higher number is always less friction.
// A score is (sum − n) / (4n) × 100, rounded: every 1 scores 0, every 5 scores
// 100. The overall score runs over all 18 answers; each category's over its
// three. The brief (workspace briefs/2026-12-16-rd-offer-funnel-dev) set this.

export type SurveyResult = {
  overall: number;
  band: FrictionBand;
  categories: { id: CategoryId; label: string; score: number }[];
  /** The lowest-scoring category; a tie goes to the earlier one in the doc. */
  biggestBarrier: { id: CategoryId; label: string };
};

/** True for exactly 18 whole answers from 1 to 5. */
export function isCompleteAnswers(answers: unknown): answers is number[] {
  return (
    Array.isArray(answers) &&
    answers.length === STATEMENTS.length &&
    answers.every((a) => Number.isInteger(a) && a >= 1 && a <= 5)
  );
}

function scaled(values: number[]): number {
  const sum = values.reduce((s, v) => s + v, 0);
  return Math.round(((sum - values.length) / (4 * values.length)) * 100);
}

/** Scores a complete set of answers, in STATEMENTS order. Throws on any other. */
export function scoreSurvey(answers: readonly number[]): SurveyResult {
  if (!isCompleteAnswers(answers)) throw new Error("scoreSurvey: 18 answers of 1–5 required");
  const overall = scaled(answers);
  const categories = CATEGORIES.map(({ id, label }) => ({
    id,
    label,
    score: scaled(answers.filter((_, i) => STATEMENTS[i].category === id)),
  }));
  // Strictly lower only, walking in the doc's order, so a tie keeps the earlier.
  const lowest = categories.reduce((min, c) => (c.score < min.score ? c : min));
  return {
    overall,
    band: frictionBand(overall),
    categories,
    biggestBarrier: { id: lowest.id, label: lowest.label },
  };
}
