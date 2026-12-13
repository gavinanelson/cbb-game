import {
  CONTRACT_VERSION,
  updateProgramRotationRequestSchema,
  type ProgramRosterView
} from "@cbb/contracts";
import { describe, expect, it } from "vitest";

import {
  ROTATION_POSITION_ORDER,
  ROTATION_POSITION_MINUTES,
  ROTATION_TOTAL_MINUTES,
  projectRotationAssignments
} from "./rotation-projection.js";

type RosterPlayer = ProgramRosterView["players"][number];

const minutesByPlayerId = Object.freeze({
  ply_00000001: 30,
  ply_00000002: 20,
  ply_00000003: 30,
  ply_00000004: 40,
  ply_00000005: 40,
  ply_00000006: 40,
  ply_00000007: 0
});

describe("projectRotationAssignments", () => {
  it("projects feasible slider changes without scrambling existing roles", () => {
    const requested = {
      ...minutesByPlayerId,
      ply_00000001: 25,
      ply_00000002: 25
    };
    const result = projectRotationAssignments(baseRoster(), requested);

    expect(result).toEqual({
      ok: true,
      assignments: [
        {
          playerId: "ply_00000001",
          positionMinutes: [{ position: "pointGuard", minutes: 25 }]
        },
        {
          playerId: "ply_00000002",
          positionMinutes: [
            { position: "pointGuard", minutes: 15 },
            { position: "shootingGuard", minutes: 10 }
          ]
        },
        {
          playerId: "ply_00000003",
          positionMinutes: [{ position: "shootingGuard", minutes: 30 }]
        },
        {
          playerId: "ply_00000004",
          positionMinutes: [{ position: "smallForward", minutes: 40 }]
        },
        {
          playerId: "ply_00000005",
          positionMinutes: [{ position: "powerForward", minutes: 40 }]
        },
        {
          playerId: "ply_00000006",
          positionMinutes: [{ position: "center", minutes: 40 }]
        }
      ]
    });

    if (!result.ok) {
      throw new Error("Expected a feasible projection.");
    }
    assertProjectionInvariants(baseRoster(), requested, result.assignments);
  });

  it("omits zero-minute players and can promote an eligible backup", () => {
    const requested = {
      ...minutesByPlayerId,
      ply_00000006: 0,
      ply_00000007: 40
    };
    const result = projectRotationAssignments(baseRoster(), requested);

    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error("Expected a feasible projection.");
    }
    expect(
      result.assignments.find(
        (assignment) => assignment.playerId === "ply_00000006"
      )
    ).toBeUndefined();
    expect(
      result.assignments.find(
        (assignment) => assignment.playerId === "ply_00000007"
      )
    ).toEqual({
      playerId: "ply_00000007",
      positionMinutes: [{ position: "center", minutes: 40 }]
    });
    assertProjectionInvariants(baseRoster(), requested, result.assignments);
  });

  it("returns structured coverage details when flat totals cannot fill every position", () => {
    const roster = baseRoster();
    roster.players = roster.players.map((rosterPlayer) => ({
      ...rosterPlayer,
      secondaryPositions: []
    }));
    roster.assignments = roster.assignments.map((assignment) =>
      assignment.playerId === "ply_00000002"
        ? {
            playerId: assignment.playerId,
            totalMinutes: 20,
            positionMinutes: [{ position: "pointGuard", minutes: 20 }]
          }
        : assignment
    );

    const result = projectRotationAssignments(roster, {
      ply_00000001: 40,
      ply_00000002: 40,
      ply_00000003: 40,
      ply_00000004: 40,
      ply_00000005: 40,
      ply_00000006: 0,
      ply_00000007: 0
    });

    expect(result).toEqual({
      ok: false,
      failure: {
        code: "infeasible-position-coverage",
        message:
          "The requested player totals cannot cover 40 minutes at every position.",
        requestedTotal: ROTATION_TOTAL_MINUTES,
        allocatedTotal: 160,
        unmetPositions: [{ position: "center", minutes: 40 }]
      }
    });
  });

  it.each([
    {
      name: "fractional minutes",
      requested: { ...minutesByPlayerId, ply_00000001: 29.5 },
      code: "invalid-player-minutes"
    },
    {
      name: "minutes above the player maximum",
      requested: { ...minutesByPlayerId, ply_00000001: 41 },
      code: "invalid-player-minutes"
    },
    {
      name: "a non-200 total",
      requested: { ...minutesByPlayerId, ply_00000001: 29 },
      code: "invalid-total"
    },
    {
      name: "an unknown player",
      requested: { ...minutesByPlayerId, ply_unknown: 0 },
      code: "unknown-player"
    }
  ])("rejects $name", ({ requested, code }) => {
    const result = projectRotationAssignments(baseRoster(), requested);

    expect(result).toMatchObject({
      ok: false,
      failure: { code }
    });
  });

  it("rejects positive minutes for out, ineligible, or non-competing players", () => {
    for (const unavailable of [
      { availability: "out" as const },
      { eligibility: "ineligible" as const },
      { canCompete: false }
    ]) {
      const roster = baseRoster();
      const first = roster.players[0];
      if (first === undefined) {
        throw new Error("Test roster needs a first player.");
      }
      roster.players[0] = { ...first, ...unavailable };

      expect(
        projectRotationAssignments(roster, minutesByPlayerId)
      ).toMatchObject({
        ok: false,
        failure: {
          code: "unavailable-player",
          playerId: "ply_00000001",
          requestedMinutes: 30
        }
      });
    }
  });

  it("rejects malformed current roster assignments", () => {
    const roster = baseRoster();
    const first = roster.players[0];
    if (first === undefined) {
      throw new Error("Test roster needs a first player.");
    }
    roster.players.push({ ...first });

    expect(projectRotationAssignments(roster, minutesByPlayerId)).toMatchObject(
      {
        ok: false,
        failure: {
          code: "invalid-roster",
          playerId: "ply_00000001"
        }
      }
    );
  });

  it("is deterministic and emits Rust-boundary sorting", () => {
    const requested = {
      ...minutesByPlayerId,
      ply_00000001: 25,
      ply_00000002: 25
    };
    const first = projectRotationAssignments(baseRoster(), requested);
    const second = projectRotationAssignments(baseRoster(), requested);

    expect(first).toEqual(second);
    if (!first.ok) {
      throw new Error("Expected a feasible projection.");
    }
    expect(first.assignments.map(({ playerId }) => playerId)).toEqual(
      [...first.assignments]
        .map(({ playerId }) => playerId)
        .sort((left, right) => left.localeCompare(right))
    );
    for (const assignment of first.assignments) {
      const indexes = assignment.positionMinutes.map(({ position }) =>
        ROTATION_POSITION_ORDER.indexOf(position)
      );
      expect(indexes).toEqual([...indexes].sort((left, right) => left - right));
    }
  });

  it("matches Rust stable-id ordering for every allowed punctuation class", () => {
    const roster = baseRoster();
    const mixedIds = [
      "ply_0",
      "ply-1",
      "ply:3",
      "ply.2",
      "ply_a",
      "ply0",
      "ply_z"
    ] as const;
    const originalIds = roster.players.map(({ id }) => id);
    const replacementIds = new Map(
      originalIds.map((id, index) => [id, mixedIds[index]!])
    );

    roster.players = roster.players.map((rosterPlayer, index) => ({
      ...rosterPlayer,
      id: mixedIds[index]!
    }));
    roster.assignments = roster.assignments.map((assignment) => ({
      ...assignment,
      playerId: replacementIds.get(assignment.playerId)!
    }));
    const requested = Object.fromEntries(
      originalIds.map((id, index) => [
        mixedIds[index]!,
        minutesByPlayerId[id as keyof typeof minutesByPlayerId]
      ])
    );

    const result = projectRotationAssignments(roster, requested);

    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error("Expected punctuation-bearing IDs to project.");
    }
    expect(result.assignments.map(({ playerId }) => playerId)).toEqual([
      "ply-1",
      "ply.2",
      "ply0",
      "ply:3",
      "ply_0",
      "ply_a"
    ]);
  });

  it("parses as an authoritative updateProgramRotation request", () => {
    const roster = baseRoster();
    const result = projectRotationAssignments(roster, {
      ...minutesByPlayerId,
      ply_00000001: 25,
      ply_00000002: 25
    });

    if (!result.ok) {
      throw new Error("Expected a feasible projection.");
    }
    const request = updateProgramRotationRequestSchema.parse({
      contractVersion: CONTRACT_VERSION,
      requestId: "rotation-projection-001",
      programId: roster.program.id,
      expectedRevision: roster.basketballRevision,
      assignments: result.assignments
    });

    expect(request.assignments).toEqual(result.assignments);
  });
});

