import {
  CONTRACT_VERSION,
  type RecruitingBoardView,
  type RecruitingProspectView,
  type WeekDashboard
} from "@cbb/contracts";
import { createRendererRequestId } from "./request-id.js";

export const recruitingLists = {
  targets: "Targets",
  board: "Class",
  visits: "Visits",
  offers: "Offers",
  commitments: "Commits",
  recap: "Review"
} as const;

export const signed = (p: RecruitingProspectView) =>
  ["Signed", "Enrolled"].includes(p.commitmentStatus);

type RecruitingCalendar = {
  calendarDay?: number | undefined;
  program: Pick<WeekDashboard["program"], "id">;
  summary: Pick<WeekDashboard["summary"], "day" | "seasonYear">;
};

type Week = Pick<
  RecruitingBoardView,
  "attentionRemaining" | "weekPlan" | "day" | "economyDigest"
>;
export type RecruitingCheck = Week | "unopened" | "unknown";

export async function checkRecruiting(
  dashboard: RecruitingCalendar
): Promise<RecruitingCheck> {
  try {
    const { board } = await window.cbb!.loadRecruitingBoard({
      contractVersion: CONTRACT_VERSION,
      requestId: createRendererRequestId("recruiting", "week"),
      limit: 1,
      query: { desk: "targets" }
    });
    if (
      !board ||
      board.program.id !== dashboard.program.id ||
      board.seasonYear !== dashboard.summary.seasonYear ||
      (board.day !== undefined &&
        board.day !== (dashboard.calendarDay ?? dashboard.summary.day))
    )
      return "unknown";
    return board;
  } catch (error) {
    return (error as { code?: string } | null)?.code === "not-found"
      ? "unopened"
      : "unknown";
  }
}

export async function checkBeforeAdvance(
  dashboard: RecruitingCalendar,
  cached?: Promise<RecruitingCheck>
): Promise<RecruitingCheck> {
  const check = await cached;
  return !check || check === "unknown" ? checkRecruiting(dashboard) : check;
}

export function resetText(b: Week) {
  const plan = b.weekPlan;
  if (!plan) return "Points reset weekly";
  if (!plan.open) return "Recruiting closed";
  const days = plan.resetDay - (b.day ?? plan.resetDay);
  const date = plan.resetLabel ?? "day " + plan.resetDay;
  return (
    "Resets " +
    (days === 1
      ? "tomorrow"
      : days > 1
        ? "in " + days + " days"
        : "on " + date) +
    (days > 0 ? " · " + date : "")
  );
}

export function dueActions(b: Week) {
  const plan = b.weekPlan;
  if (!plan?.open) return "";
  const { visitsDue, finalOffers } = plan;
  return [
    visitsDue && (visitsDue === 1 ? "1 visit due" : visitsDue + " visits due"),
    finalOffers &&
      (finalOffers === 1
        ? "Last chance to offer 1 target"
        : "Last chance to offer " + finalOffers + " targets")
  ]
    .filter(Boolean)
    .join(" · ");
}

export function recruitingBrief(check: RecruitingCheck) {
  if (check === "unopened")
    return "Start scouting and set up your weekly points";
  if (check === "unknown") return "Open the board to check your points";
  if (check.weekPlan?.open === false) return "Recruiting closed";
  return [
    check.attentionRemaining
      ? check.attentionRemaining + " points left"
      : "All points spent",
    resetText(check),
    dueActions(check),
    check.economyDigest === undefined && "Set up budget"
  ]
    .filter(Boolean)
    .join(" · ");
}

export function weekWarning(
  check: RecruitingCheck,
  targetDay: number,
  today: number
) {
  if (targetDay <= today) return;
  if (typeof check === "string") return;
  const plan = check.weekPlan;
  if (!plan?.open || targetDay < plan.resetDay) return;
  const weeks = 1 + Math.floor((targetDay - plan.resetDay) / 7);
  const due = dueActions(check);
  const points = check.attentionRemaining;
  const unspent = points >= 5;
  if (!unspent && !due) return;
  return [
    weeks > 1 && "This skips " + weeks + " recruiting weeks.",
    unspent &&
      points +
        " unused points expire on " +
        (plan.resetLabel ?? "day " + plan.resetDay) +
        ".",
    due && due + ".",
    unspent && "Use points to scout or pitch a recruit."
  ]
    .filter(Boolean)
    .join(" ");
}

export function boardReminder(b: Week) {
  if (b.weekPlan?.open === false) return "Recruiting closed";
  const guidance =
    b.attentionRemaining >= 5
      ? "Scout or pitch now"
      : b.attentionRemaining
        ? "Scouting and pitches need 5 points."
        : "All points spent.";
  return [resetText(b), dueActions(b) || guidance].join(" · ");
}

export function targetReminder(
  p: RecruitingProspectView,
  b: RecruitingBoardView,
  spots: number | undefined
) {
  if (!p.onBoard || signed(p) || !p.signingWeek || b.week >= p.signingWeek)
    return;
  if (p.scheduledVisits.some((v) => v.week <= b.week)) return "Visit due";
  if (
    p.signingWeek === b.week + 1 &&
    !p.offer &&
    p.committedTo?.id !== b.program.id &&
    spots !== 0
  )
    return "Offer this week";
}

export function visitStatus(p: RecruitingProspectView, b: RecruitingBoardView) {
  const visit = p.scheduledVisits[0];
  if (!visit) return "Completed";
  if (signed(p) || (p.signingWeek !== undefined && b.week >= p.signingWeek))
    return "Window closed";
  if (!p.onBoard) return "Off board";
  return visit.week <= b.week ? "Visit due" : "Week " + visit.week;
}
