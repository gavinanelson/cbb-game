import { useEffect, useState } from "react";
import {
  CONTRACT_VERSION,
  type ProgramRosterView,
  type WeekDashboard
} from "@cbb/contracts";
import { createPlayerSeasonStatisticsLoader } from "./player-season-statistics-loader.js";
import type { PlayerSeasonStatisticsView } from "./player-season-statistics-view.js";
import { createRendererRequestId } from "./request-id.js";
import { rosterSeasonLine } from "./player-profile-data.js";
import {
  available,
  playerName,
  positionLabel,
  savedPlan
} from "./rotation-plan.js";

export const programTabs = [
  "Feed",
  "Schedule",
  "Plays",
  "Players",
  "Coaches",
  "School",
  "History"
] as const;
export type ProgramTab = (typeof programTabs)[number];
type Data = {
  roster?: ProgramRosterView | null;
  schedule?: WeekDashboard | null;
  stats?: PlayerSeasonStatisticsView | null;
};

export function useScouting(
  programId: string,
  seasonId: string | undefined,
  season: number | undefined
) {
  const [data, setData] = useState<Data>({});
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const api = window.cbb;
    if (!api || !seasonId || !season) return;
    let current = true;
    const request = (name: string) => ({
      contractVersion: CONTRACT_VERSION,
      requestId: createRendererRequestId("scout", name),
      programId
    });
    function update(patch: Data) {
      if (current) setData((prev) => ({ ...prev, ...patch }));
    }
    setData({});
    void api
      .getProgramRoster({ ...request("roster"), includeScouting: true })
      .then(({ roster }) =>
        update({
          roster:
            roster.program.id === programId &&
            roster.summary.seasonId === seasonId &&
            roster.scouting
              ? roster
              : null
        })
      )
      .catch(() => update({ roster: null }));
    void api
      .loadWeekDashboard(request("schedule"))
      .then(({ dashboard }) =>
        update({
          schedule:
            dashboard.program.id === programId &&
            dashboard.summary.seasonId === seasonId
              ? dashboard
              : null
        })
      )
      .catch(() => update({ schedule: null }));
    void createPlayerSeasonStatisticsLoader(
      api,
      () => request("stats").requestId
    )({
      scope: "current",
      minimumGames: 1,
      programId,
      season
    })
      .then((stats) =>
        update({
          stats:
            stats.season === season && stats.scope === "current" ? stats : null
        })
      )
      .catch(() => update({ stats: null }));
    return () => {
      current = false;
    };
  }, [programId, seasonId, season, attempt]);
  return { ...data, retry: () => retry((n) => n + 1) };
}

export function scoutingRows(
  roster: ProgramRosterView,
  stats?: PlayerSeasonStatisticsView
) {
  const plan = savedPlan(roster);
  const starters = plan.coaching.starters;
  return roster.players
    .map((p) => {
      const row = rosterSeasonLine(roster, p.id, stats);
      const per = (value?: number) =>
        row?.games && value !== undefined ? value / row.games : undefined;
      const starter = starters.indexOf(p.id);
      const minutes = plan.minutes[p.id] ?? 0;
      const role = !available(p)
        ? "Out"
        : starter >= 0
          ? "Starter"
          : minutes
            ? "Bench"
            : "Reserve";
      return {
        p,
        role,
        starter,
        minutes,
        name: playerName(p),
        pos: positionLabel[p.primaryPosition],
        year: {
          freshman: "Fr",
          sophomore: "So",
          junior: "Jr",
          senior: "Sr",
          graduate: "Gr"
        }[p.classYear],
        height:
          Math.floor(p.heightInches / 12) + "′" + (p.heightInches % 12) + "″",
        OVR: p.overall,
        MPG: per(row?.minutes),
        PPG: per(row?.points),
        RPG: per(row?.rebounds),
        APG: per(row?.assists)
      };
    })
    .sort(
      (a, b) =>
        (a.starter < 0 ? 5 : a.starter) - (b.starter < 0 ? 5 : b.starter) ||
        b.minutes - a.minutes ||
        b.OVR - a.OVR
    );
}
export type ScoutRow = ReturnType<typeof scoutingRows>[number];
export const columns = ["OVR", "PPG", "RPG", "APG", "MPG"] as const;
export type Column = (typeof columns)[number];
export function sortScouts(
  rows: ScoutRow[],
  column: Column,
  ascending: boolean
) {
  return rows.toSorted((a, b) => {
    const x = a[column],
      y = b[column];
    if (x === undefined || y === undefined)
      return Number(x === undefined) - Number(y === undefined);
    return ascending ? x - y : y - x;
  });
}