function assertProjectionInvariants(
  roster: ProgramRosterView,
  requested: Readonly<Record<string, number>>,
  assignments: ReadonlyArray<{
    playerId: string;
    positionMinutes: ReadonlyArray<{
      position: (typeof ROTATION_POSITION_ORDER)[number];
      minutes: number;
    }>;
  }>
): void {
  const players = new Map(
    roster.players.map((rosterPlayer) => [rosterPlayer.id, rosterPlayer])
  );
  const positionTotals = new Map(
    ROTATION_POSITION_ORDER.map((position) => [position, 0])
  );
  let totalMinutes = 0;

  for (const assignment of assignments) {
    const assignedPlayer = players.get(assignment.playerId);
    expect(assignedPlayer).toBeDefined();
    if (assignedPlayer === undefined) {
      continue;
    }
    const allowed = new Set([
      assignedPlayer.primaryPosition,
      ...assignedPlayer.secondaryPositions
    ]);
    const playerTotal = assignment.positionMinutes.reduce(
      (sum, item) => sum + item.minutes,
      0
    );
    expect(playerTotal).toBe(requested[assignment.playerId]);
    for (const item of assignment.positionMinutes) {
      expect(allowed.has(item.position)).toBe(true);
      positionTotals.set(
        item.position,
        (positionTotals.get(item.position) ?? 0) + item.minutes
      );
      totalMinutes += item.minutes;
    }
  }

  expect(totalMinutes).toBe(ROTATION_TOTAL_MINUTES);
  expect([...positionTotals.values()]).toEqual(
    ROTATION_POSITION_ORDER.map(() => ROTATION_POSITION_MINUTES)
  );
  expect(assignments).toHaveLength(
    Object.values(requested).filter((minutes) => minutes > 0).length
  );
}

