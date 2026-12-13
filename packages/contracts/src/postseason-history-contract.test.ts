import { describe, expect, it } from "vitest";

import {
  CONTRACT_VERSION,
  loadPostseasonHistoryRequestSchema,
  loadPostseasonHistoryResultSchema
} from "./index.js";

const canonicalRounds = [
  ["first-four", "First Four"],
  ["round-of-64", "Round of 64"],
  ["round-of-32", "Round of 32"],
  ["sweet-16", "Sweet 16"],
  ["elite-eight", "Elite Eight"],
  ["final-four", "Final Four"],
  ["championship", "Championship"]
] as const;

const result = {
  contractVersion: CONTRACT_VERSION,
  requestId: "history-load-001",
  tournament: {
    currentSeason: {
      seasonId: "ssn_00002027",
      seasonYear: 2027,
      phase: "offseason",
      weekIndex: 1
    },
    controlledProgramId: "prg_00000001",
    selectionSnapshot: {
      label: "2026 selection committee field",
      entries: [
        {
          rank: 1,
          programId: "prg_00000002",
          wins: 31,
          losses: 5
        }
      ]
    },
    bracket: {
      seasonId: "ssn_00002026",
      status: "complete",
      regions: [
        {
          id: "east",
          name: "East",
          slots: [{ seed: 1, programId: "prg_00000002" }]
        }
      ],
      rounds: canonicalRounds.map(([id, label], order) => ({
        id,
        label,
        order
      })),
      games: [
        ...canonicalRounds.slice(0, -1).map(([roundId], slotOrder) => ({
          id: `national-${roundId}`,
          roundId,
          slotOrder,
          status: "scheduled" as const
        })),
        {
          id: "national-championship",
          roundId: "championship",
          slotOrder: 1,
          homeProgramId: "prg_00000002",
          awayProgramId: "prg_00000003",
          status: "final",
          homeScore: 74,
          awayScore: 69,
          winnerProgramId: "prg_00000002"
        }
      ]
    }
  },
  historyIndex: {
    seasons: [
      {
        seasonId: "ssn_00002027",
        seasonYear: 2027,
        status: "current",
        controlledProgram: {
          programId: "prg_00000001",
          wins: 0,
          losses: 0
        }
      },
      {
        seasonId: "ssn_00002026",
        seasonYear: 2026,
        status: "archived",
        championProgramId: "prg_00000002",
        secondaryChampionProgramId: "prg_00000004",
        postseasonGames: 106
      }
    ]
  },
  selectedSeason: {
    seasonId: "ssn_00002026",
    seasonYear: 2026,
    championProgramId: "prg_00000002",
    secondaryChampionProgramId: "prg_00000004",
    controlledProgram: {
      programId: "prg_00000001",
      wins: 22,
      losses: 13
    },
    games: [
      {
        id: "gam_00000001",
        opponentProgramId: "prg_00000005",
        status: "final",
        teamScore: 81,
        opponentScore: 73,
        result: "win",
        phase: "nationalPostseason",
        roundLabel: "Round of 64"
      }
    ],
    awards: [
      {
        awardId: "award-national-coach-2026",
        kind: "coachOfYear",
        place: 1,
        winner: {
          entityType: "coach",
          entityId: "coa_00000002",
          displayName: "Jordan Reyes"
        },
        voteScore: 842
      }
    ],
    records: [
      {
        recordId: "record-national-season-wins",
        category: "season wins",
        scope: "national",
        holder: {
          entityType: "program",
          entityId: "prg_00000002",
          displayName: "Lake City"
        },
        value: 35,
        higherIsBetter: true
      }
    ]
  }
};

describe("postseason history contracts", () => {
  it("accepts a compact archived bracket and season detail", () => {
    expect(loadPostseasonHistoryResultSchema.parse(result)).toEqual(result);
    const legacyDetail = {
      ...result,
      selectedSeason: {
        ...result.selectedSeason,
        awards: undefined,
        records: undefined
      }
    };
    expect(
      loadPostseasonHistoryResultSchema.parse(legacyDetail).selectedSeason
    ).toMatchObject({ awards: [], records: [] });
    expect(
      loadPostseasonHistoryRequestSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "history-load-001",
        seasonId: "ssn_00002026"
      }).success
    ).toBe(true);
  });

  it("requires canonical lowercase round IDs in rounds and games", () => {
    for (const privateRoundId of [
      "firstFour",
      "roundOf64",
      "roundOf32",
      "finalFour"
    ]) {
      expect(
        loadPostseasonHistoryResultSchema.safeParse({
          ...result,
          tournament: {
            ...result.tournament,
            bracket: {
              ...result.tournament.bracket,
              rounds: [
                {
                  ...result.tournament.bracket.rounds[0],
                  id: privateRoundId
                }
              ]
            }
          }
        }).success
      ).toBe(false);
      expect(
        loadPostseasonHistoryResultSchema.safeParse({
          ...result,
          tournament: {
            ...result.tournament,
            bracket: {
              ...result.tournament.bracket,
              games: [
                {
                  ...result.tournament.bracket.games[0],
                  roundId: privateRoundId
                }
              ]
            }
          }
        }).success
      ).toBe(false);
    }
  });

  it("rejects private digests, null placeholders, and incomplete slots", () => {
    expect(
      loadPostseasonHistoryResultSchema.safeParse({
        ...result,
        historyDigest: "a".repeat(64)
      }).success
    ).toBe(false);
    expect(
      loadPostseasonHistoryResultSchema.safeParse({
        ...result,
        selectedSeason: null
      }).success
    ).toBe(false);
    expect(
      loadPostseasonHistoryResultSchema.safeParse({
        ...result,
        tournament: {
          ...result.tournament,
          bracket: {
            ...result.tournament.bracket,
            regions: [{ id: "east", name: "East", slots: [{ seed: 1 }] }]
          }
        }
      }).success
    ).toBe(false);
    expect(
      loadPostseasonHistoryResultSchema.safeParse({
        ...result,
        selectedSeason: {
          ...result.selectedSeason,
          records: [
            {
              ...result.selectedSeason.records[0],
              sourceFactId: "private-fact"
            }
          ]
        }
      }).success
    ).toBe(false);
  });
});
