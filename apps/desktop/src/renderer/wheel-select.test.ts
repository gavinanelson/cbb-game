import { describe, expect, it } from "vitest";
import { nearestChoice, wheelBounds } from "./wheel-select.js";

describe("wheel selection", () => {
  it("snaps on half a row in the direction of travel", () => {
    const positions = [true, true, true, true];
    expect(nearestChoice(positions, 1.49, 1)).toBe(1);
    expect(nearestChoice(positions, 1.5, 1)).toBe(2);
    expect(nearestChoice(positions, 1.5, -1)).toBe(1);
  });
  it("skips unavailable options, including at the ends", () => {
    const choices = [false, true, false, true, false];
    expect(nearestChoice(choices, 0, -1)).toBe(1);
    expect(nearestChoice(choices, 2, 1)).toBe(3);
    expect(nearestChoice(choices, 2, -1)).toBe(1);
    expect(nearestChoice(choices, 4, 1)).toBe(3);
    expect(nearestChoice([false], 0, 1)).toBe(-1);
  });
  it("keeps two neighbors on either side and trims empty space at the ends", () => {
    expect(wheelBounds(200, 812, 48, 3, 7)).toEqual({ top: 74, bottom: 326 });
    expect(wheelBounds(200, 812, 48, 0, 2)).toEqual({ top: 170, bottom: 278 });
    expect(wheelBounds(200, 812, 48, 1, 2)).toEqual({ top: 122, bottom: 230 });
  });
  it("clips the wheel to the screen without moving the field", () => {
    expect(wheelBounds(26, 812, 48, 4, 9)).toEqual({ top: 0, bottom: 152 });
    expect(wheelBounds(786, 812, 48, 4, 9)).toEqual({ top: 660, bottom: 812 });
  });
});
