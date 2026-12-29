import { describe, expect, it } from "vitest";
import {
  START_POSITION,
  clampPosition,
  easeGap,
  gapAfterDrag,
  positionFromGrab,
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

  it("keeps the divider under a handle grip taken off its centre", () => {
    // A 300px box at left 100; the handle sits at its centre, x = 250.
    const centre = 250;
    expect(positionFromGrab(centre, 0, 100, 300)).toBeCloseTo(50, 10);
    // A press 20px right of the centre with that offset leaves the divider at 50.
    expect(positionFromGrab(centre + 20, 20, 100, 300)).toBeCloseTo(50, 10);
    // A 50px drag then moves it 50px (about 16.7 of the 300px box).
    expect(positionFromGrab(centre + 20 + 50, 20, 100, 300)).toBeCloseTo(50 + (50 / 300) * 100, 10);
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
  const LONG_AFTER = 5000;

  it.each([40, -77.5])("closes a gap of %d frame by frame and never crosses it", (start) => {
    let gap: number = start;
    let frames: number = 0;
    let lastStep: number = 0;
    while (gap !== 0 && frames < 1000) {
      const next: number = easeGap(gap, 1000 / 60);
      expect(Math.abs(next)).toBeLessThan(Math.abs(gap));
      expect(next === 0 || Math.sign(next) === Math.sign(start)).toBe(true);
      lastStep = Math.abs(gap - next);
      gap = next;
      frames++;
    }
    expect(gap).toBe(0);
    expect(frames).toBeGreaterThan(3);
    expect(lastStep).toBeLessThan(1);
  });

  it("settles exactly, however late the frame", () => {
    expect(easeGap(40, LONG_AFTER)).toBe(0);
    expect(easeGap(-40, LONG_AFTER)).toBe(0);
    expect(easeGap(0, 16)).toBe(0);
  });

  it("holds on a frame stamped before the glide began", () => {
    expect(easeGap(40, -4)).toBe(40);
  });

  it.each([2, 6, 12])("closes as much in one long frame as in %d short ones", (count) => {
    let gap: number = 40;
    for (let frame = 0; frame < count; frame++) gap = easeGap(gap, 100 / count);
    expect(gap).toBeCloseTo(easeGap(40, 100), 10);
  });

  it("moves 1:1 with a drag away from the divider, keeping only the gap it had", () => {
    expect(gapAfterDrag(-20, 5)).toBe(-20);
    expect(gapAfterDrag(20, -5)).toBe(20);
    expect(gapAfterDrag(0, 5)).toBe(0);
    expect(gapAfterDrag(0, -5)).toBe(0);
  });

  it("lets a drag toward the divider use up the gap, then locks on", () => {
    expect(gapAfterDrag(-20, -5)).toBe(-15);
    expect(gapAfterDrag(20, 5)).toBe(15);
    expect(gapAfterDrag(-20, -30)).toBe(0);
    expect(gapAfterDrag(20, 30)).toBe(0);
  });
});
