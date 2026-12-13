import { describe, expect, it } from "vitest";
import { minuteDrag } from "./rotation-minute-drag.js";

describe("phone rotation minute drag", () => {
  const press = { x: 90, y: 120, width: 320, minutes: 24 };

  it("keeps taps steady and separates scrolling from a horizontal drag", () => {
    expect(minuteDrag(press, { clientX: 94, clientY: 123 }, 40, false)).toBe(
      "tap"
    );
    expect(minuteDrag(press, { clientX: 105, clientY: 90 }, 40, false)).toBe(
      "scroll"
    );
    expect(minuteDrag(press, { clientX: 106, clientY: 90 }, 40, true)).toBe(26);
    expect(minuteDrag(press, { clientX: 90, clientY: 120 }, 40, true)).toBe(24);
  });

  it.each([12, 135, 276])(
    "adjusts from the existing target when starting at %i",
    (x) => {
      const start = { ...press, x };
      expect(
        minuteDrag(start, { clientX: x + 24, clientY: 120 }, 40, false)
      ).toBe(27);
      expect(
        minuteDrag(start, { clientX: x - 16, clientY: 120 }, 40, false)
      ).toBe(22);
    }
  );

  it("clamps to zero and respects a limited player's ceiling", () => {
    expect(minuteDrag(press, { clientX: -120, clientY: 120 }, 40, true)).toBe(
      0
    );
    expect(minuteDrag(press, { clientX: 210, clientY: 120 }, 25, true)).toBe(
      25
    );
  });
});
