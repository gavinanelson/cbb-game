import { programTopFiveHighlights } from "./award-races.js";
import { formatPrestigeSummary } from "./prestige.js";
import {
  advanceDestination,
  coachingWeek,
  type WeekDecision
} from "./coaching-week.js";
import { seasonWeekStart, slateDate } from "./season-date.js";
import { pollReminder, useHomeUpdates } from "./home-updates.js";
import {
  compareLineup,
  PhoneRoster,
  rosterGroup,
  rosterGroups
} from "./phone-roster.js";
import {
  type AdvanceCalendarRequest,
  type ApplyInstitutionalActionRequest,
  type ApplyProgramsActionRequest,
  type CloseLiveGameSessionRequest,
  type CloseLiveGameSessionResult,
  CONTRACT_VERSION,
  type DevelopmentView,
  type DynastySummary,
  type EconomyView,
  type FinishLiveGameSessionRequest,
  type FinishLiveGameSessionResult,
  type GameExperienceMode,
  type GetGameAnalyticsRequest,
  type GetGameAnalyticsResult,
  type GamePlanStrategy,
  type GamePlanView,
  type HistoryIndexView,
  type HistorySeasonDetail,
  type LeagueSnapshotView,
  type LeagueMemoryAuthority,
  type LeagueMemoryPage,
  type LiveGameEventView,
  type LiveGameSessionView,
  type LiveTacticalCommand,
  type ProgramRosterView,
  type ProgramView,
  type ProgramsCommandResult,
  type ProgramsView as ProgramsOperationsProjection,
  type RotationAssignmentInput,
  type RotationCoaching,
  type StartLiveGameSessionResult,
  type SubmitBoosterRequest,
  type TournamentHistoryView,
  type WeekDashboard
} from "@cbb/contracts";
import {
  Activity,
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type Dispatch,
  type KeyboardEvent,
  type RefObject
} from "react";

import {
  createInitialPreviewState,
  filterPrograms,
  initialRotationMinutes,
  previewReducer,
  programs,
  roster,
  starterUniversePreview,
  validateRotation,
  validateSeed,
  type DynastyMode,
  type PlayerPreview,
  type PreviewAction,
  type PreviewState,
  type RotationValidation,
  type RouteId
} from "./preview-model.js";
import {
  beginGameAnalyticsRequest,
  completedLiveGameRecapState,
  LiveGameSkeletonView,
  resolveLiveGameReturnRoute,
  type LiveGameRuntimeState
} from "./live-game-view.js";
import {
  claimLiveGameAction,
  releaseLiveGameAction
} from "./live-game-action-gate.js";
import {
  checkBeforeAdvance,
  checkRecruiting,
  weekWarning,
  type RecruitingCheck
} from "./recruiting-week.js";
import {
  CommandConfirmationDialog,
  CommandStatus,
  RouteState
} from "./command-state.js";
import { RatingBadge, RatingBar } from "./data-grammar.js";
import {
  clearStoredGameDestination,
  readStoredGameDestination,
  writeStoredGameDestination
} from "./game-navigation-state.js";
import {
  CoachIdentity,
  NavigationIcon,
  PlayerIdentity
} from "./identity-system.js";
import {
  demoLeaguePrograms,
  demoLeagueSnapshot,
  LeagueView
} from "./league-view.js";
import { type LeagueMemoryPageInput } from "./league-memory-view.js";
import {
  type StrategyScope,
  type StrategySaveStateKind
} from "./game-plan-schemes-view.js";
import { type PlayerSeasonStatisticsView } from "./player-season-statistics-view.js";
import { PlayerScouting, Production } from "./player-profile-details.js";
import { rosterSeasonLine } from "./player-profile-data.js";
import { RosterProfile } from "./phone-player-profile.js";
import { PlayerDossierOverlay } from "./player-dossier-overlay.js";
import { createPlayerSeasonStatisticsLoader } from "./player-season-statistics-loader.js";
import {
  PhoneNavigation,
  PhoneFilters,
  usePhone,
  usePhoneBack
} from "./phone-navigation.js";
import { ConferenceMark, ProgramMark } from "./program-mark.js";
import "./program-overview-view.css";
import { type PregamePlanState } from "./pregame-funnel.js";
import { type ProgramsOperationsCommand } from "./programs-operations-view.js";
import {
  initialProgress,
  simulateSeason,
  type SimulationPlan
} from "./simulate-season.js";
import {
  SeasonSimulationDialog,
  type SeasonRun
} from "./season-simulation-dialog.js";
import { createRendererRequestId } from "./request-id.js";
import { ROTATION_POSITION_ORDER } from "./rotation-projection.js";
import { available, defaultStarters } from "./rotation-plan.js";
import { reallocateRotationMinutes } from "./rotation-minutes.js";
import {
  DemoSeasonProgressionPanel,
  SeasonProgressionPanel,
  formatDashboardResult,
  SeasonGamesView,
  type CalendarActionView
} from "./season-flow-view.js";

const DevelopmentViewRoute = lazy(() =>
  import("./development-view.js").then((m) => ({
    default: m.DevelopmentViewRoute
  }))
);
const EconomyViewRoute = lazy(() =>
  import("./economy-view.js").then((m) => ({ default: m.EconomyViewRoute }))
);
const CareersViewRoute = lazy(() =>
  import("./careers-view.js").then((m) => ({ default: m.CareersViewRoute }))
);
const DynastyProgramPicker = lazy(() =>
  import("./dynasty-program-picker.js").then((m) => ({
    default: m.DynastyProgramPicker
  }))
);
const LeagueOverviewView = lazy(() =>
  import("./league-overview-view.js").then((m) => ({
    default: m.LeagueOverviewView
  }))
);
const DemoLeagueScoresView = lazy(() =>
  import("./league-memory-view.js").then((m) => ({
    default: m.DemoLeagueScoresView
  }))
);
const LeagueScoresView = lazy(() =>
  import("./league-memory-view.js").then((m) => ({
    default: m.LeagueScoresView
  }))
);
const LeagueScoresUnavailableView = lazy(() =>
  import("./league-memory-view.js").then((m) => ({
    default: m.LeagueScoresUnavailableView
  }))
);
const StrategyView = lazy(() =>
  import("./game-plan-schemes-view.js").then((m) => ({
    default: m.StrategyView
  }))
);
const TeamStatisticsView = lazy(() =>
  import("./team-statistics-view.js").then((m) => ({
    default: m.TeamStatisticsView
  }))
);
const ProgramDirectoryView = lazy(() =>
  import("./program-directory-view.js").then((m) => ({
    default: m.ProgramDirectoryView
  }))
);
const ProgramDossierView = lazy(() =>
  import("./program-dossier-view.js").then((m) => ({
    default: m.ProgramDossierView
  }))
);
const PregameFunnel = lazy(() =>
  import("./pregame-funnel.js").then((m) => ({ default: m.PregameFunnel }))
);
const ProgramsOperationsView = lazy(() =>
  import("./programs-operations-view.js").then((m) => ({
    default: m.ProgramsOperationsView
  }))
);
const FinanceWorkspace = lazy(() =>
  import("./route-workspaces.js").then((m) => ({
    default: m.FinanceWorkspace
  }))
);
const StatisticsWorkspace = lazy(() =>
  import("./route-workspaces.js").then((m) => ({
    default: m.StatisticsWorkspace
  }))
);
const HistoryView = lazy(() =>
  import("./postseason-history-view.js").then((m) => ({
    default: m.HistoryView
  }))
);
const NationalTournamentView = lazy(() =>
  import("./postseason-history-view.js").then((m) => ({
    default: m.NationalTournamentView
  }))
);
const RecruitingView = lazy(() =>
  import("./recruiting-view.js").then((m) => ({ default: m.RecruitingView }))
);
const RotationManagementWorkspace = lazy(() =>
  import("./rotation-management-workspace.js").then((m) => ({
    default: m.RotationManagementWorkspace
  }))
);
const SettingsWorkspace = lazy(() =>
  import("./settings-workspace.js").then((m) => ({
    default: m.SettingsWorkspace
  }))
);

export { LiveGameSkeletonView } from "./live-game-view.js";

export interface LiveGameLaunchResolution {
  previewGame: WeekDashboard["upcomingGames"][number] | undefined;
  playableGameId: string | undefined;
  blockReason: string | undefined;
}

function readPreferredGameMode(): GameExperienceMode {
  try {
    const mode = window.localStorage.getItem("cbb:game-mode:v1");
    if (mode === "watch" || mode === "instant") return mode;
  } catch {
    /* Storage is optional. */
  }
  return "liveCoach";
}

export function routeNeedsEconomy(route: RouteId): boolean {
  return (
    route === "week-dashboard" ||
    route === "inbox-news" ||
    route === "program-overview" ||
    route === "staff" ||
    route === "facilities"
  );
}

export function routeNeedsRoster(route: RouteId): boolean {
  return (
    route === "week-dashboard" ||
    route === "my-team" ||
    route === "roster" ||
    route === "rotation" ||
    route === "recruiting" ||
    route === "nil-retention" ||
    route === "practice-development" ||
    route === "finances-boosters" ||
    route === "program-overview" ||
    route === "game-plan" ||
    route === "schemes" ||
    route === "inbox-news" ||
    route === "live-game"
  );
}

export function routeNeedsPrograms(route: RouteId): boolean {
  return (
    route === "week-dashboard" ||
    route === "schedule" ||
    route === "programs" ||
    route === "program-detail" ||
    route === "league-overview" ||
    route === "standings" ||
    route === "rankings" ||
    route === "scores" ||
    route === "statistics" ||
    route === "leaderboards" ||
    route === "national-tournament" ||
    route === "history" ||
    route === "staff" ||
    route === "facilities" ||
    route === "finances-boosters" ||
    route === "nil-retention" ||
    route === "game-plan" ||
    route === "schemes" ||
    route === "live-game"
  );
}

export function routeNeedsLeague(route: RouteId): boolean {
  return (
    route === "programs" ||
    route === "week-dashboard" ||
    route === "league-overview" ||
    route === "standings" ||
    route === "rankings" ||
    route === "statistics" ||
    route === "leaderboards" ||
    route === "national-tournament" ||
    route === "history" ||
    route === "program-overview" ||
    route === "program-detail" ||
    route === "inbox-news" ||
    route === "game-plan" ||
    route === "schemes" ||
    route === "live-game"
  );
}

export function routeNeedsPostseasonHistory(route: RouteId): boolean {
  return (
    route === "national-tournament" ||
    route === "history" ||
    route === "statistics" ||
    route === "leaderboards"
  );
}

export function routeNeedsProgramOperations(
  route: RouteId,
  phone: boolean
): boolean {
  if (!phone) return true;
  return (
    route === "staff" ||
    route === "facilities" ||
    route === "finances-boosters" ||
    route === "program-overview"
  );
}

export function routeNeedsPlayerStatistics(route: RouteId): boolean {
  return (
    route === "my-team" ||
    route === "roster" ||
    route === "statistics" ||
    route === "leaderboards"
  );
}

export function routeNeedsLeagueMemory(route: RouteId): boolean {
  return route === "scores";
}

export function resolveLiveGameLaunch(
  dashboard: WeekDashboard | undefined,
  selectedGameId: string | undefined
): LiveGameLaunchResolution {
  const previewGame =
    selectedGameId === undefined
      ? dashboard?.nextGame
      : (dashboard?.upcomingGames.find(
          (candidate) => candidate.gameId === selectedGameId
        ) ??
        (dashboard?.nextGame?.gameId === selectedGameId
          ? dashboard.nextGame
          : undefined));
  if (selectedGameId !== undefined && previewGame === undefined) {
    return {
      previewGame: undefined,
      playableGameId: undefined,
      blockReason:
        "The selected matchup is no longer on the current schedule. Return to Home or Schedule and choose a current game."
    };
  }
  if (previewGame === undefined) {
    return {
      previewGame: undefined,
      playableGameId: undefined,
      blockReason:
        "No scheduled matchup is selected. Return to Home or Schedule and choose a game."
    };
  }
  const dueGameId = dashboard?.advanceBlockedByGameId;
  const nextGame = dashboard?.nextGame;
  if (dueGameId === previewGame.gameId) {
    return {
      previewGame,
      playableGameId: previewGame.gameId,
      blockReason: undefined
    };
  }
  const dueGame =
    dashboard?.upcomingGames.find(
      (candidate) => candidate.gameId === dueGameId
    ) ?? (nextGame?.gameId === dueGameId ? nextGame : undefined);
  return {
    previewGame,
    playableGameId: undefined,
    blockReason:
      dueGame === undefined
        ? `${previewGame.opponentName} is scheduled for ${previewGame.dateLabel ?? `day ${previewGame.day}`}. Advance the calendar to ${previewGame.dateLabel ?? `day ${previewGame.day}`} before starting this game.`
        : `${previewGame.opponentName} is not the matchup at tipoff. Open ${dueGame.opponentName} from Home or Schedule to play the game currently due.`
  };
}

interface ViewProps {
  state: PreviewState;
  dispatch: Dispatch<PreviewAction>;
}

type DynastyRuntimeStatus =
  "demo" | "loading" | "empty" | "needs-control" | "ready" | "error";

interface DynastyRuntimeState {
  status: DynastyRuntimeStatus;
  summary?: DynastySummary;
  dashboard?: WeekDashboard;
  league?: LeagueSnapshotView;
  leagueMemory?: LeagueMemoryAuthority;
  tournament?: TournamentHistoryView;
  historyIndex?: HistoryIndexView;
  selectedSeason?: HistorySeasonDetail;
  roster?: ProgramRosterView;
  economy?: EconomyView | undefined;
  programOperations?: ProgramsOperationsProjection;
  playerStatistics?: PlayerSeasonStatisticsView;
  programs: ProgramView[];
  message?: string;
}

type GamePlanRuntimeStatus = "idle" | "loading" | StrategySaveStateKind;

interface GamePlanRuntimeState {
  status: GamePlanRuntimeStatus;
  gamePlan?: GamePlanView;
  draft?: GamePlanStrategy;
  message: string;
}

interface AuthorityGeneration {
  current: number;
}

export function advanceAuthorityGeneration(
  generation: AuthorityGeneration
): number {
  generation.current += 1;
  return generation.current;
}

export function isCurrentAuthorityGeneration(
  generation: AuthorityGeneration,
  requestGeneration: number
): boolean {
  return generation.current === requestGeneration;
}

export function gamePlanRuntimeAfterSaveReplacement(): GamePlanRuntimeState {
  return {
    status: "idle",
    message: "Reloading the restored game plan…"
  };
}

export function nextRequestId(scope: string): string {
  return createRendererRequestId("renderer", scope);
}

export function buildAdvanceCalendarRequest(
  programId: string,
  requestId: string,
  offseasonAction?: "commit"
): AdvanceCalendarRequest {
  return {
    contractVersion: CONTRACT_VERSION,
    requestId,
    programId,
    ...(offseasonAction === undefined ? {} : { offseasonAction })
  };
}

export const connectedProgramsActions = ["advance-facility-project"] as const;

interface ProgramsActionBoundary {
  applyProgramsAction(
    request: ApplyProgramsActionRequest
  ): Promise<ProgramsCommandResult>;
}

export async function applyProgramsOperationsCommand(
  boundary: ProgramsActionBoundary,
  command: ProgramsOperationsCommand
): Promise<ProgramsCommandResult> {
  if (command.action.action !== "advance-facility-project") {
    throw new Error(
      "Only facility-project advancement is available from this screen."
    );
  }
  return boundary.applyProgramsAction({
    ...command,
    action: command.action
  });
}

export function boundaryErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return undefined;
  }
  return typeof error.code === "string" ? error.code : undefined;
}

export function boundaryErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    error.name === "SimulationBoundaryError" &&
    "code" in error &&
    typeof error.code === "string" &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return error.message;
  }
  return fallback;
}

function desktopApi(): Window["cbb"] | undefined {
  return typeof window === "undefined" ? undefined : window.cbb;
}

export async function persistCompletedInstantSession(
  result: StartLiveGameSessionResult,
  persist: (
    session: LiveGameSessionView,
    events: LiveGameEventView[]
  ) => Promise<void>
): Promise<void> {
  if (result.session.status !== "complete") {
    throw new TypeError("instant-session-not-complete");
  }
  await persist(result.session, result.events);
}

export function assertStartedLiveGameIdentity(
  session: LiveGameSessionView,
  expectedGameId: string
): void {
  if (session.game.gameId !== expectedGameId) {
    throw new TypeError("live-game-start-identity-mismatch");
  }
}

interface PersistLiveGameBoundary {
  finishLiveGameSession(
    request: FinishLiveGameSessionRequest
  ): Promise<FinishLiveGameSessionResult>;
  getGameAnalytics(
    request: GetGameAnalyticsRequest
  ): Promise<GetGameAnalyticsResult>;
  closeLiveGameSession(
    request: CloseLiveGameSessionRequest
  ): Promise<CloseLiveGameSessionResult>;
}

interface PersistLiveGameInput {
  boundary: PersistLiveGameBoundary;
  session: LiveGameSessionView;
  nextRequestId: (scope: string) => string;
  hydrateDynasty: () => Promise<boolean>;
  onPersisted: (
    session: FinishLiveGameSessionResult["session"],
    analytics: FinishLiveGameSessionResult["analytics"]
  ) => void;
}

export interface PersistLiveGameResult {
  analytics: FinishLiveGameSessionResult["analytics"];
  hydrated: boolean;
  session: FinishLiveGameSessionResult["session"];
}

// Keep IPC pages bounded. Only the renderer joins them, and only for the
// same immutable game package. Never treat a failed read as another final.
export async function completeGameLog(
  boundary: Pick<PersistLiveGameBoundary, "getGameAnalytics">,
  initial: GetGameAnalyticsResult["analytics"],
  requestId: (scope: string) => string,
  isCurrent: () => boolean = () => true
): Promise<GetGameAnalyticsResult["analytics"]> {
  const { gameId, seasonId } = initial.game;
  const total = initial.playByPlayTotal;
  if (initial.playByPlayOffset === 0 && initial.playByPlay.length === total)
    return initial;
  const plays: typeof initial.playByPlay = [];
  while (plays.length < total) {
    if (!isCurrent()) return initial;
    const offset = plays.length;
    const page =
      offset === initial.playByPlayOffset && initial.playByPlay.length
        ? initial
        : (
            await boundary.getGameAnalytics({
              contractVersion: CONTRACT_VERSION,
              requestId: requestId("live-analytics-page"),
              gameId,
              seasonId,
              playByPlayOffset: offset,
              playByPlayLimit: 100
            })
          ).analytics;
    if (
      page.game.gameId !== gameId ||
      page.game.seasonId !== seasonId ||
      page.playByPlayOffset !== offset ||
      page.playByPlayTotal !== total ||
      page.packageDigest !== initial.packageDigest ||
      !page.playByPlay.length ||
      offset + page.playByPlay.length > total
    ) {
      throw new TypeError("live-game-log-identity-mismatch");
    }
    plays.push(...page.playByPlay);
  }
  return { ...initial, playByPlayOffset: 0, playByPlay: plays };
}

export async function finishPersistedLiveGame({
  boundary,
  session,
  nextRequestId: requestId,
  hydrateDynasty: hydrate,
  onPersisted
}: PersistLiveGameInput): Promise<PersistLiveGameResult> {
  const result = await boundary.finishLiveGameSession({
    contractVersion: CONTRACT_VERSION,
    requestId: requestId("live-finish"),
    sessionId: session.sessionId,
    expectedSnapshotDigest: session.snapshotDigest
  });
  if (
    result.session.game.gameId !== session.game.gameId ||
    result.session.game.seasonId !== session.game.seasonId ||
    result.analytics.game.gameId !== session.game.gameId ||
    result.analytics.game.seasonId !== session.game.seasonId
  ) {
    throw new TypeError("live-game-finish-identity-mismatch");
  }
  // A failed log read cannot undo an already committed final.
  const analytics = await completeGameLog(
    boundary,
    result.analytics,
    requestId
  ).catch(() => result.analytics);
  onPersisted(result.session, analytics);
  const hydrated = await hydrate();
  if (hydrated) {
    try {
      await boundary.closeLiveGameSession({
        contractVersion: CONTRACT_VERSION,
        requestId: requestId("live-close-after-save"),
        sessionId: result.session.sessionId,
        expectedSnapshotDigest: result.session.snapshotDigest,
        disposition: "close"
      });
    } catch {
      // The persisted result and hydrated dynasty remain authoritative even if
      // the utility session needs normal cleanup later.
    }
  }
  return { analytics, hydrated, session: result.session };
}

function positionLabel(
  position: ProgramRosterView["players"][number]["primaryPosition"]
): string {
  const labels = {
    pointGuard: "PG",
    shootingGuard: "SG",
    smallForward: "SF",
    powerForward: "PF",
    center: "C"
  } as const;
  return labels[position];
}

function classYearLabel(
  classYear: ProgramRosterView["players"][number]["classYear"]
): string {
  return `${classYear.slice(0, 1).toUpperCase()}${classYear.slice(1)}`;
}

export function rosterAvailabilityLabel(
  player: ProgramRosterView["players"][number]
): string {
  return `${rosterAvailabilityValueLabel(
    player.availability
  )} · ${rosterEligibilityValueLabel(player.eligibility)}`;
}

function rosterAvailabilityValueLabel(
  availability: ProgramRosterView["players"][number]["availability"]
): string {
  return {
    available: "Available",
    limited: "Limited",
    out: "Out"
  }[availability];
}

function rosterEligibilityValueLabel(
  eligibility: ProgramRosterView["players"][number]["eligibility"]
): string {
  return {
    eligible: "Eligible",
    redshirting: "Redshirting",
    ineligible: "Ineligible",
    exhausted: "Exhausted"
  }[eligibility];
}

const routeCopy: Record<
  RouteId,
  { kicker: string; title: string; description: string }
> = {
  "week-dashboard": {
    kicker: "Home",
    title: "Season Dashboard",
    description:
      "Your program, this week's decisions, and the road to the next game."
  },
  "my-team": {
    kicker: "Team management",
    title: "My Team",
    description:
      "Scan roster hierarchy, roles, eligibility, ratings, and saved assignments."
  },
  "inbox-news": {
    kicker: "Home",
    title: "Inbox",
    description:
      "Open the program updates that need attention, then jump to the exact game or workspace."
  },
  recruiting: {
    kicker: "Build the next class",
    title: "Recruiting",
    description:
      "Scout prospects, build your board, spend weekly attention, and win recruiting battles."
  },
  "live-game": {
    kicker: "Game day",
    title: "Gamecast",
    description:
      "Coach possession by possession, watch the game unfold, or jump straight to the final."
  },
  "game-plan": {
    kicker: "Team management",
    title: "Game Plan",
    description:
      "Choose the pace, shot profile, rotation rules, and defensive approach for the next matchup."
  },
  "practice-development": {
    kicker: "Team management",
    title: "Practice",
    description:
      "Set this week's practice focus and guide player development, chemistry, and recovery."
  },
  schemes: {
    kicker: "Team management",
    title: "Playbook",
    description:
      "Install the offensive actions and defensive coverages your team will carry into games."
  },
  staff: {
    kicker: "Program",
    title: "Coach's Office",
    description:
      "Manage your staff, career profile, contract, job security, expectations, and opportunities."
  },
  "nil-retention": {
    kicker: "Program",
    title: "NIL & Retention",
    description:
      "Keep your core together with promises, playing-time plans, and NIL support."
  },
  "program-overview": {
    kicker: "Program",
    title: "Program Overview",
    description:
      "Review your program identity, prestige, expectations, record, conference standing, and arena."
  },
  "program-detail": {
    kicker: "League dossier",
    title: "Program Detail",
    description:
      "Review one identified program without losing your place in the league table or directory."
  },
  facilities: {
    kicker: "Program",
    title: "Facilities",
    description:
      "Invest in the arena, practice gym, training resources, and recruiting infrastructure."
  },
  "finances-boosters": {
    kicker: "Program",
    title: "Finances & Boosters",
    description:
      "Balance the department budget, booster relationships, NIL capacity, and long-term projects."
  },
  schedule: {
    kicker: "My Program",
    title: "Team Schedule",
    description:
      "Review your results, open your saved box scores, scout upcoming opponents, and move toward the next game."
  },
  "league-overview": {
    kicker: "League",
    title: "League Overview",
    description:
      "Scan the conference races, compare the national polls, and move directly into the league detail you need."
  },
  scores: {
    kicker: "League",
    title: "Scores",
    description:
      "Browse league-wide finals from around the country. Your program is highlighted wherever it appears."
  },
  standings: {
    kicker: "League",
    title: "Standings",
    description: "Track every conference race in official tiebreak order."
  },
  rankings: {
    kicker: "League",
    title: "Rankings",
    description:
      "Compare the current Media, Coaches, Analytics, and Tournament Résumé top 25 snapshots."
  },
  statistics: {
    kicker: "League",
    title: "Statistics",
    description:
      "Compare team and player performance across the current season."
  },
  "national-tournament": {
    kicker: "League",
    title: "National Tournament",
    description:
      "Follow the tournament field, résumés, seeding race, and your path through March."
  },
  history: {
    kicker: "History",
    title: "History",
    description:
      "Revisit your program's seasons separately from national champions, honors, and records."
  },
  leaderboards: {
    kicker: "History",
    title: "Record Book",
    description:
      "Compare the national records and statistical leaders that define each season."
  },
  settings: {
    kicker: "System control",
    title: "Settings",
    description:
      "Manage saves, backups, accessibility, data packs, and game preferences."
  },
  "new-dynasty": {
    kicker: "Dynasty setup",
    title: "New Dynasty",
    description:
      "Choose how your career is tracked, set the league seed, and create your basketball world."
  },
  programs: {
    kicker: "League",
    title: "Program Directory",
    description:
      "Browse every program by conference, region, prestige, record, and identity."
  },
  roster: {
    kicker: "Team room",
    title: "One roster, every role accounted for.",
    description:
      "Scan eligibility and roles in the ledger, then open a player profile without leaving the team context."
  },
  rotation: {
    kicker: "Team management",
    title: "Rotation",
    description:
      "Choose starters, distribute 200 minutes and set group priorities."
  }
};

type AuthoritativeWeekContext = Pick<
  DynastySummary,
  "day" | "phase" | "seasonYear"
>;

interface AuthoritativeNextGameContext {
  dateLabel?: string | undefined;
  day: number;
  opponentName: string;
  venue: "away" | "home" | "neutral";
}

function seasonPhaseLabel(phase: DynastySummary["phase"]): string {
  const labels: Record<DynastySummary["phase"], string> = {
    offseason: "Offseason",
    preseason: "Preseason",
    nonConference: "Non-conference",
    conference: "Conference play",
    conferenceTournament: "Conference tournament",
    nationalPostseason: "National postseason",
    seasonArchive: "Season archive"
  };
  return labels[phase];
}

// The calendar's archive cursor is independent of dates in the bracket.
function postseasonContext(dashboard?: WeekDashboard): string | undefined {
  if (dashboard?.summary.phase !== "seasonArchive") return undefined;
  return dashboard.offseasonReview ? "Season review" : "Postseason";
}

export function authoritativeWeekDashboardRouteCopy(
  programShortName: string,
  season: AuthoritativeWeekContext,
  nextGame: AuthoritativeNextGameContext | undefined
): { description: string; kicker: string; title: string } {
  const shared = {
    kicker: `${season.seasonYear} season · ${programShortName}`,
    title: `${slateDate(season.day, season.seasonYear)} · ${seasonPhaseLabel(season.phase)}`
  };
  if (season.phase === "seasonArchive") {
    return {
      ...shared,
      title: nextGame ? "Tournament game" : "Postseason",
      description: nextGame
        ? `${programShortName} faces ${nextGame.opponentName} at a neutral site. Open the game to choose how to play.`
        : "Review the season before advancing to the next year."
    };
  }
  if (nextGame === undefined) {
    return {
      ...shared,
      description: "No game is scheduled. Complete program work, then advance."
    };
  }
  const matchup =
    nextGame.venue === "home"
      ? `hosts ${nextGame.opponentName}`
      : nextGame.venue === "away"
        ? `visits ${nextGame.opponentName}`
        : `meets ${nextGame.opponentName} at a neutral site`;
  return {
    ...shared,
    description: `Next: ${programShortName} ${matchup} on ${nextGame.dateLabel ?? `day ${nextGame.day}`}.`
  };
}

const conferences = [
  ...new Set(programs.map((program) => program.conference))
].sort();

interface SidebarItem {
  label: string;
  route: RouteId;
  activeRoutes: ReadonlyArray<RouteId>;
}

const navigableSidebarItems: ReadonlyArray<SidebarItem> = [
  {
    label: "Home",
    route: "week-dashboard",
    activeRoutes: ["inbox-news", "live-game"]
  },
  { label: "Recruiting", route: "recruiting", activeRoutes: [] },
  {
    label: "Team",
    route: "my-team",
    activeRoutes: [
      "roster",
      "rotation",
      "game-plan",
      "schemes",
      "practice-development"
    ]
  },
  {
    label: "Program",
    route: "program-overview",
    activeRoutes: [
      "staff",
      "nil-retention",
      "facilities",
      "finances-boosters",
      "schedule"
    ]
  },
  {
    label: "League",
    route: "league-overview",
    activeRoutes: [
      "programs",
      "program-detail",
      "scores",
      "standings",
      "rankings",
      "statistics",
      "national-tournament"
    ]
  },
  { label: "History", route: "history", activeRoutes: ["leaderboards"] },
  { label: "Settings", route: "settings", activeRoutes: [] }
];

function PreviewFlag(): React.JSX.Element {
  return (
    <span className="preview-flag">
      <span aria-hidden="true">◇</span>
      Preview
    </span>
  );
}

function StatusFlag({
  children,
  tone = "neutral"
}: {
  children: React.ReactNode;
  tone?: "neutral" | "info" | "warning" | "danger" | "success";
}): React.JSX.Element {
  return (
    <span className={`status-flag status-flag--${tone}`}>
      <span aria-hidden="true">
        {tone === "danger" || tone === "warning" ? "!" : "·"}
      </span>
      {children}
    </span>
  );
}

export function PageHeading({
  route,
  headingRef
}: {
  route: RouteId;
  headingRef: RefObject<HTMLHeadingElement | null>;
}): React.JSX.Element {
  const copy = routeCopy[route];
  return (
    <header className="route-heading">
      <div>
        <h1 ref={headingRef} tabIndex={-1}>
          {copy.title}
        </h1>
      </div>
      {route !== "nil-retention" && route !== "finances-boosters" && (
        <PreviewFlag />
      )}
    </header>
  );
}

export function ControlRoomOverview({
  state,
  validation,
  dispatch
}: {
  state: PreviewState;
  validation: RotationValidation;
  dispatch: Dispatch<PreviewAction>;
}): React.JSX.Element {
  const selectedProgram =
    programs.find((program) => program.id === state.selectedProgramId) ??
    programs[0]!;
  const selectedPlayer =
    roster.find((player) => player.id === state.selectedPlayerId) ?? roster[0]!;
  const assignedRotation = roster
    .map((player) => ({
      player,
      minutes: Number(state.rotationMinutes[player.id] ?? 0)
    }))
    .filter(({ minutes }) => Number.isFinite(minutes) && minutes > 0)
    .sort((left, right) => right.minutes - left.minutes)
    .slice(0, 5);

  return (
    <section aria-label="Management control overview" className="hud-overview">
      <article
        className={`hud-module${
          state.route === "new-dynasty" ? " hud-module--active" : ""
        }`}
      >
        <header>
          <span>01 / Dynasty dashboard</span>
          <StatusFlag tone="warning">Preview</StatusFlag>
        </header>
        <div className="hud-module__score">
          <strong>365</strong>
          <span>Division I programs</span>
        </div>
        <dl>
          <div>
            <dt>Control</dt>
            <dd>{state.dynastyMode === "program" ? "Program" : "Coach"}</dd>
          </div>
          <div>
            <dt>Seed</dt>
            <dd>{state.previewSeed}</dd>
          </div>
          <div>
            <dt>Generator</dt>
            <dd className="hud-state hud-state--warning">Offline</dd>
          </div>
        </dl>
        <button
          aria-current={state.route === "new-dynasty" ? "page" : undefined}
          onClick={() => dispatch({ type: "navigate", route: "new-dynasty" })}
          type="button"
        >
          Open universe setup
        </button>
      </article>

      <article
        className={`hud-module${
          state.route === "programs" ? " hud-module--active" : ""
        }`}
      >
        <header>
          <span>02 / Program directory</span>
          <StatusFlag tone="info">8 games</StatusFlag>
        </header>
        <div className="hud-module__identity">
          <span aria-hidden="true">
            {selectedProgram.shortName
              .split(" ")
              .map((word) => word[0])
              .join("")
              .slice(0, 2)}
          </span>
          <div>
            <strong>{selectedProgram.shortName}</strong>
            <small>{selectedProgram.conference}</small>
          </div>
        </div>
        <dl>
          <div>
            <dt>Region</dt>
            <dd>{selectedProgram.region}</dd>
          </div>
          <div>
            <dt>Prestige</dt>
            <dd>{selectedProgram.prestige}</dd>
          </div>
          <div>
            <dt>Roster</dt>
            <dd>{selectedProgram.rosterCount}</dd>
          </div>
        </dl>
        <button
          aria-current={state.route === "programs" ? "page" : undefined}
          onClick={() => dispatch({ type: "navigate", route: "programs" })}
          type="button"
        >
          Browse programs
        </button>
      </article>

      <article
        className={`hud-module${
          state.route === "roster" ? " hud-module--active" : ""
        }`}
      >
        <header>
          <span>03 / Roster overview</span>
          <StatusFlag tone="success">10 loaded</StatusFlag>
        </header>
        <div className="hud-module__identity">
          <span aria-hidden="true">{selectedPlayer.number}</span>
          <div>
            <strong>{selectedPlayer.name}</strong>
            <small>
              {selectedPlayer.position} · {selectedPlayer.archetype}
            </small>
          </div>
        </div>
        <dl>
          <div>
            <dt>Overall</dt>
            <dd>{selectedPlayer.overall}</dd>
          </div>
          <div>
            <dt>Class</dt>
            <dd>{selectedPlayer.classYear}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd
              className={`hud-state hud-state--${selectedPlayer.availability}`}
            >
              {selectedPlayer.availability}
            </dd>
          </div>
        </dl>
        <button
          aria-current={state.route === "roster" ? "page" : undefined}
          onClick={() => dispatch({ type: "navigate", route: "roster" })}
          type="button"
        >
          Inspect roster
        </button>
      </article>

      <article
        className={`hud-module${
          state.route === "rotation" ? " hud-module--active" : ""
        }`}
      >
        <header>
          <span>04 / Rotation monitor</span>
          <StatusFlag tone={validation.isValid ? "success" : "danger"}>
            {validation.isValid ? "Clear" : "Review"}
          </StatusFlag>
        </header>
        <div className="hud-module__score">
          <strong>{validation.totalMinutes}</strong>
          <span>of 200 minutes</span>
        </div>
        <div className="rotation-spark" aria-hidden="true">
          {assignedRotation.map(({ player, minutes }) => (
            <span
              key={player.id}
              style={{ height: `${Math.max(18, (minutes / 36) * 100)}%` }}
            />
          ))}
        </div>
        <dl>
          <div>
            <dt>Assigned</dt>
            <dd>{validation.assignedPlayers}</dd>
          </div>
          <div>
            <dt>Remaining</dt>
            <dd>{validation.remainingMinutes}</dd>
          </div>
          <div>
            <dt>Save</dt>
            <dd className="hud-state hud-state--warning">Unwired</dd>
          </div>
        </dl>
        <button
          aria-current={state.route === "rotation" ? "page" : undefined}
          onClick={() => dispatch({ type: "navigate", route: "rotation" })}
          type="button"
        >
          Edit rotation
        </button>
      </article>
    </section>
  );
}

