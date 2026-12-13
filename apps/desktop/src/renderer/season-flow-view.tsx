import { GameProgramLink } from "./game-program-link.js";
import { PhoneFilters, usePhone } from "./phone-navigation.js";
import type {
  OffseasonDomainRef,
  OffseasonReview,
  ProgramView,
  SeasonTransition,
  WeekDashboard
} from "@cbb/contracts";
import { useMemo, useState } from "react";

import { CommandStatus } from "./command-state.js";
import { CoachIdentity, NavigationIcon } from "./identity-system.js";
import { ProgramMark } from "./program-mark.js";

export interface CalendarActionView {
  status: "idle" | "busy" | "error";
  message: string;
  offseasonReview?: OffseasonReview;
  seasonTransition?: SeasonTransition;
}

interface SeasonProgressionPanelProps {
  dashboard: WeekDashboard;
  action: CalendarActionView;
  advanceDisabled?: boolean;
  onAdvance: () => void;
  onChooseGame: () => void;
  onCommitOffseason?: () => void;
  programs?: ProgramView[] | undefined;
}

interface SeasonGamesViewProps {
  onScout?: ((programId: string) => void) | undefined;
  dashboard?: WeekDashboard;
  variant: "schedule" | "scores";
  action: CalendarActionView;
  onAdvance?: () => void;
  onChooseGame?: () => void;
  onCommitOffseason?: () => void;
  onOpenLatestResult?: () => void;
  onOpenUpcomingGame?: (gameId: string) => void;
  onOpenResult?: (gameId: string) => void;
  onPreviewGameModes?: () => void;
  programs?: ProgramView[] | undefined;
}

export interface SeasonFlowState {
  state: "ready-to-advance" | "game-ready";
  actionLabel: string;
  actionHint: string;
  gameId?: string;
}

function SeasonTransitionBanner({
  transition
}: {
  transition: SeasonTransition;
}): React.JSX.Element {
  return (
    <aside
      aria-label="Season transition complete"
      className="season-transition-banner"
      role="status"
    >
      <span>Season transition complete</span>
      <strong>Welcome to {transition.nextSeasonYear}</strong>
      <small>
        {transition.completedSeasonYear} archived ·{" "}
        {transition.postseasonGamesSimulated} postseason games completed ·{" "}
        {transition.resetDomains.length} offseason areas refreshed
      </small>
    </aside>
  );
}

const offseasonDomainLabels = {
  recruiting: "Recruiting",
  economy: "Economy",
  development: "Development",
  careers: "Careers",
  programs: "Programs"
} as const;

function domainWitness(reference: OffseasonDomainRef | null): string {
  return reference === null ? "Not used this season" : "Ready";
}

