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
> & {
  seasonYear?: number;
  week?: number;
  phase?: RecruitingBoardView["phase"];
};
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

export function resetsCrossed(plan: Week["weekPlan"], targetDay: number) {
  if (!plan?.open || targetDay < plan.resetDay) return 0;
  return 1 + Math.floor((targetDay - plan.resetDay) / 7);
}

export const OFFSEASON_RECRUITING_WAVES = 4;

export function recruitingWaveState(
  b: Pick<RecruitingBoardView, "week" | "phase" | "weekPlan">,
  maxSigningWeek?: number
) {
  const total = Math.max(1, maxSigningWeek ?? OFFSEASON_RECRUITING_WAVES);
  const inOffseason = b.phase === undefined || b.phase === "offseason";
  const complete =
    !inOffseason || b.weekPlan?.open === false || b.week >= total;
  const wave = Math.min(b.week + 1, total);
  const remaining = complete ? 0 : Math.max(1, total - b.week);
  return {
    inOffseason,
    complete,
    wave,
    total,
    remaining,
    isFinalWave: !complete && wave === total
  };
}

export function resetText(b: Week & { week?: number; phase?: string }) {
  const plan = b.weekPlan;
  if (b.phase !== undefined && b.phase !== "offseason")
    return "Offseason recruiting · Opens after the tournament";
  if (!plan) return "Offseason waves";
  if (!plan.open) return "Offseason recruiting complete";
  const wave = Math.min((b.week ?? 0) + 1, OFFSEASON_RECRUITING_WAVES);
  return `Wave ${wave} of ${OFFSEASON_RECRUITING_WAVES}`;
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
    return `Start offseason recruiting (${OFFSEASON_RECRUITING_WAVES} waves before tipoff)`;
  if (check === "unknown") return "Open the board to check your wave points";
  const phase = (check as { phase?: string }).phase;
  if (phase !== undefined && phase !== "offseason")
    return "Opens in the offseason after the tournament";
  if (check.weekPlan?.open === false) return "Offseason recruiting complete";
  return [
    resetText(check as Week & { week?: number; phase?: string }),
    check.attentionRemaining
      ? check.attentionRemaining + " wave pts left"
      : "All wave pts spent",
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
    return "We couldn’t check your offseason recruiting wave. Review recruiting before advancing.";
  if (check === "unopened") {
    if (targetDay - today >= 7)
      return `You haven’t started offseason recruiting (${OFFSEASON_RECRUITING_WAVES} waves). Advancing will auto-resolve the class.`;
    return;
  }
  const plan = check.weekPlan;
  if (!plan?.open || targetDay < plan.resetDay) return;
  const waves = Math.min(
    OFFSEASON_RECRUITING_WAVES,
    resetsCrossed(plan, targetDay)
  );
  const due = dueActions(check);
  const points = check.attentionRemaining;
  const unspent = points >= 5;
  if (!unspent && !due && waves < 2) return;
  return [
    waves > 1 && `This skips ${waves} offseason recruiting waves.`,
    unspent && `${points} unused wave points will expire.`,
    due && due + ".",
    unspent && "Use points to scout or pitch targets before advancing."
  ]
    .filter(Boolean)
    .join(" ");
}

export function boardReminder(b: Week & { week?: number; phase?: string }) {
  if (b.phase !== undefined && b.phase !== "offseason")
    return "Offseason recruiting · Opens after the tournament.";
  if (b.weekPlan?.open === false)
    return "Offseason recruiting complete · Head Home to tip off the season.";
  const guidance =
    b.attentionRemaining >= 5
      ? "Scout, pitch, or offer before advancing the wave"
      : b.attentionRemaining
        ? "Scouting and pitches need 5 points."
        : "All wave points spent · Ready for the next wave.";
  return [resetText(b), dueActions(b) || guidance].join(" · ");
}

export function targetReminder(
  p: RecruitingProspectView,
  b: RecruitingBoardView,
  spots: number | undefined
) {
  if (
    b.phase !== "offseason" ||
    !p.onBoard ||
    signed(p) ||
    !p.signingWeek ||
    b.week >= p.signingWeek
  )
    return;
  if (p.scheduledVisits.some((v) => v.week <= b.week)) return "Visit due";
  if (
    p.signingWeek === b.week + 1 &&
    !p.offer &&
    p.committedTo?.id !== b.program.id &&
    spots !== 0
  )
    return "Offer this wave";
}

export function visitStatus(p: RecruitingProspectView, b: RecruitingBoardView) {
  const visit = p.scheduledVisits[0];
  if (!visit) return "Completed";
  if (
    b.phase !== "offseason" ||
    signed(p) ||
    (p.signingWeek !== undefined && b.week >= p.signingWeek)
  )
    return "Window closed";
  if (!p.onBoard) return "Off board";
  return visit.week <= b.week ? "Visit due" : "Wave " + (visit.week + 1);
}
