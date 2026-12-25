import { describe, it, expect } from "vitest";
import { differentialPointIndex, scoringSummary } from "./recap-scoring.js";
import type { GameAnalyticsView } from "@cbb/contracts";

const play = (
  teamId: string,
  points: number,
  period = 1,
  playerId = teamId,
  gameClockSeconds = 60
) => ({
  teamId,
  points,
  period,
  playerId,
  gameClockSeconds
});
const game = {
  away: { programId: "a", points: 8 },
  home: { programId: "h", points: 10 },
  scoringPlays: [
    play("a", 3),
    play("a", 2),
    play("a", 3, 1, "bench"),
    play("h", 3),
    play("h", 3, 2),
    play("h", 2, 2),
    play("h", 1, 3),
    play("h", 1, 3)
  ],
  overtimePeriods: 1
} as GameAnalyticsView;

describe("recap scoring", () => {
  it("counts free throws, tracks both leads, separates player streaks from runs and includes overtime", () => {
    const result = scoringSummary(game)!;
    expect(result.periods.map((p) => [p.away, p.home])).toEqual([
      [8, 3],
      [0, 5],
      [0, 2]
    ]);
    expect(result.leads).toEqual({ away: 8, home: 2 });
    expect(result.runs.map((r) => r.points)).toEqual([8, 10]);
    expect(result.best.away?.points).toBe(5);
    expect(result.path[0]).toEqual({
      elapsed: 0,
      margin: 0,
      awayScore: 0,
      homeScore: 0,
      period: 1,
      gameClockSeconds: 1200
    });
    expect(result.path[1]).toEqual({
      elapsed: 1140,
      margin: 3,
      awayScore: 3,
      homeScore: 0,
      period: 1,
      gameClockSeconds: 60
    });
    expect(result.path.at(-1)).toEqual({
      elapsed: 2700,
      margin: -2,
      awayScore: 8,
      homeScore: 10,
      period: 3,
      gameClockSeconds: 0
    });
    expect(result.peak.home?.period).toBe(3);
  });
  it("snaps elapsed time to the active differential step including simultaneous free throws", () => {
    const result = scoringSummary({
      away: { programId: "a", points: 5 },
      home: { programId: "h", points: 4 },
      overtimePeriods: 0,
      scoringPlays: [
        play("a", 3, 1, "a1", 900),
        play("h", 2, 1, "h1", 600),
        play("a", 2, 2, "a1", 462),
        play("h", 1, 2, "h2", 120),
        play("h", 1, 2, "h2", 120)
      ]
    } as GameAnalyticsView)!;
    expect(differentialPointIndex(result.path, 0)).toBe(0);
    expect(differentialPointIndex(result.path, 250)).toBe(0);
    expect(differentialPointIndex(result.path, 300)).toBe(1);
    expect(result.path[differentialPointIndex(result.path, 1938)]).toEqual({
      elapsed: 1938,
      margin: 3,
      awayScore: 5,
      homeScore: 2,
      period: 2,
      gameClockSeconds: 462
    });
    // Both free throws happened at elapsed=2280; snapping returns the post-FT score.
    expect(result.path[differentialPointIndex(result.path, 2280)]).toEqual({
      elapsed: 2280,
      margin: 1,
      awayScore: 5,
      homeScore: 4,
      period: 2,
      gameClockSeconds: 120
    });
    expect(differentialPointIndex(result.path, 2400)).toBe(
      result.path.length - 1
    );
  });
  it("withholds charts for incomplete or absent scoring events", () => {
    expect(
      scoringSummary({ ...game, scoringPlays: game.scoringPlays?.slice(1) })
    ).toBeUndefined();
    expect(
      scoringSummary({ ...game, scoringPlays: undefined })
    ).toBeUndefined();
  });
});