interface HeaderActionBase {
  label: string;
  disabled?: boolean;
  onClick?: () => void;
}

type HeaderAction = HeaderActionBase &
  ({ kind: "primary" | "text"; icon?: never } | { kind: "icon"; icon: string });

interface HeaderTab {
  label: string;
  active?: boolean;
  route?: RouteId;
}

function tabId(route: RouteId, label: string): string {
  return `${route}-tab-${label.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-")}`;
}

function StandardPageHeader({
  route,
  headingRef,
  tabs,
  actions,
  onNavigate,
  weekDashboard,
  copyOverride
}: {
  route: RouteId;
  headingRef: RefObject<HTMLHeadingElement | null>;
  tabs: ReadonlyArray<HeaderTab>;
  actions: ReadonlyArray<HeaderAction>;
  onNavigate: (route: RouteId) => void;
  weekDashboard?: WeekDashboard | undefined;
  copyOverride?:
    { description: string; kicker: string; title: string } | undefined;
}): React.JSX.Element {
  const phone = usePhone();
  const selectedTab = tabs.find((tab) => tab.active);
  if (phone && route === "program-detail") {
    return (
      <h1
        className="sr-only"
        ref={headingRef}
        tabIndex={-1}
        id={tabId(route, selectedTab?.label ?? "Programs")}
      >
        Program detail
      </h1>
    );
  }
  if (
    phone &&
    (copyOverride === undefined || route === "live-game") &&
    route !== "week-dashboard"
  ) {
    const title =
      route === "finances-boosters"
        ? "Finances"
        : route === "rotation"
          ? "Rotation"
          : route === "my-team" || route === "roster"
            ? "Roster"
            : route === "schedule"
              ? "Schedule"
              : route === "live-game"
                ? (copyOverride?.title ?? "Game day")
                : route === "league-overview"
                  ? "League"
                  : route === "program-overview"
                    ? "Program"
                    : route === "programs"
                      ? "Programs"
                      : routeCopy[route].title;
    const showSections =
      tabs.length > 1 &&
      ![
        "my-team",
        "roster",
        "rotation",
        "live-game",
        "schedule",
        "inbox-news",
        "finances-boosters",
        "game-plan",
        "practice-development",
        "schemes"
      ].includes(route);
    return (
      <header className="phone-title">
        <h1
          ref={headingRef}
          tabIndex={-1}
          id={tabId(route, selectedTab?.label ?? title)}
        >
          {title}
        </h1>
        {showSections && (
          <select
            aria-label="Change section"
            value={route}
            onChange={(event) => {
              const target = tabs.find(
                (tab) => tab.route === event.target.value
              )?.route;
              if (target) onNavigate(target);
            }}
          >
            {tabs.map((tab) => (
              <option key={tab.label} value={tab.route ?? route}>
                {tab.label}
              </option>
            ))}
          </select>
        )}
        {actions.map((action) => (
          <button
            key={action.label}
            type="button"
            onClick={action.onClick}
            disabled={action.disabled}
          >
            {action.label}
          </button>
        ))}
      </header>
    );
  }
  const copy =
    copyOverride ??
    (route === "week-dashboard" && weekDashboard !== undefined
      ? authoritativeWeekDashboardRouteCopy(
          weekDashboard.program.shortName,
          weekDashboard.summary,
          weekDashboard.nextGame
        )
      : routeCopy[route]);

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    tab: HeaderTab
  ): void {
    if (
      (event.key === "Enter" || event.key === " ") &&
      tab.route !== undefined
    ) {
      event.preventDefault();
      onNavigate(tab.route);
      return;
    }
    if (
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowRight" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    const enabledTabs = Array.from(
      event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
        '[role="tab"]'
      ) ?? []
    );
    if (enabledTabs.length === 0) {
      return;
    }
    event.preventDefault();
    const currentEnabledIndex = enabledTabs.indexOf(event.currentTarget);
    const nextIndex =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? enabledTabs.length - 1
          : event.key === "ArrowRight"
            ? (currentEnabledIndex + 1) % enabledTabs.length
            : (currentEnabledIndex - 1 + enabledTabs.length) %
              enabledTabs.length;
    enabledTabs[nextIndex]?.focus();
  }

  return (
    <header className="workspace-heading">
      <div className="workspace-title">
        <h1 ref={headingRef} tabIndex={-1}>
          {copy.title}
        </h1>
        {copyOverride && (
          <p className="route-description">{copy.description}</p>
        )}
      </div>
      <div aria-label="Page actions" className="workspace-actions" role="group">
        {actions.map((action) => (
          <button
            aria-label={action.kind === "icon" ? action.label : undefined}
            className={
              action.kind === "primary"
                ? "button button--primary header-action header-action--primary"
                : action.kind === "icon"
                  ? "icon-button header-action header-action--icon"
                  : "text-button header-action header-action--text"
            }
            data-tooltip={action.kind === "icon" ? action.label : undefined}
            disabled={action.disabled}
            key={action.label}
            onClick={action.onClick}
            type="button"
          >
            {action.kind === "icon" ? (
              <NavigationIcon name={action.icon} />
            ) : (
              action.label
            )}
          </button>
        ))}
      </div>
      <nav
        aria-label={`${copy.title} sections`}
        className="page-tabs"
        role="tablist"
      >
        {tabs.map((tab) => (
          <button
            aria-controls={tab.active ? `${route}-tabpanel` : undefined}
            aria-selected={tab.active === true}
            className={tab.active ? "is-active" : undefined}
            id={tabId(route, tab.label)}
            key={tab.label}
            onClick={() =>
              tab.route === undefined ? undefined : onNavigate(tab.route)
            }
            onKeyDown={(event) => handleTabKeyDown(event, tab)}
            role="tab"
            tabIndex={tab.active ? 0 : -1}
            type="button"
          >
            {tab.label}
          </button>
        ))}
      </nav>
    </header>
  );
}

function openWeekDecision(
  dispatch: Dispatch<PreviewAction>,
  row: WeekDecision
) {
  if (row.playerId) dispatch({ type: "select-player", playerId: row.playerId });
  dispatch({ type: "navigate", route: row.route });
}

