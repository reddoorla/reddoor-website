/**
 * The card showing at `progress` (0 to 1) through a deck of `count` cards. The
 * browser rounds the scroll position to a whole screen pixel, so landing on a
 * card can measure a hair short of it; the nudge keeps that on the card.
 */
export function cardAt(progress: number, count: number): number {
  return Math.max(0, Math.min(count - 1, Math.floor(progress * (count - 1) + 0.01)));
}