function OffseasonReviewSeal({
  review,
  programs
}: {
  review: OffseasonReview;
  programs?: ProgramView[] | undefined;
}): React.JSX.Element {
  const champions = [
    {
      id: review.nationalChampionProgramId,
      label: "National champion"
    },
    {
      id: review.secondaryChampionProgramId,
      label: "Secondary champion"
    }
  ].map(({ id, label }) => ({
    label,
    program: programs?.find((program) => program.id === id)
  }));

  const usedAreas = Object.values(review.domainRefs).filter(
    (ref) => ref !== null
  ).length;

  return (
    <details
      aria-label="National results and offseason areas"
      className="offseason-review-seal"
    >
      <summary>National results and offseason areas</summary>
      <header>
        <span className="section-kicker">Tournament results</span>
        <strong>
          {review.postseasonGamesSimulated} games resolved across all
          tournaments
        </strong>
      </header>
      <div className="offseason-review-seal__champions">
        {champions.map(({ label, program }) => (
          <article key={label}>
            <ProgramMark
              className="offseason-review-seal__mark"
              decorative
              displayName={program?.displayName ?? "Program unavailable"}
              programId={program?.id}
            />
            <div>
              <span>{label}</span>
              <strong>{program?.displayName ?? "Program unavailable"}</strong>
            </div>
          </article>
        ))}
      </div>
      <div className="offseason-review-seal__witness-heading">
        <span>Offseason checklist</span>
        <strong>{usedAreas} of 5 program areas used</strong>
      </div>
      <dl>
        {(
          Object.entries(review.domainRefs) as [
            keyof typeof offseasonDomainLabels,
            OffseasonDomainRef | null
          ][]
        ).map(([domain, reference]) => (
          <div
            data-authority-state={
              reference === null ? "not-initialized" : "retained"
            }
            data-domain={domain}
            key={domain}
          >
            <dt>
              <span aria-hidden="true" />
              {offseasonDomainLabels[domain]}
            </dt>
            <dd>{domainWitness(reference)}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

const demoRecentGames = [
  {
    gameId: "demo-port-mason",
    day: 22,
    opponentName: "Port Mason",
    opponentProgramId: "demo-port-mason",
    venue: "home" as const,
    status: "final" as const,
    teamScore: 78,
    opponentScore: 66
  },
  {
    gameId: "demo-iron-range",
    day: 19,
    opponentName: "Iron Range",
    opponentProgramId: "demo-iron-range",
    venue: "away" as const,
    status: "final" as const,
    teamScore: 71,
    opponentScore: 68
  },
  {
    gameId: "demo-fox-valley",
    day: 15,
    opponentName: "Fox Valley",
    opponentProgramId: "demo-fox-valley",
    venue: "home" as const,
    status: "final" as const,
    teamScore: 69,
    opponentScore: 74
  }
] as const;

const demoUpcomingGames = [
  {
    gameId: "demo-lakehurst-tech",
    day: 26,
    opponentName: "Lakehurst Tech",
    opponentProgramId: "demo-lakehurst-tech",
    venue: "away" as const,
    status: "scheduled" as const
  },
  {
    gameId: "demo-plains-union",
    day: 30,
    opponentName: "Plains Union",
    opponentProgramId: "demo-plains-union",
    venue: "home" as const,
    status: "scheduled" as const
  }
] as const;

type DashboardGame =
  | WeekDashboard["recentGames"][number]
  | WeekDashboard["upcomingGames"][number]
  | (typeof demoRecentGames)[number]
  | (typeof demoUpcomingGames)[number];

function venueLabel(venue: DashboardGame["venue"]): string {
  return venue === "home" ? "Home" : venue === "away" ? "Away" : "Neutral";
}

export function formatDashboardResult(game: DashboardGame): string {
  if (
    game.status !== "final" ||
    game.teamScore === undefined ||
    game.opponentScore === undefined
  ) {
    return "Scheduled";
  }
  const outcome =
    game.teamScore === game.opponentScore
      ? "T"
      : game.teamScore > game.opponentScore
        ? "W"
        : "L";
  return `${outcome} ${game.teamScore}–${game.opponentScore}`;
}

export function deriveSeasonFlow(dashboard: WeekDashboard): SeasonFlowState {
  if (dashboard.advanceBlockedByGameId !== undefined) {
    return {
      state: "game-ready",
      actionLabel: "Choose how to play",
      actionHint: "Instant · Watch · Live Coach",
      gameId: dashboard.advanceBlockedByGameId
    };
  }
  return {
    state: "ready-to-advance",
    actionLabel: "Advance to next game",
    actionHint: "Next decision or game"
  };
}

function ResultScore({
  game,
  large = false
}: {
  game: DashboardGame;
  large?: boolean;
}): React.JSX.Element {
  const result = formatDashboardResult(game);
  const isWin = result.startsWith("W ");
  const isLoss = result.startsWith("L ");
  return (
    <strong
      className={`season-game-score${large ? " season-game-score--large" : ""}${
        isWin ? " is-win" : isLoss ? " is-loss" : ""
      }`}
    >
      {result}
    </strong>
  );
}

function SeasonFlowSteps({
  gameReady,
  latestResult,
  preview = false
}: {
  gameReady: boolean;
  latestResult?: DashboardGame | undefined;
  preview?: boolean;
}): React.JSX.Element {
  const steps = [
    {
      icon: "schedule",
      label: "Advance",
      detail: preview
        ? "Safe-event calendar"
        : gameReady
          ? "Calendar stopped safely"
          : "Next click",
      state: gameReady ? "complete" : "current"
    },
    {
      icon: "live-game",
      label: "Play game",
      detail: gameReady ? "Choose your experience" : "Stops at tipoff",
      state: gameReady ? "current" : "upcoming"
    },
    {
      icon: "scores",
      label: "Save result",
      detail:
        latestResult === undefined
          ? "Scores refresh"
          : `Latest: ${formatDashboardResult(latestResult)}`,
      state: "upcoming"
    }
  ] as const;
  return (
    <ol aria-label="Season progression" className="season-flow-steps">
      {steps.map((step, index) => (
        <li
          className={
            step.state === "current"
              ? "is-current"
              : step.state === "complete"
                ? "is-complete"
                : undefined
          }
          key={step.label}
        >
          <span className="season-flow-step-icon">
            <NavigationIcon name={step.icon} />
            <small>{index + 1}</small>
          </span>
          <div>
            <strong>{step.label}</strong>
            <small>{step.detail}</small>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function DemoSeasonProgressionPanel({
  onOpenSchedule
}: {
  onOpenSchedule: () => void;
}): React.JSX.Element {
  return (
    <section
      aria-labelledby="season-flow-demo-title"
      className="dashboard-panel season-flow-panel season-flow-panel--demo"
    >
      <div className="season-flow-panel__copy">
        <div className="season-flow-panel__identity">
          <CoachIdentity
            badge="HC"
            detail="No saved appointment · journey preview"
            identityKey="unassigned-head-coach"
            roleLabel="Head coach"
          />
        </div>
        <span className="section-kicker">Play the season</span>
        <h2 id="season-flow-demo-title">
          Build a program, one decision at a time
        </h2>
        <p>
          Set the rotation, prepare the team, recruit the next class, and move
          from game day to game day.
        </p>
      </div>
      <SeasonFlowSteps gameReady={false} preview />
      <div className="season-flow-panel__action">
        <button
          className="button button--primary season-flow-cta"
          onClick={onOpenSchedule}
          type="button"
        >
          <span className="season-flow-cta__label">
            <NavigationIcon name="schedule" />
            Explore season preview
          </span>
          <span>Preview the season flow</span>
        </button>
        <p className="season-flow-feedback" role="status">
          Create a dynasty to unlock calendar advancement and game modes.
        </p>
      </div>
    </section>
  );
}

export function SeasonProgressionPanel({
  dashboard,
  action,
  advanceDisabled = false,
  onAdvance,
  onChooseGame,
  onCommitOffseason = () => undefined,
  programs
}: SeasonProgressionPanelProps): React.JSX.Element {
  const flow = deriveSeasonFlow(dashboard);
  const gameReady = flow.state === "game-ready";
  const seasonArchived =
    dashboard.summary.phase === "seasonArchive" && !gameReady;
  const offseasonReview = action.offseasonReview;
  const reviewingOffseason = offseasonReview !== undefined;
  const latestFinal = dashboard.recentGames
    .filter((game) => game.status === "final")
    .toSorted((a, b) => b.day - a.day)[0];
  return (
    <section
      aria-labelledby="season-flow-title"
      className={`dashboard-panel season-flow-panel season-flow-panel--${flow.state}${
        reviewingOffseason ? " season-flow-panel--offseason-review" : ""
      }`}
    >
      {reviewingOffseason ? (
        <div className="season-review-lead">
          <span className="section-kicker">Season review complete</span>
          <h2 id="season-flow-title">
            {dashboard.program.displayName} · {dashboard.wins}–
            {dashboard.losses}
          </h2>
          <p>{offseasonReview.seasonYear} season complete</p>
          {latestFinal && (
            <p>
              Last result · {formatDashboardResult(latestFinal)}{" "}
              {latestFinal.venue === "away"
                ? "at"
                : latestFinal.venue === "home"
                  ? "vs"
                  : "against"}{" "}
              {latestFinal.opponentName}
            </p>
          )}
        </div>
      ) : (
        <div className="season-flow-panel__copy">
          <div className="season-flow-panel__identity">
            <CoachIdentity
              badge="HC"
              detail={`${dashboard.program.shortName} staff · season desk`}
              identityKey={`${dashboard.program.id}:head-coach`}
              roleLabel="Head coach"
            />
          </div>
          <span className="section-kicker">
            {dashboard.program.displayName} · {dashboard.wins}–
            {dashboard.losses}
          </span>
          <h2 id="season-flow-title">
            {seasonArchived
              ? "Postseason"
              : gameReady
                ? `${dashboard.nextGame?.opponentName ?? "Your next opponent"} is ready`
                : "Ready for the next decision"}
          </h2>
          <p>
            {seasonArchived
              ? "Advance to the next tournament matchup or season review."
              : gameReady
                ? "Choose Instant, Watch, or Live Coach to play the matchup."
                : "Advance to the next decision or game. You will always stop before a playable matchup."}
          </p>
        </div>
      )}
      <div className="season-flow-panel__action">
        <button
          className="button button--primary season-flow-cta"
          disabled={advanceDisabled || action.status === "busy"}
          onClick={
            reviewingOffseason
              ? onCommitOffseason
              : gameReady
                ? onChooseGame
                : onAdvance
          }
          type="button"
        >
          <span className="season-flow-cta__label">
            <NavigationIcon
              name={
                reviewingOffseason
                  ? "history"
                  : gameReady
                    ? "live-game"
                    : "schedule"
              }
            />
            {action.status === "busy"
              ? reviewingOffseason
                ? `Starting ${offseasonReview.seasonYear + 1}…`
                : "Advancing calendar…"
              : reviewingOffseason
                ? `Start ${offseasonReview.seasonYear + 1}`
                : seasonArchived
                  ? "Continue postseason"
                  : flow.actionLabel}
          </span>
          <span>
            {action.status === "busy"
              ? "Please wait"
              : reviewingOffseason
                ? "Begins the new season"
                : seasonArchived
                  ? "Next game or season review"
                  : flow.actionHint}
          </span>
        </button>
        {(action.status !== "idle" ||
          action.seasonTransition !== undefined) && (
          <CommandStatus
            className="season-flow-feedback"
            label={
              action.status === "busy"
                ? "Season update"
                : action.status === "error"
                  ? "Calendar did not advance"
                  : "Season status"
            }
            message={action.message}
            state={
              action.status === "busy"
                ? "pending"
                : action.status === "error"
                  ? "error"
                  : /advanced|saved|ready|stopped|refreshed/i.test(
                        action.message
                      )
                    ? "saved"
                    : "neutral"
            }
          />
        )}
      </div>
      {reviewingOffseason && (
        <OffseasonReviewSeal programs={programs} review={offseasonReview} />
      )}
      {action.seasonTransition !== undefined && (
        <SeasonTransitionBanner transition={action.seasonTransition} />
      )}
    </section>
  );
}

function GamesList({
  onScout,
  emptyMessage,
  games,
  kind,
  onOpenUpcomingGame,
  onOpenResult
}: {
  onScout?: ((programId: string) => void) | undefined;
  emptyMessage?: string | undefined;
  games: readonly DashboardGame[];
  kind: "results" | "schedule" | "upcoming";
  onOpenUpcomingGame?: (gameId: string) => void;
  onOpenResult?: (gameId: string) => void;
}): React.JSX.Element {
  const phone = usePhone();
  if (games.length === 0) {
    return (
      <p className="season-games-empty">
        {emptyMessage ??
          (kind === "results"
            ? "No games have been completed this season."
            : "No games are currently scheduled.")}
      </p>
    );
  }
  if (phone && kind === "schedule" && onOpenResult && onOpenUpcomingGame) {
    return (
      <ol className="phone-schedule">
        {games.map((game) => {
          const final = game.status === "final";
          const date =
            "dateLabel" in game && game.dateLabel
              ? game.dateLabel
              : `Day ${game.day}`;
          return (
            <li data-game-id={game.gameId} key={game.gameId}>
              <GameProgramLink
                className="schedule-school"
                onScout={onScout}
                name={game.opponentName}
                programId={game.opponentProgramId}
              >
                <ProgramMark
                  decorative
                  displayName={game.opponentName}
                  programId={game.opponentProgramId}
                />
                <span>
                  <strong>{game.opponentName}</strong>
                  <small>
                    {date} · {venueLabel(game.venue)}
                    {"eventName" in game && game.eventName
                      ? ` · ${game.eventName}`
                      : ""}
                  </small>
                </span>
              </GameProgramLink>
              <button
                type="button"
                aria-label={`Open ${date} ${game.opponentName} ${final ? "box score" : "game preview"}, ${venueLabel(game.venue)}${final ? ", " + formatDashboardResult(game) : ""}`}
                onClick={() =>
                  (final ? onOpenResult : onOpenUpcomingGame)(game.gameId)
                }
              >
                <span>{final ? formatDashboardResult(game) : "Preview"}</span>
                <span aria-hidden="true">›</span>
              </button>
            </li>
          );
        })}
      </ol>
    );
  }
  return (
    <ol className="season-games-list">
      {games.map((game) => (
        <li data-game-id={game.gameId} key={game.gameId}>
          <ProgramMark
            className="season-game-mark"
            decorative
            displayName={game.opponentName}
            programId={
              game.opponentProgramId.startsWith("demo-")
                ? undefined
                : game.opponentProgramId
            }
          />
          <time>
            {"dateLabel" in game && game.dateLabel
              ? game.dateLabel
              : `Day ${game.day}`}
          </time>
          <GameProgramLink
            className="season-game-opponent"
            onScout={onScout}
            name={game.opponentName}
            programId={game.opponentProgramId}
          >
            <strong>{game.opponentName}</strong>
            <span>
              {venueLabel(game.venue)}
              {"eventName" in game && game.eventName
                ? ` · ${game.eventName}`
                : ""}
            </span>
          </GameProgramLink>
          {kind === "results" ||
          (kind === "schedule" && game.status === "final") ? (
            <ResultScore game={game} />
          ) : (
            <strong className="season-game-score">
              {game.status === "scheduled" ? "Scheduled" : "Final"}
            </strong>
          )}
          <small>
            {game.gameId.startsWith("demo-")
              ? "Preview game · not saved"
              : kind === "results" || game.status === "final"
                ? "Box score available"
                : "Preview and game plan available"}
          </small>
          {(kind === "results" ||
            (kind === "schedule" && game.status === "final")) &&
            !game.gameId.startsWith("demo-") &&
            onOpenResult !== undefined && (
              <button
                aria-label={`Open Day ${game.day} ${game.opponentName} box score`}
                className="season-game-recap"
                onClick={() => onOpenResult(game.gameId)}
                type="button"
              >
                <NavigationIcon name="scores" />
                <span>Box score</span>
                <span aria-hidden="true">→</span>
              </button>
            )}
          {(kind === "upcoming" ||
            (kind === "schedule" && game.status === "scheduled")) &&
            !game.gameId.startsWith("demo-") &&
            onOpenUpcomingGame !== undefined && (
              <button
                aria-label={`Open Day ${game.day} ${game.opponentName} game preview`}
                className="season-game-recap"
                onClick={() => onOpenUpcomingGame(game.gameId)}
                type="button"
              >
                <NavigationIcon name="live-game" />
                <span>Game preview</span>
                <span aria-hidden="true">→</span>
              </button>
            )}
        </li>
      ))}
    </ol>
  );
}

export function SeasonGamesView({
  onScout,
  dashboard,
  variant,
  action,
  onAdvance,
  onChooseGame,
  onCommitOffseason,
  onOpenLatestResult,
  onOpenUpcomingGame,
  onOpenResult,
  onPreviewGameModes,
  programs
}: SeasonGamesViewProps): React.JSX.Element {
  const [scoreQuery, setScoreQuery] = useState("");
  const [scoreOutcome, setScoreOutcome] = useState<"all" | "losses" | "wins">(
    "all"
  );
  const [scheduleFilter, setScheduleFilter] = useState<
    "all" | "completed" | "upcoming"
  >("all");
  const isDemo = dashboard === undefined;
  const recentGames = dashboard?.recentGames ?? demoRecentGames;
  const upcomingGames = dashboard?.upcomingGames ?? demoUpcomingGames;
  const latestResult = recentGames[0];
  const flow =
    dashboard === undefined ? undefined : deriveSeasonFlow(dashboard);
  const seasonArchived = dashboard?.summary.phase === "seasonArchive";
  const programName = dashboard?.program.displayName ?? "North Harbor Mariners";
  const programLocation = dashboard?.program.locationName ?? "North Harbor";
  const record =
    dashboard === undefined ? "17–4" : `${dashboard.wins}–${dashboard.losses}`;
  const summary =
    dashboard === undefined
      ? "Preview season"
      : dashboard.summary.phase === "seasonArchive"
        ? dashboard.offseasonReview
          ? "Season review"
          : "Postseason"
        : `Day ${dashboard.summary.day} · ${dashboard.summary.phase.replace(/([A-Z])/g, " $1").toLowerCase()}`;
  const visibleRecentGames = useMemo(() => {
    const normalizedQuery = scoreQuery.trim().toLocaleLowerCase();
    return recentGames.filter((game) => {
      const result = formatDashboardResult(game);
      const outcomeMatches =
        scoreOutcome === "all" ||
        (scoreOutcome === "wins" && result.startsWith("W ")) ||
        (scoreOutcome === "losses" && result.startsWith("L "));
      const queryMatches = [
        game.opponentName,
        `Day ${game.day}`,
        "eventName" in game ? (game.eventName ?? "") : "",
        "dateLabel" in game ? (game.dateLabel ?? "") : "",
        venueLabel(game.venue),
        result
      ].some((value) => value.toLocaleLowerCase().includes(normalizedQuery));
      return outcomeMatches && queryMatches;
    });
  }, [recentGames, scoreOutcome, scoreQuery]);
  const seasonLedger = useMemo(
    () =>
      [...recentGames, ...upcomingGames]
        .filter((game) =>
          scheduleFilter === "all"
            ? true
            : scheduleFilter === "completed"
              ? game.status === "final"
              : game.status === "scheduled"
        )
        .toSorted(
          (left, right) =>
            left.day - right.day || left.gameId.localeCompare(right.gameId)
        ),
    [recentGames, scheduleFilter, upcomingGames]
  );

  return (
    <div className={`season-games-view season-games-view--${variant}`}>
      {(isDemo || variant !== "schedule") && (
        <section className="season-games-hero">
          <ProgramMark
            className="season-games-hero__mark"
            decorative
            displayName={programLocation}
            programId={dashboard?.program.id}
          />
          <div>
            <span className="section-kicker">
              {isDemo
                ? "Preview season"
                : variant === "schedule"
                  ? `${dashboard.summary.seasonYear} season path`
                  : "Team results"}
            </span>
            <h2>{programName}</h2>
            <p>
              <strong>{record}</strong>
              <span>{summary}</span>
            </p>
          </div>
          <div className="season-games-hero__status">
            <span className={isDemo ? "is-demo" : "is-connected"}>
              {isDemo ? "Preview mode · not saved" : "Dynasty saved"}
            </span>
            {isDemo && (
              <small className="sr-only">Preview games are not saved.</small>
            )}
          </div>
        </section>
      )}

      {dashboard !== undefined && variant === "schedule" && (
        <SeasonProgressionPanel
          action={action}
          dashboard={dashboard}
          onAdvance={onAdvance ?? (() => undefined)}
          onChooseGame={onChooseGame ?? (() => undefined)}
          {...(onCommitOffseason === undefined ? {} : { onCommitOffseason })}
          programs={programs}
        />
      )}

      {variant === "scores" && latestResult !== undefined && (
        <section
          aria-labelledby="latest-final-title"
          className="season-latest-result"
        >
          <ProgramMark
            className="season-latest-result__mark"
            decorative
            displayName={latestResult.opponentName}
            programId={
              latestResult.opponentProgramId.startsWith("demo-")
                ? undefined
                : latestResult.opponentProgramId
            }
          />
          <div className="season-latest-result__copy">
            <span className="section-kicker">Latest final</span>
            <h2 id="latest-final-title">{latestResult.opponentName}</h2>
            <p>
              Day {latestResult.day} · {venueLabel(latestResult.venue)}
            </p>
          </div>
          <ResultScore game={latestResult} large />
          <button
            className="button button--secondary season-latest-result__recap"
            disabled={isDemo || onOpenLatestResult === undefined}
            onClick={onOpenLatestResult}
            type="button"
          >
            <NavigationIcon name="scores" />
            <span>
              <strong>
                {isDemo ? "Box score unavailable in preview" : "Open box score"}
              </strong>
              <small>
                {isDemo ? "Connected saves only" : "Full player and team stats"}
              </small>
            </span>
            <span aria-hidden="true">→</span>
          </button>
        </section>
      )}

      {variant === "scores" && (
        <section
          aria-labelledby="score-index-title"
          className="season-score-index"
          data-league-memory
        >
          <div>
            <span className="section-kicker">Saved scoreboard index</span>
            <h2 id="score-index-title">Find a final from this season.</h2>
            <p>
              Search only the completed games published by the loaded week
              dashboard. Full-season and archived results remain in History.
            </p>
          </div>
          <div className="season-score-index__controls">
            <label>
              <span>Opponent, day, venue, or result</span>
              <input
                onChange={(event) => setScoreQuery(event.currentTarget.value)}
                placeholder="Search saved finals"
                type="search"
                value={scoreQuery}
              />
            </label>
            <div aria-label="Result outcome" role="group">
              {(["all", "wins", "losses"] as const).map((outcome) => (
                <button
                  aria-pressed={scoreOutcome === outcome}
                  key={outcome}
                  onClick={() => setScoreOutcome(outcome)}
                  type="button"
                >
                  {outcome === "all"
                    ? "All finals"
                    : outcome === "wins"
                      ? "Wins"
                      : "Losses"}
                </button>
              ))}
            </div>
            <span aria-live="polite" className="season-score-index__count">
              <strong>{visibleRecentGames.length}</strong>
              <small>of {recentGames.length} finals</small>
            </span>
          </div>
        </section>
      )}

      {variant === "schedule" ? (
        <section
          aria-labelledby="schedule-ledger-title"
          className="season-schedule-ledger"
        >
          <header>
            <div>
              <h2 id="schedule-ledger-title">Full season</h2>
              <p>
                {seasonLedger.length}{" "}
                {seasonLedger.length === 1 ? "game" : "games"}
              </p>
            </div>
            <PhoneFilters
              label={
                scheduleFilter === "all"
                  ? "All games"
                  : scheduleFilter === "completed"
                    ? "Finals"
                    : "Upcoming"
              }
            >
              <div aria-label="Schedule status" role="group">
                {(["all", "completed", "upcoming"] as const).map((filter) => (
                  <button
                    aria-pressed={scheduleFilter === filter}
                    key={filter}
                    onClick={() => setScheduleFilter(filter)}
                    type="button"
                  >
                    {filter === "all"
                      ? "All games"
                      : filter === "completed"
                        ? "Finals"
                        : "Upcoming"}
                  </button>
                ))}
              </div>
            </PhoneFilters>
          </header>
          <GamesList
            emptyMessage="No games match this schedule filter."
            games={seasonLedger}
            kind="schedule"
            onScout={onScout}
            {...(isDemo || onOpenUpcomingGame === undefined
              ? {}
              : { onOpenUpcomingGame })}
            {...(isDemo || onOpenResult === undefined ? {} : { onOpenResult })}
          />
        </section>
      ) : (
        <div className="season-games-columns">
          <section aria-labelledby={`${variant}-results-title`}>
            <header>
              <div>
                <span className="section-kicker">Finals</span>
                <h2 id={`${variant}-results-title`}>Recent results</h2>
              </div>
              <span>
                {variant === "scores"
                  ? `${visibleRecentGames.length} of ${recentGames.length} shown`
                  : `${recentGames.length} shown`}
              </span>
            </header>
            <GamesList
              emptyMessage={
                variant === "scores"
                  ? "No completed games match the current scoreboard index."
                  : undefined
              }
              games={variant === "scores" ? visibleRecentGames : recentGames}
              kind="results"
              {...(isDemo || onOpenResult === undefined
                ? {}
                : { onOpenResult })}
            />
          </section>
          <section aria-labelledby={`${variant}-upcoming-title`}>
            <header>
              <div>
                <span className="section-kicker">On deck</span>
                <h2 id={`${variant}-upcoming-title`}>Upcoming games</h2>
              </div>
              <span>{upcomingGames.length} shown</span>
            </header>
            <GamesList
              games={upcomingGames}
              kind="upcoming"
              {...(isDemo || onOpenUpcomingGame === undefined
                ? {}
                : { onOpenUpcomingGame })}
            />
          </section>
        </div>
      )}

      {(isDemo || variant !== "schedule") && (
        <footer className="season-games-footer">
          <div>
            <strong>
              {isDemo
                ? "Open the desktop game to play this season."
                : seasonArchived
                  ? `${dashboard.summary.seasonYear} is complete and ready to archive.`
                  : flow?.state === "game-ready"
                    ? "Calendar stopped at the scheduled game."
                    : "Ready for the next safe-event advance."}
            </strong>
            <span>
              {isDemo
                ? "The visible scores are preview examples and are never saved."
                : action.message}
            </span>
          </div>
          {isDemo ? (
            <button
              className="button button--primary"
              disabled={onPreviewGameModes === undefined}
              onClick={onPreviewGameModes}
              type="button"
            >
              <NavigationIcon name="live-game" />
              Preview game modes
            </button>
          ) : null}
        </footer>
      )}
      {variant === "scores" && action.seasonTransition !== undefined && (
        <SeasonTransitionBanner transition={action.seasonTransition} />
      )}
    </div>
  );
}
