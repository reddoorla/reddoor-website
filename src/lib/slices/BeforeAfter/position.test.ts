import { describe, expect, it } from "vitest";
import {
  GLIDE_MS,
  START_POSITION,
  clampPosition,
  glidePosition,
  positionFromKey,
  positionFromPointer,
  valueText,
} from "./position";

describe("before/after position", () => {
  it("starts at the middle", () => {
    expect(START_POSITION).toBe(50);
  });

  it("keeps a position inside 0 to 100", () => {
    expect(clampPosition(-12)).toBe(0);
    expect(clampPosition(140)).toBe(100);
    expect(clampPosition(37.5)).toBe(37.5);
    expect(clampPosition(Number.NaN)).toBe(START_POSITION);
  });

  it("maps a pointer to the share of the box left of it", () => {
    expect(positionFromPointer(300, 100, 800)).toBe(25);
    expect(positionFromPointer(50, 100, 800)).toBe(0);
    expect(positionFromPointer(1000, 100, 800)).toBe(100);
    expect(positionFromPointer(300, 100, 0)).toBe(START_POSITION);
  });

  it("moves with the arrow, page, home and end keys", () => {
    expect(positionFromKey("ArrowRight", 50)).toBeGreaterThan(50);
    expect(positionFromKey("ArrowUp", 50)).toBeGreaterThan(50);
    expect(positionFromKey("ArrowLeft", 50)).toBeLessThan(50);
    expect(positionFromKey("ArrowDown", 50)).toBeLessThan(50);
    expect(positionFromKey("PageUp", 50)).toBeGreaterThan(positionFromKey("ArrowUp", 50) ?? 0);
    expect(positionFromKey("PageDown", 50)).toBeLessThan(positionFromKey("ArrowDown", 50) ?? 100);
    expect(positionFromKey("Home", 50)).toBe(0);
    expect(positionFromKey("End", 50)).toBe(100);
    expect(positionFromKey("ArrowRight", 99)).toBe(100);
    expect(positionFromKey("ArrowLeft", 1)).toBe(0);
    expect(positionFromKey("Enter", 50)).toBeNull();
  });

  it("describes the split in words", () => {
    expect(valueText(50, "Before", "After")).toBe("50% Before, 50% After");
    expect(valueText(33.4, "Old site", "New site")).toBe("33% Old site, 67% New site");
  });
});

describe("before/after glide", () => {
  const frames = (from: number, target: number, frameMs: number): number[] => {
    const shown: number[] = [];
    for (let elapsed = 0; elapsed <= GLIDE_MS + frameMs; elapsed += frameMs) {
      shown.push(glidePosition(from, target, elapsed));
    }
    return shown;
  };

  it.each([
    [50, 90],
    [90, 12.5],
  ])("moves from %d toward %d and never passes it", (from, target) => {
    const gaps: number[] = frames(from, target, 1000 / 60).map((shown) =>
      from < target ? target - shown : shown - target,
    );
    expect(gaps[0]).toBe(Math.abs(target - from));
    expect(gaps.at(-1)).toBe(0);
    expect(gaps.every((gap) => gap >= 0)).toBe(true);
    const moving: number[] = gaps.slice(0, gaps.indexOf(0) + 1);
    expect(moving.length).toBeGreaterThan(3);
    expect(moving.slice(1).every((gap, index) => gap < moving[index])).toBe(true);
  });

  it("settles exactly on the target, however late the frame", () => {
    expect(glidePosition(50, 33.3, GLIDE_MS)).toBe(33.3);
    expect(glidePosition(50, 33.3, GLIDE_MS * 40)).toBe(33.3);
  });

  it("stays put on a frame stamped before the glide began", () => {
    expect(glidePosition(50, 90, -4)).toBe(50);
  });

  it("shows the same place after one long frame as after several short ones", () => {
    const longFrame: number = GLIDE_MS / 2;
    const at60: number[] = frames(50, 90, longFrame / 6);
    const at120: number[] = frames(50, 90, longFrame / 12);
    expect(at60[6]).toBeCloseTo(glidePosition(50, 90, longFrame), 10);
    expect(at120[12]).toBeCloseTo(at60[6], 10);
  });

  it("follows a target that moves during the glide without a jump", () => {
    const before: number = glidePosition(50, 90, GLIDE_MS / 3);
    const after: number = glidePosition(50, 88, GLIDE_MS / 3);
    expect(before - after).toBeGreaterThan(0);
    expect(before - after).toBeLessThanOrEqual(2);
  });
});
