import { slateDate } from "./season-date.js";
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
> & { seasonYear?: number };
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
  // A slow save read must not leave the advance button inert. The fallback
  // still requires an explicit choice, and the feed can finish loading later.
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const read = async () => {
      const check = await cached;
      return !check || check === "unknown" ? checkRecruiting(dashboard) : check;
    };
    return await Promise.race([
      read(),
      new Promise<RecruitingCheck>((resolve) => {
        timer = setTimeout(() => resolve("unknown"), 4000);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function resetDate(b: Week, plan: NonNullable<Week["weekPlan"]>) {
  return (
    plan.resetLabel ??
    (b.seasonYear
      ? slateDate(plan.resetDay, b.seasonYear)
      : "day " + plan.resetDay)
  );
}

export function resetsCrossed(plan: Week["weekPlan"], targetDay: number) {
  if (!plan?.open || targetDay < plan.resetDay) return 0;
  return 1 + Math.floor((targetDay - plan.resetDay) / 7);
}

export function resetText(b: Week) {
  const plan = b.weekPlan;
  if (!plan) return "Points reset weekly";
  if (!plan.open) return "Recruiting closed";
  const days = plan.resetDay - (b.day ?? plan.resetDay);
  const date = resetDate(b, plan);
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
  if (check === "unknown")
    return "We couldn’t check your points, visits or offers. Review recruiting before you skip a deadline.";
  if (check === "unopened") {
    if (targetDay - today >= 7)
      return "You haven’t started recruiting. Advancing skips at least one week of scouting and pitches.";
    return;
  }
  const plan = check.weekPlan;
  if (!plan?.open || targetDay < plan.resetDay) return;
  const weeks = resetsCrossed(plan, targetDay);
  const due = dueActions(check);
  const points = check.attentionRemaining;
  const unspent = points >= 5;
  if (!unspent && !due && weeks < 2) return;
  return [
    weeks > 1 && "This skips " + weeks + " recruiting weeks.",
    unspent &&
      points + " unused points expire on " + resetDate(check, plan) + ".",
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
