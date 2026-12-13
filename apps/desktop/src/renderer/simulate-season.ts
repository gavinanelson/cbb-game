import {
  CONTRACT_VERSION,
  type WeekDashboard,
  type OffseasonReview
} from "@cbb/contracts";
import { createRendererRequestId } from "./request-id.js";

type SeasonApi = Pick<
  NonNullable<Window["cbb"]>,
  | "advanceCalendar"
  | "startLiveGameSession"
  | "finishLiveGameSession"
  | "closeLiveGameSession"
>;

export interface SeasonProgress {
  wins: number;
  losses: number;
  day: number;
  completed: number;
  activity: string;
  lastFinal?: string;
}

export function initialProgress(dashboard: WeekDashboard): SeasonProgress {
  return {
    wins: dashboard.wins,
    losses: dashboard.losses,
    day: dashboard.summary.day,
    completed: 0,
    activity: "Advancing the calendar…"
  };
}

function request(scope: string) {
  return {
    contractVersion: CONTRACT_VERSION,
    requestId: createRendererRequestId("sim", scope)
  };
}

// Each final goes through the normal game transaction. The saved calendar is
// the resume cursor, so pausing never depends on a renderer-side game index.
export async function simulateSeason(
  api: SeasonApi,
  initial: WeekDashboard,
  publish: (progress: SeasonProgress) => void,
  shouldPause: () => boolean
): Promise<OffseasonReview | undefined> {
  const { seasonId, seasonYear } = initial.summary;
  const programId = initial.program.id;
  const completed = new Set<string>();
  const progress = initialProgress(initial);
  // Division I keeps the save at the postseason checkpoint while the
  // dashboard follows each tournament date, including after a restart.
  let calendarDay = initial.calendarDay ?? initial.summary.day;
  if (initial.resumableGame)
    throw new Error("Finish the game in progress first.");
  if (initial.offseasonReview) return initial.offseasonReview;
  while (!shouldPause()) {
    publish({ ...progress, activity: "Advancing the calendar…" });
    const step = await api.advanceCalendar({
      ...request("advance"),
      programId
    });
    const { dashboard, stoppedFor, blockedByGameId } = step;
    if (
      dashboard.summary.seasonId !== seasonId ||
      dashboard.program.id !== programId ||
      step.fromDay !== calendarDay ||
      step.toDay < step.fromDay ||
      step.toDay !== (dashboard.calendarDay ?? dashboard.summary.day) ||
      step.seasonTransition ||
      dashboard.resumableGame
    ) {
      throw new Error(
        "The active season or game changed. Check your schedule."
      );
    }
    calendarDay = step.toDay;
    progress.day = dashboard.summary.day;
    progress.wins = dashboard.wins;
    progress.losses = dashboard.losses;
    if (stoppedFor === "offseason-review") {
      if (
        step.offseasonReview?.seasonId !== seasonId ||
        step.offseasonReview.seasonYear !== seasonYear
      )
        throw new Error("The season review did not match your season.");
      publish({ ...progress, activity: "Loading the season review…" });
      return step.offseasonReview;
    }
    if (shouldPause()) {
      // The calendar may already have saved the next tipoff while Pause was pending.
      publish({ ...progress, activity: "Calendar saved" });
      break;
    }
    if (stoppedFor === "phase-boundary" || stoppedFor === "season-end") {
      if (step.toDay <= step.fromDay || blockedByGameId)
        throw new Error("The calendar stopped before the next game.");
      continue;
    }
    const game = dashboard.nextGame;
    if (
      !game ||
      !blockedByGameId ||
      game.gameId !== blockedByGameId ||
      dashboard.advanceBlockedByGameId !== blockedByGameId ||
      (stoppedFor === "postseason-game" &&
        step.pendingPostseasonGame?.gameId !== blockedByGameId) ||
      completed.has(blockedByGameId) ||
      game.status !== "scheduled"
    ) {
      throw new Error(
        "The next matchup could not be verified. Check your schedule."
      );
    }
    publish({
      ...progress,
      activity:
        (stoppedFor === "postseason-game" ? "Tournament · " : "Playing ") +
        game.opponentName
    });
    const { session } = await api.startLiveGameSession({
      ...request("start"),
      programId,
      gameId: blockedByGameId,
      mode: "instant"
    });
    if (
      session.game.gameId !== blockedByGameId ||
      session.game.seasonId !== seasonId ||
      session.controlledProgramId !== programId ||
      session.mode !== "instant" ||
      session.status !== "complete"
    )
      throw new Error("The game returned an unexpected matchup or result.");
    let final;
    try {
      final = await api.finishLiveGameSession({
        ...request("finish"),
        sessionId: session.sessionId,
        expectedSnapshotDigest: session.snapshotDigest
      });
    } catch (error) {
      // Release only the Instant session this run opened. The digest prevents
      // cancellation if the transaction actually completed before IPC failed.
      await api
        .closeLiveGameSession({
          ...request("cancel"),
          sessionId: session.sessionId,
          expectedSnapshotDigest: session.snapshotDigest,
          disposition: "cancel"
        })
        .catch(() => undefined);
      throw error;
    }
    if (
      !final.session.persisted ||
      final.session.sessionId !== session.sessionId ||
      final.session.game.gameId !== blockedByGameId ||
      final.session.game.seasonId !== seasonId ||
      final.analytics.game.gameId !== blockedByGameId ||
      final.analytics.game.seasonId !== seasonId
    )
      throw new Error(
        "The saved result could not be verified. Check your schedule."
      );
    completed.add(blockedByGameId);
    const { home, away } = final.session;
    const [ours, theirs] =
      home.programId === programId ? [home, away] : [away, home];
    const won = ours.points > theirs.points;
    progress.completed = completed.size;
    progress.wins = dashboard.wins + Number(won);
    progress.losses = dashboard.losses + Number(!won);
    progress.lastFinal = `${won ? "W" : "L"} ${ours.points}–${theirs.points} vs ${game.opponentName}`;
    publish({ ...progress, activity: "Final saved" });
    await api.closeLiveGameSession({
      ...request("close"),
      sessionId: final.session.sessionId,
      expectedSnapshotDigest: final.session.snapshotDigest,
      disposition: "close"
    });
  }
  return undefined;
}
