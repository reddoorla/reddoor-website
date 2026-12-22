import { describe, expect, it } from "vitest";
import {
  START_POSITION,
  clampPosition,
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
