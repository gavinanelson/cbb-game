import type { DevelopmentView, ProgramRosterView } from "@cbb/contracts";
import type {
  PlayerSeasonStatisticsRow,
  PlayerSeasonStatisticsView
} from "./player-season-statistics-view.js";

type Roster = Pick<ProgramRosterView, "program" | "summary">;

export function rosterSeasonLine(
  roster: Roster,
  playerId: string,
  statistics?: PlayerSeasonStatisticsView
) {
  if (
    statistics?.scope !== "current" ||
    statistics.season !== roster.summary.seasonYear
  )
    return undefined;
  return statistics.players.find(
    (row) =>
      row.playerId === playerId && row.program.programId === roster.program.id
  );
}

export function rosterDevelopment(
  roster: Roster,
  playerId: string,
  view?: DevelopmentView
) {
  if (
    view?.programId !== roster.program.id ||
    view.seasonId !== roster.summary.seasonId
  )
    return undefined;
  return view.players.find((player) => player.playerId === playerId);
}

export function shootingRate(made: number, attempts: number) {
  return attempts > 0 ? ((100 * made) / attempts).toFixed(1) + "%" : "—";
}

export function seasonEfficiency(row: PlayerSeasonStatisticsRow) {
  // Aggregate the attempts before truncating to whole permille, as in the
  // box score (sim-core/src/analytics.rs). A one-game season must match it.
  const efficiency = (numerator: number, denominator: number) =>
    denominator > 0
      ? (Math.floor(numerator / denominator) / 10).toFixed(1) + "%"
      : "—";
  return {
    effectiveFieldGoal: efficiency(
      (2 * row.fieldGoalsMade + row.threePointersMade) * 500,
      row.fieldGoalsAttempted
    ),
    trueShooting: efficiency(
      row.points * 500_000,
      row.fieldGoalsAttempted * 1_000 + row.freeThrowsAttempted * 440
    ),
    assistTurnover: row.turnovers
      ? (row.assists / row.turnovers).toFixed(2)
      : "—"
  };
}