export function WeekDashboardView({
  dashboard,
  dispatch,
  availablePrograms = [],
  league,
  playerStatistics,
  programPrestige,
  onChooseGame,
  onQuickSim,
  quickSimBusy = false,
  onOpenSimMenu,
  phoneAdvance,
  updates,
  decisions,
  onOpenResult
}: ViewProps & {
  dashboard?: WeekDashboard;
  league?: LeagueSnapshotView | undefined;
  availablePrograms?: ProgramView[] | undefined;
  playerStatistics?: PlayerSeasonStatisticsView | undefined;
  programPrestige?: number | undefined;
  updates?: ReturnType<typeof useHomeUpdates>;
  decisions?: WeekDecision[] | undefined;
  phoneAdvance?:
    | {
        label: string;
        busy: boolean;
        error?: string | undefined;
        advance: () => void;
      }
    | undefined;
  onChooseGame?: ((gameId: string) => void) | undefined;
  onQuickSim?: (() => void) | undefined;
  quickSimBusy?: boolean | undefined;
  onOpenSimMenu?: (() => void) | undefined;
  onOpenResult?: ((gameId: string) => Promise<void> | void) | undefined;
}): React.JSX.Element {
  const [openingRecapId, setOpeningRecapId] = useState<string>();
  const go = (route: RouteId) => dispatch({ type: "navigate", route });
  if (!dashboard) {
    return (
      <div className="today-preview">
        <DemoSeasonProgressionPanel onOpenSchedule={() => go("schedule")} />
        <h2>At #18 Lakehurst Tech</h2>
        <h3>Weekly checklist · 2 required</h3>
        <p>
          Advance is blocked until you review the minutes restriction and
          recruiting visits.
        </p>
        <button className="button" onClick={() => go("rotation")} type="button">
          Review rotation
        </button>
        <button
          className="button"
          onClick={() => go("recruiting")}
          type="button"
        >
          Recruiting updates
        </button>
        <h3>Program pulse</h3>
        <p>
          Top performers · Andrés Reyes, 18 points off the bench at Iron Range
        </p>
        <button className="button" onClick={() => go("schedule")} type="button">
          Team results &amp; schedule
        </button>
        <h3>Around the association</h3>
        <button className="button" onClick={() => go("rankings")} type="button">
          National movement
        </button>
      </div>
    );
  }
  const { program, nextGame, upcomingGames, recentGames } = dashboard;
  const postseason = postseasonContext(dashboard);
  const due =
    nextGame !== undefined &&
    dashboard.advanceBlockedByGameId === nextGame.gameId;
  const opponent = availablePrograms.find(
    (item) => item.id === nextGame?.opponentProgramId
  );
  const theirRecord = league?.conferences
    .flatMap((item) => item.entries)
    .find((item) => item.programId === nextGame?.opponentProgramId);
  const conference = league?.conferences.find(
    (item) => item.conferenceId === program.conferenceId
  );
  const arena =
    nextGame?.venue === "home"
      ? program.arenaName
      : nextGame?.venue === "away"
        ? opponent?.arenaName
        : "Neutral court";
  const upcoming = nextGame
    ? [
        nextGame,
        ...upcomingGames.filter((item) => item.gameId !== nextGame.gameId)
      ]
    : upcomingGames;
  const finals = recentGames.filter((game) => game.status === "final");
  const latestFinal = finals[0];

  async function openResult(gameId: string) {
    if (!onOpenResult || openingRecapId !== undefined) return;
    setOpeningRecapId(gameId);
    try {
      await onOpenResult(gameId);
    } finally {
      setOpeningRecapId(undefined);
    }
  }
  const resultLabel = (game: WeekDashboard["recentGames"][number]) =>
    `Open ${formatDashboardResult(game)} ${game.venue === "away" ? "at" : "versus"} ${game.opponentName} box score`;
  const poll = pollReminder(dashboard, updates);
  const newFinalId = updates?.newFinal ? updates.finalId : undefined;
  const actions =
    decisions ?? coachingWeek(dashboard, !!phoneAdvance, "unknown");
  const attention = actions.filter((item) => item.attention);
  const routine = actions.filter((item) => !item.attention);
  const dueGame =
    dashboard.resumableGame?.gameId === nextGame?.gameId && !!nextGame;
  const gameAction = dueGame
    ? "Resume game"
    : phoneAdvance || due
      ? "Choose how to play"
      : "Open game preview";
  const startOfWeek = seasonWeekStart(
    dashboard.calendarDay ?? dashboard.summary.day
  );
  const topFiveHighlights =
    playerStatistics && playerStatistics.players.length > 0
      ? programTopFiveHighlights(playerStatistics, program.id, league).slice(
          0,
          5
        )
      : [];
  const weekRow = (row: WeekDecision) => (
    <button
      key={row.playerId ?? row.route}
      type="button"
      className="week-action"
      onClick={() => openWeekDecision(dispatch, row)}
    >
      <span>
        <strong>{row.title}</strong>
        <small>{row.detail}</small>
      </span>
      <span aria-hidden="true">›</span>
    </button>
  );
  return (
    <div className="today">
      {!dashboard.offseasonReview && (
        <div className="today-main">
          <section aria-label="Next game" className="next-game-panel">
            {nextGame ? (
              <>
                <header>
                  <h2>{postseason ?? (due ? "Game day" : "Next game")}</h2>
                  <span>
                    {nextGame.dateLabel ?? `Day ${nextGame.day}`} ·{" "}
                    {nextGame.venue === "home"
                      ? "Home"
                      : nextGame.venue === "away"
                        ? "Away"
                        : "Neutral"}
                    {arena && nextGame.venue !== "neutral" ? ` · ${arena}` : ""}
                  </span>
                </header>
                <div className="fixture-pair">
                  <div>
                    <ProgramMark
                      decorative
                      displayName={program.locationName}
                      programId={program.id}
                    />
                    <strong>
                      <button
                        className="home-scout"
                        type="button"
                        aria-label={`Open ${program.displayName} program`}
                        onClick={() =>
                          dispatch({
                            type: "open-program-detail",
                            programId: program.id,
                            returnRoute: "week-dashboard"
                          })
                        }
                      >
                        {dashboard.rank ? `#${dashboard.rank} ` : ""}
                        {program.shortName}
                      </button>
                    </strong>
                    <span>
                      {dashboard.wins}–{dashboard.losses} ·{" "}
                      {dashboard.conferenceWins}–{dashboard.conferenceLosses}{" "}
                      conf.
                    </span>
                    {programPrestige !== undefined && (
                      <span className="today-prestige">
                        {formatPrestigeSummary(programPrestige)}
                      </span>
                    )}
                  </div>
                  <span>{nextGame.venue === "away" ? "at" : "vs"}</span>
                  <div>
                    <ProgramMark
                      decorative
                      displayName={
                        opponent?.locationName ?? nextGame.opponentName
                      }
                      programId={nextGame.opponentProgramId}
                    />
                    <strong>
                      {opponent ? (
                        <button
                          className="home-scout"
                          type="button"
                          aria-label={"Scout " + nextGame.opponentName}
                          onClick={() =>
                            dispatch({
                              type: "open-program-detail",
                              programId: opponent.id,
                              returnRoute: "week-dashboard"
                            })
                          }
                        >
                          {nextGame.opponentName}
                        </button>
                      ) : (
                        nextGame.opponentName
                      )}
                    </strong>
                    <span>
                      {theirRecord
                        ? `${theirRecord.wins}–${theirRecord.losses} · ${theirRecord.conferenceWins}–${theirRecord.conferenceLosses} conf.`
                        : opponent?.conferenceName}
                    </span>
                  </div>
                </div>
                {attention.length > 0 && (
                  <section
                    aria-label="Needs attention"
                    className="week-attention"
                  >
                    <h3>
                      {due || dueGame ? "Needs attention" : "Before advancing"}
                    </h3>
                    {attention.map(weekRow)}
                  </section>
                )}
                <div className="next-game-panel__actions">
                  {phoneAdvance && !due && !dueGame ? (
                    <button
                      type="button"
                      className="button button--primary"
                      disabled={phoneAdvance.busy || quickSimBusy}
                      onClick={phoneAdvance.advance}
                    >
                      {phoneAdvance.label}
                    </button>
                  ) : (
                    <button
                      aria-label={`${gameAction} · ${nextGame.opponentName} · ${nextGame.dateLabel ?? "Day " + nextGame.day}`}
                      className="button button--primary"
                      disabled={!onChooseGame || quickSimBusy}
                      onClick={() => onChooseGame?.(nextGame.gameId)}
                      type="button"
                    >
                      <NavigationIcon name="live-game" />
                      {gameAction}
                    </button>
                  )}
                  {!dueGame && onQuickSim && (
                    <button
                      type="button"
                      className="button button--secondary today-sim-action"
                      aria-busy={quickSimBusy || undefined}
                      disabled={quickSimBusy || Boolean(phoneAdvance?.busy)}
                      onClick={onQuickSim}
                    >
                      {quickSimBusy ? "Simulating…" : "Quick Sim"}
                    </button>
                  )}
                  {!dueGame && onOpenSimMenu && (
                    <button
                      type="button"
                      className="button button--secondary today-sim-action"
                      disabled={quickSimBusy || Boolean(phoneAdvance?.busy)}
                      onClick={onOpenSimMenu}
                    >
                      Sim…
                    </button>
                  )}
                  <button
                    className="button button--secondary"
                    onClick={() => go("game-plan")}
                    type="button"
                  >
                    Review game plan
                  </button>
                </div>
              </>
            ) : latestFinal ? (
              <>
                <header>
                  <h2>Latest final</h2>
                  <span>
                    {latestFinal.dateLabel ?? `Day ${latestFinal.day}`}
                  </span>
                </header>
                <h3>
                  {formatDashboardResult(latestFinal)}{" "}
                  {latestFinal.venue === "away" ? "at" : "vs"}{" "}
                  {latestFinal.opponentName}
                </h3>
                <p>Advance to the next tournament matchup or season review.</p>
                {attention.map(weekRow)}
                <div className="next-game-panel__actions">
                  {phoneAdvance && (
                    <button
                      type="button"
                      className="button button--primary"
                      disabled={phoneAdvance.busy}
                      onClick={phoneAdvance.advance}
                    >
                      {phoneAdvance.busy
                        ? phoneAdvance.label
                        : "Continue postseason"}
                    </button>
                  )}
                  <button
                    className={
                      phoneAdvance ? "week-box-link" : "button button--primary"
                    }
                    disabled={!onOpenResult || !!openingRecapId}
                    onClick={() => void openResult(latestFinal.gameId)}
                    type="button"
                  >
                    Latest box score
                  </button>
                  <button
                    className="button button--secondary"
                    onClick={() => go("schedule")}
                    type="button"
                  >
                    View all results
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2>No scheduled game</h2>
                <p>Review the season schedule or continue with your team.</p>
                {phoneAdvance && (
                  <button
                    type="button"
                    className="button button--primary"
                    disabled={phoneAdvance.busy}
                    onClick={phoneAdvance.advance}
                  >
                    {phoneAdvance.label}
                  </button>
                )}
              </>
            )}
            {phoneAdvance?.error && <p role="alert">{phoneAdvance.error}</p>}
          </section>
          <section
            className="coaching-week"
            aria-labelledby="weekly-checklist-title"
          >
            <header>
              <h2 id="weekly-checklist-title">
                This week{" "}
                <small>
                  {slateDate(startOfWeek, dashboard.summary.seasonYear)} –{" "}
                  {slateDate(startOfWeek + 6, dashboard.summary.seasonYear)}
                </small>
              </h2>
              <button type="button" onClick={() => go("inbox-news")}>
                Inbox →
              </button>
            </header>
            {!nextGame && !latestFinal && attention.map(weekRow)}
            {routine.map(weekRow)}
            {updates?.newFinal && latestFinal && nextGame && onOpenResult && (
              <button
                className="week-action"
                type="button"
                disabled={!!openingRecapId}
                onClick={() => void openResult(latestFinal.gameId)}
              >
                <span>
                  <strong>
                    New final · {formatDashboardResult(latestFinal)}
                  </strong>
                  <small>{latestFinal.opponentName} · Open box score</small>
                </span>
                <span aria-hidden="true">›</span>
              </button>
            )}
            {poll &&
              weekRow({
                route: "rankings",
                title: poll.title,
                detail: poll.detail,
                attention: false,
                state: ""
              })}
            {topFiveHighlights.length > 0 && (
              <section
                aria-labelledby="home-awards-title"
                className="today-awards"
              >
                <header>
                  <h3 id="home-awards-title">Award &amp; leader watch</h3>
                  <button type="button" onClick={() => go("statistics")}>
                    Leaders &amp; Awards →
                  </button>
                </header>
                <div className="today-awards__list">
                  {topFiveHighlights.map((highlight) => (
                    <button
                      key={`${highlight.playerId}-${highlight.categoryLabel}`}
                      type="button"
                      className="week-action"
                      onClick={() => go("statistics")}
                    >
                      <span>
                        <strong>
                          <span className="today-awards__rank">
                            #{highlight.rank}
                          </span>{" "}
                          {highlight.playerName}
                        </strong>
                        <small>
                          {highlight.categoryLabel} · {highlight.statLine}
                        </small>
                      </span>
                      <span aria-hidden="true">›</span>
                    </button>
                  ))}
                </div>
              </section>
            )}
            <nav className="week-shortcuts" aria-label="Team">
              <button type="button" onClick={() => go("my-team")}>
                Roster
              </button>
              {!actions.some((row) => row.route === "rotation") && (
                <button type="button" onClick={() => go("rotation")}>
                  Rotation
                </button>
              )}
              {!actions.some((row) => row.route === "practice-development") && (
                <button
                  type="button"
                  onClick={() => go("practice-development")}
                >
                  Practice
                </button>
              )}
              <button type="button" onClick={() => go("statistics")}>
                Leaders &amp; Awards
              </button>
              {phoneAdvance && nextGame && (
                <button type="button" onClick={() => go("game-plan")}>
                  Game plan
                </button>
              )}
            </nav>
          </section>
        </div>
      )}
      <div className="today-side">
        <section aria-labelledby="results-schedule-title">
          <header>
            <h2 id="results-schedule-title">
              {phoneAdvance ? "Schedule" : "Team results & schedule"}
            </h2>
            <button
              type="button"
              aria-label="Full team schedule"
              onClick={() => go("schedule")}
            >
              {phoneAdvance ? "View all" : "Full schedule →"}
            </button>
          </header>
          <div className="week-list" role="region" aria-label="Season timeline">
            {finals
              .slice(0, 3)
              .reverse()
              .map((game) => (
                <button
                  key={game.gameId}
                  aria-label={
                    newFinalId === game.gameId
                      ? "New final · " + resultLabel(game)
                      : resultLabel(game)
                  }
                  type="button"
                  onClick={() => void openResult(game.gameId)}
                  disabled={!onOpenResult || !!openingRecapId}
                >
                  <span>{game.dateLabel ?? `Day ${game.day}`}</span>
                  <ProgramMark
                    decorative
                    displayName={game.opponentName}
                    programId={game.opponentProgramId}
                  />
                  <strong>{game.opponentName}</strong>
                  <span>
                    {formatDashboardResult(game)}
                    <small
                      className={
                        newFinalId === game.gameId ? "new-final" : undefined
                      }
                    >
                      {openingRecapId === game.gameId
                        ? "Opening…"
                        : newFinalId === game.gameId
                          ? "New · Box score"
                          : "Final · Open box score"}
                    </small>
                  </span>
                </button>
              ))}
            {upcoming.slice(0, 6).map((game) => (
              <button
                aria-label={`Open Day ${game.day} ${game.opponentName} game preview`}
                aria-current={
                  game.gameId === nextGame?.gameId ? "date" : undefined
                }
                key={game.gameId}
                type="button"
                onClick={() => onChooseGame?.(game.gameId)}
                disabled={!onChooseGame}
              >
                <span>{game.dateLabel ?? `Day ${game.day}`}</span>
                <ProgramMark
                  decorative
                  displayName={game.opponentName}
                  programId={game.opponentProgramId}
                />
                <strong>{game.opponentName}</strong>
                <span>{game.venue}</span>
              </button>
            ))}
            {!finals.length && !upcoming.length && (
              <p>No games on the schedule yet.</p>
            )}
          </div>
        </section>
        {!phoneAdvance && conference && (
          <section
            className="today-standings"
            aria-label="Conference standings"
          >
            <header>
              <h2>
                <ConferenceMark
                  conferenceId={conference.conferenceId}
                  name={conference.conferenceName}
                />
                {conference.conferenceName}
              </h2>
              <button type="button" onClick={() => go("standings")}>
                Standings →
              </button>
            </header>
            <table>
              <thead>
                <tr>
                  <th>Team</th>
                  <th>Conf</th>
                  <th>Regular season</th>
                </tr>
              </thead>
              <tbody>
                {conference.entries
                  .filter(
                    (item, index) => index < 5 || item.programId === program.id
                  )
                  .map((item) => {
                    const school = availablePrograms.find(
                      (entry) => entry.id === item.programId
                    );
                    const owned = item.programId === program.id;
                    if (!school && !owned) return null;
                    return (
                      <tr
                        key={item.programId}
                        className={owned ? "is-user-affiliated" : undefined}
                      >
                        <th scope="row">
                          <button
                            type="button"
                            className="today-standings__school"
                            aria-label={`Open ${school?.displayName ?? program.displayName} program`}
                            onClick={() =>
                              dispatch({
                                type: "open-program-detail",
                                programId: item.programId,
                                returnRoute: "week-dashboard"
                              })
                            }
                          >
                            <ProgramMark
                              decorative
                              displayName={
                                school?.displayName ?? program.displayName
                              }
                              programId={item.programId}
                            />
                            <span>
                              {school?.shortName ?? program.shortName}{" "}
                              {owned && <small>Your team</small>}
                            </span>
                          </button>
                        </th>
                        <td>
                          {item.conferenceWins}–{item.conferenceLosses}
                        </td>
                        <td>
                          {item.wins}–{item.losses}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </section>
        )}
      </div>
    </div>
  );
}

const moraleByPlayer = [88, 72, 84, 91, 79, 76, 68, 81, 64, 73] as const;
const chemistryByPlayer = [92, 86, 88, 82, 79, 74, 68, 77, 61, 66] as const;
const nilByPlayer = [620, 410, 480, 350, 300, 90, 55, 140, 75, 60] as const;

interface TeamRosterRow {
  player: PlayerPreview;
  minutes: number;
}

interface MinuteChange {
  message: string;
  targetId: string;
  redistributedIds: ReadonlyArray<string>;
}

export interface AuthoritativeRotationDraft {
  assignments: RotationAssignmentInput[];
  key: string;
  minutes: Record<string, number>;
}

export function myTeamRotationDraftKey(
  programRoster: ProgramRosterView
): string {
  return `${programRoster.program.id}:${programRoster.basketballRevision}`;
}

export function myTeamDepthPriority(index: number): number {
  return index + 1;
}

export function rosterKeyboardTargetIndex(
  currentIndex: number,
  rosterLength: number,
  key: "ArrowDown" | "ArrowUp" | "End" | "Home"
): number {
  if (rosterLength <= 0) return -1;
  if (key === "Home") return 0;
  if (key === "End") return rosterLength - 1;
  return key === "ArrowDown"
    ? (currentIndex + 1) % rosterLength
    : (currentIndex - 1 + rosterLength) % rosterLength;
}

export function currentMyTeamRotationDraft(
  draft: AuthoritativeRotationDraft | undefined,
  programRoster: ProgramRosterView | undefined
): AuthoritativeRotationDraft | undefined {
  return draft !== undefined &&
    programRoster !== undefined &&
    draft.key === myTeamRotationDraftKey(programRoster)
    ? draft
    : undefined;
}

export function deriveAuthoritativeStarterIds(
  programRoster: ProgramRosterView
): ReadonlyArray<string> {
  if (programRoster.coaching) return programRoster.coaching.starters;
  const eligible = new Set(
    programRoster.players.filter(available).map((player) => player.id)
  );
  return defaultStarters(
    programRoster.assignments.filter((a) => eligible.has(a.playerId))
  );
}

function starterSlots(programRoster: ProgramRosterView) {
  return new Map(
    deriveAuthoritativeStarterIds(programRoster).map((id, index) => [
      id,
      positionLabel(ROTATION_POSITION_ORDER[index]!)
    ])
  );
}

function moraleLabel(score: number): string {
  return score >= 85 ? "High" : score >= 72 ? "Good" : "Watch";
}

export function MyTeamView({
  state,
  dispatch,
  dashboard,
  statistics,
  authoritativeRoster
}: ViewProps & {
  dashboard?: WeekDashboard | undefined;
  statistics?: PlayerSeasonStatisticsView | undefined;
  authoritativeRoster?: ProgramRosterView;
  onSaveRotation?: (assignments: RotationAssignmentInput[]) => Promise<void>;
}): React.JSX.Element {
  const phone = usePhone();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [rosterFilter, setRosterFilter] = useState<
    "all" | "guards" | "wings" | "bigs" | "available" | "review"
  >("all");
  type RosterColumn = "name" | "overall" | "minutes";
  const [rosterSort, setRosterSort] = useState<{
    key: RosterColumn;
    ascending: boolean;
  }>();
  function sortHeading(key: RosterColumn, label: string) {
    const active = rosterSort?.key === key;
    return (
      <th
        scope="col"
        aria-sort={
          active
            ? rosterSort.ascending
              ? "ascending"
              : "descending"
            : undefined
        }
      >
        <button
          type="button"
          onClick={() =>
            setRosterSort({
              key,
              ascending: active ? !rosterSort.ascending : key === "name"
            })
          }
        >
          {label}
          {active && (
            <span aria-hidden="true">{rosterSort.ascending ? "↑" : "↓"}</span>
          )}
        </button>
      </th>
    );
  }
  const lastDrawerTriggerRef = useRef<HTMLButtonElement | null>(null);
  const rosterButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const authoritativeMinutes = Object.fromEntries(
    authoritativeRoster?.players.map((player) => {
      const assignment = authoritativeRoster.assignments.find(
        (item) => item.playerId === player.id
      );
      return [player.id, assignment?.totalMinutes ?? 0];
    }) ?? []
  );
  const teamRoster: PlayerPreview[] =
    authoritativeRoster?.players.map((player) => {
      const availability =
        !player.canCompete ||
        player.eligibility !== "eligible" ||
        player.availability === "out"
          ? "ineligible"
          : player.availability === "limited"
            ? "limited"
            : "eligible";
      const assignment = authoritativeRoster.assignments.find(
        (item) => item.playerId === player.id
      );
      return {
        id: player.id,
        number: player.jerseyNumber,
        name: `${player.firstName} ${player.lastName}`,
        position: positionLabel(player.primaryPosition),
        classYear: classYearLabel(player.classYear),
        height: `${Math.floor(player.heightInches / 12)}′${player.heightInches % 12}″`,
        hometown: "",
        overall: player.overall,
        archetype: "",
        role:
          availability === "ineligible"
            ? "Unavailable"
            : (assignment?.totalMinutes ?? 0) > 0
              ? "Rotation"
              : "Depth",
        availability,
        availabilityLabel: rosterAvailabilityLabel(player),
        maxMinutes:
          availability === "limited"
            ? (authoritativeMinutes[player.id] ?? 0)
            : availability === "ineligible"
              ? 0
              : 40,
        skills: [["Overall", player.overall]],
        tendencies: []
      };
    }) ?? roster;
  const teamMinutes: Record<string, number> =
    authoritativeRoster === undefined
      ? Object.fromEntries(
          teamRoster.map((player) => [
            player.id,
            Number(state.rotationMinutes[player.id] ?? 0)
          ])
        )
      : authoritativeMinutes;
  const availableCount = teamRoster.filter(
    (player) => player.availability === "eligible"
  ).length;
  const reviewCount = teamRoster.length - availableCount;
  const selectedPlayer =
    teamRoster.find((player) => player.id === state.selectedPlayerId) ??
    teamRoster[0]!;
  const selectedIndex = teamRoster.findIndex(
    (player) => player.id === selectedPlayer.id
  );
  const selectedAuthoritativePlayer = authoritativeRoster?.players.find(
    (player) => player.id === selectedPlayer.id
  );
  const teamColors = authoritativeRoster && {
    primary: authoritativeRoster.program.primaryColor,
    secondary: authoritativeRoster.program.secondaryColor
  };
  const selectedSeason =
    authoritativeRoster &&
    rosterSeasonLine(authoritativeRoster, selectedPlayer.id, statistics);
  const rosterRows: TeamRosterRow[] = teamRoster.map((player) => ({
    player,
    minutes: teamMinutes[player.id] ?? 0
  }));
  const slots = authoritativeRoster
    ? starterSlots(authoritativeRoster)
    : undefined;
  const stableStarterIds = new Set(
    authoritativeRoster === undefined
      ? teamRoster
          .filter((player) => player.availability !== "ineligible")
          .slice(0, 5)
          .map((player) => player.id)
      : slots?.keys()
  );
  const startingFive = rosterRows.filter(({ player }) =>
    stableStarterIds.has(player.id)
  );
  const rosterLedgerRows = rosterRows
    .map((row) => ({
      ...row,
      group: rosterGroup(row, stableStarterIds)
    }))
    .filter(({ player }) => {
      if (rosterFilter === "all") return true;
      if (rosterFilter === "available") {
        return player.availability === "eligible";
      }
      if (rosterFilter === "review") {
        return player.availability !== "eligible";
      }
      if (rosterFilter === "guards") {
        return player.position === "PG" || player.position === "SG";
      }
      if (rosterFilter === "wings") {
        return player.position === "SG" || player.position === "SF";
      }
      return player.position === "PF" || player.position === "C";
    })
    .toSorted((left, right) => {
      if (!rosterSort) {
        return (
          rosterGroups.indexOf(left.group) -
            rosterGroups.indexOf(right.group) || compareLineup(left, right)
        );
      }
      const difference =
        rosterSort.key === "name"
          ? left.player.name.localeCompare(right.player.name)
          : rosterSort.key === "overall"
            ? left.player.overall - right.player.overall
            : left.minutes - right.minutes;
      return (
        difference * (rosterSort.ascending ? 1 : -1) ||
        compareLineup(left, right)
      );
    });
  const depthLabels = {
    Starters: "Starter",
    Bench: "Bench",
    Reserves: "Reserve",
    Unavailable: "Unavailable"
  };
  const selectedDepthRole =
    depthLabels[rosterGroup(rosterRows[selectedIndex]!, stableStarterIds)];
  const totalMinutes = rosterRows.reduce(
    (total, player) => total + player.minutes,
    0
  );
  const starterMinutes = startingFive.reduce(
    (total, player) => total + player.minutes,
    0
  );
  function openPlayerDrawer(
    playerId: string,
    trigger: HTMLButtonElement
  ): void {
    lastDrawerTriggerRef.current = trigger;
    dispatch({ type: "select-player", playerId });
    setDrawerOpen(true);
  }

  function closePlayerDrawer(): void {
    setDrawerOpen(false);
  }

  function handleRosterIdentityKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    playerId: string
  ): void {
    if (
      event.key !== "ArrowDown" &&
      event.key !== "ArrowUp" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    event.preventDefault();
    const visiblePlayers = rosterLedgerRows.map(({ player }) => player);
    const currentIndex = visiblePlayers.findIndex(
      (player) => player.id === playerId
    );
    const targetIndex = rosterKeyboardTargetIndex(
      currentIndex,
      visiblePlayers.length,
      event.key
    );
    const target = visiblePlayers[targetIndex];
    if (target === undefined) return;
    dispatch({ type: "select-player", playerId: target.id });
    rosterButtonRefs.current.get(target.id)?.focus();
  }

  return (
    <>
      <div
        className={`my-team-layout team-command-layout${
          drawerOpen ? "" : " is-drawer-closed"
        }`}
        data-my-team-view
      >
        {phone ? (
          <PhoneRoster
            rows={rosterRows}
            colors={teamColors}
            starters={stableStarterIds}
            slots={slots}
            statistics={
              statistics?.scope === "current" &&
              statistics.season === authoritativeRoster?.summary.seasonYear
                ? statistics.players.filter(
                    (row) =>
                      row.program.programId === authoritativeRoster?.program.id
                  )
                : []
            }
            open={openPlayerDrawer}
            edit={() => dispatch({ type: "navigate", route: "rotation" })}
          />
        ) : (
          <section aria-label="Roster overview" className="team-command-center">
            <p className="sr-only" id="roster-identity-keyboard-help">
              Use Up and Down Arrow to move between players, Home for the first
              player, End for the last player, and Enter to open the selected
              player.
            </p>

            <header className="roster-ledger-header">
              <div>
                <h2 id="roster-ledger-title">Personnel ledger</h2>
                <p className="sr-only">
                  Select a player for their profile. Sort by name, OVR or
                  minutes.
                </p>
              </div>
              <dl className="roster-ledger-summary">
                <div>
                  <dt>Players</dt>
                  <dd>{teamRoster.length}</dd>
                </div>
                <div>
                  <dt>Available</dt>
                  <dd>{availableCount}</dd>
                </div>
                <div>
                  <dt>Status review</dt>
                  <dd>{reviewCount}</dd>
                </div>
                <div>
                  <dt>Minutes</dt>
                  <dd>{totalMinutes}/200</dd>
                </div>
              </dl>
            </header>

            <PhoneFilters
              label={
                rosterFilter === "all"
                  ? "Filter and sort"
                  : `Filter and sort · ${rosterFilter}`
              }
            >
              <div className="roster-ledger-toolbar">
                <div
                  aria-label="Filter roster"
                  className="roster-filter"
                  role="group"
                >
                  {(
                    [
                      ["all", "All"],
                      ["guards", "Guards"],
                      ["wings", "Wings"],
                      ["bigs", "Bigs"],
                      ["available", "Available"],
                      ["review", "Status review"]
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      aria-pressed={rosterFilter === value}
                      className={
                        rosterFilter === value ? "is-active" : undefined
                      }
                      key={value}
                      onClick={() => setRosterFilter(value)}
                      type="button"
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {rosterSort && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setRosterSort(undefined)}
                  >
                    Show lineup
                  </button>
                )}
              </div>
            </PhoneFilters>
            <div className="roster-ledger-scroll">
              <table
                aria-labelledby="roster-ledger-title"
                className="roster-ledger-table"
              >
                <caption className="sr-only">
                  Roster with depth role, availability, ratings, and saved
                  rotation minutes
                </caption>
                <thead>
                  <tr>
                    {sortHeading("name", "Player")}
                    <th scope="col">Pos</th>
                    <th scope="col">Class</th>
                    <th scope="col">Depth role</th>
                    <th scope="col">Availability</th>
                    {sortHeading("overall", "OVR")}
                    {sortHeading("minutes", "Minutes")}
                  </tr>
                </thead>
                <tbody>
                  {!rosterLedgerRows.length && (
                    <tr>
                      <td colSpan={7}>
                        No players match this filter. Choose All to see the
                        roster.
                      </td>
                    </tr>
                  )}
                  {rosterLedgerRows.map(({ group, minutes, player }, index) => {
                    const depthRole = depthLabels[group];
                    const startsGroup =
                      !rosterSort &&
                      group !== rosterLedgerRows[index - 1]?.group;
                    const selected = player.id === selectedPlayer.id;
                    return (
                      <tr
                        className={selected ? "is-selected" : undefined}
                        data-lineup-group={startsGroup ? group : undefined}
                        key={player.id}
                      >
                        <th scope="row">
                          <button
                            aria-controls="player-detail-drawer"
                            aria-current={selected ? "true" : undefined}
                            aria-describedby="roster-identity-keyboard-help"
                            aria-expanded={drawerOpen && selected}
                            className="roster-player-button"
                            onClick={(event) =>
                              openPlayerDrawer(player.id, event.currentTarget)
                            }
                            onKeyDown={(event) =>
                              handleRosterIdentityKeyDown(event, player.id)
                            }
                            ref={(element) => {
                              if (element === null) {
                                rosterButtonRefs.current.delete(player.id);
                              } else {
                                rosterButtonRefs.current.set(
                                  player.id,
                                  element
                                );
                              }
                            }}
                            type="button"
                          >
                            <PlayerIdentity
                              appearance={player.appearance}
                              badge={player.number}
                              colors={teamColors}
                              identityKey={player.id}
                              name={player.name}
                              variant="row"
                            />
                          </button>
                        </th>
                        <td>{player.position}</td>
                        <td>{player.classYear}</td>
                        <td>
                          <span
                            className={`depth-role depth-role--${depthRole.toLowerCase()}`}
                          >
                            {depthRole}
                          </span>
                        </td>
                        <td>{player.availabilityLabel}</td>
                        <td>
                          <RatingBadge value={player.overall} />
                        </td>
                        <td>
                          <span
                            aria-label={`${player.name}, ${minutes} assigned minutes`}
                            className="rotation-minute-read"
                          >
                            <strong>{minutes}</strong>
                            <small>min</small>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <footer className="team-command-actions team-command-actions--roster">
              <div className="team-command-actions__impact">
                <span className="section-kicker">Rotation snapshot</span>
                <strong>
                  {totalMinutes}/200 assigned · {starterMinutes} starter minutes
                </strong>
                <small>
                  This roster is read-only. Edit starters, minutes and groups in
                  Rotation.
                </small>
              </div>
              <button
                className="button button--secondary"
                onClick={() =>
                  dispatch({ type: "navigate", route: "rotation" })
                }
                type="button"
              >
                Open Rotation editor
              </button>
            </footer>
          </section>
        )}
        {drawerOpen &&
          phone &&
          selectedAuthoritativePlayer &&
          authoritativeRoster && (
            <RosterProfile
              roster={authoritativeRoster}
              dashboard={dashboard}
              statistics={statistics}
              playerId={selectedPlayer.id}
              onClose={closePlayerDrawer}
              bio={{
                number: selectedPlayer.number,
                year: selectedPlayer.classYear,
                height: selectedPlayer.height,
                weight: selectedAuthoritativePlayer.weightPounds,
                role: selectedDepthRole,
                minutes: teamMinutes[selectedPlayer.id] ?? 0,
                status: rosterAvailabilityValueLabel(
                  selectedAuthoritativePlayer.availability
                ),
                eligibility: rosterEligibilityValueLabel(
                  selectedAuthoritativePlayer.eligibility
                ),
                positions: [
                  selectedAuthoritativePlayer.primaryPosition,
                  ...selectedAuthoritativePlayer.secondaryPositions
                ]
                  .map(positionLabel)
                  .join(" / "),
                overall: selectedPlayer.overall
              }}
            />
          )}
        {drawerOpen && (!phone || !selectedAuthoritativePlayer) && (
          <PlayerDossierOverlay
            dialogId="player-detail-drawer"
            identity={{
              appearance: selectedPlayer.appearance,
              badge: selectedPlayer.number,
              colors: teamColors,
              classYear: selectedPlayer.classYear,
              identityKey: selectedPlayer.id,
              name: selectedPlayer.name,
              overall: selectedPlayer.overall,
              position: selectedPlayer.position,
              status: selectedPlayer.availabilityLabel
            }}
            onClose={closePlayerDrawer}
            returnFocusTo={lastDrawerTriggerRef.current}
          >
            {selectedAuthoritativePlayer === undefined ? (
              <>
                <dl className="drawer-summary">
                  <div>
                    <dt>Role</dt>
                    <dd>{selectedPlayer.role}</dd>
                  </div>
                  <div>
                    <dt>Morale</dt>
                    <dd>
                      {moraleLabel(moraleByPlayer[selectedIndex] ?? 70)} ·{" "}
                      {moraleByPlayer[selectedIndex] ?? 70}
                    </dd>
                  </div>
                  <div>
                    <dt>Chemistry</dt>
                    <dd>{chemistryByPlayer[selectedIndex] ?? 70} / 100</dd>
                  </div>
                  <div>
                    <dt>NIL estimate</dt>
                    <dd>${nilByPlayer[selectedIndex] ?? 0}K</dd>
                  </div>
                </dl>
                <section
                  aria-label="Player archetype"
                  className="drawer-development"
                >
                  <strong>{selectedPlayer.archetype}</strong>
                </section>
              </>
            ) : (
              <>
                <dl className="drawer-summary">
                  <div>
                    <dt>Depth role</dt>
                    <dd>{selectedDepthRole}</dd>
                  </div>
                  <div>
                    <dt>Assigned</dt>
                    <dd>{teamMinutes[selectedPlayer.id] ?? 0} minutes</dd>
                  </div>
                  <div>
                    <dt>Size</dt>
                    <dd>
                      {selectedPlayer.height} ·{" "}
                      {selectedAuthoritativePlayer.weightPounds} lb
                    </dd>
                  </div>
                  <div>
                    <dt>Availability</dt>
                    <dd>
                      {rosterAvailabilityValueLabel(
                        selectedAuthoritativePlayer.availability
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>Eligibility</dt>
                    <dd>
                      {rosterEligibilityValueLabel(
                        selectedAuthoritativePlayer.eligibility
                      )}
                    </dd>
                  </div>
                </dl>
                <section
                  aria-label="Game-night player status"
                  className={`player-drawer__status ${
                    selectedAuthoritativePlayer.canCompete
                      ? "is-cleared"
                      : "is-blocked"
                  }`}
                >
                  <span>Game-night status</span>
                  <strong>
                    {selectedAuthoritativePlayer.canCompete
                      ? "Can compete"
                      : "Cannot compete"}
                  </strong>
                  <small>
                    {rosterAvailabilityLabel(selectedAuthoritativePlayer)}
                  </small>
                </section>
                <section
                  aria-label="Eligible positions"
                  className="drawer-development"
                >
                  <span>Eligible positions</span>
                  <strong>
                    {[
                      selectedAuthoritativePlayer.primaryPosition,
                      ...selectedAuthoritativePlayer.secondaryPositions
                    ]
                      .map(positionLabel)
                      .join(" · ")}
                  </strong>
                </section>
                {selectedSeason && <Production row={selectedSeason} />}
                {authoritativeRoster && (
                  <PlayerScouting
                    key={selectedPlayer.id}
                    roster={authoritativeRoster}
                    playerId={selectedPlayer.id}
                  />
                )}
              </>
            )}
          </PlayerDossierOverlay>
        )}
      </div>
    </>
  );
}

const informationalRouteDetails: Partial<
  Record<
    RouteId,
    {
      available: string;
      contract: string;
      related: ReadonlyArray<readonly [string, RouteId]>;
      unavailable: string;
    }
  >
> = {
  "game-plan": {
    available:
      "Game Plan uses your roster, saved rotation, next opponent, scouting report, and current strategy.",
    unavailable: "The saved plan for this matchup is not available yet.",
    contract:
      "Open a saved dynasty with a current matchup, then retry the game-plan load.",
    related: [
      ["Open roster & minutes", "my-team"],
      ["Open schedule", "schedule"]
    ]
  },
  schemes: {
    available:
      "Playbook shows your installed offense and defense, system choices, player fit, and roster context.",
    unavailable: "The saved playbook and roster context are not available yet.",
    contract:
      "Open a saved dynasty with an appointed program, then retry the playbook load.",
    related: [["Open roster & minutes", "my-team"]]
  },
  staff: {
    available:
      "Staff shows coach identities, abilities, reputation, contracts, job security, expectations, offers, and available staffing decisions.",
    unavailable: "The staff directory and its available actions did not load.",
    contract:
      "Open a saved dynasty with an active appointment, then retry the staff load.",
    related: [["Open program overview", "program-overview"]]
  },
  facilities: {
    available:
      "Facilities shows each building's category, level, condition, capacity, operating cost, active projects, and available project decisions.",
    unavailable: "Facility projects and department finances did not load.",
    contract:
      "Open a saved dynasty with an active appointment, then retry the facilities load.",
    related: [
      ["Open program overview", "program-overview"],
      ["Open finances", "finances-boosters"]
    ]
  },
  statistics: {
    available:
      "Statistics shows saved player and team production, rates, lineup context, and single-game analysis.",
    unavailable: "The league table or selected season statistics did not load.",
    contract:
      "Open a saved dynasty, choose a season, then retry the statistics load.",
    related: [
      ["Open scores", "scores"],
      ["Open standings", "standings"]
    ]
  },
  leaderboards: {
    available:
      "The record book shows qualified season leaders beside current standings and polls.",
    unavailable: "The league table or season leaders did not load.",
    contract:
      "Open a saved dynasty with season statistics, then retry the record book.",
    related: [
      ["Open rankings", "rankings"],
      ["Open standings", "standings"]
    ]
  }
};

export function InformationalRouteView({
  dispatch,
  program,
  route,
  summary
}: {
  dispatch?: Dispatch<PreviewAction> | undefined;
  program?: ProgramView | undefined;
  route: RouteId;
  summary?: DynastySummary | undefined;
}): React.JSX.Element {
  const copy = routeCopy[route];
  const detail = informationalRouteDetails[route] ?? {
    available: "Your current season and appointed program are still available.",
    unavailable: "The saved information for this workspace did not load.",
    contract: "Load or create a dynasty, then retry this workspace.",
    related: [] as ReadonlyArray<readonly [string, RouteId]>
  };

  return (
    <section
      aria-labelledby="informational-route-title"
      className="informational-route"
    >
      <header className="informational-route__header">
        <div>
          <span className="section-kicker">Workspace paused</span>
          <h2 id="informational-route-title">{copy.title}</h2>
        </div>
        <StatusFlag tone="neutral">Saved data unavailable</StatusFlag>
        <p>
          This workspace is temporarily read-only because its saved data did not
          load. Unsaved sample values are not shown here.
        </p>
      </header>
      <dl className="informational-season-state">
        <div>
          <dt>Current season</dt>
          <dd>{summary?.seasonYear ?? "No save loaded"}</dd>
        </div>
        <div>
          <dt>Phase</dt>
          <dd>
            {summary === undefined
              ? "No save loaded"
              : seasonPhaseLabel(summary.phase)}
          </dd>
        </div>
        <div>
          <dt>Day</dt>
          <dd>{summary?.day ?? "—"}</dd>
        </div>
        <div>
          <dt>Save status</dt>
          <dd>{summary === undefined ? "—" : "Current"}</dd>
        </div>
        <div>
          <dt>Program</dt>
          <dd>{program?.shortName ?? "—"}</dd>
        </div>
        <div>
          <dt>Year-two state</dt>
          <dd>
            {summary?.phase === "seasonArchive"
              ? `Ready to start ${summary.seasonYear + 1}`
              : "Current season in progress"}
          </dd>
        </div>
      </dl>
      <div className="informational-route__grid">
        <article>
          <span className="section-kicker">Available now</span>
          <h3>What this page can show</h3>
          <p>{detail.available}</p>
        </article>
        <article>
          <span className="section-kicker">Unavailable now</span>
          <h3>Why the workspace is paused</h3>
          <p>{detail.unavailable}</p>
        </article>
        <article>
          <span className="section-kicker">Next step</span>
          <h3>How to restore this page</h3>
          <p>{detail.contract}</p>
        </article>
      </div>
      {dispatch !== undefined && detail.related.length > 0 && (
        <footer className="informational-route__actions">
          {detail.related.map(([label, destination]) => (
            <button
              key={destination}
              onClick={() => dispatch({ type: "navigate", route: destination })}
              type="button"
            >
              {label}
            </button>
          ))}
        </footer>
      )}
    </section>
  );
}

export function PreviewPlaceholderView({
  route
}: {
  route: RouteId;
}): React.JSX.Element {
  return <InformationalRouteView route={route} />;
}

export function InboxNewsView({
  decisions,
  dashboard,
  dispatch,
  league,
  onOpenResult,
  onOpenUpcomingGame,
  roster: programRoster,
  updates
}: {
  decisions?: WeekDecision[] | undefined;
  updates?: ReturnType<typeof useHomeUpdates>;
  dashboard?: WeekDashboard | undefined;
  dispatch: Dispatch<PreviewAction>;
  league?: LeagueSnapshotView | undefined;
  onOpenUpcomingGame?: ((gameId: string) => void) | undefined;
  onOpenResult?: ((gameId: string) => void) | undefined;
  roster?: ProgramRosterView | undefined;
}): React.JSX.Element {
  const nextGame = dashboard?.nextGame;
  const recentGame = dashboard?.recentGames[0];
  const poll = dashboard && pollReminder(dashboard, updates);
  const assignedPlayers = programRoster?.assignments.length ?? 0;
  const gameDue =
    nextGame !== undefined &&
    dashboard?.advanceBlockedByGameId === nextGame.gameId;
  const feed: Array<{
    playerId?: string | undefined;
    detail: string;
    priority: "due" | "new" | "routine";
    kicker: string;
    onActivate?: (() => void) | undefined;
    route: RouteId;
    state: string;
    title: string;
  }> = [
    {
      priority: gameDue ? "due" : "routine",
      kicker: "Calendar",
      state: gameDue ? "Decision due" : "Schedule",
      title:
        nextGame === undefined
          ? "No upcoming game"
          : `${nextGame.venue === "home" ? "Host" : nextGame.venue === "neutral" ? "Meet" : "Visit"} ${nextGame.opponentName} on ${nextGame.dateLabel ?? `day ${nextGame.day}`}.`,
      detail: dashboard?.resumableGame
        ? "Resume your game."
        : gameDue
          ? "Choose how to play before advancing."
          : nextGame
            ? "Preview the matchup"
            : "View schedule",
      onActivate:
        nextGame && onOpenUpcomingGame
          ? () => onOpenUpcomingGame(nextGame.gameId)
          : undefined,
      route: "schedule" as const
    },
    {
      priority: programRoster && assignedPlayers === 0 ? "due" : "routine",
      kicker: "Rotation",
      state:
        programRoster === undefined
          ? "Preview only"
          : assignedPlayers === 0
            ? "Review needed"
            : "Saved",
      title:
        programRoster === undefined
          ? "Rotation preview is available."
          : `${assignedPlayers} players have saved minute assignments.`,
      detail:
        programRoster === undefined
          ? "Open the team workspace to review the local demo allocation."
          : assignedPlayers === 0
            ? "Set the starting five and minutes."
            : "Review the lineup and minutes.",
      route: "rotation" as const
    },
    {
      priority: poll && updates?.newPoll ? "new" : "routine",
      kicker: poll ? "Rankings" : "League",
      state: poll
        ? updates?.newPoll
          ? "New"
          : "Current"
        : league === undefined
          ? "Preview only"
          : "Updated",
      title:
        poll?.title ??
        (league === undefined
          ? "Rankings preview is available."
          : `League standings through ${slateDate(league.asOfDay, league.summary.seasonYear)}.`),
      detail:
        poll?.detail ??
        (dashboard?.rank === undefined
          ? "Open the four-poll comparison and conference table."
          : `${dashboard.program.shortName} is ranked #${dashboard.rank}.`),
      route: "rankings" as const
    }
  ];
  if (decisions) {
    const rotation = feed.findIndex((item) => item.route === "rotation");
    if (rotation >= 0) feed.splice(rotation, 1);
    for (const row of decisions) {
      feed.push({
        priority: row.attention ? "due" : "routine",
        kicker: row.title,
        playerId: row.playerId,
        state: row.state,
        title: row.detail,
        onActivate: () => openWeekDecision(dispatch, row),
        route: row.route,
        detail:
          row.route === "recruiting"
            ? "Open recruiting board"
            : row.route === "rotation"
              ? "Edit minutes"
              : row.route === "finances-boosters"
                ? "Review payments"
                : !row.playerId
                  ? "Open Practice"
                  : row.attention
                    ? "Open Chemistry & people"
                    : "Review training"
      });
    }
  }
  if (dashboard?.offseasonReview) {
    feed[0] = {
      priority: "due",
      kicker: "Season review",
      state: "Next step",
      title: `${dashboard.program.shortName} finished ${dashboard.wins}–${dashboard.losses}`,
      detail: `Review the year before starting ${dashboard.offseasonReview.seasonYear + 1}`,
      route: "week-dashboard"
    };
  }
  if (recentGame && onOpenResult) {
    feed.push({
      priority: updates?.newFinal ? "new" : "routine",
      kicker: "Latest final",
      state: updates?.newFinal ? "New" : "Final",
      title: `${formatDashboardResult(recentGame)} ${recentGame.venue === "away" ? "at" : "vs"} ${recentGame.opponentName}.`,
      detail: `${recentGame.dateLabel ?? "Day " + recentGame.day} · Open box score`,
      onActivate: () => onOpenResult(recentGame.gameId),
      route: "scores"
    });
  }

  const priority = { due: 0, new: 1, routine: 2 };
  feed.sort((a, b) => priority[a.priority] - priority[b.priority]);
  const dueCount = feed.filter((item) => item.priority === "due").length;
  return (
    <div className="connected-overview connected-overview--inbox">
      <section
        aria-labelledby="operations-feed-title"
        data-league-memory
        className="connected-overview__primary"
      >
        <header className="inbox-heading">
          <h2 id="operations-feed-title">Current updates</h2>
          <span>
            {dueCount
              ? `${dueCount} ${dueCount === 1 ? "needs" : "need"} attention`
              : `${feed.length} current items`}
          </span>
        </header>
        <ol className="connected-feed">
          {feed.map((item) => (
            <li key={item.playerId ?? item.kicker}>
              <button
                data-dispatch-state={item.state}
                onClick={() => {
                  if (item.onActivate !== undefined) {
                    item.onActivate();
                    return;
                  }
                  dispatch({ type: "navigate", route: item.route });
                }}
                type="button"
              >
                <span className="connected-feed__copy">
                  <span className="section-kicker">{item.kicker}</span>
                  <strong>{item.title}</strong>
                  <small>{item.detail}</small>
                </span>
                <span
                  className="connected-feed__state"
                  data-priority={item.priority}
                >
                  {item.state}
                </span>
                <span aria-hidden="true" className="connected-feed__arrow">
                  →
                </span>
              </button>
            </li>
          ))}
        </ol>
      </section>
      <aside
        aria-labelledby="inbox-actions-title"
        className="connected-overview__aside"
      >
        <header className="inbox-heading">
          <h2 id="inbox-actions-title">Around the league</h2>
        </header>
        <div className="connected-action-list">
          <button
            onClick={() => dispatch({ type: "navigate", route: "scores" })}
            type="button"
          >
            Open completed scores
          </button>
          <button
            onClick={() => dispatch({ type: "navigate", route: "statistics" })}
            type="button"
          >
            Compare published statistics
          </button>
          <button
            onClick={() => dispatch({ type: "navigate", route: "history" })}
            type="button"
          >
            Open season record book
          </button>
        </div>
      </aside>
    </div>
  );
}

export function ProgramOverviewView({
  dashboard,
  dispatch,
  economy,
  league,
  operations,
  program,
  roster: programRoster
}: {
  dashboard?: WeekDashboard | undefined;
  dispatch: Dispatch<PreviewAction>;
  economy?: EconomyView | undefined;
  league?: LeagueSnapshotView | undefined;
  operations?: ProgramsOperationsProjection | undefined;
  program?: ProgramView | undefined;
  roster?: ProgramRosterView | undefined;
}): React.JSX.Element {
  const standing = league?.conferences
    .find((conference) => conference.conferenceId === program?.conferenceId)
    ?.entries.find((entry) => entry.programId === program?.id);
  const programName = program?.displayName ?? "North Harbor Mariners";
  const jobSecurity =
    operations?.currentJobSecurity ??
    operations?.controlledContract?.baseline_job_security;
  const facilities = Object.values(
    operations?.controlledProgram.facilities ?? {}
  );
  const facilityRating =
    facilities.length === 0
      ? undefined
      : Math.round(
          facilities.reduce(
            (total, facility) => total + facility.condition,
            0
          ) /
            facilities.length /
            10
        );
  const weakestFacility = facilities.toSorted(
    (left, right) => left.condition - right.condition
  )[0];
  const reputation = operations?.controlledProgram.reputation;
  const next = dashboard?.nextGame ?? dashboard?.upcomingGames[0];
  const primaryDecision =
    jobSecurity !== undefined && jobSecurity < 500
      ? {
          copy: "Check your contract and expectations before the next evaluation.",
          label: "Open staff & career",
          route: "staff" as const,
          title: "Job security needs attention"
        }
      : weakestFacility !== undefined && weakestFacility.condition < 600
        ? {
            copy: "Compare renovation costs and available funding.",
            label: "Compare facilities",
            route: "facilities" as const,
            title: `Lowest condition · ${weakestFacility.category.replaceAll("-", " ")}`
          }
        : next
          ? {
              copy: `${next.dateLabel ?? "Day " + next.day} · ${next.venue === "home" ? "Home" : next.venue === "away" ? "Away" : "Neutral"}`,
              label: "View schedule",
              route: "schedule" as const,
              title: `Next game · ${next.opponentName}`
            }
          : {
              copy: "Compare season records and postseason results.",
              label: "Open my program history",
              route: "history" as const,
              title: "Season review"
            };
  const availableCash =
    economy === undefined
      ? undefined
      : economy.cash.institutional + economy.cash.collective;
  const compactMoney = (cents: number): string =>
    new Intl.NumberFormat("en-US", {
      currency: "USD",
      maximumFractionDigits: 1,
      notation: "compact",
      style: "currency"
    }).format(cents / 100);

  return (
    <div className="program-overview">
      <section
        aria-labelledby="program-overview-title"
        className="program-overview__hero"
      >
        <header className="program-overview__identity">
          <ProgramMark
            className="program-overview__mark"
            displayName={programName}
            programId={program?.id}
          />
          <div>
            <span className="section-kicker">
              {program && (
                <ConferenceMark
                  conferenceId={program.conferenceId}
                  name={program.conferenceName}
                />
              )}
              {program?.conferenceName ?? "Atlantic Frontier Conference"}
            </span>
            <h2 id="program-overview-title">{programName}</h2>
            <p>
              {program?.locationName ?? "North Harbor"} ·{" "}
              {program?.arenaName ?? "Harbor Pavilion"}
              {(reputation?.historical_prestige ?? program?.prestige) !==
                undefined && (
                <>
                  {" "}
                  ·{" "}
                  {formatPrestigeSummary(
                    (reputation?.historical_prestige ?? program?.prestige)!
                  )}
                </>
              )}
            </p>
          </div>
        </header>
        <dl className="program-overview__scoreboard">
          <div>
            <dt>Overall</dt>
            <dd>
              {dashboard === undefined
                ? "17–4"
                : `${dashboard.wins}–${dashboard.losses}`}
            </dd>
          </div>
          <div>
            <dt>Conference</dt>
            <dd>
              {dashboard === undefined
                ? "8–2"
                : `${dashboard.conferenceWins}–${dashboard.conferenceLosses}`}
            </dd>
          </div>
          <div>
            <dt>Seed</dt>
            <dd>{standing === undefined ? "—" : `#${standing.seed}`}</dd>
          </div>
          <div>
            <dt>Rank</dt>
            <dd>
              {dashboard?.rank === undefined ? "NR" : `#${dashboard.rank}`}
            </dd>
          </div>
        </dl>
      </section>

      <aside
        aria-labelledby="program-priority-title"
        className="program-overview__priority"
      >
        <div>
          <h2 id="program-priority-title">{primaryDecision.title}</h2>
          <p>{primaryDecision.copy}</p>
        </div>
        <button
          className="text-button"
          onClick={() =>
            dispatch({ type: "navigate", route: primaryDecision.route })
          }
          type="button"
        >
          {primaryDecision.label}
        </button>
      </aside>
      <div className="program-overview__workbench">
        <section
          aria-labelledby="program-health-title"
          className="program-overview__health"
        >
          <header>
            <div>
              <h2 id="program-health-title">Program health</h2>
            </div>
            {primaryDecision.route !== "history" && (
              <button
                className="text-button"
                onClick={() => dispatch({ type: "navigate", route: "history" })}
                type="button"
              >
                My program history →
              </button>
            )}
          </header>
          <div className="program-overview__ratings">
            {(reputation?.historical_prestige ?? program?.prestige) !==
              undefined && (
              <RatingBar
                label="Program prestige"
                value={Math.round(
                  (reputation?.historical_prestige ?? program?.prestige)! / 10
                )}
              />
            )}
            <RatingBar
              label="Job security"
              value={
                jobSecurity === undefined ? "—" : Math.round(jobSecurity / 10)
              }
            />
            <RatingBar
              label="Institution standing"
              value={
                reputation === undefined
                  ? "—"
                  : Math.round(reputation.institutional_reputation / 10)
              }
            />
            <RatingBar
              label="Donor confidence"
              value={
                reputation === undefined
                  ? "—"
                  : Math.round(reputation.donor_confidence / 10)
              }
            />
            <RatingBar
              label="Facility condition"
              value={facilityRating ?? "—"}
            />
          </div>
          <dl className="program-overview__facts">
            <div>
              <dt>Roster</dt>
              <dd>
                {programRoster?.players.length ?? program?.rosterCount ?? 15}
              </dd>
              <small>active players</small>
            </div>
            <div>
              <dt>Arena</dt>
              <dd>{program?.arenaCapacity?.toLocaleString() ?? "—"}</dd>
              <small>seat capacity</small>
            </div>
            <div>
              <dt>Available cash</dt>
              <dd>
                {availableCash === undefined
                  ? "—"
                  : compactMoney(availableCash)}
              </dd>
              <small>institution + collective</small>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
}

export function LegacyRecruitingPreview(): React.JSX.Element {
  const prospects = [
    ["01", "Malik Townsend", "PG", "4★", "92", "Top 3", "Visit decision"],
    ["02", "Jace Holloway", "C", "4★", "88", "High", "Scouting"],
    ["03", "Eli Mercer", "SF", "4★", "86", "Leader", "Monitor"],
    ["04", "Trey Nolan", "SG", "3★", "82", "Medium", "Contact"],
    ["05", "Calvin Redd", "PF", "3★", "80", "Medium", "Evaluation"]
  ] as const;
  return (
    <div className="recruiting-skeleton">
      <section
        aria-labelledby="recruiting-board-title"
        className="recruiting-board-preview"
      >
        <div className="recruiting-kpis" aria-label="Recruiting preview totals">
          <div>
            <span>Board</span>
            <strong>18</strong>
          </div>
          <div>
            <span>Open offers</span>
            <strong>4</strong>
          </div>
          <div>
            <span>Attention</span>
            <strong>72 / 100</strong>
          </div>
          <div>
            <span>Required</span>
            <strong>1</strong>
          </div>
        </div>
        <header className="dashboard-panel__heading">
          <div>
            <span className="section-kicker">Class of 2027 · preview</span>
            <h2 id="recruiting-board-title">Recruiting board</h2>
          </div>
          <div className="preview-search">
            <input
              aria-label="Search recruiting board preview"
              disabled
              placeholder="Search prospects…"
              type="search"
            />
            <button disabled type="button">
              Filters
            </button>
          </div>
        </header>
        <div className="table-scroll">
          <table className="data-table recruiting-table">
            <caption className="sr-only">
              Static recruiting board skeleton
            </caption>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Prospect</th>
                <th scope="col">Pos</th>
                <th scope="col">Grade</th>
                <th scope="col">Fit</th>
                <th scope="col">Interest</th>
                <th scope="col">Next step</th>
              </tr>
            </thead>
            <tbody>
              {prospects.map((prospect, index) => (
                <tr
                  className={index === 0 ? "is-selected" : undefined}
                  key={prospect[1]}
                >
                  {prospect.map((value, cellIndex) =>
                    cellIndex === 1 ? (
                      <th key={value} scope="row">
                        {value}
                        <small> Fictional preview</small>
                      </th>
                    ) : (
                      <td key={value}>{value}</td>
                    )
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <footer className="recruiting-pipeline">
          <div>
            <span>Class balance</span>
            <strong>2 guards · 2 wings · 1 big</strong>
          </div>
          <div>
            <span>Roster needs</span>
            <strong>Lead guard · rim protection</strong>
          </div>
          <div>
            <span>Pipeline</span>
            <strong>8 Northeast · 5 Great Lakes</strong>
          </div>
        </footer>
      </section>
      <aside
        aria-labelledby="prospect-inspector-title"
        className="prospect-inspector"
      >
        <header style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
          <h2 className="sr-only" id="prospect-inspector-title">
            Malik Townsend
          </h2>
          <PlayerIdentity
            appearance={{ skinTone: 5, hairStyle: 2, faceShape: 3 }}
            badge="PG"
            classYear="4-star"
            identityKey="legacy-prospect-malik-townsend"
            name="Malik Townsend"
            overall={92}
            position="PG"
            role="prospect"
            status="Richmond, VA"
            variant="hero"
          />
        </header>
        <section>
          <span>Scouting read</span>
          <strong>Dynamic primary creator</strong>
          <p>
            The evaluation range narrows as your staff completes more scouting.
          </p>
        </section>
        <dl className="prospect-facts">
          <div>
            <dt>North Harbor</dt>
            <dd>Top 3 · rising</dd>
          </div>
          <div>
            <dt>Commitment stability</dt>
            <dd>Open · medium</dd>
          </div>
          <div>
            <dt>Primary priorities</dt>
            <dd>Role · relationship · exposure</dd>
          </div>
          <div>
            <dt>Next decision</dt>
            <dd>Visit group required</dd>
          </div>
        </dl>
        <div className="prospect-actions">
          <button disabled type="button">
            Allocate attention
          </button>
          <button disabled type="button">
            Schedule visit
          </button>
          <button disabled type="button">
            Extend offer
          </button>
          <button disabled type="button">
            Review promise
          </button>
        </div>
        <p className="fixture-disclaimer">
          Recruiting actions become available after a dynasty is loaded.
        </p>
      </aside>
    </div>
  );
}

function ModeOption({
  checked,
  consequence,
  consequenceLabel,
  description,
  label,
  mode,
  onChange
}: {
  checked: boolean;
  consequence: string;
  consequenceLabel: string;
  description: string;
  label: string;
  mode: DynastyMode;
  onChange: (mode: DynastyMode) => void;
}): React.JSX.Element {
  return (
    <label className={`mode-option${checked ? " mode-option--selected" : ""}`}>
      <input
        aria-label={label}
        checked={checked}
        name="dynasty-mode"
        onChange={() => onChange(mode)}
        type="radio"
        value={mode}
      />
      <span className="mode-option__identity">
        <span aria-hidden="true" className="mode-option__credential">
          {mode === "coach" ? "HC" : "AD"}
        </span>
        <span>
          <strong>{label}</strong>
          <small>{description}</small>
        </span>
      </span>
      <span className="mode-option__consequence">
        <small>{consequenceLabel}</small>
        <strong>{consequence}</strong>
      </span>
    </label>
  );
}

export function NewDynastyView({
  state,
  dispatch,
  runtime,
  onCreate
}: ViewProps & {
  runtime?: DynastyRuntimeState;
  onCreate?: () => Promise<void>;
}): React.JSX.Element {
  const seedError = validateSeed(state.seedDraft);
  const setupNoticeIsError =
    state.setupNotice !== undefined && seedError !== undefined;
  return (
    <div className="setup-layout">
      <ol aria-label="Dynasty setup progress" className="first-run-progress">
        <li className="is-current">
          <span>01</span>
          <strong>Generate league</strong>
        </li>
        <li>
          <span>02</span>
          <strong>Sign appointment</strong>
        </li>
        <li>
          <span>03</span>
          <strong>Open program dashboard</strong>
        </li>
      </ol>
      <section className="setup-form" aria-labelledby="setup-controls-title">
        <header className="panel-heading">
          <div>
            <span className="section-kicker">Career setup</span>
            <h2 id="setup-controls-title">Choose your role</h2>
          </div>
          <div className="setup-form__identity">
            <CoachIdentity
              badge={state.dynastyMode === "coach" ? "HC" : "AD"}
              detail={
                state.dynastyMode === "coach"
                  ? "Career control"
                  : "Institution control"
              }
              identityKey={`appointment:${state.dynastyMode}`}
              roleLabel={
                state.dynastyMode === "coach"
                  ? "Head coach"
                  : "Program director"
              }
            />
            <small>
              {state.dynastyMode === "coach"
                ? "Your career follows the coach when you change jobs."
                : "Your control stays with the program through staff changes."}
            </small>
          </div>
        </header>

        <fieldset className="mode-fieldset">
          <legend>How do you want to lead?</legend>
          <ModeOption
            checked={state.dynastyMode === "program"}
            consequence="Coach changes do not end your control."
            consequenceLabel="Your save follows the program"
            description="Manage the whole program through coaching changes."
            label="Program director"
            mode="program"
            onChange={(mode) => dispatch({ type: "set-mode", mode })}
          />
          <ModeOption
            checked={state.dynastyMode === "coach"}
            consequence="Changing jobs moves your career to the new program."
            consequenceLabel="Your save follows the coach"
            description="Coach the team and take new jobs as your career grows."
            label="Head coach"
            mode="coach"
            onChange={(mode) => dispatch({ type: "set-mode", mode })}
          />
        </fieldset>

        <PhoneFilters label="League seed">
          <div className="form-field">
            <label htmlFor="universe-seed">League seed</label>
            <div className="seed-input-row">
              <input
                aria-label="Deterministic universe seed"
                aria-describedby={
                  seedError === undefined ? "seed-help" : "seed-help seed-error"
                }
                aria-invalid={seedError !== undefined}
                id="universe-seed"
                inputMode="numeric"
                maxLength={20}
                onChange={(event) =>
                  dispatch({
                    type: "set-seed",
                    seed: event.currentTarget.value
                  })
                }
                spellCheck={false}
                type="text"
                value={state.seedDraft}
              />
              <button
                className="button button--primary"
                disabled={seedError !== undefined}
                onClick={() => dispatch({ type: "refresh-universe-preview" })}
                type="button"
              >
                Apply seed
              </button>
            </div>
            <small id="seed-help">
              Reusing this seed creates the same league again.
            </small>
            {seedError !== undefined && (
              <span className="field-error" id="seed-error" role="alert">
                {seedError}
              </span>
            )}
          </div>
        </PhoneFilters>

        {state.setupNotice !== undefined && (
          <CommandStatus
            label={
              setupNoticeIsError ? "Preview not refreshed" : "Preview refreshed"
            }
            message={state.setupNotice}
            state={setupNoticeIsError ? "error" : "neutral"}
          />
        )}

        <div className="setup-actions">
          <button
            className="button button--primary"
            disabled={
              seedError !== undefined ||
              onCreate === undefined ||
              runtime?.status === "loading"
            }
            onClick={() => void onCreate?.()}
            type="button"
          >
            {runtime?.status === "loading"
              ? "Creating dynasty…"
              : "Create dynasty"}
          </button>
          {onCreate === undefined && (
            <p>
              Browser preview. Create a dynasty in the desktop app to save it.
            </p>
          )}
        </div>
        {runtime?.message !== undefined && runtime.status !== "empty" && (
          <CommandStatus
            label={
              runtime.status === "error"
                ? "Dynasty was not created"
                : runtime.status === "loading"
                  ? "Generating saved league"
                  : "Dynasty status"
            }
            message={runtime.message}
            state={
              runtime.status === "error"
                ? "error"
                : runtime.status === "loading"
                  ? "pending"
                  : runtime.status === "needs-control"
                    ? "saved"
                    : "neutral"
            }
          />
        )}
      </section>

      <section className="universe-blueprint" aria-labelledby="blueprint-title">
        <header className="panel-heading">
          <div>
            <span className="section-kicker">League preview</span>
            <h2 id="blueprint-title">2026–27 Division I</h2>
          </div>
          <span className="seed-stamp">SEED {state.previewSeed}</span>
        </header>

        <div className="association-tally" aria-label="Universe preview totals">
          <div>
            <strong>{starterUniversePreview.programCount}</strong>
            <span>Division I programs</span>
          </div>
          <div>
            <strong>{starterUniversePreview.conferenceCount}</strong>
            <span>conferences</span>
          </div>
          <div>
            <strong>76</strong>
            <span>NCAA tournament teams</span>
          </div>
        </div>

        <div className="region-ledger">
          {starterUniversePreview.regions.map((region) => (
            <div className="region-row" key={region.name}>
              <span>{region.name}</span>
              <strong>{region.count}</strong>
              <i aria-hidden="true">
                <b style={{ width: `${(region.count / 165) * 100}%` }} />
              </i>
              <small>{region.descriptor}</small>
            </div>
          ))}
        </div>

        <p className="fixture-disclaimer">
          The 2026–27 season uses Division I matchups and estimated ratings.
          Reusing the seed recreates the same world.
        </p>
      </section>

      <section className="rules-ledger" aria-labelledby="rules-title">
        <header className="panel-heading panel-heading--compact">
          <div>
            <span className="section-kicker">League rules</span>
            <h2 id="rules-title">College Basketball</h2>
          </div>
          <StatusFlag tone="info">Standard setup</StatusFlag>
        </header>
        <dl>
          <div>
            <dt>World scale</dt>
            <dd>365 Division I programs</dd>
          </div>
          <div>
            <dt>Team roster</dt>
            <dd>2026–27 rosters</dd>
          </div>
          <div>
            <dt>Game modes</dt>
            <dd>Instant, watch, live coach</dd>
          </div>
          <div>
            <dt>Season structure</dt>
            <dd>Conference tournaments and March Madness</dd>
          </div>
          <div>
            <dt>Control mode</dt>
            <dd>
              {state.dynastyMode === "program"
                ? "Program director"
                : "Head coach career"}
            </dd>
          </div>
          <div>
            <dt>Save status</dt>
            <dd>
              {onCreate === undefined ? "Preview mode" : "Automatic backups"}
            </dd>
          </div>
        </dl>
      </section>
    </div>
  );
}

export function ProgramsView({
  state,
  dispatch
}: ViewProps): React.JSX.Element {
  const visiblePrograms = filterPrograms(
    state.programQuery,
    state.conferenceFilter
  );

  return (
    <section
      className="directory-board"
      aria-labelledby="program-directory-title"
    >
      <header className="panel-heading">
        <div>
          <span className="section-kicker">Association ledger</span>
          <h2 id="program-directory-title">Program directory</h2>
        </div>
        <span className="fixture-count">
          {visiblePrograms.length} program{" "}
          {visiblePrograms.length === 1 ? "row" : "rows"} · 364 expected
        </span>
      </header>

      <div className="directory-filters">
        <div className="form-field form-field--inline">
          <label htmlFor="program-search">Find a program</label>
          <input
            aria-label="Find a program"
            id="program-search"
            onChange={(event) =>
              dispatch({
                type: "set-program-query",
                query: event.currentTarget.value
              })
            }
            placeholder="Name, arena, region…"
            type="search"
            value={state.programQuery}
          />
        </div>
        <div className="form-field form-field--inline">
          <label htmlFor="conference-filter">Conference</label>
          <select
            aria-label="Conference"
            id="conference-filter"
            onChange={(event) =>
              dispatch({
                type: "set-conference-filter",
                conference: event.currentTarget.value
              })
            }
            value={state.conferenceFilter}
          >
            <option value="all">All conferences</option>
            {conferences.map((conference) => (
              <option key={conference} value={conference}>
                {conference}
              </option>
            ))}
          </select>
        </div>
        <button
          className="button button--secondary"
          onClick={() =>
            dispatch({
              type: "select-program",
              programId: visiblePrograms[0]?.id ?? state.selectedProgramId
            })
          }
          type="button"
        >
          Select first result
        </button>
      </div>

      {visiblePrograms.length === 0 ? (
        <div className="empty-state" role="status">
          <strong>No programs match these filters.</strong>
          <span>Clear the search or choose all conferences.</span>
          <button
            className="text-button"
            onClick={() => {
              dispatch({ type: "set-program-query", query: "" });
              dispatch({ type: "set-conference-filter", conference: "all" });
            }}
            type="button"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <div className="table-scroll">
          <table className="data-table program-table">
            <caption className="sr-only">
              Fictional program preview directory
            </caption>
            <thead>
              <tr>
                <th scope="col">Program</th>
                <th scope="col">Conference</th>
                <th scope="col">Region</th>
                <th scope="col">Prestige</th>
                <th scope="col">Roster</th>
                <th scope="col">Arena</th>
              </tr>
            </thead>
            <tbody>
              {visiblePrograms.map((program) => {
                const selected = program.id === state.selectedProgramId;
                return (
                  <tr
                    className={selected ? "is-selected" : undefined}
                    key={program.id}
                  >
                    <th scope="row">
                      <button
                        aria-pressed={selected}
                        className="entity-button"
                        onClick={() =>
                          dispatch({
                            type: "select-program",
                            programId: program.id
                          })
                        }
                        type="button"
                      >
                        <strong>{program.shortName}</strong>
                        <span>{program.name}</span>
                      </button>
                    </th>
                    <td>{program.conference}</td>
                    <td>{program.region}</td>
                    <td className="data-cell">{program.prestige}</td>
                    <td className="data-cell">{program.rosterCount} players</td>
                    <td>{program.arena}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <footer className="board-footer">
        <p>Program details become available after a dynasty is loaded.</p>
        <button
          className="button button--primary"
          onClick={() => dispatch({ type: "navigate", route: "roster" })}
          type="button"
        >
          Open roster preview
        </button>
      </footer>
    </section>
  );
}

function AvailabilityFlag({
  player
}: {
  player: PlayerPreview;
}): React.JSX.Element {
  const tone =
    player.availability === "ineligible"
      ? "danger"
      : player.availability === "limited"
        ? "warning"
        : "success";
  return <StatusFlag tone={tone}>{player.availabilityLabel}</StatusFlag>;
}

export function RosterView({ state, dispatch }: ViewProps): React.JSX.Element {
  const selected =
    roster.find((player) => player.id === state.selectedPlayerId) ?? roster[0]!;

  return (
    <div className="roster-layout">
      <section className="roster-ledger" aria-labelledby="roster-ledger-title">
        <header className="panel-heading">
          <div>
            <span className="section-kicker">North Harbor · preview</span>
            <h2 id="roster-ledger-title">Player ledger</h2>
          </div>
          <span className="fixture-count">10 of 15 players</span>
        </header>
        <div className="table-scroll">
          <table className="data-table roster-table">
            <caption className="sr-only">
              North Harbor roster and eligibility preview
            </caption>
            <thead>
              <tr>
                <th scope="col">Player</th>
                <th scope="col">Role</th>
                <th scope="col">Availability</th>
              </tr>
            </thead>
            <tbody>
              {roster.map((player) => {
                const isSelected = player.id === selected.id;
                return (
                  <tr
                    className={isSelected ? "is-selected" : undefined}
                    key={player.id}
                  >
                    <th scope="row">
                      <button
                        aria-pressed={isSelected}
                        className="entity-button entity-button--player"
                        onClick={() =>
                          dispatch({
                            type: "select-player",
                            playerId: player.id
                          })
                        }
                        style={{ gridTemplateColumns: "minmax(0, 1fr)" }}
                        type="button"
                      >
                        <PlayerIdentity
                          appearance={player.appearance}
                          badge={player.number}
                          classYear={player.classYear}
                          identityKey={player.id}
                          name={player.name}
                          overall={player.overall}
                          position={player.position}
                          variant="row"
                        />
                      </button>
                    </th>
                    <td>{player.role}</td>
                    <td>
                      <AvailabilityFlag player={player} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <footer className="board-footer">
          <p>
            Ratings, health, and eligibility are demo view models. No roster
            state is loaded from a save.
          </p>
          <button
            className="button button--primary"
            onClick={() => dispatch({ type: "navigate", route: "rotation" })}
            type="button"
          >
            Open rotation preview
          </button>
        </footer>
      </section>

      <PlayerProfile player={selected} />
    </div>
  );
}

export function PlayerProfile({
  player
}: {
  player: PlayerPreview;
}): React.JSX.Element {
  return (
    <article className="player-profile" aria-labelledby="player-profile-title">
      <header
        className="profile-header"
        style={{ gridTemplateColumns: "minmax(0, 1fr)" }}
      >
        <span className="section-kicker">Selected player profile</span>
        <h2 className="sr-only" id="player-profile-title">
          {player.name}
        </h2>
        <PlayerIdentity
          appearance={player.appearance}
          badge={player.number}
          classYear={player.classYear}
          identityKey={player.id}
          name={player.name}
          overall={player.overall}
          position={player.position}
          status={player.availabilityLabel}
          variant="profile"
        />
      </header>

      <dl className="profile-facts">
        <div>
          <dt>Role</dt>
          <dd>{player.role}</dd>
        </div>
        <div>
          <dt>Archetype</dt>
          <dd>{player.archetype}</dd>
        </div>
        <div>
          <dt>Hometown</dt>
          <dd>{player.hometown}</dd>
        </div>
      </dl>

      <section className="skill-sheet" aria-labelledby="skill-sheet-title">
        <h3 id="skill-sheet-title">Skill snapshot</h3>
        {player.skills.map(([label, value]) => (
          <RatingBar key={label} label={label} value={value} />
        ))}
      </section>

      <section className="tendency-sheet" aria-labelledby="tendency-title">
        <h3 id="tendency-title">Observed tendencies</h3>
        <ul>
          {player.tendencies.map((tendency) => (
            <li key={tendency}>{tendency}</li>
          ))}
        </ul>
      </section>

      <p className="fixture-disclaimer">
        Preview profile values are examples until a dynasty is loaded.
      </p>
    </article>
  );
}

function positionGroup(position: string): "guards" | "wings" | "bigs" {
  if (position === "PG" || position === "G") {
    return "guards";
  }
  if (position === "C" || position === "PF") {
    return "bigs";
  }
  return "wings";
}

type RotationGroupKind = "starter" | "bench" | "backup" | "development";

function groupRotationPlayers(
  minutesByPlayerId: Readonly<Record<string, string | number>>
): Record<string, RotationGroupKind> {
  const groupByPlayerId: Record<string, RotationGroupKind> = {};
  const availableRotation = roster
    .filter((player) => player.availability !== "ineligible")
    .map((player, index) => ({
      index,
      player,
      minutes: Number(minutesByPlayerId[player.id] ?? 0)
    }))
    .sort(
      (left, right) =>
        right.minutes - left.minutes ||
        right.player.overall - left.player.overall ||
        left.index - right.index
    );
  const activeRotation = availableRotation.filter(
    ({ minutes }) => Number.isFinite(minutes) && minutes > 0
  );

  for (const [index, { player }] of activeRotation.entries()) {
    groupByPlayerId[player.id] = index < 5 ? "starter" : "bench";
  }

  for (const { player } of availableRotation) {
    groupByPlayerId[player.id] ??= "backup";
  }

  for (const player of roster) {
    if (player.availability === "ineligible") {
      groupByPlayerId[player.id] = "development";
    }
  }

  return groupByPlayerId;
}

export function RotationView({
  state,
  dispatch
}: ViewProps): React.JSX.Element {
  const validation = validateRotation(state.rotationMinutes);
  const [minuteChange, setMinuteChange] = useState<MinuteChange | undefined>();
  const [announcement, setAnnouncement] = useState<
    { message: string; error: boolean } | undefined
  >();
  const [groupByPlayerId, setGroupByPlayerId] = useState(() =>
    groupRotationPlayers(state.rotationMinutes)
  );
  const pendingMinuteChangeRef = useRef<MinuteChange | undefined>(undefined);
  const latestMinutesRef = useRef<Record<string, string>>(
    state.rotationMinutes
  );
  latestMinutesRef.current = state.rotationMinutes;

  const selectedPlayer =
    roster.find((player) => player.id === state.selectedPlayerId) ?? roster[0]!;
  const rotationRows = roster.map((player) => ({
    player,
    minutes: Number(state.rotationMinutes[player.id] ?? 0)
  }));
  const startingFive = rotationRows.filter(
    ({ player }) => groupByPlayerId[player.id] === "starter"
  );
  const benchRotation = rotationRows.filter(
    ({ player }) => groupByPlayerId[player.id] === "bench"
  );
  const backupPlayers = rotationRows.filter(
    ({ player }) => groupByPlayerId[player.id] === "backup"
  );
  const unavailablePlayers = rotationRows.filter(
    ({ player }) => groupByPlayerId[player.id] === "development"
  );
  const starterMinutes = startingFive.reduce(
    (total, player) => total + player.minutes,
    0
  );
  const selectedMinutes = Number(state.rotationMinutes[selectedPlayer.id] ?? 0);
  const groupMinutes = roster.reduce(
    (groups, player) => {
      const value = Number(state.rotationMinutes[player.id] ?? "0");
      groups[positionGroup(player.position)] += Number.isFinite(value)
        ? value
        : 0;
      return groups;
    },
    { guards: 0, wings: 0, bigs: 0 }
  );

  function setPlayerMinutes(playerId: string, requestedMinutes: number): void {
    const currentMinutes = Object.fromEntries(
      rotationRows.map(({ player, minutes }) => [player.id, minutes])
    );
    const result = reallocateRotationMinutes(
      rotationRows.map(({ player, minutes }, index) => ({
        id: player.id,
        minutes,
        maxMinutes: player.maxMinutes,
        rotationPriority: index + 1,
        available: player.availability !== "ineligible",
        locked: player.availability === "limited" && player.id !== playerId
      })),
      playerId,
      requestedMinutes
    );

    if (!result.ok) {
      const failedChange = {
        message: result.failure.message,
        targetId: playerId,
        redistributedIds: []
      };
      pendingMinuteChangeRef.current = undefined;
      setMinuteChange(failedChange);
      setAnnouncement({ message: result.failure.message, error: true });
      return;
    }

    const nextMinutes = Object.fromEntries(
      Object.entries(result.minutesByPlayerId).map(([id, minutes]) => [
        id,
        String(minutes)
      ])
    );
    latestMinutesRef.current = nextMinutes;
    dispatch({ type: "set-rotation-minutes", minutes: nextMinutes });

    const changedPlayer = roster.find((player) => player.id === playerId);
    const redistribution = result.adjustedPlayerIds
      .map((id) => {
        const player = roster.find((candidate) => candidate.id === id);
        const delta =
          (result.minutesByPlayerId[id] ?? 0) - (currentMinutes[id] ?? 0);
        return `${player?.name ?? "Rotation player"} ${delta > 0 ? "+" : ""}${delta}`;
      })
      .join(", ");
    const successfulChange = {
      message:
        result.redistributedMinutes === 0
          ? `${changedPlayer?.name ?? "Player"} remains at ${requestedMinutes} minutes.`
          : `${changedPlayer?.name ?? "Player"} set to ${requestedMinutes}. ${redistribution}.`,
      targetId: playerId,
      redistributedIds: result.adjustedPlayerIds
    };
    pendingMinuteChangeRef.current = successfulChange;
    setMinuteChange(successfulChange);
  }

  function finishMinuteChange(): void {
    const pendingChange = pendingMinuteChangeRef.current;
    pendingMinuteChangeRef.current = undefined;
    if (pendingChange !== undefined) {
      setAnnouncement({ message: pendingChange.message, error: false });
    }
    setGroupByPlayerId(groupRotationPlayers(latestMinutesRef.current));
  }

  function renderRotationPlayer(
    row: { player: PlayerPreview; minutes: number },
    variant: "starter" | "bench" | "backup"
  ): React.JSX.Element {
    const { player, minutes } = row;
    const selected = player.id === selectedPlayer.id;
    const changeClass =
      minuteChange?.targetId === player.id
        ? " is-minute-target"
        : minuteChange?.redistributedIds.includes(player.id)
          ? " is-minute-redistributed"
          : "";

    return (
      <li key={player.id}>
        <article
          className={`rotation-player-card rotation-player-card--${variant}${
            selected ? " is-selected" : ""
          }${changeClass}`}
        >
          <button
            aria-controls="rotation-player-inspector"
            aria-current={selected ? "true" : undefined}
            className="rotation-player-card__select"
            onClick={() =>
              dispatch({ type: "select-player", playerId: player.id })
            }
            type="button"
          >
            <span style={{ gridColumn: "1 / -1", minWidth: 0 }}>
              <PlayerIdentity
                appearance={player.appearance}
                badge={player.number}
                classYear={player.classYear}
                identityKey={player.id}
                name={player.name}
                overall={player.overall}
                position={player.position}
                variant={variant === "starter" ? "card" : "row"}
              />
            </span>
          </button>
          <div className="rotation-minute-control">
            <label htmlFor={`rotation-minutes-${player.id}`}>
              <span>
                Minutes
                {player.availability === "limited"
                  ? ` · capped ${player.maxMinutes}`
                  : ""}
              </span>
              <output>{minutes}</output>
            </label>
            <input
              aria-label={`Minutes for ${player.name}`}
              aria-valuetext={`${minutes} minutes`}
              id={`rotation-minutes-${player.id}`}
              max={player.maxMinutes}
              min={0}
              onBlur={finishMinuteChange}
              onChange={(event) =>
                setPlayerMinutes(player.id, Number(event.currentTarget.value))
              }
              onPointerUp={finishMinuteChange}
              step={1}
              type="range"
              value={minutes}
            />
          </div>
        </article>
      </li>
    );
  }

  return (
    <div className="rotation-layout team-command-layout" data-rotation-view>
      <section
        className="rotation-editor team-command-center"
        aria-label="Rotation minute allocation"
      >
        {minuteChange !== undefined && (
          <p className="minute-change-notice">{minuteChange.message}</p>
        )}
        {announcement !== undefined && (
          <p
            aria-live={announcement.error ? "assertive" : "polite"}
            className="sr-only"
            role={announcement.error ? "alert" : "status"}
          >
            {announcement.message}
          </p>
        )}

        {!validation.isValid && (
          <p className="minute-change-notice" role="alert">
            {validation.globalIssues.join(" ")}
          </p>
        )}

        <section
          aria-labelledby="rotation-starting-five-title"
          className="lineup-group lineup-group--starters"
        >
          <header className="lineup-group__heading">
            <div>
              <span className="section-kicker">
                {validation.assignedPlayers} active ·{" "}
                {unavailablePlayers.length} unavailable
              </span>
              <h3 id="rotation-starting-five-title">Starting Five</h3>
            </div>
            <span
              aria-label={`${validation.totalMinutes} of 200 total minutes; ${starterMinutes} minutes assigned to starters`}
              className={`lineup-group__allocation${
                validation.isValid ? " is-complete" : " is-incomplete"
              }`}
            >
              <strong>{validation.totalMinutes}/200</strong> total ·{" "}
              {starterMinutes}m starters
            </span>
          </header>
          <ol className="starting-five-grid">
            {startingFive.map((row) => renderRotationPlayer(row, "starter"))}
          </ol>
        </section>

        <section
          aria-labelledby="rotation-bench-title"
          className="lineup-group lineup-group--bench"
        >
          <header className="lineup-group__heading">
            <div>
              <span className="section-kicker">Second unit</span>
              <h3 id="rotation-bench-title">Bench</h3>
            </div>
            <span>{benchRotation.length} players</span>
          </header>
          {benchRotation.length > 0 ? (
            <ul className="bench-rotation-list">
              {benchRotation.map((row) => renderRotationPlayer(row, "bench"))}
            </ul>
          ) : (
            <p className="lineup-group__empty">No bench minutes assigned.</p>
          )}
        </section>

        <section
          aria-labelledby="rotation-backups-title"
          className="lineup-group lineup-group--backups"
        >
          <header className="lineup-group__heading">
            <div>
              <span className="section-kicker">Next player up</span>
              <h3 id="rotation-backups-title">Backups</h3>
            </div>
            <span>{backupPlayers.length} available</span>
          </header>
          {backupPlayers.length > 0 ? (
            <ul className="backup-player-list">
              {backupPlayers.map((row) => renderRotationPlayer(row, "backup"))}
            </ul>
          ) : (
            <p className="lineup-group__empty">
              Every available player has minutes.
            </p>
          )}
        </section>

        <section
          aria-labelledby="rotation-development-title"
          className="lineup-group lineup-group--development"
        >
          <header className="lineup-group__heading">
            <div>
              <span className="section-kicker">Cannot enter rotation</span>
              <h3 id="rotation-development-title">Unavailable / Development</h3>
            </div>
            <span>{unavailablePlayers.length} players</span>
          </header>
          <ul className="development-player-list">
            {unavailablePlayers.map(({ player }) => {
              const selected = player.id === selectedPlayer.id;
              return (
                <li key={player.id}>
                  <button
                    aria-controls="rotation-player-inspector"
                    aria-current={selected ? "true" : undefined}
                    className={selected ? "is-selected" : undefined}
                    onClick={() =>
                      dispatch({ type: "select-player", playerId: player.id })
                    }
                    type="button"
                  >
                    <span style={{ gridColumn: "1 / -1", minWidth: 0 }}>
                      <PlayerIdentity
                        appearance={player.appearance}
                        badge={player.number}
                        classYear={player.classYear}
                        identityKey={player.id}
                        name={player.name}
                        position={player.position}
                        variant="row"
                      />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <footer className="team-command-actions">
          <span>Preview only · changes are not saved</span>
          <button
            className="text-button team-command-actions__reset"
            onClick={() => {
              latestMinutesRef.current = { ...initialRotationMinutes };
              pendingMinuteChangeRef.current = undefined;
              setMinuteChange(undefined);
              setAnnouncement({
                message: "Preview rotation reset to 200 minutes.",
                error: false
              });
              setGroupByPlayerId(groupRotationPlayers(initialRotationMinutes));
              dispatch({ type: "reset-rotation" });
            }}
            type="button"
          >
            Reset minutes
          </button>
        </footer>
      </section>

      <aside
        aria-labelledby="rotation-player-inspector-title"
        className="player-drawer rotation-audit"
        id="rotation-player-inspector"
        role="region"
      >
        <header
          className="player-drawer__header"
          style={{ gridTemplateColumns: "minmax(0, 1fr)" }}
        >
          <h2 className="sr-only" id="rotation-player-inspector-title">
            {selectedPlayer.name}
          </h2>
          <PlayerIdentity
            appearance={selectedPlayer.appearance}
            badge={selectedPlayer.number}
            classYear={selectedPlayer.classYear}
            identityKey={selectedPlayer.id}
            name={selectedPlayer.name}
            overall={selectedPlayer.overall}
            position={selectedPlayer.position}
            status={selectedPlayer.availabilityLabel}
            variant="profile"
          />
        </header>
        <dl className="drawer-summary">
          <div>
            <dt>Rotation</dt>
            <dd>{selectedMinutes} minutes</dd>
          </div>
          <div>
            <dt>Limit</dt>
            <dd>{selectedPlayer.maxMinutes} minutes</dd>
          </div>
          <div>
            <dt>Role</dt>
            <dd>{selectedPlayer.role}</dd>
          </div>
          <div>
            <dt>Profile</dt>
            <dd>{selectedPlayer.archetype}</dd>
          </div>
        </dl>
        <section aria-labelledby="rotation-balance-title">
          <span className="section-kicker">Team allocation</span>
          <h3 id="rotation-balance-title">Floor balance</h3>
          <div className="rotation-balance">
            {(
              [
                ["Guards", groupMinutes.guards],
                ["Wings", groupMinutes.wings],
                ["Bigs", groupMinutes.bigs]
              ] as const
            ).map(([label, minutes]) => (
              <div key={label}>
                <span>{label}</span>
                <i aria-hidden="true">
                  <b style={{ width: `${Math.min(100, minutes / 1.1)}%` }} />
                </i>
                <strong>{minutes}m</strong>
              </div>
            ))}
          </div>
        </section>
        <button
          className="text-button player-drawer__profile-action"
          onClick={() => dispatch({ type: "navigate", route: "roster" })}
          type="button"
        >
          Open full profile
        </button>
      </aside>
    </div>
  );
}

export function ContextInspector({
  state,
  validation
}: {
  state: PreviewState;
  validation: RotationValidation;
}): React.JSX.Element {
  const program =
    programs.find((item) => item.id === state.selectedProgramId) ??
    programs[0]!;
  const player =
    roster.find((item) => item.id === state.selectedPlayerId) ?? roster[0]!;

  if (state.route === "new-dynasty") {
    return (
      <aside className="context-inspector">
        <header>
          <span className="section-kicker">Appointment desk</span>
          <h2>League request</h2>
          <p>UNSIGNED · PROGRAM ASSIGNMENT PENDING</p>
        </header>
        <div className="association-seal" aria-hidden="true">
          <strong>365</strong>
          <span>Division I programs</span>
        </div>
        <dl className="inspector-metrics">
          <div>
            <dt>Authority</dt>
            <dd>
              {state.dynastyMode === "program" ? "Program" : "Coach career"}
            </dd>
          </div>
          <div>
            <dt>Preview seed</dt>
            <dd>{state.previewSeed}</dd>
          </div>
          <div>
            <dt>Generator</dt>
            <dd>Runs on save</dd>
          </div>
        </dl>
        <section className="inspector-note">
          <span>Saved generation</span>
          <p>
            Dynasty creation builds the programs, conferences, arenas, and
            rosters before the appointment step opens.
          </p>
        </section>
        <InspectorFooter />
      </aside>
    );
  }

  if (state.route === "programs") {
    return (
      <aside className="context-inspector">
        <header>
          <span className="section-kicker">Selected program</span>
          <h2>{program.shortName}</h2>
          <p>{program.conference}</p>
        </header>
        <ProgramMark
          className="program-monogram"
          decorative
          displayName={program.shortName}
          programId={program.id}
        />
        <dl className="inspector-metrics">
          <div>
            <dt>Region</dt>
            <dd>{program.region}</dd>
          </div>
          <div>
            <dt>Prestige</dt>
            <dd>{program.prestige}</dd>
          </div>
          <div>
            <dt>Preview roster</dt>
            <dd>{program.rosterCount}</dd>
          </div>
          <div>
            <dt>Home floor</dt>
            <dd>{program.arena}</dd>
          </div>
        </dl>
        <section className="inspector-note">
          <span>Program identity</span>
          <p>{program.identity}</p>
        </section>
        <section className="inspector-note">
          <span>Board expectation</span>
          <p>{program.expectation}</p>
        </section>
        <InspectorFooter />
      </aside>
    );
  }

  if (state.route === "roster") {
    return (
      <aside className="context-inspector">
        <header>
          <span className="section-kicker">Player context</span>
          <h2>{player.name}</h2>
          <p>
            #{player.number} · {player.position} · {player.classYear}
          </p>
        </header>
        <div className="profile-overall" aria-hidden="true">
          <strong>{player.overall}</strong>
          <span>overall preview</span>
        </div>
        <AvailabilityFlag player={player} />
        <dl className="inspector-metrics">
          <div>
            <dt>Role</dt>
            <dd>{player.role}</dd>
          </div>
          <div>
            <dt>Archetype</dt>
            <dd>{player.archetype}</dd>
          </div>
          <div>
            <dt>Minute ceiling</dt>
            <dd>{player.maxMinutes}</dd>
          </div>
        </dl>
        <section className="inspector-note">
          <span>Profile source</span>
          <p>
            Preview roster. Ratings and eligibility update after a dynasty
            loads.
          </p>
        </section>
        <InspectorFooter />
      </aside>
    );
  }

  return (
    <aside className="context-inspector">
      <header>
        <span className="section-kicker">Validation inspector</span>
        <h2>{validation.isValid ? "Rotation clear" : "Rotation blocked"}</h2>
        <p>PREVIEW RULES · NO SAVE WRITTEN</p>
      </header>
      <div
        className={`validation-score${
          validation.isValid ? " validation-score--valid" : ""
        }`}
      >
        <strong>{validation.totalMinutes}</strong>
        <span>of 200 minutes</span>
      </div>
      <dl className="inspector-metrics">
        <div>
          <dt>Players assigned</dt>
          <dd>{validation.assignedPlayers}</dd>
        </div>
        <div>
          <dt>Player issues</dt>
          <dd>{Object.keys(validation.playerIssues).length}</dd>
        </div>
        <div>
          <dt>Team issues</dt>
          <dd>{validation.globalIssues.length}</dd>
        </div>
      </dl>
      <section className="inspector-note">
        <span>Next integration</span>
        <p>
          Save the rotation after every player has a valid role and minute
          total.
        </p>
      </section>
      <InspectorFooter />
    </aside>
  );
}

function InspectorFooter(): React.JSX.Element {
  return (
    <footer className="inspector-footer">
      <span>Roster version</span>
      <strong>UI-M2.01</strong>
    </footer>
  );
}

function PhoneSaves() {
  const host = typeof window === "undefined" ? undefined : window.CbbAndroid;
  if (!host) return null;
  return (
    <>
      <button
        type="button"
        className="button button--secondary"
        onClick={() => host.importSave()}
      >
        Import dynasty
      </button>
      {host.hasCopies() && (
        <button
          type="button"
          className="button button--secondary"
          onClick={() => host.copies()}
        >
          Saved copies
        </button>
      )}
    </>
  );
}

function DynastyStateView({
  runtime,
  dispatch,
  onRetry
}: {
  runtime: DynastyRuntimeState;
  dispatch: Dispatch<PreviewAction>;
  onRetry: () => void;
}): React.JSX.Element {
  const isError = runtime.status === "error";
  const isEmpty = runtime.status === "empty";
  const isSupportingLoad = runtime.status === "ready";
  const isSupportingError =
    isSupportingLoad && /could not|unavailable/i.test(runtime.message ?? "");
  const title =
    runtime.status === "loading"
      ? "Loading your dynasty"
      : isSupportingLoad
        ? isSupportingError
          ? "This workspace could not be loaded"
          : "Loading this workspace"
        : runtime.status === "needs-control"
          ? "Finish choosing your program"
          : "The dynasty could not be loaded";
  if (isEmpty)
    return (
      <section className="dynasty-welcome">
        <div>
          <h2>No dynasty save exists</h2>
          <p>
            Take a head coaching job or run a program through coaching changes.
            Choose your role, generate the league, and pick your school.
          </p>
          <button
            type="button"
            className="button button--primary"
            onClick={() => dispatch({ type: "navigate", route: "new-dynasty" })}
          >
            Create a dynasty
          </button>
          <PhoneSaves />
        </div>
        <dl>
          <div>
            <dt>Programs</dt>
            <dd>{starterUniversePreview.programCount}</dd>
          </div>
          <div>
            <dt>Conferences</dt>
            <dd>{starterUniversePreview.conferenceCount}</dd>
          </div>
        </dl>
      </section>
    );
  const actions =
    isError || isSupportingError ? (
      <>
        <PhoneSaves />
        <button
          className="button button--secondary"
          onClick={onRetry}
          type="button"
        >
          Retry load
        </button>
      </>
    ) : undefined;
  return (
    <RouteState
      actions={actions}
      kicker="Dynasty save"
      message={runtime.message ?? title}
      state={
        runtime.status === "loading" || (isSupportingLoad && !isSupportingError)
          ? "loading"
          : runtime.status === "needs-control"
            ? "action-required"
            : "error"
      }
      title={title}
    />
  );
}

const programSourceLabels: Partial<Record<RouteId, string>> = {
  "week-dashboard": "Home",
  "live-game": "Game",
  schedule: "Schedule",
  "league-overview": "League",
  programs: "Program directory",
  rankings: "Rankings",
  "national-tournament": "Tournament",
  "inbox-news": "Inbox",
  scores: "Scores",
  history: "History",
  standings: "Standings"
};

export function App({
  initialPreviewState
}: {
  initialPreviewState?: PreviewState;
} = {}): React.JSX.Element {
  const isPhone = usePhone();
  const [restoredGameDestination] = useState(readStoredGameDestination);
  const [storedGameDestinationWitness, setStoredGameDestinationWitness] =
    useState<string | undefined>(() =>
      restoredGameDestination === undefined
        ? undefined
        : `${restoredGameDestination.view}:${restoredGameDestination.seasonId}:${restoredGameDestination.gameId}`
    );
  const [state, dispatch] = useReducer(
    previewReducer,
    restoredGameDestination === undefined
      ? (initialPreviewState ?? createInitialPreviewState())
      : {
          ...(initialPreviewState ?? createInitialPreviewState()),
          ...(restoredGameDestination.programId
            ? {
                programDetailProgramId: restoredGameDestination.programId,
                programDetailReturnRoute: "programs" as const,
                programTab: "Schedule" as const
              }
            : {}),
          route: "live-game"
        }
  );
  usePhoneBack(state.route, (route) => {
    if (state.route === "program-detail") {
      dispatch({ type: "close-program-detail" });
      return;
    }
    if (
      state.route === "live-game" &&
      (liveGameRuntime.analytics ||
        liveGameRuntime.analyticsRequest ||
        (gameSourceRoute && previewGameId && !liveGameRuntime.session)) &&
      (!liveGameRuntime.session || liveGameRuntime.session.persisted)
    ) {
      void closeAuthoritativeLiveGame();
      return;
    }
    dispatch({ type: "navigate", route });
  });
  const [dynastyRuntime, setDynastyRuntime] = useState<DynastyRuntimeState>(
    () => ({
      status: desktopApi() === undefined ? "demo" : "loading",
      programs: [],
      message:
        desktopApi() === undefined
          ? "Exhibition mode is active. Changes are not saved."
          : "Loading your dynasty…"
    })
  );
  const [liveGameRuntime, setLiveGameRuntime] = useState<LiveGameRuntimeState>(
    () => ({
      status: desktopApi() === undefined ? "demo" : "idle",
      mode: readPreferredGameMode(),
      events: [],
      message:
        desktopApi() === undefined
          ? "Exhibition mode is active. Games are not saved."
          : "Advance to a scheduled game, then choose a session mode."
    })
  );
  // Recaps and future previews share the game workspace. Keep the active
  // session alive while browsing them, including the current revealed plays.
  const [suspendedGame, setSuspendedGame] = useState<{
    runtime: LiveGameRuntimeState;
    returnRoute: RouteId;
  }>();
  const activeSession =
    liveGameRuntime.session ?? suspendedGame?.runtime.session;
  const [seasonRun, setSeasonRun] = useState<SeasonRun>();
  const [quickSimBusy, setQuickSimBusy] = useState(false);
  const pauseSeason = useRef(false);
  const calendarInFlight = useRef(false);
  const [calendarAction, setCalendarAction] = useState<CalendarActionView>(
    () => ({
      status: "idle",
      message:
        desktopApi() === undefined
          ? "Calendar actions are unavailable in exhibition mode."
          : "Ready to advance without simulating a scheduled game."
    })
  );
  const updates = useHomeUpdates(
    dynastyRuntime.status === "ready" ? dynastyRuntime.dashboard : undefined,
    state.route === "rankings" &&
      !!dynastyRuntime.league &&
      dynastyRuntime.programs.length > 0,
    state.route === "live-game" &&
      liveGameRuntime.analytics?.game.seasonId ===
        dynastyRuntime.dashboard?.summary.seasonId
      ? liveGameRuntime.analytics?.game.gameId
      : undefined
  );
  const [financeProspect, setFinanceProspect] = useState<string>();
  useEffect(() => {
    if (state.route !== "recruiting") setFinanceProspect(undefined);
  }, [state.route]);
  const [recruitingCheck, setRecruitingCheck] = useState<RecruitingCheck>();
  const [weekDevelopment, setWeekDevelopment] = useState<
    DevelopmentView | "unknown"
  >();
  // Both routes show the same saved week. Switching between them must not
  // erase completed checks or enqueue new reads behind a recovery scan.
  const onWeekFeed =
    state.route === "week-dashboard" || state.route === "inbox-news";
  const weekDecisions = dynastyRuntime.dashboard
    ? coachingWeek(
        dynastyRuntime.dashboard,
        isPhone,
        recruitingCheck ??
          (onWeekFeed &&
          dynastyRuntime.status === "ready" &&
          calendarAction.status !== "busy"
            ? "checking"
            : undefined),
        dynastyRuntime.roster,
        dynastyRuntime.economy,
        weekDevelopment
      )
    : [];
  const [checkingAdvance, setCheckingAdvance] = useState(false);
  const [recruitingWarning, setRecruitingWarning] = useState<string>();
  const homeCheck = useRef<Promise<RecruitingCheck> | undefined>(undefined);
  const calendarScope = useRef(0);
  useLayoutEffect(() => {
    const scope = ++calendarScope.current;
    setRecruitingCheck(undefined);
    setWeekDevelopment(undefined);
    setRecruitingWarning(undefined);
    const dashboard = dynastyRuntime.dashboard;
    if (
      !onWeekFeed ||
      !dashboard ||
      dashboard.offseasonReview ||
      calendarAction.status === "busy" ||
      dynastyRuntime.status !== "ready"
    )
      return;
    const pending = checkRecruiting(dashboard);
    homeCheck.current = pending;
    void pending.then((check) => {
      if (calendarScope.current === scope) setRecruitingCheck(check);
    });
    const api = desktopApi();
    if (api?.loadDevelopment) {
      void api
        .loadDevelopment({
          contractVersion: CONTRACT_VERSION,
          requestId: nextRequestId("week-development")
        })
        .then(({ development }) => {
          if (calendarScope.current === scope) setWeekDevelopment(development);
        })
        .catch((error: unknown) => {
          if (
            calendarScope.current === scope &&
            (error as { code?: string } | null)?.code !== "not-found"
          )
            setWeekDevelopment("unknown");
        });
    }
    return () => {
      homeCheck.current = undefined;
    };
  }, [
    onWeekFeed,
    dynastyRuntime.dashboard,
    dynastyRuntime.status,
    calendarAction.status
  ]);
  const [gamePlanRuntime, setGamePlanRuntime] = useState<GamePlanRuntimeState>(
    () => ({
      status: "idle",
      message:
        desktopApi() === undefined
          ? "Saved game plans are unavailable in exhibition mode."
          : "Open Game Plan or Schemes to load the saved strategy."
    })
  );
  const [gamePlanScope, setGamePlanScope] = useState<StrategyScope>("matchup");
  const [previewGameId, setPreviewGameId] = useState<string | undefined>(
    restoredGameDestination?.view === "preview"
      ? restoredGameDestination.gameId
      : undefined
  );
  const [gameSourceRoute, setGameSourceRoute] = useState<RouteId | undefined>(
    restoredGameDestination?.returnRoute
  );
  const headingRef = useRef<HTMLHeadingElement>(null);
  const workboardRef = useRef<HTMLElement>(null);
  const navigationRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const previousRoute = useRef<RouteId>(state.route);
  const leagueScroll = useRef(0);
  const scoutingFromGame =
    state.route === "program-detail" &&
    state.programDetailReturnRoute === "live-game";
  const gameScroll = useRef(0);
  function scoutGameTeam(programId: string) {
    gameScroll.current = workboardRef.current?.scrollTop ?? 0;
    dispatch({
      type: "open-program-detail",
      programId,
      returnRoute: "live-game"
    });
  }
  const scouting =
    state.route === "program-detail" ||
    (state.route === "live-game" && gameSourceRoute === "program-detail");
  const leagueSource = scoutingFromGame
    ? state.programBehindGame?.programDetailReturnRoute
    : scouting
      ? state.programDetailReturnRoute
      : state.route;
  function openSchool(programId: string, tab: "Feed" | "Players" = "Feed") {
    leagueScroll.current = workboardRef.current?.scrollTop ?? 0;
    dispatch({
      type: "open-program-detail",
      programId,
      returnRoute: state.route,
      tab
    });
  }

  const didHydrate = useRef(false);
  const dynastyHydrationRequestToken = useRef(0);
  const gamePlanAuthorityGeneration = useRef(0);
  const gameAnalyticsRequestToken = useRef(0);
  const didRestoreGameDestination = useRef(false);
  const liveGameActionInFlight = useRef(false);
  const liveGameBoundaryCounts = useRef({ finish: 0, start: 0 });
  const liveGameIdentityWitness = useRef<{
    analyticsGameId?: string;
    sessionGameId?: string;
  }>({});
  const leagueMemoryPageCache = useRef(new Map<string, LeagueMemoryPage>());
  const leagueMemoryPageRequests = useRef(
    new Map<string, Promise<LeagueMemoryPage>>()
  );
  const loadedSlices = useRef<{
    token: number;
    loaded: Set<string>;
    inFlight: Set<string>;
    programsSeasonId?: string | undefined;
  }>({
    token: 0,
    loaded: new Set(),
    inFlight: new Set()
  });
  const archivedSeasonRequest = useRef(0);
  function resetLoadedSlices(token: number, keepProgramsForSeasonId?: string) {
    archivedSeasonRequest.current++;
    const previousProgramsSeason = loadedSlices.current.programsSeasonId;
    loadedSlices.current = {
      token,
      loaded: new Set(),
      inFlight: new Set(),
      programsSeasonId:
        keepProgramsForSeasonId !== undefined &&
        keepProgramsForSeasonId === previousProgramsSeason
          ? previousProgramsSeason
          : undefined
    };
  }
  async function hydrateDynasty(background = false): Promise<boolean> {
    const api = desktopApi();
    if (api === undefined) {
      return false;
    }
    const requestToken = dynastyHydrationRequestToken.current + 1;
    dynastyHydrationRequestToken.current = requestToken;
    if (!background)
      setDynastyRuntime((current) => ({
        ...current,
        status: "loading",
        message: "Loading your dynasty…"
      }));
    try {
      const summaryResult = await api.loadDynastySummary({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("summary")
      });
      if (dynastyHydrationRequestToken.current !== requestToken) return false;
      if (!summaryResult.summary.control.configured) {
        const programsResult = await api.listPrograms({
          contractVersion: CONTRACT_VERSION,
          requestId: nextRequestId("programs-for-control")
        });
        if (dynastyHydrationRequestToken.current !== requestToken) return false;
        resetLoadedSlices(requestToken);
        setDynastyRuntime({
          status: "needs-control",
          summary: summaryResult.summary,
          programs: programsResult.programs,
          message:
            "The universe is saved. Choose the program and role this career will control."
        });
        dispatch({ type: "navigate", route: "new-dynasty" });
        return false;
      }
      dispatch({
        type: "set-mode",
        mode: summaryResult.summary.control.mode
      });
      const selectedProgramId = summaryResult.summary.control.programId;
      const dashboardResult = await api.loadWeekDashboard({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("dashboard"),
        programId: selectedProgramId
      });
      if (dynastyHydrationRequestToken.current !== requestToken) return false;
      const seasonId = dashboardResult.dashboard.summary.seasonId;
      resetLoadedSlices(requestToken, seasonId);
      setDynastyRuntime((current) => ({
        status: "ready",
        summary: dashboardResult.dashboard.summary,
        dashboard: dashboardResult.dashboard,
        programs:
          loadedSlices.current.programsSeasonId === seasonId
            ? current.programs
            : [],
        economy: undefined,
        message: "Dynasty loaded."
      }));
      setCalendarAction({
        status: "idle",
        ...(dashboardResult.dashboard.offseasonReview
          ? { offseasonReview: dashboardResult.dashboard.offseasonReview }
          : {}),
        message: dashboardResult.dashboard.offseasonReview
          ? "Season complete. Review your results before starting the next year."
          : dashboardResult.dashboard.advanceBlockedByGameId === undefined
            ? "Ready to advance without simulating a scheduled game."
            : "Your next game is ready."
      });
      setLiveGameRuntime((current) =>
        current.session === undefined
          ? {
              ...current,
              status: "idle",
              message:
                dashboardResult.dashboard.advanceBlockedByGameId === undefined
                  ? "Advance to a scheduled game, then choose a session mode."
                  : "Choose a game mode to start."
            }
          : current
      );
      return true;
    } catch (error) {
      if (boundaryErrorCode(error) === "not-found") {
        setDynastyRuntime({
          status: "empty",
          programs: [],
          message: "No dynasty save exists yet. Create one from New Dynasty."
        });
        return false;
      }
      setDynastyRuntime({
        status: "error",
        programs: [],
        message: boundaryErrorMessage(
          error,
          "Dynasty data could not be loaded safely."
        )
      });
      return false;
    }
  }

  async function createDynasty(): Promise<void> {
    const api = desktopApi();
    if (api === undefined) {
      return;
    }
    setDynastyRuntime({
      status: "loading",
      programs: [],
      message: "Generating and committing the deterministic universe…"
    });
    try {
      await api.createDynasty({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("create"),
        mode: state.dynastyMode,
        seed: state.seedDraft,
        rules: { preset: "division-one-2026", startSeason: 2026 }
      });
      await hydrateDynasty();
    } catch (error) {
      setDynastyRuntime({
        status: "error",
        programs: [],
        message: boundaryErrorMessage(
          error,
          "Dynasty creation failed without changing the previous save."
        )
      });
    }
  }

  async function configureDynastyControl(programId: string): Promise<void> {
    const api = desktopApi();
    if (api === undefined) {
      return;
    }
    setDynastyRuntime((current) => ({
      ...current,
      message: "Saving your program and control mode to the dynasty…"
    }));
    try {
      const result = await api.configureDynastyControl({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("configure-control"),
        mode: state.dynastyMode,
        programId
      });
      if (
        !result.summary.control.configured ||
        result.summary.control.programId !== programId
      ) {
        throw new Error("The saved control assignment did not match.");
      }
      const hydrated = await hydrateDynasty();
      if (hydrated) {
        dispatch({ type: "navigate", route: "week-dashboard" });
      }
    } catch (error) {
      setDynastyRuntime((current) => ({
        ...current,
        status: "needs-control",
        message: boundaryErrorMessage(
          error,
          "The program choice could not be saved safely."
        )
      }));
    }
  }

  async function saveAuthoritativeRotation(
    assignments: RotationAssignmentInput[],
    coaching?: RotationCoaching
  ): Promise<void> {
    const api = desktopApi();
    const authoritativeRoster = dynastyRuntime.roster;
    if (api === undefined || authoritativeRoster === undefined) {
      return;
    }
    const result = await api.updateProgramRotation({
      contractVersion: CONTRACT_VERSION,
      requestId: nextRequestId("rotation"),
      programId: authoritativeRoster.program.id,
      expectedRevision: authoritativeRoster.basketballRevision,
      coaching,
      assignments
    });
    setDynastyRuntime((current) => ({
      ...current,
      status: "ready",
      summary: result.roster.summary,
      roster: result.roster,
      message: "Rotation committed atomically."
    }));
  }

  async function submitAuthoritativeBoosterRequest(
    request: SubmitBoosterRequest
  ): Promise<ProgramsCommandResult> {
    const api = desktopApi();
    if (api === undefined) {
      throw new Error("Booster requests require an open dynasty save.");
    }
    const result = await api.submitBoosterRequest(request);
    if (result.programs === undefined) {
      throw new Error("Booster request did not return an operations view.");
    }
    const programOperations = result.programs;
    setDynastyRuntime((current) => ({
      ...current,
      status: "ready",
      programOperations,
      message:
        result.status === "cancelled"
          ? "Booster request cancelled without changing the save."
          : result.idempotentReplay
            ? "The saved booster request was loaded without applying it twice."
            : "Booster request committed atomically."
    }));
    if (result.status === "applied") {
      await syncLeagueMemoryAfterMutation(api, "booster-request");
    }
    return result;
  }

  async function syncLeagueMemoryAfterMutation(
    api: NonNullable<Window["cbb"]>,
    scope: string
  ): Promise<void> {
    if (typeof api.syncLeagueMemory !== "function") {
      return;
    }
    try {
      const result = await api.syncLeagueMemory({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId(`league-memory-after-${scope}`)
      });
      setDynastyRuntime((current) => ({
        ...current,
        leagueMemory: result.authority
      }));
    } catch {
      // The source mutation is already authoritative. Older native addons may
      // not expose league memory until the next application update/reload.
    }
  }

  async function applyAuthoritativeProgramsAction(
    command: ProgramsOperationsCommand
  ): Promise<ProgramsCommandResult> {
    const api = desktopApi();
    if (api === undefined) {
      throw new Error("Program actions require an open dynasty save.");
    }
    const result = await applyProgramsOperationsCommand(api, command);
    if (result.programs === undefined) {
      throw new Error("Programs action did not return an operations view.");
    }
    const programOperations = result.programs;
    setDynastyRuntime((current) => ({
      ...current,
      status: "ready",
      programOperations,
      message:
        result.status === "cancelled"
          ? "Facility project advancement cancelled without changing the save."
          : result.idempotentReplay
            ? "The saved facility action was loaded without applying it twice."
            : "Facility project advanced atomically."
    }));
    if (result.status === "applied") {
      await syncLeagueMemoryAfterMutation(api, "programs-action");
    }
    return result;
  }

  async function applyAuthoritativeInstitutionalAction(
    command: ApplyInstitutionalActionRequest
  ): Promise<ProgramsCommandResult> {
    const api = desktopApi();
    if (api === undefined) {
      throw new Error("Institutional actions require an open dynasty save.");
    }
    const result = await api.applyInstitutionalAction(command);
    if (result.programs === undefined || result.economy === undefined) {
      throw new Error(
        "Institutional action did not return complete saved program and budget data."
      );
    }
    const reloadedPrograms = result.programs;
    const economyResult = await api.loadEconomy({
      contractVersion: CONTRACT_VERSION,
      requestId: nextRequestId("economy-after-institutional-action")
    });
    if (
      economyResult.economy === undefined ||
      economyResult.economy.revision !== result.economy.revision ||
      economyResult.economy.digest !== result.economy.digest ||
      economyResult.economy.checkpointDigest !== result.economy.checkpointDigest
    ) {
      throw new Error(
        "Reloaded budget data does not match the saved institutional decision."
      );
    }
    const reloadedEconomy = economyResult.economy;
    const institutionalLabel =
      result.institutionalResult?.result === "facility-project"
        ? "Facility project funded"
        : result.institutionalResult?.result === "facility-maintenance"
          ? "Facility maintenance funded"
          : result.institutionalResult?.result === "coach-employment"
            ? "Coach contract funded"
            : result.institutionalResult?.result === "coach-payment"
              ? "Coach salary season paid"
              : result.institutionalResult?.result === "coach-separation"
                ? "Coach separation settled"
                : result.institutionalResult?.result === "coach-career-move"
                  ? "Coach-career move funded"
                  : "Institutional decision committed";
    setDynastyRuntime((current) => ({
      ...current,
      economy: reloadedEconomy,
      status: "ready",
      programOperations: reloadedPrograms,
      message:
        result.status === "cancelled"
          ? "Institutional decision cancelled without changing the save."
          : result.idempotentReplay
            ? `${institutionalLabel}; the saved result was replayed without charging twice.`
            : `${institutionalLabel} atomically across Programs and Economy.`
    }));
    if (result.status === "applied") {
      await syncLeagueMemoryAfterMutation(api, "institutional-action");
    }
    return result;
  }

  async function loadAuthoritativeGamePlan(): Promise<void> {
    const api = desktopApi();
    const programId = dynastyRuntime.dashboard?.program.id;
    const gameId =
      gamePlanScope === "matchup"
        ? dynastyRuntime.dashboard?.nextGame?.gameId
        : undefined;
    if (api === undefined || programId === undefined) return;
    const requestGeneration = advanceAuthorityGeneration(
      gamePlanAuthorityGeneration
    );
    setGamePlanRuntime((current) => ({
      ...current,
      status: "loading",
      message: "Loading the saved program strategy…"
    }));
    try {
      const result = await api.loadGamePlan({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("game-plan-load"),
        programId,
        ...(gameId === undefined ? {} : { gameId })
      });
      if (
        !isCurrentAuthorityGeneration(
          gamePlanAuthorityGeneration,
          requestGeneration
        )
      ) {
        return;
      }
      const scopeLabel =
        result.gamePlan.gameId === null
          ? "season plan"
          : result.gamePlan.strategySource === "game-override"
            ? "opponent override"
            : "season plan inherited for this opponent";
      setGamePlanRuntime({
        status: "clean",
        gamePlan: result.gamePlan,
        draft: result.gamePlan.strategy,
        message: result.gamePlan.persisted
          ? `Saved ${scopeLabel} loaded.`
          : result.gamePlan.gameId === null
            ? "Coach strategy loaded. Save it to establish this season's plan."
            : `The ${scopeLabel} is loaded. Save to create an opponent-specific override.`
      });
    } catch (error) {
      if (
        !isCurrentAuthorityGeneration(
          gamePlanAuthorityGeneration,
          requestGeneration
        )
      ) {
        return;
      }
      setGamePlanRuntime((current) => ({
        ...current,
        status: "error",
        message: boundaryErrorMessage(
          error,
          "The program strategy could not be loaded safely."
        )
      }));
    }
  }

  function changeGamePlanScope(scope: StrategyScope): void {
    if (scope === gamePlanScope) return;
    advanceAuthorityGeneration(gamePlanAuthorityGeneration);
    setGamePlanScope(scope);
    setGamePlanRuntime({
      status: "idle",
      message:
        scope === "season"
          ? "Loading the saved season plan…"
          : "Loading the saved matchup plan…"
    });
  }

  function changeGamePlanDraft(strategy: GamePlanStrategy): void {
    setGamePlanRuntime((current) => ({
      ...current,
      status: "dirty",
      draft: strategy,
      message: "Strategy changed locally. Save to commit it to this season."
    }));
  }

  function resetGamePlanDraft(): void {
    setGamePlanRuntime((current) =>
      current.gamePlan === undefined
        ? current
        : {
            ...current,
            status: "clean",
            draft: current.gamePlan.strategy,
            message: "Unsaved strategy changes were discarded."
          }
    );
  }

  async function saveAuthoritativeGamePlan(): Promise<void> {
    const api = desktopApi();
    const current = gamePlanRuntime;
    if (
      api === undefined ||
      current.gamePlan === undefined ||
      current.draft === undefined
    ) {
      return;
    }
    const requestGeneration = gamePlanAuthorityGeneration.current;
    setGamePlanRuntime({
      ...current,
      status: "saving",
      message: "Saving the strategy for this season…"
    });
    try {
      const result = await api.saveGamePlan({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("game-plan-save"),
        programId: current.gamePlan.programId,
        seasonId: current.gamePlan.seasonId,
        ...(current.gamePlan.gameId === null
          ? {}
          : { gameId: current.gamePlan.gameId }),
        expectedRevision: current.gamePlan.revision,
        operation: "save",
        strategy: current.draft
      });
      if (
        !isCurrentAuthorityGeneration(
          gamePlanAuthorityGeneration,
          requestGeneration
        )
      ) {
        return;
      }
      setGamePlanRuntime({
        status: "saved",
        gamePlan: result.gamePlan,
        draft: result.gamePlan.strategy,
        message:
          result.gamePlan.gameId === null
            ? "Season strategy saved."
            : "Matchup plan saved and ready."
      });
    } catch (error) {
      if (
        !isCurrentAuthorityGeneration(
          gamePlanAuthorityGeneration,
          requestGeneration
        )
      ) {
        return;
      }
      setGamePlanRuntime((previous) => ({
        ...previous,
        status: boundaryErrorCode(error) === "conflict" ? "conflict" : "error",
        message:
          boundaryErrorCode(error) === "conflict"
            ? "The saved strategy changed elsewhere. Reload before making another edit."
            : boundaryErrorMessage(
                error,
                "The strategy was not saved; your previous plan is unchanged."
              )
      }));
    }
  }

  async function clearAuthoritativeGamePlanOverride(): Promise<void> {
    const api = desktopApi();
    const current = gamePlanRuntime.gamePlan;
    if (
      api === undefined ||
      current === undefined ||
      current.gameId === null ||
      current.strategySource !== "game-override"
    ) {
      return;
    }
    const requestGeneration = gamePlanAuthorityGeneration.current;
    setGamePlanRuntime((runtime) => ({
      ...runtime,
      status: "saving",
      message: "Clearing the matchup plan…"
    }));
    try {
      const result = await api.saveGamePlan({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("game-plan-clear"),
        programId: current.programId,
        seasonId: current.seasonId,
        gameId: current.gameId,
        expectedRevision: current.revision,
        operation: "clear",
        disposition: "apply"
      });
      if (
        !isCurrentAuthorityGeneration(
          gamePlanAuthorityGeneration,
          requestGeneration
        )
      ) {
        return;
      }
      setGamePlanRuntime({
        status: "clean",
        gamePlan: result.gamePlan,
        draft: result.gamePlan.strategy,
        message: "Matchup plan cleared; this game now uses the season default."
      });
    } catch (error) {
      if (
        !isCurrentAuthorityGeneration(
          gamePlanAuthorityGeneration,
          requestGeneration
        )
      ) {
        return;
      }
      setGamePlanRuntime((runtime) => ({
        ...runtime,
        status: boundaryErrorCode(error) === "conflict" ? "conflict" : "error",
        message: boundaryErrorMessage(
          error,
          "The matchup override could not be cleared safely."
        )
      }));
    }
  }

  async function hydrateAfterSaveReplacement(): Promise<boolean> {
    advanceAuthorityGeneration(gamePlanAuthorityGeneration);
    setGamePlanRuntime(gamePlanRuntimeAfterSaveReplacement());
    return hydrateDynasty();
  }

  async function selectArchivedSeason(seasonId: string): Promise<void> {
    const api = desktopApi();
    if (api === undefined) return;
    const token = ++archivedSeasonRequest.current;
    setDynastyRuntime((current) => ({
      ...current,
      message: "Loading the selected archived season…"
    }));
    try {
      const result = await api.loadPostseasonHistory({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("postseason-history-season"),
        seasonId
      });
      if (archivedSeasonRequest.current !== token) return;
      setDynastyRuntime((current) => ({
        ...current,
        status: "ready",
        historyIndex: result.historyIndex,
        ...(result.selectedSeason === undefined
          ? {}
          : { selectedSeason: result.selectedSeason }),
        message: `Archived season ${result.selectedSeason?.seasonYear ?? seasonId} loaded.`
      }));
    } catch (error) {
      if (archivedSeasonRequest.current !== token) return;
      setDynastyRuntime((current) => ({
        ...current,
        status: "error",
        message: boundaryErrorMessage(
          error,
          "The archived season could not be loaded safely."
        )
      }));
    }
  }

  function requestSeasonSimulation(gameId?: string): void {
    const dashboard = dynastyRuntime.dashboard;
    if (
      !dashboard ||
      calendarInFlight.current ||
      liveGameActionInFlight.current
    )
      return;
    setSeasonRun({
      ...(gameId ? { gameId } : {}),
      team: dashboard.program.displayName,
      year: dashboard.summary.seasonYear,
      phase: "confirm",
      progress: initialProgress(dashboard)
    });
  }

  async function runSeasonSimulation(plan: SimulationPlan): Promise<void> {
    const api = desktopApi();
    const dashboard = dynastyRuntime.dashboard;
    if (
      !api ||
      !dashboard ||
      calendarInFlight.current ||
      activeSession ||
      seasonRun?.phase !== "confirm" ||
      !claimLiveGameAction(liveGameActionInFlight)
    )
      return;
    calendarInFlight.current = true;
    pauseSeason.current = false;
    setSeasonRun({ ...seasonRun, phase: "running" });
    clearStoredGameDestination();
    gameAnalyticsRequestToken.current++;
    setLiveGameRuntime((current) => ({
      status: "idle",
      mode: current.mode,
      events: [],
      message: "Simulating season…"
    }));
    let progress = seasonRun.progress;
    try {
      const review = await simulateSeason(
        api,
        dashboard,
        (next) => {
          progress = next;
          setSeasonRun((current) => current && { ...current, progress: next });
        },
        () => pauseSeason.current,
        plan
      );
      if (!(await hydrateDynasty()))
        throw new Error("Reload the saved season before continuing.");
      dispatch({ type: "navigate", route: "week-dashboard" });
      if (review) {
        setCalendarAction({
          status: "idle",
          offseasonReview: review,
          message:
            "Season complete. Review the results before starting the next year."
        });
        setSeasonRun(undefined);
      } else {
        setSeasonRun({ ...seasonRun, progress, phase: "paused" });
      }
    } catch (error) {
      await hydrateDynasty();
      dispatch({ type: "navigate", route: "week-dashboard" });
      setSeasonRun({
        ...seasonRun,
        progress,
        phase: "error",
        error: boundaryErrorMessage(
          error,
          "Check the saved schedule before resuming."
        )
      });
    } finally {
      calendarInFlight.current = false;
      releaseLiveGameAction(liveGameActionInFlight);
    }
  }

  async function quickSimNextGame(): Promise<void> {
    const api = desktopApi();
    const dashboard = dynastyRuntime.dashboard;
    if (
      !api ||
      !dashboard ||
      dashboard.resumableGame ||
      calendarInFlight.current ||
      activeSession ||
      !claimLiveGameAction(liveGameActionInFlight)
    )
      return;
    calendarInFlight.current = true;
    setQuickSimBusy(true);
    clearStoredGameDestination();
    gameAnalyticsRequestToken.current++;
    setLiveGameRuntime((current) => ({
      status: "idle",
      mode: current.mode,
      events: [],
      message: "Simulating next game…"
    }));
    try {
      const review = await simulateSeason(
        api,
        dashboard,
        () => undefined,
        () => false,
        { until: "one", protectRecruiting: false }
      );
      await hydrateDynasty();
      if (review) {
        setCalendarAction({
          status: "idle",
          offseasonReview: review,
          message:
            "Season complete. Review the results before starting the next year."
        });
      }
    } catch (error) {
      await hydrateDynasty();
      setCalendarAction({
        status: "error",
        message: boundaryErrorMessage(
          error,
          "Could not simulate the next game safely."
        )
      });
    } finally {
      setQuickSimBusy(false);
      calendarInFlight.current = false;
      releaseLiveGameAction(liveGameActionInFlight);
    }
  }

  function suspendCurrentGame(): void {
    if (liveGameRuntime.session) {
      setSuspendedGame({
        runtime: liveGameRuntime,
        returnRoute: gameSourceRoute ?? "week-dashboard"
      });
    }
  }

  async function resumeGame(): Promise<void> {
    const api = desktopApi();
    const dashboard = dynastyRuntime.dashboard;
    if (
      !api ||
      !dashboard ||
      calendarInFlight.current ||
      liveGameActionInFlight.current
    )
      return;
    gameAnalyticsRequestToken.current++;
    if (suspendedGame && activeSession) {
      const { gameId, seasonId } = activeSession.game;
      setGameSourceRoute(suspendedGame.returnRoute);
      setPreviewGameId(gameId);
      writeStoredGameDestination({
        view: "preview",
        gameId,
        seasonId,
        returnRoute: suspendedGame.returnRoute
      });
      setStoredGameDestinationWitness(`preview:${seasonId}:${gameId}`);
      setLiveGameRuntime(suspendedGame.runtime);
      setSuspendedGame(undefined);
      dispatch({ type: "navigate", route: "live-game" });
      return;
    }
    if (liveGameRuntime.session) {
      dispatch({ type: "navigate", route: "live-game" });
      return;
    }
    const ref = dashboard.resumableGame;
    if (!ref || !claimLiveGameAction(liveGameActionInFlight)) return;
    try {
      const { session, events } = await api.resumeLiveGameSession({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("resume"),
        sessionId: ref.sessionId,
        expectedSnapshotDigest: ref.snapshotDigest
      });
      assertStartedLiveGameIdentity(session, ref.gameId);
      if (
        session.game.seasonId !== dashboard.summary.seasonId ||
        session.controlledProgramId !== dashboard.program.id
      )
        throw new Error("This game belongs to a different season.");
      setGameSourceRoute("week-dashboard");
      setPreviewGameId(ref.gameId);
      setLiveGameRuntime({
        mode: session.mode,
        session,
        events,
        status: session.status === "complete" ? "complete" : "active",
        message: "Saved game resumed."
      });
      dispatch({ type: "navigate", route: "live-game" });
    } catch (error) {
      setCalendarAction({
        status: "error",
        message: boundaryErrorMessage(error, "Could not resume the saved game.")
      });
    } finally {
      releaseLiveGameAction(liveGameActionInFlight);
    }
  }

  async function advanceAuthoritativeCalendar(
    offseasonAction?: "commit",
    reviewedRecruiting = false
  ): Promise<void> {
    const host = desktopApi();
    const programId = dynastyRuntime.dashboard?.program.id;
    const target = dynastyRuntime.dashboard?.nextGame?.gameId;
    let lastSavedDay: number | undefined;
    const api =
      isPhone && host && programId && target && !offseasonAction
        ? {
            ...host,
            async advanceCalendar(request: AdvanceCalendarRequest) {
              let latest = await host.advanceCalendar(request);
              // Only cross advancing preseason markers for the same fixture.
              while (
                latest.stoppedFor === "phase-boundary" &&
                latest.advanced &&
                latest.toDay > latest.fromDay &&
                latest.dashboard.nextGame?.gameId === target &&
                !latest.dashboard.advanceBlockedByGameId
              ) {
                const { dashboard } = latest;
                lastSavedDay = latest.toDay;
                setDynastyRuntime((current) => ({
                  ...current,
                  summary: dashboard.summary,
                  dashboard
                }));
                latest = await host.advanceCalendar(
                  buildAdvanceCalendarRequest(
                    programId,
                    nextRequestId("advance")
                  )
                );
              }
              return latest;
            }
          }
        : host;
    if (api === undefined || programId === undefined) {
      return;
    }
    if (calendarInFlight.current || liveGameActionInFlight.current) return;
    if (activeSession || dynastyRuntime.dashboard?.resumableGame) {
      await resumeGame();
      return;
    }
    const dashboard = dynastyRuntime.dashboard;
    if (
      !reviewedRecruiting &&
      !offseasonAction &&
      dashboard &&
      dashboard.summary.phase === "offseason" &&
      !dashboard.advanceBlockedByGameId
    ) {
      const today = dashboard.calendarDay ?? dashboard.summary.day;
      const destination = advanceDestination(dashboard, isPhone);
      if (destination > today) {
        const scope = calendarScope.current;
        calendarInFlight.current = true;
        setCheckingAdvance(true);
        const check = await checkBeforeAdvance(dashboard, homeCheck.current);
        setCheckingAdvance(false);
        calendarInFlight.current = false;
        if (scope !== calendarScope.current) return;
        const warning = weekWarning(check, destination, today);
        if (warning) {
          setRecruitingWarning(warning);
          return;
        }
      }
    }
    calendarInFlight.current = true;
    setCalendarAction((current) => ({
      status: "busy",
      message:
        offseasonAction === "commit"
          ? "Committing the reviewed offseason and opening the next season…"
          : "Advancing the calendar to its next event…",
      ...(offseasonAction === "commit" && current.offseasonReview !== undefined
        ? { offseasonReview: current.offseasonReview }
        : {})
    }));
    try {
      if (offseasonAction === "commit" && api.syncLeagueMemory) {
        await api.syncLeagueMemory({
          contractVersion: CONTRACT_VERSION,
          requestId: nextRequestId("archive-memory")
        });
      }
      const result = await api.advanceCalendar(
        buildAdvanceCalendarRequest(
          programId,
          nextRequestId(
            offseasonAction === "commit" ? "offseason-commit" : "advance"
          ),
          offseasonAction
        )
      );
      // A completed recap may still be open when the coach used the menu
      // to return home. It must never take precedence over the next tipoff.
      if (
        isPhone &&
        liveGameRuntime.analytics &&
        (!liveGameRuntime.session || liveGameRuntime.session.persisted) &&
        result.dashboard.advanceBlockedByGameId
      ) {
        setLiveGameRuntime((current) => ({
          status: "idle",
          mode: current.mode,
          events: [],
          message: "Game day"
        }));
        clearStoredGameDestination();
        setStoredGameDestinationWitness(undefined);
      }
      const transition = result.seasonTransition;
      const offseasonReview = result.offseasonReview;
      const transitionMessage =
        transition === undefined
          ? undefined
          : `Season ${transition.completedSeasonYear} archived. Welcome to ${transition.nextSeasonYear}; ${transition.postseasonGamesSimulated} postseason games resolved and offseason systems reset.`;
      const offseasonReviewMessage =
        offseasonReview === undefined
          ? undefined
          : `${offseasonReview.seasonYear} postseason is complete after ${offseasonReview.postseasonGamesSimulated} games. Review the offseason checklist, then start ${offseasonReview.seasonYear + 1}.`;
      const resultMessage =
        transitionMessage ??
        offseasonReviewMessage ??
        (result.advanced
          ? `Advanced to day ${result.toDay}; stopped for ${result.stoppedFor}.`
          : result.stoppedFor === "postseason-game"
            ? `Advance stopped at postseason game ${result.blockedByGameId ?? "unknown"}.`
            : `Advance stopped at scheduled game ${result.blockedByGameId ?? "unknown"}.`);
      const nextToken = dynastyHydrationRequestToken.current + 1;
      dynastyHydrationRequestToken.current = nextToken;
      const nextSeasonId = result.dashboard.summary.seasonId;
      resetLoadedSlices(
        nextToken,
        transition === undefined ? nextSeasonId : undefined
      );
      setDynastyRuntime((current) => ({
        status: "ready",
        summary: result.dashboard.summary,
        dashboard: result.dashboard,
        programs:
          transition === undefined &&
          loadedSlices.current.programsSeasonId === nextSeasonId
            ? current.programs
            : [],
        economy: undefined,
        message: resultMessage
      }));
      const stopMessage =
        result.stoppedFor === "scheduled-game" ||
        result.stoppedFor === "postseason-game"
          ? `${result.dashboard.nextGame?.dateLabel ?? `Day ${result.dashboard.summary.day}`} · Your next game is ready.`
          : `Advanced to day ${result.toDay}; stopped for ${result.stoppedFor.replaceAll("-", " ")}.`;
      setCalendarAction({
        status: "idle",
        message: transitionMessage ?? offseasonReviewMessage ?? stopMessage,
        ...(offseasonReview === undefined ? {} : { offseasonReview }),
        ...(transition === undefined ? {} : { seasonTransition: transition })
      });
      if (
        (result.stoppedFor === "scheduled-game" ||
          result.stoppedFor === "postseason-game") &&
        (result.blockedByGameId ?? result.dashboard.advanceBlockedByGameId) !==
          undefined
      ) {
        openUpcomingGame(
          result.blockedByGameId ?? result.dashboard.advanceBlockedByGameId!,
          result.dashboard
        );
      } else if (transition) {
        setPreviewGameId(undefined);
        clearStoredGameDestination();
        setLiveGameRuntime((current) => ({
          status: "idle",
          mode: current.mode,
          events: [],
          message: "New season ready."
        }));
        setGamePlanRuntime(gamePlanRuntimeAfterSaveReplacement());
        dispatch({ type: "navigate", route: "week-dashboard" });
      }
    } catch (error) {
      if (lastSavedDay !== undefined) await hydrateDynasty(true);
      setCalendarAction({
        status: "error",
        ...(offseasonAction === "commit" && offseasonReview
          ? { offseasonReview }
          : {}),
        message:
          lastSavedDay !== undefined && dashboard
            ? `Saved through ${slateDate(lastSavedDay, dashboard.summary.seasonYear)}. The next advance failed. Check your schedule before retrying.`
            : boundaryErrorMessage(
                error,
                "The calendar could not advance. Check your saved schedule."
              )
      });
    } finally {
      calendarInFlight.current = false;
    }
  }

  async function loadLeagueMemoryPage(
    input: LeagueMemoryPageInput
  ): Promise<LeagueMemoryPage> {
    const api = desktopApi();
    if (api === undefined || typeof api.loadLeagueMemoryPage !== "function") {
      throw new Error("League history pages are unavailable in this build.");
    }
    // History can be the first consumer of the scores index on a new save.
    // Wait for the native revision before looking up even a cached first page.
    let authority = dynastyRuntime.leagueMemory;
    if (state.route === "history" && !input.cursor && api.syncLeagueMemory) {
      const result = await api.syncLeagueMemory({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("history-finals")
      });
      authority = result.authority;
    }
    const cacheKey = [
      authority?.revision ?? 0,
      authority?.authoritativeDigest ?? "no-authority",
      input.seasonId,
      input.kind ?? "all",
      input.cursor ?? "first"
    ].join(":");
    const cached = leagueMemoryPageCache.current.get(cacheKey);
    if (cached !== undefined) return cached;
    const pending = leagueMemoryPageRequests.current.get(cacheKey);
    if (pending !== undefined) return pending;
    const request = api
      .loadLeagueMemoryPage({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("league-memory-page"),
        seasonId: input.seasonId,
        ...(input.kind === undefined ? {} : { kind: input.kind }),
        ...(input.cursor === undefined ? {} : { cursor: input.cursor }),
        limit: 100
      })
      .then((result) => {
        leagueMemoryPageCache.current.set(cacheKey, result.page);
        if (leagueMemoryPageCache.current.size > 12) {
          const oldestKey = leagueMemoryPageCache.current.keys().next().value;
          if (oldestKey !== undefined) {
            leagueMemoryPageCache.current.delete(oldestKey);
          }
        }
        setDynastyRuntime((current) => ({
          ...current,
          leagueMemory:
            current.leagueMemory !== undefined &&
            current.leagueMemory.revision > result.page.authority.revision
              ? current.leagueMemory
              : result.page.authority
        }));
        return result.page;
      })
      .finally(() => leagueMemoryPageRequests.current.delete(cacheKey));
    leagueMemoryPageRequests.current.set(cacheKey, request);
    return request;
  }

  function setLiveGameMode(mode: GameExperienceMode): void {
    try {
      window.localStorage.setItem("cbb:game-mode:v1", mode);
    } catch {
      /* Keep the session preference when storage is unavailable. */
    }
    setLiveGameRuntime((current) => ({
      ...current,
      mode,
      status: current.status === "error" ? "idle" : current.status,
      message:
        current.session === undefined
          ? `${mode === "liveCoach" ? "Live coach" : mode} mode selected.`
          : current.message
    }));
  }

  function openUpcomingGame(
    gameId: string,
    dashboard = dynastyRuntime.dashboard
  ): void {
    if (liveGameActionInFlight.current) return;
    if (
      (activeSession?.game.gameId ?? dashboard?.resumableGame?.gameId) ===
      gameId
    ) {
      void resumeGame();
      return;
    }
    gameAnalyticsRequestToken.current++;

    const game =
      dashboard?.nextGame?.gameId === gameId
        ? dashboard.nextGame
        : dashboard?.upcomingGames.find(
            (candidate) => candidate.gameId === gameId
          );
    if (game === undefined) return;
    suspendCurrentGame();
    const seasonId = dashboard?.summary.seasonId;
    const returnRoute =
      state.route === "live-game" ? "week-dashboard" : state.route;
    liveGameBoundaryCounts.current = { finish: 0, start: 0 };
    liveGameIdentityWitness.current = {};
    setGameSourceRoute(returnRoute);
    if (seasonId !== undefined) {
      writeStoredGameDestination({
        view: "preview",
        gameId: game.gameId,
        seasonId,
        returnRoute
      });
      setStoredGameDestinationWitness(`preview:${seasonId}:${game.gameId}`);
    }
    setPreviewGameId(game.gameId);
    setLiveGameRuntime((current) => ({
      ...current,
      status: "idle",
      events: [],
      session: undefined,
      analytics: undefined,
      analyticsRequest: undefined,
      message:
        dashboard?.advanceBlockedByGameId === game.gameId
          ? `${game.opponentName} is stopped at tipoff. Choose Instant, Watch, or Live Coach.`
          : `${game.opponentName} is scheduled for ${game.dateLabel ?? `day ${game.day}`}. Advance the calendar to make it playable.`
    }));
    dispatch({ type: "navigate", route: "live-game" });
  }

  async function startAuthoritativeLiveGame(): Promise<void> {
    const api = desktopApi();
    const programId = dynastyRuntime.dashboard?.program.id;
    const launch = resolveLiveGameLaunch(
      dynastyRuntime.dashboard,
      previewGameId
    );
    const targetGameId = launch.playableGameId;
    if (api === undefined || programId === undefined) {
      return;
    }
    if (targetGameId === undefined) {
      setLiveGameRuntime((current) => ({
        ...current,
        status: "error",
        message:
          launch.blockReason ??
          "This matchup cannot be started from the current schedule state."
      }));
      return;
    }
    if (activeSession || dynastyRuntime.dashboard?.resumableGame)
      return resumeGame();
    if (!claimLiveGameAction(liveGameActionInFlight)) return;
    const mode = liveGameRuntime.mode;
    setLiveGameRuntime((current) => ({
      ...current,
      status: "busy",
      events: [],
      session: undefined,
      analytics: undefined,
      analyticsRequest: undefined,
      message: `Starting ${mode === "liveCoach" ? "live coach" : mode} session…`
    }));
    try {
      liveGameBoundaryCounts.current.start += 1;
      const result = await api.startLiveGameSession({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("live-start"),
        programId,
        gameId: targetGameId,
        mode
      });
      assertStartedLiveGameIdentity(result.session, targetGameId);
      liveGameIdentityWitness.current.sessionGameId =
        result.session.game.gameId;
      if (result.session.mode === "instant") {
        await persistCompletedInstantSession(
          result,
          persistAuthoritativeLiveGame
        );
        return;
      }
      setLiveGameRuntime((current) => ({
        ...current,
        status: result.session.status === "complete" ? "complete" : "active",
        events: result.events,
        mode: result.session.mode,
        session: result.session,
        message:
          result.session.status === "complete"
            ? "The game is over. Save the final to update the season."
            : `${result.session.game.home.shortName} vs ${result.session.game.away.shortName} is ready.`
      }));
    } catch (error) {
      setLiveGameRuntime((current) => ({
        ...current,
        status: "error",
        message: boundaryErrorMessage(
          error,
          "The live game session could not be started safely."
        )
      }));
    } finally {
      releaseLiveGameAction(liveGameActionInFlight);
    }
  }

  async function advanceAuthoritativeLiveGame(
    watchBatches: 1 | 4 = 4
  ): Promise<void> {
    const api = desktopApi();
    const session = liveGameRuntime.session;
    if (api === undefined || session === undefined) {
      return;
    }
    if (!claimLiveGameAction(liveGameActionInFlight)) return;
    setLiveGameRuntime((current) => ({
      ...current,
      status: "busy",
      message:
        session.mode === "watch"
          ? "Following the action…"
          : "Advancing to the next declared checkpoint…"
    }));
    try {
      const result = await api.advanceLiveGameSession({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("live-advance"),
        sessionId: session.sessionId,
        expectedSnapshotDigest: session.snapshotDigest,
        checkpointBatches: session.mode === "watch" ? watchBatches : 1
      });
      setLiveGameRuntime((current) => ({
        ...current,
        status: result.session.status === "complete" ? "complete" : "active",
        events: [...current.events, ...result.events].slice(-512),
        session: result.session,
        message:
          result.session.status === "awaitingCommand"
            ? "Checkpoint reached. Live coach tactics are available."
            : result.session.status === "complete"
              ? "Final event revealed. Save the final to update the season."
              : "Game advanced."
      }));
    } catch (error) {
      setLiveGameRuntime((current) => ({
        ...current,
        status: "error",
        message: boundaryErrorMessage(
          error,
          "Playback could not advance safely."
        )
      }));
    } finally {
      releaseLiveGameAction(liveGameActionInFlight);
    }
  }

  async function applyAuthoritativeTactic(
    command: LiveTacticalCommand,
    label: string
  ): Promise<void> {
    const api = desktopApi();
    const session = liveGameRuntime.session;
    if (api === undefined || session === undefined) {
      return;
    }
    if (!claimLiveGameAction(liveGameActionInFlight)) return;
    setLiveGameRuntime((current) => ({
      ...current,
      status: "busy",
      message: `Applying ${label} at the declared checkpoint…`
    }));
    try {
      const result = await api.applyLiveGameCommand({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("live-command"),
        sessionId: session.sessionId,
        expectedSnapshotDigest: session.snapshotDigest,
        commandId: nextRequestId("live-tactic"),
        command
      });
      setLiveGameRuntime((current) => ({
        ...current,
        status: "active",
        session: result.session,
        message: `${label} applied for the next possession.`
      }));
    } catch (error) {
      setLiveGameRuntime((current) => ({
        ...current,
        status: "error",
        message: boundaryErrorMessage(
          error,
          `${label} was rejected without changing the session.`
        )
      }));
    } finally {
      releaseLiveGameAction(liveGameActionInFlight);
    }
  }

  async function substituteAuthoritativePlayers(
    outId: string,
    inId: string
  ): Promise<void> {
    const session = liveGameRuntime.session;
    if (session === undefined) {
      return;
    }
    const controlledPlayers = session.players.filter(
      (player) => player.programId === session.controlledProgramId
    );
    const playerOut = controlledPlayers.find(
      (player) => player.onFloor && player.playerId === outId
    );
    const playerIn = controlledPlayers.find(
      (player) =>
        !player.onFloor && player.personalFouls < 5 && player.playerId === inId
    );
    if (playerOut === undefined || playerIn === undefined) {
      setLiveGameRuntime((current) => ({
        ...current,
        status: "error",
        message:
          "This substitution is no longer available. Choose a player on the floor and an eligible substitute."
      }));
      return;
    }
    await applyAuthoritativeTactic(
      {
        kind: "substitute",
        playerOutId: playerOut.playerId,
        playerInId: playerIn.playerId
      },
      `${playerIn.displayName} for ${playerOut.displayName}`
    );
  }

  async function changeAuthoritativeCoverage(
    defense: "standardMan" | "dropCoverage" | "twoThreeZone"
  ): Promise<void> {
    await applyAuthoritativeTactic(
      { kind: "setDefensiveCoverage", defense },
      `Coverage: ${defense === "dropCoverage" ? "Drop" : defense === "twoThreeZone" ? "2–3 zone" : "Man-to-man"}`
    );
  }

  async function changeAuthoritativeTempo(
    pace: "deliberate" | "balanced" | "fast"
  ): Promise<void> {
    await applyAuthoritativeTactic(
      { kind: "setTempo", pace },
      `${pace.charAt(0).toUpperCase()}${pace.slice(1)} tempo`
    );
  }

  async function persistAuthoritativeLiveGame(
    session: NonNullable<LiveGameRuntimeState["session"]>,
    startedEvents?: LiveGameRuntimeState["events"]
  ): Promise<void> {
    const api = desktopApi();
    if (api === undefined) return;
    setLiveGameRuntime((current) => ({
      ...current,
      status: "busy",
      ...(startedEvents === undefined ? {} : { events: startedEvents }),
      session,
      analytics: undefined,
      message:
        session.mode === "instant"
          ? "Instant simulation complete. Saving the final…"
          : "Finalizing analytics and atomically updating the season…"
    }));
    try {
      liveGameBoundaryCounts.current.finish += 1;
      const returnRoute = resolveLiveGameReturnRoute(
        gameSourceRoute,
        liveGameRuntime.analyticsRequest
      );
      const result = await finishPersistedLiveGame({
        boundary: api,
        session,
        nextRequestId,
        hydrateDynasty,
        onPersisted: (persistedSession, analytics) => {
          liveGameIdentityWitness.current.analyticsGameId =
            analytics.game.gameId;
          writeStoredGameDestination({
            view: "recap",
            gameId: analytics.game.gameId,
            seasonId: analytics.game.seasonId,
            returnRoute
          });
          setStoredGameDestinationWitness(
            `recap:${analytics.game.seasonId}:${analytics.game.gameId}`
          );
          setGameSourceRoute(returnRoute);
          setLiveGameRuntime((current) => ({
            ...current,
            status: "busy",
            session: persistedSession,
            analytics,
            message: "Final saved. Refreshing the schedule…"
          }));
        }
      });
      if (!result.hydrated) {
        setLiveGameRuntime((current) => ({
          ...current,
          status: "error",
          message:
            "The final was saved, but the updated schedule could not be reloaded."
        }));
        return;
      }
      setLiveGameRuntime((current) =>
        completedLiveGameRecapState(current, result.analytics)
      );
      setDynastyRuntime((current) => ({
        ...current,
        message: "Final saved; schedule and record refreshed."
      }));
      setCalendarAction({
        status: "idle",
        message: "Final saved; the next safe-event advance is ready."
      });
    } catch (error) {
      setLiveGameRuntime((current) => ({
        ...current,
        status: "error",
        message: boundaryErrorMessage(
          error,
          "The game was not saved; the season is unchanged."
        )
      }));
    }
  }

  async function finishAuthoritativeLiveGame(): Promise<void> {
    const session = liveGameRuntime.session;
    if (session === undefined || !claimLiveGameAction(liveGameActionInFlight))
      return;
    try {
      await persistAuthoritativeLiveGame(session);
    } finally {
      releaseLiveGameAction(liveGameActionInFlight);
    }
  }

  async function closeAuthoritativeLiveGame(): Promise<void> {
    const api = desktopApi();
    const session = liveGameRuntime.session;
    const returnRoute = resolveLiveGameReturnRoute(
      gameSourceRoute,
      liveGameRuntime.analyticsRequest
    );
    if (api === undefined) {
      return;
    }
    if (!claimLiveGameAction(liveGameActionInFlight)) return;
    try {
      if (session === undefined) {
        gameAnalyticsRequestToken.current++;
        setLiveGameRuntime((current) => ({
          status: "idle",
          mode: current.mode,
          events: [],
          analyticsRequest: undefined,
          message: "Game recap closed."
        }));
        clearStoredGameDestination();
        setStoredGameDestinationWitness(undefined);
        setGameSourceRoute(undefined);
        dispatch({ type: "navigate", route: returnRoute });
        return;
      }
      setLiveGameRuntime((current) => ({
        ...current,
        status: "busy",
        message: session.persisted
          ? "Closing the saved game…"
          : "Cancelling this game…"
      }));
      try {
        await api.closeLiveGameSession({
          contractVersion: CONTRACT_VERSION,
          requestId: nextRequestId("live-close"),
          sessionId: session.sessionId,
          expectedSnapshotDigest: session.snapshotDigest,
          disposition: session.persisted ? "close" : "cancel"
        });
        if (dynastyRuntime.dashboard?.resumableGame) await hydrateDynasty();
        setLiveGameRuntime((current) => ({
          status: "idle",
          mode: current.mode,
          events: [],
          analyticsRequest: undefined,
          message: session.persisted
            ? "Game closed. The final remains available from the schedule."
            : "Game cancelled without changing the season."
        }));
        clearStoredGameDestination();
        setStoredGameDestinationWitness(undefined);
        setGameSourceRoute(undefined);
        dispatch({ type: "navigate", route: returnRoute });
      } catch (error) {
        setLiveGameRuntime((current) => ({
          ...current,
          status: "error",
          message: boundaryErrorMessage(
            error,
            "The session could not be closed safely."
          )
        }));
      }
    } finally {
      releaseLiveGameAction(liveGameActionInFlight);
    }
  }

  async function openGameAnalytics(
    gameId: string | undefined,
    requestedSeasonId?: string,
    requestedReturnRoute?: RouteId
  ): Promise<void> {
    const api = desktopApi();
    const seasonId =
      requestedSeasonId ?? dynastyRuntime.dashboard?.summary.seasonId;
    if (api === undefined || gameId === undefined || seasonId === undefined) {
      return;
    }
    if (liveGameActionInFlight.current || calendarInFlight.current) return;
    const currentGame = liveGameRuntime.analytics?.game;
    if (
      scoutingFromGame &&
      currentGame?.gameId === gameId &&
      currentGame.seasonId === seasonId
    ) {
      dispatch({ type: "close-program-detail", returnToGame: true });
      return;
    }
    gameScroll.current = 0;
    suspendCurrentGame();
    const requestToken = gameAnalyticsRequestToken.current + 1;
    gameAnalyticsRequestToken.current = requestToken;
    const returnRoute =
      requestedReturnRoute ??
      (state.route === "live-game"
        ? (liveGameRuntime.analyticsRequest?.returnRoute ?? "live-game")
        : state.route);
    setGameSourceRoute(returnRoute);
    writeStoredGameDestination({
      view: "recap",
      gameId,
      seasonId,
      returnRoute,
      ...(returnRoute === "program-detail" && state.programDetailProgramId
        ? { programId: state.programDetailProgramId }
        : {})
    });
    setStoredGameDestinationWitness(`recap:${seasonId}:${gameId}`);
    setLiveGameRuntime((current) =>
      beginGameAnalyticsRequest(current, { gameId, seasonId, returnRoute })
    );
    dispatch({
      type: "navigate",
      route: "live-game",
      ...(scoutingFromGame &&
      gameSourceRoute &&
      gameSourceRoute !== "program-detail"
        ? { replacedGameSource: gameSourceRoute }
        : {})
    });
    try {
      const result = await api.getGameAnalytics({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("live-analytics"),
        gameId,
        seasonId,
        playByPlayOffset: 0,
        playByPlayLimit: 100
      });
      if (gameAnalyticsRequestToken.current !== requestToken) return;
      if (
        result.analytics.game.gameId !== gameId ||
        result.analytics.game.seasonId !== seasonId
      ) {
        throw new TypeError("live-game-recap-identity-mismatch");
      }
      const analytics = await completeGameLog(
        api,
        result.analytics,
        nextRequestId,
        () => gameAnalyticsRequestToken.current === requestToken
      ).catch(() => result.analytics);
      if (gameAnalyticsRequestToken.current !== requestToken) return;
      liveGameIdentityWitness.current.analyticsGameId = analytics.game.gameId;
      setLiveGameRuntime((current) => ({
        ...current,
        status: "complete",
        events: [],
        session: undefined,
        analytics,
        message: "Game recap loaded."
      }));
    } catch (error) {
      if (gameAnalyticsRequestToken.current !== requestToken) return;
      setLiveGameRuntime((current) => ({
        ...current,
        status: "error",
        message: boundaryErrorMessage(
          error,
          "This saved-game recap could not be loaded."
        )
      }));
    }
  }

  async function openLatestGameAnalytics(): Promise<void> {
    await openGameAnalytics(dynastyRuntime.dashboard?.recentGames[0]?.gameId);
  }

  async function loadPlayerStatisticsSeason(
    season: number,
    scope: "archived" | "current"
  ): Promise<void> {
    const api = desktopApi();
    const control = dynastyRuntime.summary?.control;
    const programId =
      control?.configured === true ? control.programId : undefined;
    if (api === undefined || programId === undefined) {
      return;
    }
    try {
      const playerStatistics = await createPlayerSeasonStatisticsLoader(
        api,
        () => nextRequestId("player-statistics-season")
      )({
        minimumGames: 1,
        scope,
        season
      });
      setDynastyRuntime((current) => ({
        ...current,
        playerStatistics,
        message: `${season} ${scope} player record book loaded from saved game results.`
      }));
    } catch (error) {
      setDynastyRuntime((current) => ({
        ...current,
        message: boundaryErrorMessage(
          error,
          `The ${season} player record book could not be loaded safely.`
        )
      }));
    }
  }

  // Finances are optional on older saves. Read them when a consuming
  // workspace opens, including after practice or recruiting created a ledger.
  useEffect(() => {
    const api = desktopApi();
    if (
      api === undefined ||
      dynastyRuntime.status !== "ready" ||
      !routeNeedsEconomy(state.route)
    )
      return;
    let currentRequest = true;
    const token = dynastyHydrationRequestToken.current;
    void api
      .loadEconomy({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("economy-authority")
      })
      .then(({ economy }) => {
        if (!currentRequest || token !== dynastyHydrationRequestToken.current)
          return;
        setDynastyRuntime((current) => ({ ...current, economy }));
      })
      .catch((error: unknown) => {
        if (!currentRequest || token !== dynastyHydrationRequestToken.current)
          return;
        setDynastyRuntime((current) => ({
          ...current,
          economy: undefined,
          ...(boundaryErrorCode(error) === "not-found"
            ? {}
            : {
                message:
                  "Finances could not be loaded. Reopen this workspace to retry."
              })
        }));
      });
    return () => {
      currentRequest = false;
    };
  }, [state.route, dynastyRuntime.status, dynastyRuntime.dashboard]);

  useEffect(() => {
    if (!didHydrate.current && desktopApi() !== undefined) {
      didHydrate.current = true;
      void hydrateDynasty();
    }
  }, []);

  useEffect(() => {
    if (
      didRestoreGameDestination.current ||
      dynastyRuntime.status !== "ready" ||
      restoredGameDestination?.view !== "recap"
    ) {
      return;
    }
    didRestoreGameDestination.current = true;
    void openGameAnalytics(
      restoredGameDestination.gameId,
      restoredGameDestination.seasonId,
      restoredGameDestination.returnRoute
    );
  }, [dynastyRuntime.status, restoredGameDestination]);

  useEffect(() => {
    if (state.route !== "live-game" && !scoutingFromGame) {
      clearStoredGameDestination();
      setGameSourceRoute(undefined);
    }
  }, [state.route, scoutingFromGame]);

  // On-demand workspace slice loading: fetch only the data required by the
  // active route for the current hydration token instead of hydrating all
  // eleven workspaces serially on startup or after every calendar advance.
  useEffect(() => {
    const api = desktopApi();
    const summary = dynastyRuntime.summary;
    const selectedProgramId =
      summary?.control.configured === true
        ? summary.control.programId
        : undefined;
    if (
      api === undefined ||
      dynastyRuntime.status !== "ready" ||
      summary === undefined ||
      selectedProgramId === undefined
    ) {
      return;
    }
    const token = dynastyHydrationRequestToken.current;
    const tracker = loadedSlices.current;
    if (tracker.token !== token) return;

    function requestSlice<Result>(
      key: string,
      scope: string,
      fetch: () => Promise<Result>,
      merge: (
        current: DynastyRuntimeState,
        result: Result
      ) => DynastyRuntimeState,
      onSuccess?: () => void
    ): void {
      if (tracker.loaded.has(key) || tracker.inFlight.has(key)) return;
      tracker.inFlight.add(key);
      void fetch()
        .then((result) => {
          tracker.inFlight.delete(key);
          if (dynastyHydrationRequestToken.current !== token) return;
          tracker.loaded.add(key);
          onSuccess?.();
          setDynastyRuntime((current) => merge(current, result));
        })
        .catch(() => {
          tracker.inFlight.delete(key);
          if (dynastyHydrationRequestToken.current !== token) return;
          setDynastyRuntime((current) => ({
            ...current,
            message: `${scope} could not be loaded. Retry this workspace.`
          }));
        });
    }

    if (routeNeedsRoster(state.route)) {
      requestSlice(
        "roster",
        "Roster",
        () =>
          api.getProgramRoster({
            contractVersion: CONTRACT_VERSION,
            requestId: nextRequestId("roster"),
            programId: selectedProgramId
          }),
        (current, result) => ({ ...current, roster: result.roster })
      );
    }
    if (
      routeNeedsPrograms(state.route) &&
      tracker.programsSeasonId !== summary.seasonId
    ) {
      requestSlice(
        "programs",
        "Program directory",
        () =>
          api.listPrograms({
            contractVersion: CONTRACT_VERSION,
            requestId: nextRequestId("programs")
          }),
        (current, result) => ({ ...current, programs: result.programs }),
        () => {
          tracker.programsSeasonId = summary.seasonId;
        }
      );
    }
    if (routeNeedsLeague(state.route)) {
      requestSlice(
        "league",
        "League tables",
        () =>
          api.loadLeagueSnapshot({
            contractVersion: CONTRACT_VERSION,
            requestId: nextRequestId("league")
          }),
        (current, result) => ({ ...current, league: result.league })
      );
    }
    if (routeNeedsPostseasonHistory(state.route)) {
      requestSlice(
        "postseasonHistory",
        "Season history",
        () =>
          api.loadPostseasonHistory({
            contractVersion: CONTRACT_VERSION,
            requestId: nextRequestId("postseason-history")
          }),
        (current, result) => ({
          ...current,
          tournament: result.tournament,
          historyIndex: result.historyIndex,
          ...(result.selectedSeason === undefined
            ? {}
            : { selectedSeason: result.selectedSeason })
        })
      );
    }
    if (routeNeedsProgramOperations(state.route, isPhone)) {
      requestSlice(
        "programOperations",
        "Program operations",
        () =>
          api.loadPrograms({
            contractVersion: CONTRACT_VERSION,
            requestId: nextRequestId("program-operations")
          }),
        (current, result) => {
          if (result.programs === undefined) {
            throw new Error("Program operations were not returned.");
          }
          return { ...current, programOperations: result.programs };
        }
      );
    }
    if (
      routeNeedsPlayerStatistics(state.route) ||
      (state.route === "week-dashboard" &&
        dynastyRuntime.dashboard !== undefined &&
        dynastyRuntime.dashboard.wins + dynastyRuntime.dashboard.losses > 0)
    ) {
      requestSlice(
        "playerStatistics",
        "Player statistics",
        () =>
          createPlayerSeasonStatisticsLoader(api, () =>
            nextRequestId("player-statistics")
          )({
            minimumGames: 1,
            scope: "current",
            season: summary.seasonYear
          }),
        (current, result) => ({ ...current, playerStatistics: result })
      );
    }
    const syncLeagueMemory = api.syncLeagueMemory;
    if (
      routeNeedsLeagueMemory(state.route) &&
      typeof syncLeagueMemory === "function"
    ) {
      requestSlice(
        "leagueMemory",
        "Scores",
        () =>
          syncLeagueMemory({
            contractVersion: CONTRACT_VERSION,
            requestId: nextRequestId("league-memory")
          }),
        (current, result) =>
          current.status !== "ready"
            ? current
            : { ...current, leagueMemory: result.authority }
      );
    }
  }, [
    state.route,
    isPhone,
    dynastyRuntime.status,
    dynastyRuntime.dashboard,
    dynastyRuntime.summary?.seasonId,
    dynastyRuntime.summary?.seasonYear
  ]);

  useEffect(() => {
    const authority = dynastyRuntime.leagueMemory;
    if (
      state.route !== "scores" ||
      dynastyRuntime.status !== "ready" ||
      authority === undefined
    ) {
      return;
    }
    void Promise.allSettled([
      loadLeagueMemoryPage({
        kind: "final",
        seasonId: authority.currentSeasonId
      }),
      loadLeagueMemoryPage({ seasonId: authority.currentSeasonId })
    ]);
  }, [
    state.route,
    dynastyRuntime.leagueMemory?.currentSeasonId,
    dynastyRuntime.leagueMemory?.sourceSeasonRevision,
    dynastyRuntime.status
  ]);

  useEffect(() => {
    const api = desktopApi();
    const seasonId = dynastyRuntime.summary?.seasonId;
    if (
      state.route !== "scores" ||
      dynastyRuntime.status !== "ready" ||
      dynastyRuntime.leagueMemory !== undefined ||
      seasonId === undefined ||
      typeof api?.loadLeagueMemoryPage !== "function"
    ) {
      return;
    }
    void loadLeagueMemoryPage({ kind: "final", seasonId }).catch(
      () => undefined
    );
  }, [
    dynastyRuntime.leagueMemory,
    dynastyRuntime.status,
    dynastyRuntime.summary?.seasonId,
    state.route
  ]);

  useLayoutEffect(() => {
    if (previousRoute.current !== state.route) {
      const returning =
        previousRoute.current === "program-detail" &&
        ["standings", "programs", "rankings", "schedule"].includes(state.route);
      workboardRef.current?.scrollTo({
        top: returning ? leagueScroll.current : 0,
        left: 0
      });
      headingRef.current?.focus({ preventScroll: true });
      previousRoute.current = state.route;
    }
  }, [state.route]);

  const gameScreen = liveGameRuntime.analytics
    ? "final"
    : liveGameRuntime.session
      ? "live"
      : "preview";
  useLayoutEffect(() => {
    if (state.route === "live-game") {
      if (isPhone || gameScroll.current)
        workboardRef.current?.scrollTo({ top: gameScroll.current, left: 0 });
      gameScroll.current = 0;
    } else if (!scoutingFromGame) gameScroll.current = 0;
  }, [gameScreen, isPhone, state.route, scoutingFromGame]);

  function handleNavigationKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (
      event.key !== "ArrowDown" &&
      event.key !== "ArrowUp" &&
      event.key !== "ArrowRight" &&
      event.key !== "ArrowLeft" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    event.preventDefault();
    const currentIndex = navigationRefs.current.findIndex(
      (button) => button === event.target
    );
    const lastIndex = navigableSidebarItems.length - 1;
    const nextIndex =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? lastIndex
          : event.key === "ArrowDown" || event.key === "ArrowRight"
            ? (currentIndex + 1 + navigableSidebarItems.length) %
              navigableSidebarItems.length
            : (currentIndex - 1 + navigableSidebarItems.length) %
              navigableSidebarItems.length;
    navigationRefs.current[nextIndex]?.focus();
  }

  const teamTabs: ReadonlyArray<HeaderTab> = [
    {
      label: "Roster",
      active: state.route === "my-team" || state.route === "roster",
      route: "my-team"
    },
    {
      label: "Rotation",
      active: state.route === "rotation",
      route: "rotation"
    },
    {
      label: "Game Plan",
      active: state.route === "game-plan",
      route: "game-plan"
    },
    {
      label: "Playbook",
      active: state.route === "schemes",
      route: "schemes"
    },
    {
      label: "Practice",
      active: state.route === "practice-development",
      route: "practice-development"
    }
  ];
  const programTabs: ReadonlyArray<HeaderTab> = [
    {
      label: "Overview",
      active: state.route === "program-overview",
      route: "program-overview"
    },
    {
      label: "Staff & Career",
      active: state.route === "staff",
      route: "staff"
    },
    {
      label: "Retention",
      active: state.route === "nil-retention",
      route: "nil-retention"
    },
    {
      label: "Facilities",
      active: state.route === "facilities",
      route: "facilities"
    },
    {
      label: "Finance",
      active: state.route === "finances-boosters",
      route: "finances-boosters"
    },
    {
      label: "Schedule",
      active: state.route === "schedule",
      route: "schedule"
    }
  ];
  const leagueTabs: ReadonlyArray<HeaderTab> = [
    {
      label: "Standings",
      active: state.route === "league-overview" || state.route === "standings",
      route: "league-overview"
    },
    { label: "Scores", active: state.route === "scores", route: "scores" },
    {
      label: "Rankings",
      active: state.route === "rankings",
      route: "rankings"
    },
    {
      label: "Statistics",
      active: state.route === "statistics",
      route: "statistics"
    },
    {
      label: "Tournament",
      active: state.route === "national-tournament",
      route: "national-tournament"
    },
    {
      label: "Programs",
      active: state.route === "programs" || state.route === "program-detail",
      route: "programs"
    }
  ];
  const headerTabs: ReadonlyArray<HeaderTab> =
    state.route === "week-dashboard" || state.route === "inbox-news"
      ? [
          {
            label: "Today",
            active: state.route === "week-dashboard",
            route: "week-dashboard"
          },
          {
            label: "Inbox",
            active: state.route === "inbox-news",
            route: "inbox-news"
          }
        ]
      : state.route === "my-team" ||
          state.route === "roster" ||
          state.route === "rotation" ||
          state.route === "game-plan" ||
          state.route === "schemes" ||
          state.route === "practice-development"
        ? teamTabs
        : state.route === "recruiting"
          ? [{ label: "Board", active: true }]
          : state.route === "live-game"
            ? [{ label: "Gamecast", active: true }]
            : state.route === "program-overview" ||
                state.route === "staff" ||
                state.route === "nil-retention" ||
                state.route === "facilities" ||
                state.route === "finances-boosters" ||
                state.route === "schedule"
              ? programTabs
              : state.route === "league-overview" ||
                  state.route === "programs" ||
                  state.route === "program-detail" ||
                  state.route === "scores" ||
                  state.route === "standings" ||
                  state.route === "rankings" ||
                  state.route === "statistics" ||
                  state.route === "national-tournament"
                ? leagueTabs
                : state.route === "history" || state.route === "leaderboards"
                  ? [
                      {
                        label: "History",
                        active: state.route === "history",
                        route: "history"
                      },
                      {
                        label: "Records",
                        active: state.route === "leaderboards",
                        route: "leaderboards"
                      }
                    ]
                  : state.route === "settings"
                    ? [{ label: "Settings", active: true }]
                    : [{ label: "Overview", active: true }];
  const activeHeaderTab =
    headerTabs.find((tab) => tab.active) ?? headerTabs[0]!;
  const dueLiveGameId = dynastyRuntime.dashboard?.advanceBlockedByGameId;
  const liveGameLaunch = resolveLiveGameLaunch(
    dynastyRuntime.dashboard,
    previewGameId
  );
  const previewGame = liveGameLaunch.previewGame;
  // Matchup plans are keyed to the next game, even after scouting a later date.
  const planGame = dynastyRuntime.dashboard?.nextGame;
  const displayedMatchup = state.route === "live-game" ? previewGame : planGame;
  const playableLiveGameId = liveGameLaunch.playableGameId;
  const latestCompletedGameId =
    dynastyRuntime.dashboard?.recentGames[0]?.gameId;
  const liveGameRecapOpen =
    state.route === "live-game" && liveGameRuntime.analytics !== undefined;
  const liveGameWorkspaceOpen = state.route === "live-game";
  const liveGameInProgress =
    liveGameWorkspaceOpen &&
    liveGameRuntime.session !== undefined &&
    liveGameRuntime.analytics === undefined;
  const resumable = dynastyRuntime.dashboard?.resumableGame || activeSession;
  const offseasonReview = calendarAction.offseasonReview;
  const showSeasonAction =
    dynastyRuntime.status === "ready" &&
    dynastyRuntime.dashboard &&
    (state.route === "week-dashboard" || state.route === "schedule") &&
    !offseasonReview;
  const headerActions: ReadonlyArray<HeaderAction> = showSeasonAction
    ? [
        {
          kind: resumable ? "primary" : "text",
          label: resumable ? "Resume game" : "Sim season",
          disabled:
            calendarAction.status === "busy" ||
            liveGameRuntime.status === "busy",
          onClick: () =>
            resumable ? void resumeGame() : requestSeasonSimulation()
        }
      ]
    : state.route === "game-plan" && planGame !== undefined && !dueLiveGameId
      ? [
          {
            kind: "text",
            label: "Preview next game",
            onClick: () => openUpcomingGame(planGame.gameId)
          }
        ]
      : [];
  const controlledProgramId =
    dynastyRuntime.summary?.control.configured === true
      ? dynastyRuntime.summary.control.programId
      : undefined;
  const activeProgram =
    dynastyRuntime.dashboard?.program ??
    dynastyRuntime.roster?.program ??
    dynastyRuntime.programs.find(
      (program) => program.id === controlledProgramId
    );
  const activeProgramPrestige =
    activeProgram &&
    dynastyRuntime.programOperations?.controlledProgram.id === activeProgram.id
      ? dynastyRuntime.programOperations.controlledProgram.reputation
          .historical_prestige
      : (activeProgram?.prestige ??
        dynastyRuntime.programs.find(
          (program) => program.id === activeProgram?.id
        )?.prestige);
  const seasonSummary = dynastyRuntime.summary;
  const staff = dynastyRuntime.programOperations;
  const coach = staff?.controlledCoach;
  const coachName = coach
    ? staff?.coachIdentities?.[coach.id]?.displayName
    : undefined;
  const rosterReviewCount =
    dynastyRuntime.roster?.players.filter(
      (player) => player.availability !== "available"
    ).length ?? 0;
  const availablePlayerSeasons = [
    ...(seasonSummary === undefined
      ? []
      : [
          {
            label: `${seasonSummary.seasonYear} · Current season`,
            scope: "current" as const,
            season: seasonSummary.seasonYear
          }
        ]),
    ...(dynastyRuntime.historyIndex?.seasons ?? [])
      .filter((season) => season.status === "archived")
      .toSorted((left, right) => right.seasonYear - left.seasonYear)
      .map((season) => ({
        label: `${season.seasonYear} · Archived season`,
        scope: "archived" as const,
        season: season.seasonYear
      }))
  ].filter(
    (candidate, index, candidates) =>
      candidates.findIndex(
        (other) =>
          other.scope === candidate.scope && other.season === candidate.season
      ) === index
  );
  const runtimeIsDemo = dynastyRuntime.status === "demo";
  const runtimeIsReady = dynastyRuntime.status === "ready";
  const setup = !runtimeIsReady && !runtimeIsDemo;
  const programDetailProgram = (
    runtimeIsDemo ? demoLeaguePrograms : dynastyRuntime.programs
  ).find((program) => program.id === state.programDetailProgramId);
  const programDetailLeague = runtimeIsDemo
    ? demoLeagueSnapshot
    : dynastyRuntime.league;
  const seasonIsArchived =
    seasonSummary?.phase === "seasonArchive" && dueLiveGameId === undefined;
  const controlledStanding = dynastyRuntime.league?.conferences
    .flatMap((conference) => conference.entries)
    .find((entry) => entry.programId === activeProgram?.id);
  const opponentProgram = dynastyRuntime.programs.find(
    (program) => program.id === displayedMatchup?.opponentProgramId
  );
  const opponentStanding = dynastyRuntime.league?.conferences
    .flatMap((conference) => conference.entries)
    .find((entry) => entry.programId === opponentProgram?.id);
  const allocatedMinutes =
    dynastyRuntime.roster?.assignments.reduce(
      (total, assignment) => total + assignment.totalMinutes,
      0
    ) ?? 0;
  const availablePlayers =
    dynastyRuntime.roster?.players.filter((player) => player.canCompete)
      .length ?? 0;
  const unavailablePlayers =
    dynastyRuntime.roster?.players.filter((player) => !player.canCompete)
      .length ?? 0;
  const strategySaveKind: StrategySaveStateKind =
    gamePlanRuntime.status === "idle" || gamePlanRuntime.status === "loading"
      ? "clean"
      : gamePlanRuntime.status;
  const pregamePlanState: PregamePlanState =
    gamePlanRuntime.status === "idle"
      ? "unopened"
      : gamePlanRuntime.status === "loading"
        ? "loading"
        : gamePlanRuntime.status === "dirty"
          ? "dirty"
          : gamePlanRuntime.status === "saving"
            ? "saving"
            : gamePlanRuntime.status === "clean" ||
                gamePlanRuntime.status === "saved"
              ? gamePlanRuntime.gamePlan?.persisted === true
                ? "saved"
                : "review"
              : "review";

  useEffect(() => {
    if (
      (state.route !== "game-plan" && state.route !== "schemes") ||
      !runtimeIsReady ||
      activeProgram === undefined ||
      seasonSummary === undefined
    ) {
      return;
    }
    const targetGameId =
      gamePlanScope === "matchup"
        ? (dynastyRuntime.dashboard?.nextGame?.gameId ?? null)
        : null;
    if (
      gamePlanRuntime.gamePlan?.programId === activeProgram.id &&
      gamePlanRuntime.gamePlan.seasonId === seasonSummary.seasonId &&
      gamePlanRuntime.gamePlan.gameId === targetGameId
    ) {
      return;
    }
    void loadAuthoritativeGamePlan();
  }, [
    activeProgram?.id,
    gamePlanRuntime.gamePlan?.programId,
    gamePlanRuntime.gamePlan?.seasonId,
    gamePlanRuntime.gamePlan?.gameId,
    gamePlanScope,
    dynastyRuntime.dashboard?.nextGame?.gameId,
    runtimeIsReady,
    seasonSummary?.seasonId,
    state.route
  ]);

  return (
    <div
      className="app-shell ia-shell"
      data-program-theme={activeProgram?.id ?? "north-harbor"}
      data-route={state.route}
      data-setup={setup || state.route === "new-dynasty"}
      style={
        {
          "--program-accent": activeProgram?.primaryColor ?? "#F06418",
          "--program-secondary": activeProgram?.secondaryColor ?? "#2F789D",
          "--program-logo-bg": activeProgram?.secondaryColor ?? "#102A3B",
          "--program-selection":
            activeProgram === undefined
              ? "rgba(240, 100, 24, 0.14)"
              : `${activeProgram.primaryColor}24`
        } as React.CSSProperties
      }
    >
      {seasonRun && (
        <SeasonSimulationDialog
          run={seasonRun}
          inOffseason={seasonSummary?.phase === "offseason"}
          defaultProtectRecruiting={seasonSummary?.phase === "offseason"}
          onClose={() => setSeasonRun(undefined)}
          onPause={() => {
            pauseSeason.current = true;
            setSeasonRun(
              (current) => current && { ...current, phase: "pausing" }
            );
          }}
          games={dynastyRuntime.dashboard?.upcomingGames ?? []}
          onGame={(id) => {
            setSeasonRun(undefined);
            openUpcomingGame(id);
          }}
          onResult={(id) => {
            setSeasonRun(undefined);
            void openGameAnalytics(id);
          }}
          onRecruiting={() => {
            setSeasonRun(undefined);
            dispatch({ type: "navigate", route: "recruiting" });
          }}
          onConfirm={(plan) => void runSeasonSimulation(plan)}
        />
      )}
      <a className="skip-link" href="#main-workspace">
        Skip to main workspace
      </a>
      {setup || state.route === "new-dynasty" ? (
        <header className="setup-bar">
          <button
            type="button"
            onClick={() =>
              dispatch({ type: "navigate", route: "week-dashboard" })
            }
          >
            <img
              alt=""
              width={32}
              height={32}
              src={`${import.meta.env.BASE_URL}brand/app-mark.png`}
            />{" "}
            CBB Dynasty
          </button>
          <button
            type="button"
            onClick={() =>
              dispatch({
                type: "navigate",
                route:
                  state.route === "settings" ? "week-dashboard" : "settings"
              })
            }
          >
            <NavigationIcon
              name={state.route === "settings" ? "week-dashboard" : "settings"}
            />
            {state.route === "settings" ? "Home" : "Settings"}
          </button>
        </header>
      ) : isPhone ? (
        <PhoneNavigation
          actions={headerActions}
          active={state.route}
          mark={
            activeProgram && (
              <ProgramMark
                decorative
                programId={activeProgram.id}
                displayName={activeProgram.displayName}
              />
            )
          }
          program={activeProgram?.shortName ?? "CBB Dynasty"}
          season={
            seasonSummary
              ? (postseasonContext(dynastyRuntime.dashboard) ??
                slateDate(
                  dynastyRuntime.dashboard?.calendarDay ?? seasonSummary.day,
                  seasonSummary.seasonYear,
                  true
                ))
              : "Schedule"
          }
          onNavigate={(route) => dispatch({ type: "navigate", route })}
          onOpenProgram={
            activeProgram ? () => openSchool(activeProgram.id) : undefined
          }
        />
      ) : (
        <>
          <aside
            aria-label="Application navigation"
            className="command-rail"
            onKeyDown={handleNavigationKeyDown}
          >
            <div className="dynasty-brand">
              <img
                src={`${import.meta.env.BASE_URL}brand/app-mark.png`}
                alt=""
                width={32}
                height={32}
              />
              <strong>CBB Dynasty</strong>
            </div>
            <div
              aria-label="Active program"
              className="club-summary"
              title={activeProgram?.displayName}
              role="group"
            >
              <ProgramMark
                className="club-mark"
                decorative
                displayName={
                  activeProgram?.locationName ??
                  (runtimeIsDemo ? "Preview program" : "CBB Dynasty")
                }
                programId={activeProgram?.id}
              />
              <div className="sidebar-program__copy">
                <strong>
                  {activeProgram?.shortName ??
                    (runtimeIsDemo ? "Exhibition save" : "Unassigned")}
                </strong>
                <div className="sidebar-program__record">
                  {dynastyRuntime.dashboard === undefined &&
                  seasonSummary === undefined ? (
                    <span>No record · No season</span>
                  ) : (
                    <>
                      <span>
                        {dynastyRuntime.dashboard === undefined
                          ? "No record"
                          : `${dynastyRuntime.dashboard.rank === undefined ? "" : `#${dynastyRuntime.dashboard.rank} · `}${dynastyRuntime.dashboard.wins}-${dynastyRuntime.dashboard.losses}`}
                      </span>
                      <span>
                        {seasonSummary === undefined
                          ? "No season"
                          : `${seasonSummary.seasonYear}`}
                      </span>
                    </>
                  )}
                </div>
                <small>
                  {seasonSummary && activeProgram && (
                    <ConferenceMark
                      conferenceId={activeProgram.conferenceId}
                      name={activeProgram.conferenceName}
                    />
                  )}
                  {seasonSummary === undefined
                    ? "Choose a program"
                    : activeProgram?.conferenceName}
                </small>
                <div className="club-coach">
                  <CoachIdentity
                    badge="HC"
                    className="sidebar-coach-avatar"
                    identityKey={
                      coach?.id ??
                      `${activeProgram?.id ?? "unassigned"}:head-coach`
                    }
                    roleLabel={coachName ?? "Head coach"}
                  />
                </div>
              </div>
            </div>
            <nav aria-label="Primary">
              {navigableSidebarItems.map((item, navigationIndex) => {
                const active =
                  item.route === state.route ||
                  item.activeRoutes.includes(state.route);
                const badge =
                  !runtimeIsDemo &&
                  item.route === "my-team" &&
                  rosterReviewCount > 0
                    ? String(rosterReviewCount)
                    : undefined;
                return (
                  <button
                    aria-current={active ? "page" : undefined}
                    aria-label={`${item.label}${
                      badge === undefined
                        ? ""
                        : `, ${badge} notification${badge === "1" ? "" : "s"}`
                    }`}
                    className={`sidebar-link${
                      active ? " sidebar-link--active" : ""
                    }`}
                    title={item.label}
                    key={item.label}
                    onClick={() =>
                      dispatch({ type: "navigate", route: item.route })
                    }
                    ref={(element) => {
                      navigationRefs.current[navigationIndex] = element;
                    }}
                    type="button"
                  >
                    <NavigationIcon
                      className="sidebar-link__icon"
                      name={item.route}
                    />
                    <span className="sidebar-link__label">{item.label}</span>
                    {badge !== undefined && badge !== "0" && (
                      <span aria-hidden="true" className="notification-badge">
                        {badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div
              aria-atomic="true"
              aria-live="polite"
              className="rail-status"
              role="status"
            >
              <span
                className={`status-light${
                  runtimeIsReady ? "" : " status-light--preview"
                }`}
                aria-hidden="true"
              />
              <div>
                <strong>
                  {runtimeIsReady
                    ? "Dynasty saved"
                    : runtimeIsDemo
                      ? "Exhibition mode"
                      : dynastyRuntime.status === "empty"
                        ? "No save loaded"
                        : dynastyRuntime.status === "needs-control"
                          ? "Appointment required"
                          : dynastyRuntime.status === "error"
                            ? "Save unavailable"
                            : "Loading save"}
                </strong>
                <span>
                  {runtimeIsReady ? "Autosave on" : dynastyRuntime.message}
                </span>
              </div>
            </div>
          </aside>

          <header className="season-bar">
            <div className="season-date">
              <NavigationIcon name="schedule" />
              {seasonSummary === undefined ? (
                "Dynasty setup"
              ) : (
                <>
                  <strong>{seasonSummary.seasonYear} season</strong>
                  <span>
                    {state.route === "week-dashboard"
                      ? activeProgram?.displayName
                      : (postseasonContext(dynastyRuntime.dashboard) ??
                        `${slateDate(seasonSummary.day, seasonSummary.seasonYear)} · ${seasonPhaseLabel(seasonSummary.phase)}`)}
                  </span>
                </>
              )}
            </div>
            <nav aria-label="Season tools" className="season-links">
              {(
                [
                  ["schedule", "Schedule"],
                  ["scores", "Scores"],
                  ["inbox-news", "Inbox"]
                ] as const
              ).map(([route, label]) => (
                <button
                  aria-label={route === "inbox-news" ? "Open inbox" : label}
                  aria-current={state.route === route ? "page" : undefined}
                  key={route}
                  onClick={() => dispatch({ type: "navigate", route })}
                  type="button"
                >
                  <NavigationIcon name={route} />
                  <span>{label}</span>
                </button>
              ))}
            </nav>
            <div
              aria-atomic="true"
              aria-live="polite"
              className="season-decision"
              role="status"
            >
              <div>
                <strong>
                  {liveGameRecapOpen
                    ? "Reviewing final"
                    : liveGameInProgress
                      ? "Game in progress"
                      : liveGameWorkspaceOpen
                        ? "Game preview"
                        : offseasonReview !== undefined
                          ? "Offseason decisions"
                          : seasonIsArchived
                            ? "Postseason"
                            : runtimeIsReady
                              ? dueLiveGameId === undefined
                                ? "Ready to advance"
                                : "Game ready"
                              : runtimeIsDemo
                                ? "Exhibition preview"
                                : dynastyRuntime.status === "needs-control"
                                  ? "Appointment required"
                                  : "Dynasty not ready"}
                </strong>
                <small>
                  {liveGameRecapOpen
                    ? "Return to the dashboard when you are finished"
                    : liveGameInProgress
                      ? "Use the game controls below"
                      : liveGameWorkspaceOpen
                        ? "Choose a mode below when the matchup is playable"
                        : offseasonReview !== undefined
                          ? `Review the year, then begin ${offseasonReview.seasonYear + 1}`
                          : seasonIsArchived
                            ? "Continue to the next tournament game or review"
                            : runtimeIsReady
                              ? dueLiveGameId === undefined
                                ? "Advance to the next decision"
                                : "Choose instant, watch, or coach"
                              : runtimeIsDemo
                                ? "Create a dynasty to begin"
                                : dynastyRuntime.status === "needs-control"
                                  ? "Choose a program to open week one"
                                  : "Load or create a dynasty first"}
                </small>
              </div>
            </div>
            {!liveGameRecapOpen &&
              !liveGameWorkspaceOpen &&
              state.route !== "schedule" &&
              !(
                state.route === "week-dashboard" &&
                (dueLiveGameId !== undefined || offseasonReview !== undefined)
              ) && (
                <button
                  className="season-advance"
                  disabled={
                    !runtimeIsReady ||
                    checkingAdvance ||
                    calendarAction.status === "busy"
                  }
                  onClick={() => {
                    if (offseasonReview !== undefined) {
                      void advanceAuthoritativeCalendar("commit");
                    } else if (dueLiveGameId === undefined) {
                      void advanceAuthoritativeCalendar();
                    } else {
                      openUpcomingGame(dueLiveGameId);
                    }
                  }}
                  type="button"
                >
                  {checkingAdvance
                    ? "Checking recruiting…"
                    : calendarAction.status === "busy"
                      ? offseasonReview === undefined
                        ? "Advancing calendar…"
                        : "Committing offseason…"
                      : offseasonReview !== undefined
                        ? `Start ${offseasonReview.seasonYear + 1}`
                        : seasonIsArchived
                          ? "Continue postseason"
                          : dueLiveGameId === undefined
                            ? "Advance"
                            : "Choose how to play"}
                  <span aria-hidden="true">→</span>
                </button>
              )}
          </header>
        </>
      )}

      <section className="workspace">
        <main
          className="workboard"
          id="main-workspace"
          ref={workboardRef}
          tabIndex={-1}
        >
          {recruitingWarning && (
            <CommandConfirmationDialog
              kicker="Weekly recruiting"
              subject="Recruiting reminder"
              title="Finish recruiting first?"
              description={recruitingWarning}
              cancelLabel="Review recruiting"
              confirmLabel="Advance anyway"
              onDismiss={() => setRecruitingWarning(undefined)}
              onCancel={() => {
                setRecruitingWarning(undefined);
                dispatch({ type: "navigate", route: "recruiting" });
              }}
              onConfirm={() => {
                setRecruitingWarning(undefined);
                void advanceAuthoritativeCalendar(undefined, true);
              }}
            />
          )}
          <StandardPageHeader
            actions={headerActions}
            copyOverride={
              liveGameRecapOpen
                ? {
                    kicker: "Game day",
                    title: "Game recap",
                    description: "Review the final, shot chart and box score."
                  }
                : liveGameInProgress
                  ? {
                      kicker: "Game day",
                      title:
                        liveGameRuntime.mode === "watch"
                          ? "Watch"
                          : liveGameRuntime.mode === "instant"
                            ? "Instant"
                            : "Live Coach",
                      description:
                        liveGameRuntime.mode === "watch"
                          ? "Play at your pace, step through segments or simulate to the final."
                          : liveGameRuntime.mode === "instant"
                            ? "Your box score opens when the final is saved."
                            : "Advance to a checkpoint to adjust your lineup, coverage or tempo."
                    }
                  : state.route === "new-dynasty" &&
                      dynastyRuntime.status === "needs-control"
                    ? {
                        kicker: "Dynasty setup",
                        title: "Choose a program",
                        description:
                          "Your league is ready. Choose the program you will control to open the first week."
                      }
                    : state.route === "week-dashboard" &&
                        !runtimeIsDemo &&
                        !runtimeIsReady
                      ? dynastyRuntime.status === "loading"
                        ? {
                            kicker: "Dynasty save",
                            title: "Loading dynasty control.",
                            description:
                              "Loading your dynasty before opening the week."
                          }
                        : dynastyRuntime.status === "empty"
                          ? {
                              kicker: "Dynasty setup",
                              title: "Start your dynasty",
                              description:
                                "Create a league and choose a program before weekly operations can begin."
                            }
                          : dynastyRuntime.status === "needs-control"
                            ? {
                                kicker: "Coaching appointment",
                                title: "Choose a sideline to continue.",
                                description:
                                  "The league is saved. Choose a program to open the first controlled week."
                              }
                            : {
                                kicker: "Dynasty save",
                                title: "Dynasty control is unavailable.",
                                description:
                                  "The saved world could not be opened safely. Recovery remains available."
                              }
                      : undefined
            }
            headingRef={headingRef}
            onNavigate={(route) => dispatch({ type: "navigate", route })}
            route={state.route}
            tabs={setup ? [activeHeaderTab] : headerTabs}
            weekDashboard={
              runtimeIsReady ? dynastyRuntime.dashboard : undefined
            }
          />
          {showSeasonAction &&
            (calendarAction.status !== "idle" ||
              calendarAction.seasonTransition) && (
              <div className="season-sim-entry">
                {calendarAction.status === "error" && (
                  <span role="alert">{calendarAction.message}</span>
                )}
                {calendarAction.status === "busy" && (
                  <span role="status">
                    {isPhone && dynastyRuntime.dashboard?.nextGame
                      ? `Advancing to ${dynastyRuntime.dashboard.nextGame.dateLabel ?? "day " + dynastyRuntime.dashboard.nextGame.day} · ${dynastyRuntime.dashboard.nextGame.opponentName}`
                      : "Advancing to the next event…"}
                  </span>
                )}
                {calendarAction.seasonTransition && (
                  <span role="status">
                    Welcome to {calendarAction.seasonTransition.nextSeasonYear}.
                    Last season is saved in History.
                  </span>
                )}
              </div>
            )}
          {runtimeIsReady &&
            state.route === "week-dashboard" &&
            dynastyRuntime.dashboard &&
            offseasonReview && (
              <SeasonProgressionPanel
                dashboard={dynastyRuntime.dashboard}
                action={calendarAction}
                programs={dynastyRuntime.programs}
                onAdvance={() => void advanceAuthoritativeCalendar()}
                onChooseGame={() => void resumeGame()}
                onCommitOffseason={() =>
                  void advanceAuthoritativeCalendar("commit")
                }
              />
            )}
          <section
            aria-labelledby={tabId(state.route, activeHeaderTab.label)}
            className="route-tabpanel"
            id={`${state.route}-tabpanel`}
            role="tabpanel"
          >
            <Suspense
              fallback={
                <RouteState
                  kicker="Workspace"
                  message="Loading workspace…"
                  state="loading"
                  title="Loading…"
                />
              }
            >
              {runtimeIsReady &&
                state.route === "live-game" &&
                liveGameRuntime.session === undefined &&
                liveGameRuntime.analytics === undefined &&
                liveGameRuntime.analyticsRequest === undefined &&
                activeProgram !== undefined &&
                dynastyRuntime.dashboard !== undefined &&
                previewGame !== undefined && (
                  <PregameFunnel
                    onScout={scoutGameTeam}
                    activeRoute={state.route}
                    allocatedMinutes={allocatedMinutes}
                    availablePlayers={availablePlayers}
                    controlledProgram={activeProgram}
                    controlledRecord={`${dynastyRuntime.dashboard.wins}–${dynastyRuntime.dashboard.losses}`}
                    gameIsAtCalendarGate={
                      dynastyRuntime.dashboard.advanceBlockedByGameId ===
                      previewGame.gameId
                    }
                    gamePlanRevision={gamePlanRuntime.gamePlan?.revision}
                    gamePlanState={pregamePlanState}
                    launchBlockReason={liveGameLaunch.blockReason}
                    nextGame={previewGame}
                    planForNextGame={previewGame.gameId !== planGame?.gameId}
                    onNavigate={(route) =>
                      dispatch({ type: "navigate", route })
                    }
                    opponent={opponentProgram}
                    opponentRecord={
                      opponentStanding === undefined
                        ? "Record unavailable"
                        : `${opponentStanding.wins}–${opponentStanding.losses}`
                    }
                    plannedPlayers={
                      dynastyRuntime.roster?.assignments.length ?? 0
                    }
                    rosterCount={dynastyRuntime.roster?.players.length ?? 0}
                  />
                )}
              {state.route === "week-dashboard" &&
                (runtimeIsDemo ? (
                  <WeekDashboardView dispatch={dispatch} state={state} />
                ) : runtimeIsReady && dynastyRuntime.dashboard !== undefined ? (
                  <WeekDashboardView
                    dashboard={dynastyRuntime.dashboard}
                    dispatch={dispatch}
                    availablePrograms={dynastyRuntime.programs}
                    league={dynastyRuntime.league}
                    playerStatistics={dynastyRuntime.playerStatistics}
                    programPrestige={activeProgramPrestige}
                    onQuickSim={
                      desktopApi() && !resumable && !offseasonReview
                        ? () => void quickSimNextGame()
                        : undefined
                    }
                    quickSimBusy={quickSimBusy}
                    onOpenSimMenu={
                      desktopApi() && !resumable && !offseasonReview
                        ? () => requestSeasonSimulation()
                        : undefined
                    }
                    updates={updates}
                    decisions={weekDecisions}
                    phoneAdvance={
                      isPhone
                        ? {
                            label: checkingAdvance
                              ? "Checking recruiting…"
                              : calendarAction.status === "busy"
                                ? "Advancing…"
                                : offseasonReview
                                  ? `Start ${(seasonSummary?.seasonYear ?? 0) + 1}`
                                  : seasonIsArchived
                                    ? "Continue postseason"
                                    : "Advance to next game",
                            busy:
                              checkingAdvance ||
                              calendarAction.status === "busy",
                            error:
                              calendarAction.status === "error"
                                ? calendarAction.message
                                : undefined,
                            advance: () =>
                              void advanceAuthoritativeCalendar(
                                offseasonReview ? "commit" : undefined
                              )
                          }
                        : undefined
                    }
                    onChooseGame={openUpcomingGame}
                    onOpenResult={openGameAnalytics}
                    state={state}
                  />
                ) : (
                  <DynastyStateView
                    dispatch={dispatch}
                    onRetry={() => void hydrateDynasty()}
                    runtime={dynastyRuntime}
                  />
                ))}
              {state.route === "inbox-news" && (
                <InboxNewsView
                  decisions={weekDecisions}
                  onOpenUpcomingGame={openUpcomingGame}
                  updates={updates}
                  dashboard={dynastyRuntime.dashboard}
                  dispatch={dispatch}
                  league={dynastyRuntime.league}
                  onOpenResult={(gameId) => void openGameAnalytics(gameId)}
                  roster={dynastyRuntime.roster}
                />
              )}
              {(state.route === "my-team" || state.route === "roster") &&
                (runtimeIsDemo ? (
                  <MyTeamView dispatch={dispatch} state={state} />
                ) : runtimeIsReady && dynastyRuntime.roster !== undefined ? (
                  <MyTeamView
                    dashboard={dynastyRuntime.dashboard}
                    statistics={dynastyRuntime.playerStatistics}
                    authoritativeRoster={dynastyRuntime.roster}
                    dispatch={dispatch}
                    onSaveRotation={saveAuthoritativeRotation}
                    state={state}
                  />
                ) : (
                  <DynastyStateView
                    dispatch={dispatch}
                    onRetry={() => void hydrateDynasty()}
                    runtime={dynastyRuntime}
                  />
                ))}
              {(state.route === "game-plan" || state.route === "schemes") &&
                (runtimeIsDemo ? (
                  <InformationalRouteView
                    dispatch={dispatch}
                    program={activeProgram}
                    route={state.route}
                    summary={seasonSummary}
                  />
                ) : runtimeIsReady &&
                  activeProgram !== undefined &&
                  gamePlanRuntime.gamePlan !== undefined &&
                  gamePlanRuntime.draft !== undefined &&
                  gamePlanRuntime.status !== "loading" &&
                  gamePlanRuntime.status !== "idle" ? (
                  <StrategyView
                    draft={gamePlanRuntime.draft}
                    gamePlan={gamePlanRuntime.gamePlan}
                    onClearOverride={() =>
                      void clearAuthoritativeGamePlanOverride()
                    }
                    onChangeStrategy={changeGamePlanDraft}
                    onReload={() => void loadAuthoritativeGamePlan()}
                    onReset={resetGamePlanDraft}
                    onSave={() => void saveAuthoritativeGamePlan()}
                    onScopeChange={changeGamePlanScope}
                    saveState={{
                      kind: strategySaveKind,
                      message: gamePlanRuntime.message
                    }}
                    section={state.route}
                    scope={gamePlanScope}
                    source={{
                      controlledTeam: {
                        displayName: activeProgram.displayName,
                        programId: activeProgram.id,
                        recordLabel: `${
                          dynastyRuntime.dashboard?.wins ?? 0
                        }–${dynastyRuntime.dashboard?.losses ?? 0}`,
                        shortName: activeProgram.shortName,
                        ...(controlledStanding === undefined
                          ? {}
                          : {
                              standingLabel: `${
                                dynastyRuntime.dashboard?.rank === undefined
                                  ? "Unranked"
                                  : `No. ${dynastyRuntime.dashboard.rank}`
                              } · ${controlledStanding.conferenceWins}–${controlledStanding.conferenceLosses} conference`
                            })
                      },
                      dateLabel:
                        seasonSummary === undefined
                          ? undefined
                          : `${seasonSummary.seasonYear} · Day ${seasonSummary.day}`,
                      ...(opponentProgram === undefined
                        ? {}
                        : {
                            opponent: {
                              displayName: opponentProgram.displayName,
                              programId: opponentProgram.id,
                              recordLabel:
                                opponentStanding === undefined
                                  ? "Record unavailable"
                                  : `${opponentStanding.wins}–${opponentStanding.losses}`,
                              shortName: opponentProgram.shortName,
                              standingLabel:
                                opponentStanding === undefined
                                  ? "Next opponent"
                                  : `${opponentStanding.conferenceWins}–${opponentStanding.conferenceLosses} conference`
                            }
                          }),
                      rotation: {
                        allocatedMinutes,
                        availablePlayers,
                        plannedPlayers:
                          dynastyRuntime.roster?.assignments.length ?? 0,
                        summary: `${allocatedMinutes} of 200 minutes assigned across ${
                          dynastyRuntime.roster?.assignments.length ?? 0
                        } players.`,
                        unavailablePlayers
                      },
                      siteLabel:
                        dynastyRuntime.dashboard?.nextGame === undefined
                          ? "No scheduled opponent"
                          : `${
                              dynastyRuntime.dashboard.nextGame.venue === "home"
                                ? "Home"
                                : dynastyRuntime.dashboard.nextGame.venue ===
                                    "away"
                                  ? "Away"
                                  : "Neutral"
                            } · Day ${dynastyRuntime.dashboard.nextGame.day}`
                    }}
                  />
                ) : (
                  <RouteState
                    actions={
                      gamePlanRuntime.status === "error" ? (
                        <button
                          onClick={() => void loadAuthoritativeGamePlan()}
                          type="button"
                        >
                          Retry strategy load
                        </button>
                      ) : undefined
                    }
                    kicker="Program strategy"
                    message={gamePlanRuntime.message}
                    state={
                      gamePlanRuntime.status === "error" ? "error" : "loading"
                    }
                    title={
                      gamePlanRuntime.status === "error"
                        ? "Strategy unavailable"
                        : "Loading saved strategy"
                    }
                  />
                ))}
              {state.route === "program-overview" &&
                (runtimeIsDemo ? (
                  <ProgramOverviewView dispatch={dispatch} />
                ) : runtimeIsReady &&
                  dynastyRuntime.dashboard !== undefined &&
                  activeProgram !== undefined ? (
                  <ProgramOverviewView
                    dashboard={dynastyRuntime.dashboard}
                    dispatch={dispatch}
                    economy={dynastyRuntime.economy}
                    league={dynastyRuntime.league}
                    operations={dynastyRuntime.programOperations}
                    program={activeProgram}
                    roster={dynastyRuntime.roster}
                  />
                ) : (
                  <DynastyStateView
                    dispatch={dispatch}
                    onRetry={() => void hydrateDynasty()}
                    runtime={dynastyRuntime}
                  />
                ))}
              {state.route === "recruiting" &&
                (runtimeIsDemo || runtimeIsReady ? (
                  <RecruitingView
                    initialProspectId={financeProspect}
                    onReturnToFinances={() =>
                      dispatch({ type: "navigate", route: "finances-boosters" })
                    }
                    onAdvance={() => void hydrateDynasty(true)}
                    calendarDay={dynastyRuntime.dashboard?.summary.day}
                    programId={activeProgram?.id}
                    {...(dynastyRuntime.roster === undefined
                      ? {}
                      : { roster: dynastyRuntime.roster })}
                  />
                ) : (
                  <DynastyStateView
                    dispatch={dispatch}
                    onRetry={() => void hydrateDynasty()}
                    runtime={dynastyRuntime}
                  />
                ))}
              {state.route === "nil-retention" &&
                (runtimeIsDemo || runtimeIsReady ? (
                  <CareersViewRoute
                    {...(dynastyRuntime.summary?.control.configured === true
                      ? { dynastyMode: dynastyRuntime.summary.control.mode }
                      : {})}
                    offseasonReviewSeason={offseasonReview?.seasonYear}
                    onReturnToOffseasonReview={
                      offseasonReview === undefined
                        ? undefined
                        : () =>
                            dispatch({ type: "navigate", route: "schedule" })
                    }
                    programId={activeProgram?.id}
                    programs={dynastyRuntime.programs}
                    {...(dynastyRuntime.roster === undefined
                      ? {}
                      : { roster: dynastyRuntime.roster })}
                  />
                ) : (
                  <DynastyStateView
                    dispatch={dispatch}
                    onRetry={() => void hydrateDynasty()}
                    runtime={dynastyRuntime}
                  />
                ))}
              {(state.route === "staff" || state.route === "facilities") &&
                (runtimeIsReady &&
                dynastyRuntime.programOperations !== undefined ? (
                  <ProgramsOperationsView
                    createCommandId={(scope) =>
                      createRendererRequestId("renderer-programs", scope)
                    }
                    economy={dynastyRuntime.economy}
                    enabledProgramsActions={connectedProgramsActions}
                    initialSection={
                      state.route === "facilities" ? "facilities" : "staff"
                    }
                    sectionOnly
                    onOpenFinance={() =>
                      dispatch({ type: "navigate", route: "finances-boosters" })
                    }
                    onInstitutionalAction={
                      applyAuthoritativeInstitutionalAction
                    }
                    onProgramsAction={applyAuthoritativeProgramsAction}
                    onReturnToOffseasonReview={
                      offseasonReview === undefined
                        ? undefined
                        : () =>
                            dispatch({ type: "navigate", route: "schedule" })
                    }
                    onSubmitBoosterRequest={submitAuthoritativeBoosterRequest}
                    offseasonReviewSeason={offseasonReview?.seasonYear}
                    program={activeProgram}
                    programs={dynastyRuntime.programs}
                    view={dynastyRuntime.programOperations}
                  />
                ) : runtimeIsDemo ? (
                  <InformationalRouteView
                    dispatch={dispatch}
                    program={activeProgram}
                    route={state.route}
                    summary={seasonSummary}
                  />
                ) : (
                  <DynastyStateView
                    dispatch={dispatch}
                    onRetry={() => void hydrateDynasty()}
                    runtime={dynastyRuntime}
                  />
                ))}
              {state.route === "finances-boosters" &&
                (runtimeIsDemo || runtimeIsReady ? (
                  <FinanceWorkspace
                    programsView={dynastyRuntime.programOperations}
                    onOpenFacilities={() =>
                      dispatch({ type: "navigate", route: "facilities" })
                    }
                    boosterOperations={
                      runtimeIsReady &&
                      dynastyRuntime.programOperations !== undefined ? (
                        <ProgramsOperationsView
                          createCommandId={(scope) =>
                            createRendererRequestId("renderer-programs", scope)
                          }
                          embedded
                          enabledProgramsActions={connectedProgramsActions}
                          initialSection="boosters"
                          onProgramsAction={applyAuthoritativeProgramsAction}
                          onSubmitBoosterRequest={
                            submitAuthoritativeBoosterRequest
                          }
                          program={activeProgram}
                          programs={dynastyRuntime.programs}
                          view={dynastyRuntime.programOperations}
                        />
                      ) : undefined
                    }
                    playerLedger={
                      <EconomyViewRoute
                        onOpenProspect={(id) => {
                          setFinanceProspect(id);
                          dispatch({ type: "navigate", route: "recruiting" });
                        }}
                        {...(dynastyRuntime.programOperations
                          ?.controlledCoach === null ||
                        dynastyRuntime.programOperations?.controlledCoach ===
                          undefined ||
                        dynastyRuntime.programOperations.controlledCoach.id
                          .length > 64
                          ? {}
                          : {
                              namedCoach: {
                                coachId:
                                  dynastyRuntime.programOperations
                                    .controlledCoach.id,
                                displayName:
                                  dynastyRuntime.programOperations
                                    .coachIdentities?.[
                                    dynastyRuntime.programOperations
                                      .controlledCoach.id
                                  ]?.displayName ?? "Coach name unavailable"
                              }
                            })}
                        onOpenSchedule={() =>
                          dispatch({ type: "navigate", route: "schedule" })
                        }
                        onOpenStaff={() =>
                          dispatch({ type: "navigate", route: "staff" })
                        }
                        onOpenTransfers={() =>
                          dispatch({ type: "navigate", route: "nil-retention" })
                        }
                        programId={activeProgram?.id}
                        {...(dynastyRuntime.roster === undefined
                          ? {}
                          : { roster: dynastyRuntime.roster })}
                      />
                    }
                  />
                ) : (
                  <DynastyStateView
                    dispatch={dispatch}
                    onRetry={() => void hydrateDynasty()}
                    runtime={dynastyRuntime}
                  />
                ))}
              {state.route === "practice-development" &&
                (runtimeIsDemo || runtimeIsReady ? (
                  <DevelopmentViewRoute
                    onSelectedPlayerChange={(playerId) =>
                      dispatch({ type: "select-player", playerId })
                    }
                    programId={activeProgram?.id}
                    {...(dynastyRuntime.roster === undefined
                      ? {}
                      : { roster: dynastyRuntime.roster })}
                    selectedPlayerId={state.selectedPlayerId}
                  />
                ) : (
                  <DynastyStateView
                    dispatch={dispatch}
                    onRetry={() => void hydrateDynasty()}
                    runtime={dynastyRuntime}
                  />
                ))}
              {(state.route === "live-game" || scoutingFromGame) &&
                (runtimeIsDemo || runtimeIsReady ? (
                  <Activity mode={scoutingFromGame ? "hidden" : "visible"}>
                    <LiveGameSkeletonView
                      onScout={runtimeIsReady ? scoutGameTeam : undefined}
                      activeProgramId={activeProgram?.id}
                      coach={
                        dynastyRuntime.programOperations?.controlledCoach ===
                          null ||
                        dynastyRuntime.programOperations?.controlledCoach ===
                          undefined ||
                        activeProgram === undefined
                          ? undefined
                          : {
                              colors: {
                                primary: activeProgram.primaryColor,
                                secondary: activeProgram.secondaryColor
                              },
                              gameManagement:
                                dynastyRuntime.programOperations.controlledCoach
                                  .abilities.game_management,
                              identityKey:
                                dynastyRuntime.programOperations.controlledCoach
                                  .id,
                              preferredStyle:
                                dynastyRuntime.programOperations.controlledCoach
                                  .preferred_style
                            }
                      }
                      dueGameId={playableLiveGameId}
                      resumeMode={dynastyRuntime.dashboard?.resumableGame?.mode}
                      launchBlockReason={liveGameLaunch.blockReason}
                      latestCompletedGameId={latestCompletedGameId}
                      analyticsGameIdWitness={
                        liveGameIdentityWitness.current.analyticsGameId
                      }
                      finishRequestCount={liveGameBoundaryCounts.current.finish}
                      onAdvance={advanceAuthoritativeLiveGame}
                      onChangeCoverage={changeAuthoritativeCoverage}
                      onChangeTempo={changeAuthoritativeTempo}
                      onClose={closeAuthoritativeLiveGame}
                      onFinish={finishAuthoritativeLiveGame}
                      onModeChange={setLiveGameMode}
                      onOpenLatestAnalytics={openLatestGameAnalytics}
                      {...(liveGameRuntime.analyticsRequest === undefined
                        ? {}
                        : {
                            onRetryAnalytics: () =>
                              openGameAnalytics(
                                liveGameRuntime.analyticsRequest?.gameId,
                                liveGameRuntime.analyticsRequest?.seasonId
                              )
                          })}
                      {...(runtimeIsReady &&
                      !resumable &&
                      !offseasonReview &&
                      !playableLiveGameId &&
                      dynastyRuntime.dashboard?.upcomingGames.some(
                        (g) => g.gameId === previewGame?.gameId
                      )
                        ? { onSimToGame: requestSeasonSimulation }
                        : {})}
                      onStart={startAuthoritativeLiveGame}
                      onSubstitute={substituteAuthoritativePlayers}
                      previewGame={previewGame}
                      returnRoute={resolveLiveGameReturnRoute(
                        gameSourceRoute,
                        liveGameRuntime.analyticsRequest
                      )}
                      runtime={liveGameRuntime}
                      sessionGameIdWitness={
                        liveGameIdentityWitness.current.sessionGameId
                      }
                      startRequestCount={liveGameBoundaryCounts.current.start}
                      storedGameDestinationWitness={
                        storedGameDestinationWitness
                      }
                    />
                  </Activity>
                ) : (
                  <DynastyStateView
                    dispatch={dispatch}
                    onRetry={() => void hydrateDynasty()}
                    runtime={dynastyRuntime}
                  />
                ))}
              {leagueSource === "schedule" &&
                (runtimeIsDemo ? (
                  <SeasonGamesView
                    action={calendarAction}
                    onPreviewGameModes={() =>
                      dispatch({ type: "navigate", route: "live-game" })
                    }
                    variant="schedule"
                  />
                ) : runtimeIsReady && dynastyRuntime.dashboard !== undefined ? (
                  <Activity mode={scouting ? "hidden" : "visible"}>
                    <SeasonGamesView
                      onScout={openSchool}
                      action={calendarAction}
                      dashboard={dynastyRuntime.dashboard}
                      onAdvance={() => void advanceAuthoritativeCalendar()}
                      onChooseGame={() =>
                        dueLiveGameId === undefined
                          ? undefined
                          : openUpcomingGame(dueLiveGameId)
                      }
                      onCommitOffseason={() =>
                        void advanceAuthoritativeCalendar("commit")
                      }
                      onOpenLatestResult={() => void openLatestGameAnalytics()}
                      onOpenResult={(gameId) => void openGameAnalytics(gameId)}
                      onOpenUpcomingGame={openUpcomingGame}
                      programs={dynastyRuntime.programs}
                      variant="schedule"
                    />
                  </Activity>
                ) : (
                  <DynastyStateView
                    dispatch={dispatch}
                    onRetry={() => void hydrateDynasty()}
                    runtime={dynastyRuntime}
                  />
                ))}
              {state.route === "league-overview" &&
                (runtimeIsDemo ? (
                  <LeagueOverviewView
                    activeProgramId="demo-prg-01"
                    league={demoLeagueSnapshot}
                    onNavigate={(route) =>
                      dispatch({ type: "navigate", route })
                    }
                    onSelectProgram={(programId) =>
                      dispatch({
                        type: "open-program-detail",
                        programId,
                        returnRoute: "league-overview"
                      })
                    }
                    programs={demoLeaguePrograms}
                  />
                ) : runtimeIsReady &&
                  dynastyRuntime.league !== undefined &&
                  dynastyRuntime.programs.length > 0 ? (
                  <LeagueOverviewView
                    activeProgramId={activeProgram?.id}
                    league={dynastyRuntime.league}
                    onNavigate={(route) =>
                      dispatch({ type: "navigate", route })
                    }
                    onSelectProgram={(programId) =>
                      dispatch({
                        type: "open-program-detail",
                        programId,
                        returnRoute: "league-overview"
                      })
                    }
                    programs={dynastyRuntime.programs}
                  />
                ) : (
                  <DynastyStateView
                    dispatch={dispatch}
                    onRetry={() => void hydrateDynasty()}
                    runtime={dynastyRuntime}
                  />
                ))}
              {state.route === "scores" &&
                (runtimeIsDemo ? (
                  <DemoLeagueScoresView
                    league={demoLeagueSnapshot}
                    onOpenTournament={() =>
                      dispatch({
                        type: "navigate",
                        route: "national-tournament"
                      })
                    }
                    onSelectProgram={openSchool}
                    programs={demoLeaguePrograms}
                    recapProgramId={demoLeaguePrograms[0]?.id}
                  />
                ) : runtimeIsReady &&
                  dynastyRuntime.leagueMemory !== undefined ? (
                  <LeagueScoresView
                    authority={dynastyRuntime.leagueMemory}
                    league={dynastyRuntime.league}
                    onLoadPage={loadLeagueMemoryPage}
                    onOpenGame={(gameId, seasonId) =>
                      void openGameAnalytics(gameId, seasonId)
                    }
                    onOpenTournament={() =>
                      dispatch({
                        type: "navigate",
                        route: "national-tournament"
                      })
                    }
                    onSelectProgram={openSchool}
                    programs={dynastyRuntime.programs}
                    recapProgramId={activeProgram?.id}
                  />
                ) : runtimeIsReady ? (
                  <LeagueScoresUnavailableView
                    loading={
                      typeof desktopApi()?.loadLeagueMemoryPage === "function"
                    }
                  />
                ) : (
                  <DynastyStateView
                    dispatch={dispatch}
                    onRetry={() => void hydrateDynasty()}
                    runtime={dynastyRuntime}
                  />
                ))}
              {(leagueSource === "standings" ||
                leagueSource === "rankings") && (
                <Activity mode={scouting ? "hidden" : "visible"}>
                  {runtimeIsDemo ? (
                    <LeagueView
                      activeProgramId="demo-prg-01"
                      onSelectProgram={openSchool}
                      programs={demoLeaguePrograms}
                      variant={leagueSource}
                    />
                  ) : runtimeIsReady &&
                    dynastyRuntime.league !== undefined &&
                    dynastyRuntime.programs.length > 0 ? (
                    <LeagueView
                      onBracketology={() =>
                        dispatch({
                          type: "navigate",
                          route: "national-tournament"
                        })
                      }
                      activeProgramId={activeProgram?.id}
                      league={dynastyRuntime.league}
                      onSelectProgram={openSchool}
                      programs={dynastyRuntime.programs}
                      variant={leagueSource}
                    />
                  ) : (
                    <DynastyStateView
                      dispatch={dispatch}
                      onRetry={() => void hydrateDynasty()}
                      runtime={dynastyRuntime}
                    />
                  )}
                </Activity>
              )}
              {(state.route === "statistics" ||
                state.route === "leaderboards") &&
                (runtimeIsDemo ? (
                  state.route === "statistics" ? (
                    <StatisticsWorkspace
                      activeProgramId="demo-prg-01"
                      onSelectProgram={openSchool}
                      variant="statistics"
                    />
                  ) : (
                    <TeamStatisticsView
                      activeProgramId="demo-prg-01"
                      onSelectProgram={openSchool}
                      variant="leaderboards"
                    />
                  )
                ) : runtimeIsReady &&
                  dynastyRuntime.league !== undefined &&
                  dynastyRuntime.programs.length > 0 ? (
                  <StatisticsWorkspace
                    activeProgramId={activeProgram?.id}
                    availablePlayerSeasons={availablePlayerSeasons}
                    league={dynastyRuntime.league}
                    onSelectPlayerSeason={(season, scope) =>
                      void loadPlayerStatisticsSeason(season, scope)
                    }
                    onSelectProgram={openSchool}
                    playerStatistics={dynastyRuntime.playerStatistics}
                    programs={dynastyRuntime.programs}
                    variant={state.route}
                  />
                ) : (
                  <DynastyStateView
                    dispatch={dispatch}
                    onRetry={() => void hydrateDynasty()}
                    runtime={dynastyRuntime}
                  />
                ))}
              {(state.route === "national-tournament" ||
                state.route === "history") &&
                (runtimeIsReady &&
                dynastyRuntime.dashboard !== undefined &&
                dynastyRuntime.league !== undefined &&
                dynastyRuntime.programs.length > 0 ? (
                  state.route === "national-tournament" ? (
                    <NationalTournamentView
                      onSelectProgram={(programId) =>
                        dispatch({
                          type: "open-program-detail",
                          programId,
                          returnRoute: "national-tournament"
                        })
                      }
                      onOpenGame={(gameId, seasonId) =>
                        void openGameAnalytics(gameId, seasonId)
                      }
                      dashboard={dynastyRuntime.dashboard}
                      league={dynastyRuntime.league}
                      onNavigate={(route) =>
                        dispatch({ type: "navigate", route })
                      }
                      programs={dynastyRuntime.programs}
                      {...(dynastyRuntime.tournament === undefined
                        ? {}
                        : { tournament: dynastyRuntime.tournament })}
                      {...(calendarAction.seasonTransition === undefined
                        ? {}
                        : {
                            seasonTransition: calendarAction.seasonTransition
                          })}
                    />
                  ) : (
                    <HistoryView
                      onLoadPage={loadLeagueMemoryPage}
                      dashboard={dynastyRuntime.dashboard}
                      {...(dynastyRuntime.historyIndex === undefined
                        ? {}
                        : { historyIndex: dynastyRuntime.historyIndex })}
                      league={dynastyRuntime.league}
                      onNavigate={(route) =>
                        dispatch({ type: "navigate", route })
                      }
                      onOpenGame={(gameId, seasonId) =>
                        void openGameAnalytics(gameId, seasonId)
                      }
                      onSelectProgram={openSchool}
                      onSelectSeason={(seasonId) =>
                        void selectArchivedSeason(seasonId)
                      }
                      programs={dynastyRuntime.programs}
                      {...(dynastyRuntime.selectedSeason === undefined
                        ? {}
                        : { selectedSeason: dynastyRuntime.selectedSeason })}
                      {...(calendarAction.seasonTransition === undefined
                        ? {}
                        : {
                            seasonTransition: calendarAction.seasonTransition
                          })}
                    />
                  )
                ) : runtimeIsDemo ? (
                  <RouteState
                    kicker="Connected season"
                    message="Open this route with a saved dynasty to view season and postseason history."
                    state="unavailable"
                    title="Connected dynasty required"
                  />
                ) : (
                  <DynastyStateView
                    dispatch={dispatch}
                    onRetry={() => void hydrateDynasty()}
                    runtime={dynastyRuntime}
                  />
                ))}
              {state.route === "new-dynasty" &&
                (dynastyRuntime.status === "needs-control" ? (
                  <DynastyProgramPicker
                    message={dynastyRuntime.message}
                    mode={state.dynastyMode}
                    onConfirm={configureDynastyControl}
                    programs={dynastyRuntime.programs}
                  />
                ) : (
                  <NewDynastyView
                    dispatch={dispatch}
                    runtime={dynastyRuntime}
                    state={state}
                    {...(desktopApi() === undefined
                      ? {}
                      : { onCreate: createDynasty })}
                  />
                ))}
              {leagueSource === "programs" && (
                <Activity mode={scouting ? "hidden" : "visible"}>
                  {runtimeIsDemo ? (
                    <ProgramDirectoryView
                      activeProgramId="demo-prg-01"
                      onSelectProgram={openSchool}
                      programs={demoLeaguePrograms}
                    />
                  ) : runtimeIsReady && dynastyRuntime.programs.length > 0 ? (
                    <ProgramDirectoryView
                      activeProgramId={activeProgram?.id}
                      onSelectProgram={openSchool}
                      league={dynastyRuntime.league}
                      onRoster={(id) => openSchool(id, "Players")}
                      prestigeByProgramId={
                        dynastyRuntime.programOperations?.controlledProgram
                          ? {
                              [dynastyRuntime.programOperations
                                .controlledProgram.id]:
                                dynastyRuntime.programOperations
                                  .controlledProgram.reputation
                                  .historical_prestige
                            }
                          : undefined
                      }
                      programs={dynastyRuntime.programs}
                    />
                  ) : (
                    <DynastyStateView
                      dispatch={dispatch}
                      onRetry={() => void hydrateDynasty()}
                      runtime={dynastyRuntime}
                    />
                  )}
                </Activity>
              )}
              {state.route === "program-detail" &&
                (programDetailProgram === undefined ? (
                  <RouteState
                    actions={
                      <button
                        className="button button--secondary"
                        onClick={() =>
                          dispatch({ type: "close-program-detail" })
                        }
                        type="button"
                      >
                        Back to league
                      </button>
                    }
                    kicker="Program dossier"
                    message="That program is not present in the loaded league. Return to the source list and choose an available program."
                    state="error"
                    title="Program unavailable"
                  />
                ) : (
                  <ProgramDossierView
                    key={programDetailProgram.id}
                    programs={dynastyRuntime.programs}
                    seasonSummary={dynastyRuntime.summary}
                    tab={state.programTab}
                    onTab={
                      runtimeIsReady
                        ? (tab) => dispatch({ type: "program-tab", tab })
                        : undefined
                    }
                    onOpponent={(programId) => {
                      workboardRef.current?.scrollTo({ top: 0 });
                      dispatch({ type: "scout-opponent", programId });
                    }}
                    onFinal={(gameId, seasonId) =>
                      void openGameAnalytics(gameId, seasonId, "program-detail")
                    }
                    activeProgramId={activeProgram?.id}
                    league={programDetailLeague}
                    onBack={() => dispatch({ type: "close-program-detail" })}
                    onViewSchedule={
                      runtimeIsDemo &&
                      programDetailProgram.id === activeProgram?.id
                        ? () =>
                            dispatch({ type: "navigate", route: "schedule" })
                        : undefined
                    }
                    program={programDetailProgram}
                    sourceLabel={
                      state.programTrail?.at(-1)?.tab ??
                      programSourceLabels[
                        state.programDetailReturnRoute ?? "programs"
                      ]
                    }
                  />
                ))}
              {state.route === "rotation" &&
                (runtimeIsDemo ? (
                  <RotationManagementWorkspace
                    dispatch={dispatch}
                    state={state}
                  />
                ) : runtimeIsReady && dynastyRuntime.roster !== undefined ? (
                  <RotationManagementWorkspace
                    authoritativeRoster={dynastyRuntime.roster}
                    dispatch={dispatch}
                    gameInProgress={Boolean(resumable)}
                    onSaveRotation={saveAuthoritativeRotation}
                    state={state}
                  />
                ) : (
                  <DynastyStateView
                    dispatch={dispatch}
                    onRetry={() => void hydrateDynasty()}
                    runtime={dynastyRuntime}
                  />
                ))}
              {state.route === "settings" && (
                <SettingsWorkspace
                  editorPackProps={{
                    api: desktopApi(),
                    enabled: dynastyRuntime.summary !== undefined,
                    onApplied: () => hydrateDynasty()
                  }}
                  recoveryProps={{
                    api: desktopApi(),
                    dynastyStatus: dynastyRuntime.status,
                    ...(dynastyRuntime.summary === undefined
                      ? {}
                      : { dynastySummary: dynastyRuntime.summary }),
                    onCreateDynasty: () =>
                      dispatch({ type: "navigate", route: "new-dynasty" }),
                    onRestoreComplete: () => hydrateAfterSaveReplacement(),
                    onRetryDynasty: () => void hydrateDynasty()
                  }}
                />
              )}
              {![
                "week-dashboard",
                "inbox-news",
                "my-team",
                "game-plan",
                "schemes",
                "program-overview",
                "recruiting",
                "nil-retention",
                "staff",
                "facilities",
                "finances-boosters",
                "practice-development",
                "live-game",
                "schedule",
                "league-overview",
                "scores",
                "standings",
                "rankings",
                "statistics",
                "leaderboards",
                "national-tournament",
                "history",
                "new-dynasty",
                "programs",
                "program-detail",
                "roster",
                "rotation",
                "settings"
              ].includes(state.route) && (
                <InformationalRouteView
                  dispatch={dispatch}
                  program={activeProgram}
                  route={state.route}
                  summary={seasonSummary}
                />
              )}
            </Suspense>
          </section>
        </main>
      </section>
    </div>
  );
}
