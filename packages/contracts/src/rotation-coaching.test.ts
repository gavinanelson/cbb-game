import { describe, expect, it } from "vitest";
import {
  CONTRACT_VERSION,
  positionSchema,
  updateProgramRotationRequestSchema,
  rotationGroupSchema
} from "./index.js";

const assignments = positionSchema.options.map((position, index) => ({
  playerId: "ply_0000000" + index,
  positionMinutes: [{ position, minutes: 40 }]
}));
const starters = assignments.map((a) => a.playerId);
const base = {
  requestId: "rotation-1",
  programId: "prg_00000001",
  contractVersion: CONTRACT_VERSION,
  assignments,
  expectedRevision: 2
};
const group = {
  name: "Backcourt",
  playerIds: starters.slice(0, 2),
  priority: "high",
  kind: "together",
  targetMinutes: 16
};

describe("rotation coaching", () => {
  it("allows existing plans, and never counts a shared minute twice", () => {
    expect(updateProgramRotationRequestSchema.parse(base)).toEqual(base);
    const req = { ...base, coaching: { starters, groups: [group] } };
    expect(updateProgramRotationRequestSchema.parse(req)).toEqual(req);
  });
  it("rejects duplicate starters and groups containing unassigned players", () => {
    for (const coaching of [
      { starters: [...starters.slice(1), starters[2]], groups: [] },
      {
        starters,
        groups: [{ ...group, playerIds: [starters[0], "ply_99999999"] }]
      }
    ])
      expect(
        updateProgramRotationRequestSchema.safeParse({ ...base, coaching })
          .success
      ).toBe(false);
  });
  it("validates the parameters of each instruction", () => {
    for (const input of [
      { ...group, priority: "always" },
      { ...group, kind: "anchor" },
      { ...group, targetMinutes: 41 },
      { ...group, kind: "limit", targetMinutes: undefined, maxOnFloor: 2 },
      { ...group, playerIds: [starters[1], starters[1]] }
    ])
      expect(rotationGroupSchema.safeParse(input).success).toBe(false);
  });
});
