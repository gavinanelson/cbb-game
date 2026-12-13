import { describe, it, expect } from "vitest";
import { scoringSummary } from "./recap-scoring.js";
import type { GameAnalyticsView } from "@cbb/contracts";

const play = (
  teamId: string,
  points: number,
  period = 1,
  playerId = teamId
) => ({
  teamId,
  points,
  period,
  playerId,
  gameClockSeconds: 60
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
    expect(result.path.at(-1)).toEqual({ elapsed: 2700, margin: -2 });
    expect(result.peak.home?.period).toBe(3);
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