function baseRoster(): ProgramRosterView {
  return {
    summary: {
      saveId: "sav_00000000",
      seed: "42",
      worldRevision: 0,
      basketballRevision: 7,
      seasonRevision: 0,
      seasonId: "ssn_00002026",
      seasonYear: 2026,
      day: 88,
      phase: "conference",
      rulesHash: "a".repeat(64),
      authoritativeDigest: "b".repeat(64),
      programCount: 364,
      defaultProgramId: "prg_00000000",
      control: {
        configured: true,
        mode: "program",
        programId: "prg_00000000"
      }
    },
    program: {
      id: "prg_00000000",
      locationName: "North Harbor",
      displayName: "North Harbor Breakers",
      shortName: "Breakers",
      conferenceId: "conf_00000000",
      conferenceName: "Atlantic Foundry",
      arenaId: "arena_00000000",
      arenaName: "Breakwater Pavilion",
      arenaLocation: "North Harbor",
      arenaCapacity: 12_500,
      primaryColor: "#F06418",
      secondaryColor: "#2F789D",
      rosterCount: 7
    },
    basketballRevision: 7,
    regulationMinutes: 40,
    players: [
      player("ply_00000001", "pointGuard", ["shootingGuard"], "Miles"),
      player("ply_00000002", "pointGuard", ["shootingGuard"], "Tahaad"),
      player("ply_00000003", "shootingGuard", ["smallForward"], "Dylan"),
      player("ply_00000004", "smallForward", ["powerForward"], "Denver"),
      player("ply_00000005", "powerForward", ["center"], "Johni"),
      player("ply_00000006", "center", ["powerForward"], "Derrin"),
      player("ply_00000007", "center", [], "Mason")
    ],
    assignments: [
      {
        playerId: "ply_00000001",
        totalMinutes: 30,
        positionMinutes: [{ position: "pointGuard", minutes: 30 }]
      },
      {
        playerId: "ply_00000002",
        totalMinutes: 20,
        positionMinutes: [
          { position: "pointGuard", minutes: 10 },
          { position: "shootingGuard", minutes: 10 }
        ]
      },
      {
        playerId: "ply_00000003",
        totalMinutes: 30,
        positionMinutes: [{ position: "shootingGuard", minutes: 30 }]
      },
      {
        playerId: "ply_00000004",
        totalMinutes: 40,
        positionMinutes: [{ position: "smallForward", minutes: 40 }]
      },
      {
        playerId: "ply_00000005",
        totalMinutes: 40,
        positionMinutes: [{ position: "powerForward", minutes: 40 }]
      },
      {
        playerId: "ply_00000006",
        totalMinutes: 40,
        positionMinutes: [{ position: "center", minutes: 40 }]
      }
    ]
  };
}

function player(
  id: string,
  primaryPosition: RosterPlayer["primaryPosition"],
  secondaryPositions: RosterPlayer["secondaryPositions"],
  firstName: string
): RosterPlayer {
  return {
    id,
    firstName,
    lastName: "Player",
    jerseyNumber: id.slice(-2),
    primaryPosition,
    secondaryPositions,
    classYear: "junior",
    heightInches: 78,
    weightPounds: 205,
    overall: 80,
    eligibility: "eligible",
    availability: "available",
    canCompete: true
  };
}
