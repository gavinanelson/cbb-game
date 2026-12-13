import { describe, expect, it } from "vitest";

import {
  REGULATION_ROTATION_MINUTES,
  reallocateRotationMinutes,
  type RotationMinutePlayer
} from "./rotation-minutes.js";

const baseRotation: ReadonlyArray<RotationMinutePlayer> = [
  { id: "starter-1", minutes: 40, rotationPriority: 1 },
  { id: "starter-2", minutes: 40, rotationPriority: 2 },
  { id: "starter-3", minutes: 40, rotationPriority: 3 },
  { id: "starter-4", minutes: 35, rotationPriority: 4 },
  { id: "starter-5", minutes: 30, rotationPriority: 5 },
  { id: "sixth", minutes: 15, rotationPriority: 6 },
  { id: "reserve", minutes: 0, rotationPriority: 7 }
];

describe("reallocateRotationMinutes", () => {
  it("moves freed slider minutes through eligible players in priority order", () => {
    const result = reallocateRotationMinutes(baseRotation, "starter-1", 34);

    expect(result).toMatchObject({
      ok: true,
      totalMinutes: REGULATION_ROTATION_MINUTES,
      redistributedMinutes: 6,
      adjustedPlayerIds: ["starter-4", "starter-5"]
    });
    expect(result.minutesByPlayerId).toMatchObject({
      "starter-1": 34,
      "starter-4": 40,
      "starter-5": 31
    });
    expect(Object.values(result.minutesByPlayerId)).toHaveLength(7);
  });

  it("takes added slider minutes from the lowest-priority player first", () => {
    const result = reallocateRotationMinutes(baseRotation, "starter-5", 36);

    expect(result).toMatchObject({
      ok: true,
      totalMinutes: REGULATION_ROTATION_MINUTES,
      redistributedMinutes: 6,
      adjustedPlayerIds: ["sixth"]
    });
    expect(result.minutesByPlayerId).toMatchObject({
      "starter-5": 36,
      sixth: 9,
      reserve: 0
    });
  });

  it("never redistributes into locked or unavailable players", () => {
    const rotation: ReadonlyArray<RotationMinutePlayer> = [
      { id: "lead", minutes: 40, rotationPriority: 1 },
      {
        id: "locked",
        minutes: 40,
        rotationPriority: 2,
        locked: true
      },
      {
        id: "out",
        minutes: 0,
        rotationPriority: 3,
        available: false
      },
      { id: "backup", minutes: 30, rotationPriority: 4 },
      { id: "wing", minutes: 40, rotationPriority: 5 },
      {
        id: "center",
        minutes: 50,
        maxMinutes: 50,
        rotationPriority: 6
      }
    ];

    const result = reallocateRotationMinutes(rotation, "lead", 35);

    expect(result).toMatchObject({
      ok: true,
      totalMinutes: REGULATION_ROTATION_MINUTES,
      adjustedPlayerIds: ["backup"]
    });
    expect(result.minutesByPlayerId).toMatchObject({
      lead: 35,
      locked: 40,
      out: 0,
      backup: 35
    });
  });

  it("rejects direct changes to unavailable and locked players", () => {
    const unavailable = reallocateRotationMinutes(
      [
        ...baseRotation,
        {
          id: "injured",
          minutes: 0,
          available: false
        }
      ],
      "injured",
      10
    );
    const locked = reallocateRotationMinutes(
      baseRotation.map((player) =>
        player.id === "sixth" ? { ...player, locked: true } : player
      ),
      "sixth",
      10
    );

    expect(unavailable).toMatchObject({
      ok: false,
      failure: { code: "target-unavailable" }
    });
    expect(locked).toMatchObject({
      ok: false,
      failure: { code: "target-locked" }
    });
  });

  it("returns the original allocation when there is not enough capacity", () => {
    const rotation: ReadonlyArray<RotationMinutePlayer> = [
      { id: "target", minutes: 40, maxMinutes: 40 },
      { id: "locked", minutes: 160, maxMinutes: 160, locked: true }
    ];
    const result = reallocateRotationMinutes(rotation, "target", 30);

    expect(result).toMatchObject({
      ok: false,
      totalMinutes: REGULATION_ROTATION_MINUTES,
      minutesByPlayerId: { target: 40, locked: 160 },
      failure: {
        code: "insufficient-capacity",
        requiredMinutes: 10,
        availableMinutes: 0
      }
    });
  });

  it("returns the original allocation when too few minutes can be removed", () => {
    const rotation: ReadonlyArray<RotationMinutePlayer> = [
      { id: "target", minutes: 10 },
      { id: "locked", minutes: 185, maxMinutes: 200, locked: true },
      { id: "available", minutes: 5 }
    ];
    const result = reallocateRotationMinutes(rotation, "target", 20);

    expect(result).toMatchObject({
      ok: false,
      totalMinutes: REGULATION_ROTATION_MINUTES,
      minutesByPlayerId: { target: 10, locked: 185, available: 5 },
      failure: {
        code: "insufficient-removable-minutes",
        requiredMinutes: 10,
        availableMinutes: 5
      }
    });
  });

  it("can repair a non-200 allocation when the eligible rotation can absorb it", () => {
    const rotation: ReadonlyArray<RotationMinutePlayer> = [
      { id: "target", minutes: 35, rotationPriority: 1 },
      { id: "backup", minutes: 25, rotationPriority: 2, maxMinutes: 40 },
      { id: "locked", minutes: 130, maxMinutes: 130, locked: true }
    ];
    const result = reallocateRotationMinutes(rotation, "target", 35);

    expect(result).toMatchObject({
      ok: true,
      totalMinutes: REGULATION_ROTATION_MINUTES,
      redistributedMinutes: 10,
      adjustedPlayerIds: ["backup"],
      minutesByPlayerId: { target: 35, backup: 35, locked: 130 }
    });
  });

  it("rejects fractional slider values and malformed player data", () => {
    const fractional = reallocateRotationMinutes(
      baseRotation,
      "starter-1",
      33.5
    );
    const malformed = reallocateRotationMinutes(
      [
        { id: "duplicate", minutes: 100, maxMinutes: 100 },
        { id: "duplicate", minutes: 100, maxMinutes: 100 }
      ],
      "duplicate",
      40
    );

    expect(fractional).toMatchObject({
      ok: false,
      failure: { code: "invalid-request" }
    });
    expect(malformed).toMatchObject({
      ok: false,
      failure: { code: "invalid-player-data" }
    });
  });
});
