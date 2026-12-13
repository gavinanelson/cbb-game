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
  // Use season totals, so a one-shot appearance doesn't outweigh a full game.
  return {
    effectiveFieldGoal: shootingRate(
      row.fieldGoalsMade + row.threePointersMade / 2,
      row.fieldGoalsAttempted
    ),
    trueShooting: shootingRate(
      row.points,
      2 * (row.fieldGoalsAttempted + 0.44 * row.freeThrowsAttempted)
    ),
    assistTurnover: row.turnovers
      ? (row.assists / row.turnovers).toFixed(2)
      : "—"
  };
}
