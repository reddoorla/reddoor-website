export const START_POSITION: number = 50;
const GLIDE_TAU_MS: number = 60;
const SETTLED_GAP: number = 0.05;
const KEY_STEP: number = 5;
const PAGE_STEP: number = 10;

export function clampPosition(value: number): number {
  if (!Number.isFinite(value)) return START_POSITION;
  return Math.min(100, Math.max(0, value));
}

export function positionFromPointer(clientX: number, left: number, width: number): number {
  if (!(width > 0)) return START_POSITION;
  return clampPosition(((clientX - left) / width) * 100);
}

// A press on the handle keeps the grip's offset from its centre, so the divider
// does not jump to the pointer; a press elsewhere has no offset.
export function positionFromGrab(
  clientX: number,
  grab: number,
  left: number,
  width: number,
): number {
  return positionFromPointer(clientX - grab, left, width);
}

export function easeGap(gap: number, elapsedMs: number): number {
  const left: number = gap * Math.exp(-Math.max(0, elapsedMs) / GLIDE_TAU_MS);
  return Math.abs(left) < SETTLED_GAP ? 0 : left;
}

export function gapAfterDrag(gap: number, moved: number): number {
  const left: number = gap - moved;
  return gap > 0 ? Math.min(gap, Math.max(0, left)) : Math.max(gap, Math.min(0, left));
}

export function positionFromKey(key: string, current: number): number | null {
  switch (key) {
    case "ArrowLeft":
    case "ArrowDown":
      return clampPosition(current - KEY_STEP);
    case "ArrowRight":
    case "ArrowUp":
      return clampPosition(current + KEY_STEP);
    case "PageDown":
      return clampPosition(current - PAGE_STEP);
    case "PageUp":
      return clampPosition(current + PAGE_STEP);
    case "Home":
      return 0;
    case "End":
      return 100;
    default:
      return null;
  }
}

export function valueText(position: number, beforeLabel: string, afterLabel: string): string {
  const shown: number = Math.round(clampPosition(position));
  return `${shown}% ${beforeLabel}, ${100 - shown}% ${afterLabel}`;
}
