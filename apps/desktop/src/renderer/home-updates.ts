import type { WeekDashboard } from "@cbb/contracts";
import { useEffect, useMemo } from "react";

// Device-local reading position only. Dates, rank and results come from the save.
type HomeUpdates = {
  day: number;
  published: string | null;
  next: string | null;
  rank: number | null;
  previousRank?: number | null | undefined;
  newPoll: boolean;
  finalId: string | null;
  newFinal: boolean;
};

export function homeUpdates(
  dashboard: WeekDashboard,
  previous?: HomeUpdates,
  rankingsOpen = false,
  openedGameId?: string
): HomeUpdates {
  const day = dashboard.calendarDay ?? dashboard.summary.day;
  const prior = previous && previous.day <= day ? previous : undefined;
  const published = dashboard.pollSchedule?.published ?? null;
  const changed = published !== prior?.published;
  const finalId =
    dashboard.recentGames.find((g) => g.status === "final")?.gameId ?? null;
  return {
    day,
    published,
    next: dashboard.pollSchedule?.next ?? null,
    rank: dashboard.rank ?? null,
    // A multi-week sim can skip editions. Never present its net change as weekly movement.
    previousRank: changed
      ? published && published === prior?.next
        ? prior.rank
        : undefined
      : prior?.previousRank,
    newPoll:
      !!published && !rankingsOpen && !!prior && (changed || prior.newPoll),
    finalId,
    newFinal:
      !!finalId &&
      openedGameId !== finalId &&
      !!prior &&
      (finalId !== prior.finalId || prior.newFinal)
  };
}

export function useHomeUpdates(
  dashboard: WeekDashboard | undefined,
  rankingsOpen: boolean,
  openedGameId: string | undefined
) {
  const key =
    dashboard &&
    JSON.stringify([
      "cbb:home:v1",
      dashboard.summary.saveId,
      dashboard.summary.seed,
      dashboard.summary.seasonId,
      dashboard.program.id
    ]);
  const updates = useMemo(() => {
    if (!dashboard || !key) return;
    let previous: HomeUpdates | undefined;
    try {
      previous =
        JSON.parse(window.localStorage.getItem(key) ?? "null") ?? undefined;
    } catch {
      // Storage may be disabled or unreadable.
    }
    return homeUpdates(dashboard, previous, rankingsOpen, openedGameId);
  }, [dashboard, key, rankingsOpen, openedGameId]);
  useEffect(() => {
    if (!updates || !key) return;
    try {
      window.localStorage.setItem(key, JSON.stringify(updates));
    } catch {
      // Current dates and ranks are still available without read markers.
    }
  }, [key, updates]);
  return updates;
}

export function pollReminder(dashboard: WeekDashboard, updates?: HomeUpdates) {
  const schedule = dashboard.pollSchedule;
  if (!schedule) return;
  const rank = dashboard.rank;
  const before = updates?.previousRank;
  let position = rank ? "#" + rank : "Unranked";
  if (rank && before === null) position += " (entered)";
  else if (before && !rank) position = "Out of Top 25 (was #" + before + ")";
  else if (before && rank && rank !== before)
    position +=
      rank < before
        ? " (up " + (before - rank) + ")"
        : " (down " + (rank - before) + ")";
  return {
    title: schedule.published
      ? (updates?.newPoll ? "New Media Top 25" : "Media Top 25") +
        " · " +
        schedule.published
      : "Preseason Media Top 25",
    detail:
      position +
      " · " +
      (schedule.next
        ? "Next poll " + schedule.next
        : "Final regular-season poll")
  };
}
