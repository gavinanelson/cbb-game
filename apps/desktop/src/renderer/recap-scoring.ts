import type { GameAnalyticsView } from "@cbb/contracts";

export const sides = ["away", "home"] as const;
export type Side = (typeof sides)[number];
type Play = NonNullable<GameAnalyticsView["scoringPlays"]>[number];
type Run = { side: Side; points: number; start: Play; end: Play };

export interface ScoringPathPoint {
  elapsed: number;
  margin: number;
  awayScore: number;
  homeScore: number;
  period: number;
  gameClockSeconds: number;
}

export function periodName(period: number) {
  return period === 1
    ? "1st half"
    : period === 2
      ? "2nd half"
      : "OT " + (period - 2);
}

export function formatClockSeconds(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function playTime(play: Play) {
  return `${formatClockSeconds(play.gameClockSeconds)} ${periodName(play.period)}`;
}

export function differentialPointIndex(
  path: readonly ScoringPathPoint[],
  elapsed: number
): number {
  if (path.length <= 1 || elapsed <= path[0]!.elapsed) return 0;
  let index = 0;
  for (let i = 0; i < path.length; i++) {
    if (path[i]!.elapsed <= elapsed) index = i;
    else break;
  }
  return index;
}

export function scoringSummary({
  scoringPlays,
  away,
  home,
  overtimePeriods
}: GameAnalyticsView) {
  if (!scoringPlays?.length) return;
  const periods = Array.from({ length: 2 + overtimePeriods }, (_, i) => ({
    name: periodName(i + 1),
    away: 0,
    home: 0,
    start: i < 2 ? i * 1200 : 2400 + (i - 2) * 300,
    duration: i < 2 ? 1200 : 300
  }));
  const duration = 2400 + overtimePeriods * 300;
  const scores = { away: 0, home: 0 };
  const leads = { away: 0, home: 0 };
  const peak: Partial<Record<Side, Play>> = {};
  const path: ScoringPathPoint[] = [
    {
      elapsed: 0,
      margin: 0,
      awayScore: 0,
      homeScore: 0,
      period: 1,
      gameClockSeconds: 1200
    }
  ];
  const runs: Run[] = [];
  // Count successive points for the same team by the same player, even
  // when the opponent scores in between. Team runs must be unanswered.
  const current: Partial<Record<Side, Run>> = {};
  const best: Partial<Record<Side, Run>> = {};
  for (const play of scoringPlays) {
    const period = periods[play.period - 1];
    if (!period || play.gameClockSeconds > period.duration) return;
    const side = play.teamId === away.programId ? "away" : "home";
    if (side === "home" && play.teamId !== home.programId) return;
    period[side] += play.points;
    scores[side] += play.points;
    const margin = scores.away - scores.home;
    path.push({
      elapsed: period.start + period.duration - play.gameClockSeconds,
      margin,
      awayScore: scores.away,
      homeScore: scores.home,
      period: play.period,
      gameClockSeconds: play.gameClockSeconds
    });
    const lead = side === "away" ? margin : -margin;
    if (lead > leads[side]) {
      leads[side] = lead;
      peak[side] = play;
    }
    const run = runs.at(-1);
    if (run?.side === side) {
      run.points += play.points;
      run.end = play;
    } else runs.push({ side, start: play, end: play, points: play.points });
    const streak = current[side];
    if (streak?.end.playerId === play.playerId) {
      streak.points += play.points;
      streak.end = play;
    } else
      current[side] = { side, start: play, end: play, points: play.points };
    if (current[side]!.points > (best[side]?.points ?? 0))
      best[side] = current[side]!;
  }
  if (scores.away !== away.points || scores.home !== home.points) return;
  path.push({
    elapsed: duration,
    margin: scores.away - scores.home,
    awayScore: scores.away,
    homeScore: scores.home,
    period: periods.length,
    gameClockSeconds: 0
  });
  return {
    periods,
    duration,
    path,
    leads,
    peak,
    best,
    runs: runs.filter((run) => run.points >= 8)
  };
}
