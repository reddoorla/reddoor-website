export const START_POSITION: number = 50;
export const GLIDE_MS: number = 320;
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

export function glidePosition(from: number, target: number, elapsedMs: number): number {
  if (elapsedMs >= GLIDE_MS) return target;
  const remaining: number = 1 - Math.max(0, elapsedMs) / GLIDE_MS;
  return target + (from - target) * remaining ** 3;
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
