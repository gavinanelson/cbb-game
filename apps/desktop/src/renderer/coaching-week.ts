import type {
  DevelopmentView,
  EconomyView,
  ProgramRosterView,
  WeekDashboard
} from "@cbb/contracts";
import { slateDate } from "./season-date.js";
import { economyAgreementEligibility } from "./economy-eligibility.js";
import {
  recruitingBrief,
  resetsCrossed,
  weekWarning,
  type RecruitingCheck
} from "./recruiting-week.js";
import type { RouteId } from "./preview-model.js";

export type WeekDecision = {
  route: RouteId;
  title: string;
  detail: string;
  state: string;
  attention: boolean;
  playerId?: string;
};

export function advanceDestination(dashboard: WeekDashboard, phone: boolean) {
  const today = dashboard.calendarDay ?? dashboard.summary.day;
  if (dashboard.advanceBlockedByGameId || dashboard.resumableGame) return today;
  return (
    (phone ? dashboard.nextGame?.day : undefined) ??
    dashboard.nextAdvanceDay ??
    dashboard.nextGame?.day ??
    today
  );
}

// Only saved facts determine priority. Opening a route never completes a task.
export function coachingWeek(
  dashboard: WeekDashboard,
  phone: boolean,
  recruiting?: RecruitingCheck | "checking",
  roster?: ProgramRosterView,
  economy?: EconomyView,
  development?: DevelopmentView | "unknown"
): WeekDecision[] {
  if (dashboard.offseasonReview) return [];
  const rows: WeekDecision[] = [];
  const today = dashboard.calendarDay ?? dashboard.summary.day;
  const destination = advanceDestination(dashboard, phone);
  const inOffseason = dashboard.summary.phase === "offseason";
  if (recruiting === "checking") {
    if (inOffseason) {
      rows.push({
        route: "recruiting",
        title: "Recruiting",
        attention: true,
        state: "Checking",
        detail: "Checking points, visits and offer deadlines…"
      });
    }
  } else if (
    recruiting !== undefined &&
    (typeof recruiting === "string"
      ? inOffseason
      : recruiting.weekPlan?.open !== false)
  ) {
    const warning = weekWarning(recruiting, destination, today);
    const plan =
      typeof recruiting === "string" ? undefined : recruiting.weekPlan;
    const resets = resetsCrossed(plan, destination);
    const deadline = !!(plan?.visitsDue || plan?.finalOffers);
    rows.push({
      route: "recruiting",
      title: "Recruiting",
      attention: !!warning || deadline || recruiting === "unknown",
      state:
        recruiting === "unknown"
          ? "Check deadline"
          : warning
            ? "Before advancing"
            : deadline
              ? "Due this week"
              : recruiting === "unopened"
                ? "Get started"
                : "Weekly",
      detail:
        recruitingBrief(recruiting) +
        (resets > 1
          ? ` · Advancing to ${slateDate(destination, dashboard.summary.seasonYear)} skips ${resets} recruiting weeks`
          : "")
    });
  }
  if (
    development !== "unknown" &&
    development?.programId === dashboard.program.id &&
    development.seasonId === dashboard.summary.seasonId
  ) {
    const pending = development.players
      .filter((player) => player.inbox.length)
      .map((player) => ({
        player,
        issues: player.inbox.toSorted((a, b) => b.urgency - a.urgency)
      }))
      .sort((a, b) => b.issues[0]!.urgency - a.issues[0]!.urgency);
    for (const { player, issues } of pending) {
      const labels = issues.map(({ kind }) =>
        kind.replace(/([A-Z])/g, " $1").toLowerCase()
      );
      rows.push({
        route: "practice-development",
        title: player.firstName + " " + player.lastName,
        attention: true,
        state: "Staff alert",
        playerId: player.playerId,
        detail: "Review " + [...new Set(labels)].join(", ")
      });
    }
  }
  if (development === "unknown") {
    rows.push({
      route: "practice-development",
      title: "Practice",
      attention: true,
      state: "Check players",
      detail: "Player updates couldn’t load. Open Practice to check your team."
    });
  }
  if (roster?.program.id === dashboard.program.id) {
    const minutes = roster.assignments.reduce(
      (sum, slot) => sum + slot.totalMinutes,
      0
    );
    const assigned = new Set(roster.assignments.map((slot) => slot.playerId));
    const out = roster.players.filter(
      (player) => assigned.has(player.id) && !player.canCompete
    );
    const needsMinutes = minutes !== 200 || out.length > 0;
    rows.push({
      route: "rotation",
      title: "Rotation",
      attention: needsMinutes,
      state: needsMinutes ? "Review needed" : "Saved",
      detail: out.length
        ? `Reassign minutes for ${out.map((p) => p.firstName + " " + p.lastName).join(", ")}`
        : `${assigned.size} players · ${minutes} of 200 minutes assigned`
    });
    const tired = roster.players
      .filter((p) => assigned.has(p.id) && p.canCompete && (p.fatigue ?? 0) > 0)
      .sort((a, b) => b.fatigue! - a.fatigue!)[0];
    if (
      tired &&
      development !== "unknown" &&
      !rows.some((row) => row.playerId === tired.id)
    )
      rows.push({
        route: "practice-development",
        title: "Practice",
        attention: false,
        state: "Recovery",
        playerId: tired.id,
        detail: `${tired.firstName} ${tired.lastName} · ${tired.fatigue}% fatigue · Review workload`
      });
  }
  if (
    economy?.programId === dashboard.program.id &&
    economy.currentSeason === dashboard.summary.seasonYear
  ) {
    const due = economy.agreements.filter(
      (a) => economyAgreementEligibility(economy, a).payable
    ).length;
    if (due)
      rows.push({
        route: "finances-boosters",
        title: "Finances",
        attention: true,
        state: "Due now",
        detail: `Review ${due} player payment${due === 1 ? "" : "s"} due this season`
      });
  }
  return rows.sort((a, b) => Number(b.attention) - Number(a.attention));
}
