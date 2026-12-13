import {
  DynastyRecords,
  NationalGames,
  ProgramGames,
  SelectionResult,
  SeasonBests,
  TrophyCase,
  type LoadFinals
} from "./dynasty-history.js";
import { SeasonContext } from "./season-context.js";
import type {
  DynastySummary,
  HistoryIndexView,
  HistorySeasonDetail,
  LeagueSnapshotView,
  ProgramView,
  SeasonTransition,
  TournamentHistoryView,
  WeekDashboard
} from "@cbb/contracts";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent
} from "react";

import { SelectionWatch } from "./selection-watch.js";
import { CommandStatus, RouteState } from "./command-state.js";
import { NavigationIcon } from "./identity-system.js";
import { ProgramMark } from "./program-mark.js";

type TournamentSection = "selection" | "path" | "bracket";
type RouteKey = "ArrowLeft" | "ArrowRight" | "Home" | "End";

interface ConnectedSeasonProps {
  dashboard: WeekDashboard;
  league: LeagueSnapshotView;
  onNavigate: (route: "rankings" | "schedule" | "scores" | "standings") => void;
  onOpenGame?: ((gameId: string, seasonId: string) => void) | undefined;
  programs: ProgramView[];
  seasonTransition?: SeasonTransition | undefined;
}

interface TournamentSeasonProps extends ConnectedSeasonProps {
  onSelectProgram?: ((id: string) => void) | undefined;
  tournament?: TournamentHistoryView | undefined;
}

interface HistorySeasonProps extends ConnectedSeasonProps {
  onLoadPage?: LoadFinals;
  historyIndex?: HistoryIndexView | undefined;
  onSelectSeason?: ((seasonId: string) => void) | undefined;
  selectedSeason?: HistorySeasonDetail | undefined;
}

interface HistoryTab {
  key: string;
  kind: "archive" | "current" | "transition";
  label: string;
  seasonId?: string | undefined;
  year: number;
}

type HistoryPerspective = "national" | "program";

type TournamentBracket = NonNullable<TournamentHistoryView["bracket"]>;
type HistoryIndexEntry = HistoryIndexView["seasons"][number];

const tournamentSections = [
  { id: "selection", label: "Selection watch" },
  { id: "path", label: "Program path" },
  { id: "bracket", label: "Bracket status" }
] as const;

export function routeTabNextIndex(
  key: RouteKey,
  currentIndex: number,
  itemCount: number
): number {
  if (itemCount <= 1) return 0;
  if (key === "Home") return 0;
  if (key === "End") return itemCount - 1;
  const delta = key === "ArrowLeft" ? -1 : 1;
  return (currentIndex + delta + itemCount) % itemCount;
}

export function connectedSeasonPhaseLabel(
  phase: DynastySummary["phase"]
): string {
  switch (phase) {
    case "offseason":
      return "Offseason";
    case "preseason":
      return "Preseason";
    case "nonConference":
      return "Non-conference";
    case "conference":
      return "Conference play";
    case "conferenceTournament":
      return "Conference tournament";
    case "nationalPostseason":
      return "National postseason";
    case "seasonArchive":
      return "Season complete";
  }
}

function programById(
  programs: ProgramView[],
  programId: string
): ProgramView | undefined {
  return programs.find((program) => program.id === programId);
}

function standingFor(
  league: LeagueSnapshotView,
  programId: string
): LeagueSnapshotView["conferences"][number]["entries"][number] | undefined {
  return league.conferences
    .flatMap((conference) => conference.entries)
    .find((entry) => entry.programId === programId);
}

function record(wins: number, losses: number): string {
  return `${wins}–${losses}`;
}

function gameResult(game: WeekDashboard["recentGames"][number]): string {
  if (
    game.status !== "final" ||
    game.teamScore === undefined ||
    game.opponentScore === undefined
  ) {
    return "Scheduled";
  }
  const result =
    game.teamScore > game.opponentScore
      ? "W"
      : game.teamScore < game.opponentScore
        ? "L"
        : "T";
  return `${result} ${game.teamScore}–${game.opponentScore}`;
}

function ProgramLine({
  program,
  fallbackId,
  fallbackName,
  meta
}: {
  fallbackId: string;
  fallbackName: string;
  meta: string;
  program?: ProgramView | undefined;
}): React.JSX.Element {
  const missingIdentity = program === undefined && fallbackName === fallbackId;
  const displayName = missingIdentity
    ? "Program name unavailable"
    : (program?.displayName ?? fallbackName);
  const detail = meta;
  return (
    <span className="season-program-line">
      <ProgramMark
        className="season-program-line__mark"
        displayName={displayName}
        programId={program?.id ?? fallbackId}
      />
      <span>
        <strong>{displayName}</strong>
        <small>{detail}</small>
      </span>
    </span>
  );
}

export function SeasonReceipt({
  programs,
  transition
}: {
  programs: ProgramView[];
  transition: SeasonTransition;
}): React.JSX.Element {
  const nationalChampion = programById(
    programs,
    transition.nationalChampionProgramId
  );
  const secondaryChampion = programById(
    programs,
    transition.secondaryChampionProgramId
  );
  return (
    <section aria-labelledby="season-receipt-title" className="season-receipt">
      <header>
        <div>
          <span className="section-kicker">Season transition</span>
          <h3 id="season-receipt-title">
            {transition.completedSeasonYear} champions and archive
          </h3>
        </div>
        <span className="season-receipt__games">
          <strong>{transition.postseasonGamesSimulated}</strong>
          <small>postseason games resolved</small>
        </span>
      </header>
      <div className="season-receipt__champions">
        <article>
          <span>National champion</span>
          <ProgramLine
            fallbackId={transition.nationalChampionProgramId}
            fallbackName={transition.nationalChampionProgramId}
            meta={`Season ${transition.completedSeasonYear}`}
            program={nationalChampion}
          />
        </article>
        <article>
          <span>Secondary champion</span>
          <ProgramLine
            fallbackId={transition.secondaryChampionProgramId}
            fallbackName={transition.secondaryChampionProgramId}
            meta={`Season ${transition.completedSeasonYear}`}
            program={secondaryChampion}
          />
        </article>
      </div>
      <dl className="season-receipt__ledger">
        <div>
          <dt>Archived season</dt>
          <dd>{transition.completedSeasonYear}</dd>
        </div>
        <div>
          <dt>Season archive</dt>
          <dd>Saved</dd>
        </div>
        <div>
          <dt>Record book</dt>
          <dd>Saved</dd>
        </div>
        <div>
          <dt>Next season</dt>
          <dd>{transition.nextSeasonYear}</dd>
        </div>
      </dl>
      <p className="season-receipt__note">
        This receipt records the transition completed in this app session.
        Reloadable archived seasons appear separately when published.
      </p>
    </section>
  );
}

function AuthoritativeTournamentSelection({
  activeProgramId,
  onOpenRankings,
  programs,
  snapshot
}: {
  activeProgramId: string;
  onOpenRankings: () => void;
  programs: ProgramView[];
  snapshot: NonNullable<TournamentHistoryView["selectionSnapshot"]>;
}): React.JSX.Element {
  const programMap = useMemo(
    () => new Map(programs.map((program) => [program.id, program])),
    [programs]
  );
  const activeEntry = snapshot.entries.find(
    (entry) => entry.programId === activeProgramId
  );
  return (
    <div className="tournament-selection">
      <CommandStatus
        label="Tournament selection snapshot"
        message={
          activeEntry === undefined
            ? `Your program is outside ${snapshot.label}.`
            : `Your program is No. ${activeEntry.rank} in ${snapshot.label}.`
        }
        state="saved"
      />
      <header className="season-section-heading">
        <div>
          <span className="section-kicker">Published field</span>
          <h3>{snapshot.label}</h3>
          <p>
            This ranking and every record below come from this dynasty’s
            postseason history. Bracket seeds remain separate in the Bracket
            view.
          </p>
        </div>
        <button className="text-button" onClick={onOpenRankings} type="button">
          Compare all polls
        </button>
      </header>
      <ol
        aria-label={`${snapshot.label} rankings`}
        className="resume-board resume-board--authoritative"
      >
        {snapshot.entries.map((entry) => {
          const program = programMap.get(entry.programId);
          const isControlled = entry.programId === activeProgramId;
          return (
            <li
              className={
                isControlled ? "is-controlled is-user-affiliated" : undefined
              }
              key={entry.programId}
            >
              <span className="resume-board__rank">{entry.rank}</span>
              <ProgramLine
                fallbackId={entry.programId}
                fallbackName={entry.programId}
                meta={`${record(entry.wins, entry.losses)} · selection record`}
                program={program}
              />
              <span className="resume-board__source">Selection snapshot</span>
              {isControlled && (
                <span className="resume-board__controlled">Your team</span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function FallbackTournamentSelection({
  activeProgramId,
  league,
  onOpenRankings,
  programs
}: {
  activeProgramId: string;
  league: LeagueSnapshotView;
  onOpenRankings: () => void;
  programs: ProgramView[];
}): React.JSX.Element {
  const programMap = useMemo(
    () => new Map(programs.map((program) => [program.id, program])),
    [programs]
  );
  const standingMap = useMemo(
    () =>
      new Map(
        league.conferences.flatMap((conference) =>
          conference.entries.map((entry) => [entry.programId, entry] as const)
        )
      ),
    [league]
  );
  const poll = league.polls.tournamentResume;
  const activeEntry = poll.find((entry) => entry.programId === activeProgramId);
  return (
    <div className="tournament-selection">
      <CommandStatus
        label="Tournament résumé"
        message={
          activeEntry === undefined
            ? "Your program is outside the current top 25 résumé."
            : `Your program is No. ${activeEntry.rank} in the current résumé.`
        }
        state="neutral"
      />
      <header className="season-section-heading">
        <div>
          <span className="section-kicker">Published top 25</span>
          <h3>Selection watch</h3>
          <p>
            Résumé rank is shown separately from tournament seeds and official
            bracket placement.
          </p>
        </div>
        <button className="text-button" onClick={onOpenRankings} type="button">
          Compare all polls
        </button>
      </header>
      <ol aria-label="Tournament résumé top 25" className="resume-board">
        {poll.map((entry) => {
          const program = programMap.get(entry.programId);
          const standing = standingMap.get(entry.programId);
          const isControlled = entry.programId === activeProgramId;
          return (
            <li
              className={
                isControlled ? "is-controlled is-user-affiliated" : undefined
              }
              key={entry.programId}
            >
              <span className="resume-board__rank">{entry.rank}</span>
              <ProgramLine
                fallbackId={entry.programId}
                fallbackName={entry.programId}
                meta={
                  standing === undefined
                    ? "Record unavailable"
                    : `${record(standing.wins, standing.losses)} · ${
                        standing.conferenceWins
                      }–${standing.conferenceLosses} conference`
                }
                program={program}
              />
              <span className="resume-board__score">
                <small>Résumé score</small>
                <strong>
                  {new Intl.NumberFormat("en-US").format(
                    entry.scoreBasisPoints
                  )}
                </strong>
              </span>
              {isControlled && (
                <span className="resume-board__controlled">Your team</span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function TournamentSelectionView({
  activeProgramId,
  league,
  onOpenRankings,
  programs,
  tournament
}: {
  activeProgramId: string;
  league: LeagueSnapshotView;
  onOpenRankings: () => void;
  programs: ProgramView[];
  tournament?: TournamentHistoryView | undefined;
}): React.JSX.Element {
  return tournament?.selectionSnapshot === undefined ? (
    <FallbackTournamentSelection
      activeProgramId={activeProgramId}
      league={league}
      onOpenRankings={onOpenRankings}
      programs={programs}
    />
  ) : (
    <AuthoritativeTournamentSelection
      activeProgramId={tournament.controlledProgramId}
      onOpenRankings={onOpenRankings}
      programs={programs}
      snapshot={tournament.selectionSnapshot}
    />
  );
}

function ProgramPathView({
  dashboard,
  onOpenSchedule,
  programs
}: {
  dashboard: WeekDashboard;
  onOpenSchedule: () => void;
  programs: ProgramView[];
}): React.JSX.Element {
  const games = [...dashboard.recentGames, ...dashboard.upcomingGames].toSorted(
    (left, right) => left.day - right.day
  );
  return (
    <div className="program-path">
      <header className="season-section-heading">
        <div>
          <span className="section-kicker">Your program</span>
          <h3>{dashboard.program.shortName} season path</h3>
          <p>
            Follow your program’s recent and upcoming tournament games here.
            Neutral-site games are identified when scheduled.
          </p>
        </div>
        <button className="text-button" onClick={onOpenSchedule} type="button">
          Open full schedule view
        </button>
      </header>
      <dl className="program-path__record">
        <div>
          <dt>Overall</dt>
          <dd>{record(dashboard.wins, dashboard.losses)}</dd>
        </div>
        <div>
          <dt>Conference</dt>
          <dd>
            {record(dashboard.conferenceWins, dashboard.conferenceLosses)}
          </dd>
        </div>
        <div>
          <dt>Published rank</dt>
          <dd>{dashboard.rank === undefined ? "NR" : `#${dashboard.rank}`}</dd>
        </div>
        <div>
          <dt>Season phase</dt>
          <dd>{connectedSeasonPhaseLabel(dashboard.summary.phase)}</dd>
        </div>
      </dl>
      {games.length === 0 ? (
        <RouteState
          kicker="Program schedule"
          message="No recent or upcoming tournament games are scheduled for your program."
          state="empty"
          title="No program path is available"
        />
      ) : (
        <ol aria-label="Your program game path" className="game-path">
          {games.map((game) => {
            const opponent = programById(programs, game.opponentProgramId);
            return (
              <li key={game.gameId}>
                <span className="game-path__day">
                  <small>Day</small>
                  <strong>{game.day}</strong>
                </span>
                <ProgramLine
                  fallbackId={game.opponentProgramId}
                  fallbackName={game.opponentName}
                  meta={
                    game.venue === "neutral"
                      ? "Neutral site"
                      : game.venue === "home"
                        ? "Home"
                        : "Away"
                  }
                  program={opponent}
                />
                <span
                  className={`game-path__result game-path__result--${game.status}`}
                >
                  {gameResult(game)}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

function bracketStatusLabel(status: TournamentBracket["status"]): string {
  switch (status) {
    case "notStarted":
      return "Field published";
    case "inProgress":
      return "Tournament in progress";
    case "complete":
      return "Tournament complete";
  }
}

function bracketGameStatusLabel(
  status: TournamentBracket["games"][number]["status"]
): string {
  switch (status) {
    case "scheduled":
      return "Scheduled";
    case "inProgress":
      return "In progress";
    case "final":
      return "Final";
  }
}

function BracketTeam({
  controlled,
  isWinner,
  programId,
  programs,
  score,
  seed
}: {
  controlled: boolean;
  isWinner: boolean;
  programId?: string | undefined;
  programs: ProgramView[];
  score?: number | undefined;
  seed?: number | undefined;
}): React.JSX.Element {
  const program =
    programId === undefined ? undefined : programById(programs, programId);
  return (
    <div
      className={`bracket-team${isWinner ? " is-winner" : ""}${controlled ? " is-user-affiliated" : ""}`}
      data-winner={isWinner || undefined}
    >
      <span className="bracket-team__seed">
        {seed === undefined ? "—" : seed}
      </span>
      {programId === undefined ? (
        <span className="bracket-team__pending">To be determined</span>
      ) : (
        <ProgramLine
          fallbackId={programId}
          fallbackName={programId}
          meta={
            controlled
              ? isWinner
                ? "Winner · Your team"
                : "Your team"
              : isWinner
                ? "Winner"
                : "Tournament team"
          }
          program={program}
        />
      )}
      <strong className="bracket-team__score">
        {score === undefined ? "—" : score}
      </strong>
    </div>
  );
}

export function TournamentBracketView({
  activeProgramId,
  bracket,
  programs
}: {
  activeProgramId: string;
  bracket: TournamentBracket;
  programs: ProgramView[];
}): React.JSX.Element {
  const programMap = useMemo(
    () => new Map(programs.map((program) => [program.id, program])),
    [programs]
  );
  const regionMap = useMemo(
    () => new Map(bracket.regions.map((region) => [region.id, region])),
    [bracket.regions]
  );
  const seedMap = useMemo(
    () =>
      new Map(
        bracket.regions.flatMap((region) =>
          region.slots.flatMap((slot) =>
            slot.programId === undefined
              ? []
              : ([[slot.programId, slot.seed]] as const)
          )
        )
      ),
    [bracket.regions]
  );
  const rounds = useMemo(() => {
    const configured = bracket.rounds
      .toSorted((left, right) => left.order - right.order)
      .map((round) => ({ id: round.id, label: round.label }));
    const configuredIds = new Set(configured.map((round) => round.id));
    const unconfigured = [
      ...new Set(
        bracket.games
          .map((game) => game.roundId)
          .filter((roundId) => !configuredIds.has(roundId))
      )
    ].map((roundId) => ({ id: roundId, label: roundId }));
    return [...configured, ...unconfigured];
  }, [bracket.games, bracket.rounds]);

  return (
    <div className="authoritative-bracket">
      <CommandStatus
        label="Published bracket"
        message={`${bracketStatusLabel(bracket.status)} · ${bracket.games.length} games · ${bracket.regions.length} regions.`}
        state={bracket.status === "complete" ? "saved" : "neutral"}
      />
      <header className="season-section-heading">
        <div>
          <span className="section-kicker">Season {bracket.seasonId}</span>
          <h3>Tournament bracket</h3>
          <p>
            Seeds, regions, rounds, participants, advancement, and scores below
            come from the recorded postseason bracket.
          </p>
        </div>
        <span className="bracket-status">
          {bracketStatusLabel(bracket.status)}
        </span>
      </header>

      {bracket.regions.length === 0 ? null : (
        <section
          aria-labelledby="bracket-field-title"
          className="bracket-field"
        >
          <header>
            <span className="section-kicker">Selection field</span>
            <h4 id="bracket-field-title">Regions and seeds</h4>
          </header>
          <div className="bracket-field__regions">
            {bracket.regions.map((region) => (
              <section aria-label={`${region.name} region`} key={region.id}>
                <h5>{region.name}</h5>
                {region.slots.length === 0 ? (
                  <p>No seeded slots published.</p>
                ) : (
                  <ol>
                    {region.slots
                      .toSorted((left, right) => left.seed - right.seed)
                      .map((slot) => {
                        const program =
                          slot.programId === undefined
                            ? undefined
                            : programMap.get(slot.programId);
                        return (
                          <li key={`${region.id}-${slot.seed}`}>
                            <span className="bracket-slot__seed">
                              {slot.seed}
                            </span>
                            {slot.programId === undefined ? (
                              <span>{slot.sourceLabel}</span>
                            ) : (
                              <ProgramLine
                                fallbackId={slot.programId}
                                fallbackName={slot.programId}
                                meta={
                                  slot.programId === activeProgramId
                                    ? "Your team"
                                    : "Tournament field"
                                }
                                program={program}
                              />
                            )}
                          </li>
                        );
                      })}
                  </ol>
                )}
              </section>
            ))}
          </div>
        </section>
      )}

      {bracket.games.length === 0 ? (
        <RouteState
          kicker="Tournament games"
          message="The tournament field is set, but no bracket games are scheduled yet."
          state="empty"
          title="No bracket games published"
        />
      ) : (
        <section
          aria-labelledby="bracket-rounds-title"
          className="bracket-rounds-section"
        >
          <header>
            <span className="section-kicker">Advancement ledger</span>
            <h4 id="bracket-rounds-title">Rounds and results</h4>
          </header>
          <div className="bracket-rounds">
            {rounds.map((round) => {
              const games = bracket.games
                .filter((game) => game.roundId === round.id)
                .toSorted((left, right) => left.slotOrder - right.slotOrder);
              return (
                <section className="bracket-round" key={round.id}>
                  <header>
                    <h5>{round.label}</h5>
                    <span>
                      {games.length} {games.length === 1 ? "game" : "games"}
                    </span>
                  </header>
                  {games.length === 0 ? (
                    <p className="bracket-round__empty">No games published.</p>
                  ) : (
                    <ol>
                      {games.map((game) => {
                        const region =
                          game.regionId === undefined
                            ? undefined
                            : regionMap.get(game.regionId);
                        const controlledGame =
                          game.homeProgramId === activeProgramId ||
                          game.awayProgramId === activeProgramId;
                        return (
                          <li
                            className={
                              controlledGame
                                ? "is-controlled is-user-affiliated"
                                : ""
                            }
                            key={game.id}
                          >
                            <header>
                              <span>
                                {region === undefined
                                  ? `Game ${game.slotOrder + 1}`
                                  : `${region.name} · Game ${
                                      game.slotOrder + 1
                                    }`}
                              </span>
                              <span>
                                {game.scheduledWeek === undefined
                                  ? bracketGameStatusLabel(game.status)
                                  : `Week ${game.scheduledWeek} · ${bracketGameStatusLabel(
                                      game.status
                                    )}`}
                              </span>
                            </header>
                            <BracketTeam
                              controlled={
                                game.homeProgramId === activeProgramId
                              }
                              isWinner={
                                game.homeProgramId !== undefined &&
                                game.winnerProgramId === game.homeProgramId
                              }
                              programId={game.homeProgramId}
                              programs={programs}
                              score={game.homeScore}
                              seed={
                                game.homeProgramId === undefined
                                  ? undefined
                                  : seedMap.get(game.homeProgramId)
                              }
                            />
                            <BracketTeam
                              controlled={
                                game.awayProgramId === activeProgramId
                              }
                              isWinner={
                                game.awayProgramId !== undefined &&
                                game.winnerProgramId === game.awayProgramId
                              }
                              programId={game.awayProgramId}
                              programs={programs}
                              score={game.awayScore}
                              seed={
                                game.awayProgramId === undefined
                                  ? undefined
                                  : seedMap.get(game.awayProgramId)
                              }
                            />
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </section>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

export function NationalTournamentView({
  onSelectProgram,
  dashboard,
  league,
  onNavigate,
  programs,
  seasonTransition,
  tournament
}: TournamentSeasonProps): React.JSX.Element {
  const [section, setSection] = useState<TournamentSection>("selection");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const phase = connectedSeasonPhaseLabel(
    tournament?.currentSeason.phase ?? dashboard.summary.phase
  );
  const activeStanding = standingFor(league, dashboard.program.id);
  const authoritativeRecord = tournament?.selectionSnapshot?.entries.find(
    (entry) => entry.programId === tournament.controlledProgramId
  );

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number
  ): void {
    if (
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowRight" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    event.preventDefault();
    const nextIndex = routeTabNextIndex(
      event.key,
      currentIndex,
      tournamentSections.length
    );
    const next = tournamentSections[nextIndex];
    if (next !== undefined) {
      setSection(next.id);
      tabRefs.current[nextIndex]?.focus();
    }
  }

  return (
    <section
      aria-labelledby="tournament-workspace-title"
      className="connected-season-workspace tournament-workspace"
    >
      <header className="connected-season-hero">
        <div className="connected-season-hero__identity">
          <span aria-hidden="true" className="connected-season-hero__icon">
            <NavigationIcon name="national-tournament" />
          </span>
          <div>
            <span className="section-kicker">Postseason operations</span>
            <h2 id="tournament-workspace-title">National tournament picture</h2>
            <p>
              Track the current résumé, your program’s path, and the bracket as
              each round is published.
            </p>
          </div>
        </div>
        <dl className="connected-season-pulse">
          <div>
            <dt>Season</dt>
            <dd>
              {tournament?.currentSeason.seasonYear ??
                dashboard.summary.seasonYear}
            </dd>
          </div>
          <div>
            <dt>Phase</dt>
            <dd>{phase}</dd>
          </div>
          <div>
            <dt>Program</dt>
            <dd>{dashboard.program.shortName}</dd>
          </div>
          <div>
            <dt>Record</dt>
            <dd>
              {authoritativeRecord !== undefined
                ? record(authoritativeRecord.wins, authoritativeRecord.losses)
                : activeStanding === undefined
                  ? record(dashboard.wins, dashboard.losses)
                  : record(activeStanding.wins, activeStanding.losses)}
            </dd>
          </div>
        </dl>
      </header>

      <div
        aria-label="National tournament views"
        className="connected-season-tabs"
        role="tablist"
      >
        {tournamentSections.map((tab, index) => (
          <button
            aria-controls={`tournament-panel-${tab.id}`}
            aria-selected={section === tab.id}
            id={`tournament-tab-${tab.id}`}
            key={tab.id}
            onClick={() => setSection(tab.id)}
            onKeyDown={(event) => handleTabKeyDown(event, index)}
            ref={(element) => {
              tabRefs.current[index] = element;
            }}
            role="tab"
            tabIndex={section === tab.id ? 0 : -1}
            type="button"
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div
        aria-labelledby={`tournament-tab-${section}`}
        className="connected-season-panel"
        id={`tournament-panel-${section}`}
        role="tabpanel"
      >
        {section === "selection" && tournament?.selectionSnapshot && (
          <SelectionResult
            tournament={tournament}
            program={dashboard.program}
            programs={programs}
            open={onSelectProgram}
            bracket={() => {
              setSection("bracket");
              tabRefs.current[2]?.focus();
            }}
          />
        )}
        {section === "selection" ? (
          tournament?.projection && !tournament.selectionSnapshot ? (
            <SelectionWatch
              year={tournament.currentSeason.seasonYear}
              projection={tournament.projection}
              active={dashboard.program.id}
              programs={programs}
              open={onSelectProgram}
              onRankings={() => onNavigate("rankings")}
            />
          ) : !tournament && league.publishedDay !== undefined ? (
            <p role="status">Loading the tournament field…</p>
          ) : (
            <TournamentSelectionView
              activeProgramId={dashboard.program.id}
              league={league}
              onOpenRankings={() => onNavigate("rankings")}
              programs={programs}
              tournament={tournament}
            />
          )
        ) : section === "path" ? (
          <ProgramPathView
            dashboard={dashboard}
            onOpenSchedule={() => onNavigate("schedule")}
            programs={programs}
          />
        ) : (
          <div className="bracket-boundary">
            {tournament?.bracket === undefined ? (
              <RouteState
                actions={
                  <>
                    <button
                      className="button button--secondary"
                      onClick={() => onNavigate("schedule")}
                      type="button"
                    >
                      Open team schedule
                    </button>
                    <button
                      className="text-button"
                      onClick={() => onNavigate("scores")}
                      type="button"
                    >
                      Open results
                    </button>
                  </>
                }
                kicker="Bracket status"
                message={
                  dashboard.summary.phase === "nationalPostseason"
                    ? "The national postseason is active, but the bracket is unavailable. Reload the dynasty to try again."
                    : "Selection decisions and the tournament bracket are not available yet."
                }
                state="unavailable"
                title={
                  dashboard.summary.phase === "nationalPostseason"
                    ? "Postseason bracket unavailable"
                    : "No bracket is published"
                }
              />
            ) : (
              <TournamentBracketView
                activeProgramId={tournament.controlledProgramId}
                bracket={tournament.bracket}
                programs={programs}
              />
            )}
            {seasonTransition === undefined ? null : (
              <SeasonReceipt
                programs={programs}
                transition={seasonTransition}
              />
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function CurrentSeasonHistory({
  dashboard,
  hasArchivedHistory = false,
  league,
  onNavigate,
  onOpenGame,
  programs
}: Omit<ConnectedSeasonProps, "seasonTransition"> & {
  hasArchivedHistory?: boolean | undefined;
}): React.JSX.Element {
  const activeStanding = standingFor(league, dashboard.program.id);
  return (
    <div className="current-season-history">
      <div className="history-current-grid">
        <section aria-labelledby="history-program-title">
          <header className="history-program-header">
            <ProgramLine
              fallbackId={dashboard.program.id}
              fallbackName={dashboard.program.displayName}
              meta={`${dashboard.program.conferenceName} · ${connectedSeasonPhaseLabel(
                dashboard.summary.phase
              )}`}
              program={dashboard.program}
            />
            <span>
              {dashboard.rank === undefined ? "Unranked" : `#${dashboard.rank}`}
            </span>
          </header>
          <h3 className="sr-only" id="history-program-title">
            Current program season
          </h3>
          <dl className="history-season-ledger">
            <div>
              <dt>Overall</dt>
              <dd>
                {activeStanding === undefined
                  ? record(dashboard.wins, dashboard.losses)
                  : record(activeStanding.wins, activeStanding.losses)}
              </dd>
            </div>
            <div>
              <dt>Conference</dt>
              <dd>
                {activeStanding === undefined
                  ? record(dashboard.conferenceWins, dashboard.conferenceLosses)
                  : record(
                      activeStanding.conferenceWins,
                      activeStanding.conferenceLosses
                    )}
              </dd>
            </div>
          </dl>
          <footer className="history-program-actions">
            <button
              className="text-button"
              onClick={() => onNavigate("standings")}
              type="button"
            >
              Open standings
            </button>
            <button
              className="text-button"
              onClick={() => onNavigate("scores")}
              type="button"
            >
              Open results
            </button>
          </footer>
        </section>
        <section
          aria-labelledby="history-results-title"
          className="history-results"
        >
          <header className="season-section-heading">
            <div>
              <h3 id="history-results-title">Recent team games</h3>
            </div>
          </header>
          {dashboard.recentGames.length === 0 ? (
            <p className="history-note">
              Your results will appear here after the first game.
            </p>
          ) : (
            <ol className="history-result-list">
              {dashboard.recentGames.map((game) => {
                const opponent = programById(programs, game.opponentProgramId);
                return (
                  <li key={game.gameId}>
                    <ProgramLine
                      fallbackId={game.opponentProgramId}
                      fallbackName={game.opponentName}
                      meta={`Day ${game.day}`}
                      program={opponent}
                    />
                    <div className="history-result-actions">
                      <span>{gameResult(game)}</span>
                      {onOpenGame !== undefined && (
                        <button
                          aria-label={`Open Day ${game.day} ${game.opponentName} game recap`}
                          className="history-game-recap"
                          onClick={() =>
                            onOpenGame(game.gameId, dashboard.summary.seasonId)
                          }
                          type="button"
                        >
                          <NavigationIcon name="scores" />
                          <span>View recap</span>
                          <span aria-hidden="true">→</span>
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>
      {!hasArchivedHistory && (
        <p className="history-note">
          Finish a season to see its champions, awards and records here.
        </p>
      )}
    </div>
  );
}

export function CurrentNationalHistory({
  dashboard,
  hasArchivedHistory = false,
  league,
  onNavigate,
  programs
}: Omit<ConnectedSeasonProps, "onOpenGame" | "seasonTransition"> & {
  hasArchivedHistory?: boolean | undefined;
}): React.JSX.Element {
  const programMap = new Map(programs.map((program) => [program.id, program]));
  const standingMap = new Map(
    league.conferences.flatMap((conference) =>
      conference.entries.map((entry) => [entry.programId, entry] as const)
    )
  );
  const mediaLeaders = league.polls.media.slice(0, 8);
  const conferenceLeaders = league.conferences
    .map((conference) => ({
      conference,
      leader: conference.entries[0]
    }))
    .filter(
      (
        entry
      ): entry is {
        conference: (typeof league.conferences)[number];
        leader: (typeof league.conferences)[number]["entries"][number];
      } => entry.leader !== undefined
    );

  return (
    <div className="current-national-history">
      <CommandStatus
        label="National season"
        message={`The ${dashboard.summary.seasonYear} league record through day ${dashboard.summary.day}.`}
        state="neutral"
      />
      <div
        className="history-national-actions"
        aria-label="National history routes"
      >
        <div>
          <span className="section-kicker">National desk</span>
          <h3>Current races now. Permanent records after the archive.</h3>
          <p>
            Polls and conference leaders describe this season; champions,
            awards, and records belong to completed seasons below.
          </p>
        </div>
        <div>
          <button onClick={() => onNavigate("rankings")} type="button">
            Open rankings
          </button>
          <button onClick={() => onNavigate("standings")} type="button">
            Open standings
          </button>
          <button onClick={() => onNavigate("scores")} type="button">
            Open scores
          </button>
        </div>
      </div>
      <div className="history-national-ledgers">
        <section aria-labelledby="history-national-poll-title">
          <header className="season-section-heading">
            <div>
              <span className="section-kicker">Media poll</span>
              <h3 id="history-national-poll-title">National top eight</h3>
            </div>
          </header>
          {mediaLeaders.length === 0 ? (
            <RouteState
              kicker="Current rankings"
              message="The current league snapshot has no media poll entries."
              state="empty"
              title="No current poll"
            />
          ) : (
            <ol className="history-national-list">
              {mediaLeaders.map((entry) => {
                const program = programMap.get(entry.programId);
                const standing = standingMap.get(entry.programId);
                return (
                  <li key={entry.programId}>
                    <span className="history-national-list__rank">
                      {entry.rank}
                    </span>
                    <ProgramLine
                      fallbackId={entry.programId}
                      fallbackName={entry.programId}
                      meta={program?.conferenceName ?? "Conference unavailable"}
                      program={program}
                    />
                    <span className="history-national-list__record">
                      {standing === undefined
                        ? "—"
                        : record(standing.wins, standing.losses)}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
        <section aria-labelledby="history-conference-leaders-title">
          <header className="season-section-heading">
            <div>
              <span className="section-kicker">Conference races</span>
              <h3 id="history-conference-leaders-title">Table leaders</h3>
            </div>
          </header>
          {conferenceLeaders.length === 0 ? (
            <RouteState
              kicker="Conference history"
              message="No conference table is published for this season."
              state="empty"
              title="No conference leaders"
            />
          ) : (
            <ol className="history-conference-list">
              {conferenceLeaders.map(({ conference, leader }) => (
                <li key={conference.conferenceId}>
                  <span>
                    <small>{conference.conferenceShortName}</small>
                    <strong>{conference.conferenceName}</strong>
                  </span>
                  <span>
                    <strong>
                      {programMap.get(leader.programId)?.displayName ??
                        "Program unavailable"}
                    </strong>
                    <small>
                      {record(leader.conferenceWins, leader.conferenceLosses)}{" "}
                      conference
                    </small>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
      {hasArchivedHistory ? (
        <aside className="history-record-room-door">
          <span aria-hidden="true">
            <NavigationIcon name="history" />
          </span>
          <div>
            <strong>Records are in the archived seasons above.</strong>
            <p>
              Choose a completed year to search champions, honors, and exact
              record marks in the national record book.
            </p>
          </div>
        </aside>
      ) : (
        <RouteState
          kicker="National record book"
          message="Complete and archive a season before champions, awards, or record marks can be published here."
          state="unavailable"
          title="No archived national records yet"
        />
      )}
    </div>
  );
}

function archivedGameResult(
  game: HistorySeasonDetail["games"][number]
): string {
  if (game.status !== "final") return "Scheduled";
  const result =
    game.result === "win"
      ? "W"
      : game.result === "loss"
        ? "L"
        : game.result === "tie"
          ? "T"
          : "Final";
  return game.teamScore === undefined || game.opponentScore === undefined
    ? result
    : `${result} ${game.teamScore}–${game.opponentScore}`;
}

function historyEntityName(
  entity:
    | HistorySeasonDetail["awards"][number]["winner"]
    | HistorySeasonDetail["records"][number]["holder"],
  programs: ProgramView[]
): string {
  if (entity.displayName !== undefined) return entity.displayName;
  if (entity.entityType === "program") {
    return (
      programById(programs, entity.entityId)?.displayName ??
      "Program unavailable"
    );
  }
  return `${historyEntityTypeLabel(entity.entityType)} unavailable`;
}

function historyEntityTypeLabel(
  entityType: HistorySeasonDetail["awards"][number]["winner"]["entityType"]
): string {
  switch (entityType) {
    case "coach":
      return "Coach";
    case "player":
      return "Player";
    case "program":
      return "Program";
  }
}

function awardKindLabel(
  kind: HistorySeasonDetail["awards"][number]["kind"]
): string {
  const labels: Record<typeof kind, string> = {
    nationalPlayerOfYear: "National player of the year",
    freshmanOfYear: "Freshman of the year",
    defensivePlayerOfYear: "Defensive player of the year",
    coachOfYear: "Coach of the year",
    allAmericaFirstTeam: "All-America first team",
    allAmericaSecondTeam: "All-America second team",
    allAmericaThirdTeam: "All-America third team",
    conferencePlayerOfYear: "Conference player of the year",
    conferenceFreshmanOfYear: "Conference freshman of the year",
    conferenceDefensivePlayerOfYear: "Conference defensive player of the year",
    allConferenceFirstTeam: "All-conference first team",
    allConferenceSecondTeam: "All-conference second team",
    tournamentMostOutstandingPlayer: "Tournament most outstanding player"
  };
  return labels[kind];
}

function recordScopeLabel(
  scope: HistorySeasonDetail["records"][number]["scope"]
): string {
  const label = scope.replaceAll(/([A-Z])/g, " $1").toLowerCase();
  return `${label.charAt(0).toUpperCase()}${label.slice(1)}`;
}

function recordCategoryLabel(category: string): string {
  const label = category
    .replaceAll(/[_-]+/g, " ")
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replaceAll(/\s+/g, " ")
    .trim();
  if (label.length === 0) return "Unlabelled record";
  return `${label.charAt(0).toUpperCase()}${label.slice(1)}`;
}

function countedLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

function ArchivedChampion({
  label,
  programId,
  programs,
  seasonYear
}: {
  label: string;
  programId?: string | undefined;
  programs: ProgramView[];
  seasonYear: number;
}): React.JSX.Element {
  const program =
    programId === undefined ? undefined : programById(programs, programId);
  return (
    <article>
      <span>{label}</span>
      {programId === undefined ? (
        <p>Not published for this season.</p>
      ) : (
        <ProgramLine
          fallbackId={programId}
          fallbackName={programId}
          meta={`Season ${seasonYear}`}
          program={program}
        />
      )}
    </article>
  );
}

export function ArchivedSeasonDetailView({
  detail,
  onOpenGame,
  perspective = "combined",
  programs,
  summary
}: {
  detail: HistorySeasonDetail;
  onOpenGame?: ((gameId: string, seasonId: string) => void) | undefined;
  perspective?: HistoryPerspective | "combined" | undefined;
  programs: ProgramView[];
  summary?: HistoryIndexEntry | undefined;
}): React.JSX.Element {
  const [indexQuery, setIndexQuery] = useState("");
  const [indexScope, setIndexScope] = useState<
    "all" | "games" | "honors" | "records"
  >("all");
  const indexInputRef = useRef<HTMLInputElement | null>(null);
  const indexScopeRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const indexScopes = (
    perspective === "program"
      ? [
          ["all", "All entries"],
          ["records", "Records"],
          ["games", "Games"]
        ]
      : perspective === "national"
        ? [
            ["all", "All entries"],
            ["honors", "Honors"],
            ["records", "Records"]
          ]
        : [
            ["all", "All entries"],
            ["honors", "Honors"],
            ["records", "Records"],
            ["games", "Games"]
          ]
  ) as readonly (readonly [typeof indexScope, string])[];
  const controlledProgram =
    detail.controlledProgram === undefined
      ? undefined
      : programById(programs, detail.controlledProgram.programId);
  const normalizedQuery = indexQuery.trim().toLocaleLowerCase();
  const includesQuery = (...values: Array<number | string | undefined>) =>
    values.some((value) =>
      String(value ?? "")
        .toLocaleLowerCase()
        .includes(normalizedQuery)
    );
  const scopedAwards =
    perspective === "program"
      ? detail.awards.filter(
          (award) =>
            award.winner.entityType === "program" &&
            award.winner.entityId === detail.controlledProgram?.programId
        )
      : detail.awards;
  const scopedRecords =
    perspective === "program"
      ? detail.records.filter(
          (entry) =>
            entry.holder.entityType === "program" &&
            entry.holder.entityId === detail.controlledProgram?.programId
        )
      : detail.records;
  const scopedGames = perspective === "national" ? [] : detail.games;
  const visibleAwards =
    indexScope === "all" || indexScope === "honors"
      ? scopedAwards.filter((award) =>
          includesQuery(
            awardKindLabel(award.kind),
            historyEntityName(award.winner, programs),
            award.winner.entityType,
            award.place,
            award.voteScore
          )
        )
      : [];
  const visibleRecords =
    indexScope === "all" || indexScope === "records"
      ? scopedRecords.filter((entry) =>
          includesQuery(
            recordCategoryLabel(entry.category),
            historyEntityName(entry.holder, programs),
            recordScopeLabel(entry.scope),
            entry.holder.entityType,
            entry.value
          )
        )
      : [];
  const visibleGames =
    indexScope === "all" || indexScope === "games"
      ? scopedGames.filter((game) => {
          const opponent = programById(programs, game.opponentProgramId);
          return includesQuery(
            opponent?.displayName,
            opponent?.shortName,
            game.opponentProgramId,
            game.roundLabel,
            game.phase,
            game.neutralSite ? "Neutral site" : undefined,
            archivedGameResult(game)
          );
        })
      : [];
  const visibleIndexEntries =
    visibleAwards.length + visibleRecords.length + visibleGames.length;
  const publishedIndexEntries =
    scopedAwards.length + scopedRecords.length + scopedGames.length;
  const indexIsFiltered = normalizedQuery.length > 0 || indexScope !== "all";

  useEffect(() => {
    if (!indexScopes.some(([scope]) => scope === indexScope)) {
      setIndexScope("all");
    }
  }, [indexScope, indexScopes]);

  function resetIndex(): void {
    setIndexQuery("");
    setIndexScope("all");
    indexInputRef.current?.focus();
  }

  function handleIndexScopeKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number
  ): void {
    if (
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowRight" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    event.preventDefault();
    const nextIndex = routeTabNextIndex(
      event.key,
      currentIndex,
      indexScopes.length
    );
    const next = indexScopes[nextIndex];
    if (next !== undefined) {
      setIndexScope(next[0]);
      indexScopeRefs.current[nextIndex]?.focus();
    }
  }

  return (
    <div className="archive-season">
      <CommandStatus
        label={`${detail.seasonYear} detail loaded`}
        message={`${countedLabel(scopedAwards.length, "featured honor", "featured honors")}, ${countedLabel(scopedRecords.length, "record mark", "record marks")}, and ${countedLabel(scopedGames.length, "team game", "team games")} in this ${perspective === "combined" ? "combined" : perspective} view.`}
        state="saved"
      />
      <header className="season-section-heading">
        <div>
          <span className="section-kicker">Season ledger</span>
          <h3>{detail.seasonYear} archive</h3>
          <p>
            {perspective === "program"
              ? "Review your program record, honors, and game ledger for this season."
              : perspective === "national"
                ? "Review national champions, honors, and record marks for this season."
                : "Review the national results and your program’s season together."}
          </p>
        </div>
        {summary?.postseasonGames === undefined ? null : (
          <span className="archive-season__postseason">
            <strong>{summary.postseasonGames}</strong>
            <small>national and secondary tournament games</small>
          </span>
        )}
      </header>

      <aside className="archive-scope-note" data-archive-scope>
        <span aria-hidden="true" className="archive-scope-note__mark">
          <NavigationIcon name="history" />
        </span>
        <div>
          <strong>Selected archive detail</strong>
          <p>
            {perspective === "program"
              ? "This view includes your program’s ledger and its recorded honors."
              : perspective === "national"
                ? "This view includes national champions, featured honors, and record marks; your team’s games stay in My Program."
                : "This view combines the season’s national results with your program’s record."}
          </p>
        </div>
        <span className="archive-scope-note__tag">Focused view</span>
      </aside>

      <section
        aria-labelledby="archive-record-index-title"
        className="archive-record-index"
        data-league-memory
      >
        <div>
          <span className="section-kicker">Record room index</span>
          <h3 id="archive-record-index-title">Find a record or game.</h3>
          <p>
            Search the {publishedIndexEntries} entries loaded into this focused
            detail. Identity and season-summary facts remain fixed outside the
            index.
          </p>
        </div>
        <div className="archive-record-index__controls">
          <label>
            <span>Award, holder, category, opponent, or round</span>
            <input
              onChange={(event) => setIndexQuery(event.currentTarget.value)}
              placeholder={`Search ${detail.seasonYear} archive`}
              ref={indexInputRef}
              type="search"
              value={indexQuery}
            />
          </label>
          <div aria-label="Archive record type" role="toolbar">
            {indexScopes.map(([scope, label], index) => (
              <button
                aria-pressed={indexScope === scope}
                key={scope}
                onClick={() => setIndexScope(scope)}
                onKeyDown={(event) => handleIndexScopeKeyDown(event, index)}
                ref={(element) => {
                  indexScopeRefs.current[index] = element;
                }}
                tabIndex={indexScope === scope ? 0 : -1}
                type="button"
              >
                {label}
              </button>
            ))}
          </div>
          <span aria-live="polite" className="archive-record-index__count">
            <strong>{visibleIndexEntries}</strong>
            <small>of {publishedIndexEntries} loaded</small>
          </span>
        </div>
        {visibleIndexEntries === 0 && indexIsFiltered ? (
          <div className="archive-record-index__empty" role="status">
            <span>
              <strong>No entries match this index.</strong>
              <small>
                Clear the search and scope to restore the loaded detail.
              </small>
            </span>
            <button onClick={resetIndex} type="button">
              Reset index
            </button>
          </div>
        ) : null}
      </section>

      {perspective !== "program" && (
        <section
          aria-label={`${detail.seasonYear} champions`}
          className="archive-season__champions"
        >
          <ArchivedChampion
            label="National champion"
            programId={detail.championProgramId}
            programs={programs}
            seasonYear={detail.seasonYear}
          />
          <ArchivedChampion
            label="Secondary champion"
            programId={detail.secondaryChampionProgramId}
            programs={programs}
            seasonYear={detail.seasonYear}
          />
        </section>
      )}

      {perspective === "national" ? null : detail.controlledProgram ===
        undefined ? (
        <RouteState
          kicker="Your program record"
          message="This archive does not include your program’s record for the selected season."
          state="unavailable"
          title="Program record unavailable"
        />
      ) : (
        <section
          aria-labelledby="archive-program-title"
          className="archive-program"
        >
          <header>
            <ProgramLine
              fallbackId={detail.controlledProgram.programId}
              fallbackName={detail.controlledProgram.programId}
              meta={`Your program · ${detail.seasonYear}`}
              program={controlledProgram}
            />
            <h4 className="sr-only" id="archive-program-title">
              Archived program record
            </h4>
          </header>
          <dl className="history-season-ledger">
            <div>
              <dt>Overall</dt>
              <dd>
                {record(
                  detail.controlledProgram.wins,
                  detail.controlledProgram.losses
                )}
              </dd>
            </div>
            <div>
              <dt>Conference</dt>
              <dd>
                {detail.controlledProgram.conferenceWins === undefined ||
                detail.controlledProgram.conferenceLosses === undefined
                  ? "Not published"
                  : record(
                      detail.controlledProgram.conferenceWins,
                      detail.controlledProgram.conferenceLosses
                    )}
              </dd>
            </div>
            <div>
              <dt>Season</dt>
              <dd>{detail.seasonYear}</dd>
            </div>
            <div>
              <dt>Games archived</dt>
              <dd>{detail.games.length}</dd>
            </div>
          </dl>
        </section>
      )}

      <section
        aria-label={`${detail.seasonYear} ${perspective === "program" ? "program records" : "awards and records"}`}
        className={`archive-honors${perspective === "program" ? " archive-honors--program" : ""}`}
      >
        {perspective !== "program" && (
          <article>
            <header className="season-section-heading">
              <div>
                <span className="section-kicker">Voted honors</span>
                <h3>Season awards</h3>
              </div>
              <span aria-label={`${visibleAwards.length} awards shown`}>
                <strong>{visibleAwards.length}</strong>
                <small>shown</small>
              </span>
            </header>
            {visibleAwards.length === 0 ? (
              <div className="archive-honors__empty" role="status">
                <strong>
                  {scopedAwards.length === 0
                    ? "No featured honors in this detail"
                    : "No honors match this index"}
                </strong>
                <p>
                  {scopedAwards.length === 0
                    ? "The complete league archive remains preserved beyond this bounded season view."
                    : "Try a winner, award name, placement, or ballot score."}
                </p>
              </div>
            ) : (
              <ol aria-label={`${detail.seasonYear} featured award results`}>
                {visibleAwards.map((award) => (
                  <li
                    className="archive-honors__award"
                    key={`${award.awardId}:${award.place}`}
                  >
                    <span
                      aria-label={`Placement ${award.place}`}
                      className="archive-honors__place"
                    >
                      <small>Place</small>
                      <strong>{award.place}</strong>
                    </span>
                    <span className="archive-honors__identity">
                      <span className="archive-honors__name">
                        {awardKindLabel(award.kind)}
                      </span>
                      <strong>
                        <span className="sr-only">Winner: </span>
                        {historyEntityName(award.winner, programs)}
                      </strong>
                      <small>
                        {historyEntityTypeLabel(award.winner.entityType)}
                      </small>
                    </span>
                    <span
                      aria-label={`Ballot score ${award.voteScore}`}
                      className="archive-honors__metric"
                    >
                      <strong>{award.voteScore}</strong>
                      <small>ballot score</small>
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </article>
        )}
        <article>
          <header className="season-section-heading">
            <div>
              <span className="section-kicker">Record book</span>
              <h3>Marks established</h3>
            </div>
            <span aria-label={`${visibleRecords.length} records shown`}>
              <strong>{visibleRecords.length}</strong>
              <small>shown</small>
            </span>
          </header>
          {visibleRecords.length === 0 ? (
            <div className="archive-honors__empty" role="status">
              <strong>
                {scopedRecords.length === 0
                  ? "No record marks in this detail"
                  : "No records match this index"}
              </strong>
              <p>
                {scopedRecords.length === 0
                  ? "No national or team record appears in this season."
                  : "Try a category, holder, scope, or exact value."}
              </p>
            </div>
          ) : (
            <ol aria-label={`${detail.seasonYear} featured record marks`}>
              {visibleRecords.map((entry) => (
                <li className="archive-honors__record" key={entry.recordId}>
                  <span className="archive-honors__scope">
                    {recordScopeLabel(entry.scope)}
                  </span>
                  <span className="archive-honors__identity">
                    <span className="archive-honors__name">
                      {recordCategoryLabel(entry.category)}
                    </span>
                    <strong>
                      <span className="sr-only">Record holder: </span>
                      {historyEntityName(entry.holder, programs)}
                    </strong>
                    <small>
                      {historyEntityTypeLabel(entry.holder.entityType)}
                    </small>
                  </span>
                  <span
                    aria-label={`${entry.value} ${recordCategoryLabel(entry.category)}`}
                    className="archive-honors__metric"
                  >
                    <strong>{entry.value}</strong>
                    <small>
                      {entry.higherIsBetter ? "highest mark" : "lowest mark"}
                    </small>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </article>
      </section>

      {perspective !== "national" && (
        <section
          aria-labelledby="archive-games-title"
          className="archive-games"
        >
          <header className="season-section-heading">
            <div>
              <span className="section-kicker">Your program history</span>
              <h3 id="archive-games-title">Archived game ledger</h3>
            </div>
          </header>
          {visibleGames.length === 0 ? (
            <RouteState
              kicker="Archived results"
              message={
                scopedGames.length === 0
                  ? "This season archive contains no games for your program."
                  : "No team game matches the current record-room search."
              }
              state="empty"
              title={
                scopedGames.length === 0
                  ? "No games in this archive"
                  : "No matching archived games"
              }
            />
          ) : (
            <ol className="history-result-list history-result-list--archive">
              {visibleGames.map((game) => {
                const opponent = programById(programs, game.opponentProgramId);
                const context = [
                  game.roundLabel,
                  game.phase,
                  game.neutralSite ? "Neutral site" : undefined
                ]
                  .filter((value) => value !== undefined)
                  .join(" · ");
                return (
                  <li data-game-id={game.id} key={game.id}>
                    <ProgramLine
                      fallbackId={game.opponentProgramId}
                      fallbackName={game.opponentProgramId}
                      meta={context.length === 0 ? "Archived game" : context}
                      program={opponent}
                    />
                    <div className="history-result-actions">
                      <span>{archivedGameResult(game)}</span>
                      {game.status === "final" && onOpenGame !== undefined && (
                        <button
                          aria-label={`Open archived ${detail.seasonYear} game recap against ${
                            opponent?.displayName ?? game.opponentProgramId
                          }`}
                          className="history-game-recap"
                          onClick={() => onOpenGame(game.id, detail.seasonId)}
                          type="button"
                        >
                          <NavigationIcon name="scores" />
                          <span>View recap</span>
                          <span aria-hidden="true">→</span>
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      )}
    </div>
  );
}

const pages = ["Seasons", "Games", "Awards", "Records"] as const;
type BookPage = (typeof pages)[number];
const returnToBook = new WeakMap<
  WeekDashboard,
  { scope: HistoryPerspective; page: BookPage; selection: string }
>();

export function HistoryView({
  onLoadPage,
  dashboard,
  historyIndex,
  league,
  onNavigate,
  onOpenGame,
  onSelectSeason,
  programs,
  seasonTransition,
  selectedSeason
}: HistorySeasonProps): React.JSX.Element {
  const archives = useMemo(
    () =>
      (historyIndex?.seasons ?? [])
        .filter((season) => season.status === "archived")
        .toSorted((left, right) => right.seasonYear - left.seasonYear),
    [historyIndex]
  );
  const availableSelections = useMemo<HistoryTab[]>(() => {
    const archived = archives.map((season) => ({
      key: `archive:${season.seasonId}`,
      kind: "archive" as const,
      label: "Archived season",
      seasonId: season.seasonId,
      year: season.seasonYear
    }));
    const tabs: HistoryTab[] = [
      {
        key: "current",
        kind: "current",
        label: "Current season",
        year: dashboard.summary.seasonYear
      },
      ...archived
    ];
    if (seasonTransition !== undefined) {
      tabs.push({
        key: "transition",
        kind: "transition",
        label: "Transition receipt",
        year: seasonTransition.completedSeasonYear
      });
    }
    return tabs;
  }, [dashboard.summary.seasonYear, archives, seasonTransition]);
  const initialArchive = availableSelections.find(
    (candidate) =>
      candidate.kind === "archive" &&
      candidate.seasonId === selectedSeason?.seasonId
  );
  const saved = returnToBook.get(dashboard);
  const [selection, setSelection] = useState(
    saved?.selection ?? initialArchive?.key ?? "current"
  );
  const [perspective, setPerspective] = useState<HistoryPerspective>(
    saved?.scope ?? "program"
  );
  const [page, setPage] = useState<BookPage>(saved?.page ?? "Seasons");
  useEffect(() => {
    returnToBook.delete(dashboard);
  }, [dashboard]);
  const openFinal =
    onOpenGame &&
    ((game: string, season: string) => {
      returnToBook.set(dashboard, { scope: perspective, page, selection });
      onOpenGame(game, season);
    });
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const perspectiveRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const perspectives = [
    {
      id: "program" as const,
      label: "My Program",
      note: "Seasons, games, program records"
    },
    {
      id: "national" as const,
      label: "National",
      note: "Champions, honors, record book"
    }
  ];

  useEffect(() => {
    if (!availableSelections.some((candidate) => candidate.key === selection)) {
      setSelection("current");
    }
  }, [availableSelections, selection]);

  const activeSelection =
    availableSelections.find((candidate) => candidate.key === selection) ??
    availableSelections[0]!;
  const selectedIndexEntry =
    activeSelection.kind === "archive"
      ? historyIndex?.seasons.find(
          (season) => season.seasonId === activeSelection.seasonId
        )
      : undefined;
  const activeArchiveDetail =
    activeSelection.kind === "archive" &&
    selectedSeason?.seasonId === activeSelection.seasonId
      ? selectedSeason
      : undefined;

  function activateSelection(candidate: HistoryTab): void {
    if (candidate.kind === "transition") setPage("Seasons");
    setSelection(candidate.key);
    if (candidate.kind === "archive" && candidate.seasonId !== undefined) {
      onSelectSeason?.(candidate.seasonId);
    }
  }

  function chooseSeason(season: HistoryIndexEntry) {
    const candidate = availableSelections.find(
      (c) => c.seasonId === season.seasonId
    );
    if (!candidate) return;
    setPage("Seasons");
    activateSelection(candidate);
    buttonRefs.current[availableSelections.indexOf(candidate)]?.focus();
  }
  const book = {
    archives,
    program: dashboard.program,
    programs,
    scope: perspective,
    choose: chooseSeason
  };
  const gameProps = {
    programs,
    programId: dashboard.program.id,
    onOpenGame: openFinal
  };

  function handleSeasonKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number
  ): void {
    if (
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowRight" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    event.preventDefault();
    const nextIndex = routeTabNextIndex(
      event.key,
      currentIndex,
      availableSelections.length
    );
    const next = availableSelections[nextIndex];
    if (next !== undefined) {
      activateSelection(next);
      buttonRefs.current[nextIndex]?.focus();
    }
  }

  function handlePerspectiveKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number
  ): void {
    if (
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowRight" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    event.preventDefault();
    const nextIndex = routeTabNextIndex(
      event.key,
      currentIndex,
      perspectives.length
    );
    const next = perspectives[nextIndex];
    if (next !== undefined) {
      setPerspective(next.id);
      perspectiveRefs.current[nextIndex]?.focus();
    }
  }

  return (
    <section
      aria-labelledby="history-workspace-title"
      className="connected-season-workspace history-workspace"
    >
      <h2 className="sr-only" id="history-workspace-title">
        History
      </h2>
      <SeasonContext label="Season archive">
        <span>Current season · {dashboard.summary.seasonYear}</span>
        <span>
          Day {dashboard.summary.day} ·{" "}
          {connectedSeasonPhaseLabel(dashboard.summary.phase)}
        </span>
        <span role="status" data-command-state="neutral" aria-atomic="true">
          {archives.length + 1} {archives.length === 0 ? "season" : "seasons"}
          <span className="sr-only">
            {". "}
            {perspective === "program" ? "My Program" : "National"} · {page} ·{" "}
            {activeSelection.year} {activeSelection.label}
          </span>
        </span>
      </SeasonContext>

      <div
        aria-label="History scope"
        className="history-perspective-tabs"
        role="tablist"
      >
        {perspectives.map((candidate, index) => (
          <button
            aria-controls="history-perspective-panel"
            aria-selected={perspective === candidate.id}
            id={`history-perspective-tab-${candidate.id}`}
            key={candidate.id}
            onClick={() => setPerspective(candidate.id)}
            onKeyDown={(event) => handlePerspectiveKeyDown(event, index)}
            ref={(element) => {
              perspectiveRefs.current[index] = element;
            }}
            role="tab"
            tabIndex={perspective === candidate.id ? 0 : -1}
            type="button"
          >
            <NavigationIcon
              name={candidate.id === "program" ? "program" : "history"}
            />
            <span>
              <strong>{candidate.label}</strong>
              <small>{candidate.note}</small>
            </span>
          </button>
        ))}
      </div>

      <div
        aria-labelledby={`history-perspective-tab-${perspective}`}
        id="history-perspective-panel"
        role="tabpanel"
      >
        <nav className="book-tabs" aria-label="History pages">
          {pages.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={page === name}
              onClick={() => {
                if (activeSelection.kind === "transition" && name !== "Seasons")
                  setSelection("current");
                setPage(name);
              }}
            >
              {name}
            </button>
          ))}
        </nav>
        <div
          aria-label={`${perspective === "program" ? "My Program" : "National"} seasons`}
          className="history-season-picker"
          hidden={availableSelections.length < 2}
          role="tablist"
        >
          {availableSelections.map((candidate, index) => {
            const archive =
              candidate.kind === "archive" ? archives[index - 1] : undefined;
            const champion = archive?.championProgramId
              ? programById(programs, archive.championProgramId)
              : undefined;
            const label =
              perspective === "national"
                ? champion?.shortName
                : archive?.controlledProgram
                  ? record(
                      archive.controlledProgram.wins,
                      archive.controlledProgram.losses
                    )
                  : undefined;
            return (
              <button
                aria-controls="history-season-panel"
                aria-selected={selection === candidate.key}
                id={`history-season-tab-${index}`}
                key={candidate.key}
                onClick={() => activateSelection(candidate)}
                onKeyDown={(event) => handleSeasonKeyDown(event, index)}
                ref={(element) => {
                  buttonRefs.current[index] = element;
                }}
                role="tab"
                tabIndex={selection === candidate.key ? 0 : -1}
                type="button"
              >
                <span>{candidate.year}</span>
                <small>{label ?? candidate.label}</small>
              </button>
            );
          })}
        </div>

        <div
          aria-busy={
            !(page === "Games" && perspective === "national") &&
            activeSelection.kind === "archive" &&
            activeArchiveDetail === undefined &&
            onSelectSeason !== undefined
          }
          aria-labelledby={
            availableSelections.length > 1
              ? `history-season-tab-${availableSelections.indexOf(activeSelection)}`
              : undefined
          }
          aria-label={
            availableSelections.length === 1 ? activeSelection.label : undefined
          }
          className="connected-season-panel"
          id="history-season-panel"
          role="tabpanel"
        >
          {page === "Games" && perspective === "national" ? (
            onLoadPage ? (
              <NationalGames
                dashboard={dashboard}
                {...gameProps}
                key={activeSelection.key}
                seasonId={
                  activeSelection.seasonId ?? dashboard.summary.seasonId
                }
                onLoadPage={onLoadPage}
              />
            ) : (
              <button
                className="text-button"
                type="button"
                onClick={() => onNavigate("scores")}
              >
                Open scores
              </button>
            )
          ) : activeSelection.kind === "transition" &&
            seasonTransition !== undefined ? (
            <SeasonReceipt programs={programs} transition={seasonTransition} />
          ) : activeSelection.kind === "archive" &&
            activeArchiveDetail === undefined ? (
            onSelectSeason === undefined ? (
              <RouteState
                kicker="Archived season"
                message="This season appears in the archive, but its full details are unavailable. Awards, records, and results cannot be shown."
                state="unavailable"
                title="Archive detail unavailable"
              />
            ) : (
              <RouteState
                kicker="Archived season"
                message={`Loading featured honors, record marks, and team games for ${activeSelection.year}. The season index remains available.`}
                state="loading"
                title={`Loading ${activeSelection.year} archive detail`}
              />
            )
          ) : page === "Games" ? (
            <ProgramGames
              key={activeSelection.key}
              {...gameProps}
              dashboard={dashboard}
              detail={activeArchiveDetail}
            />
          ) : page === "Awards" || page === "Records" ? (
            <>
              {activeArchiveDetail && (
                <SeasonHonors
                  page={page}
                  detail={activeArchiveDetail}
                  year={activeSelection.year}
                  programs={programs}
                  scope={perspective}
                  onNational={() => setPerspective("national")}
                />
              )}
              {page === "Records" ? (
                <DynastyRecords {...book} />
              ) : (
                <TrophyCase dashboard={dashboard} {...book} />
              )}
              {page === "Records" && perspective === "program" && (
                <SeasonBests
                  programs={programs}
                  dashboard={dashboard}
                  detail={activeArchiveDetail}
                  onOpenGame={openFinal}
                />
              )}
            </>
          ) : activeArchiveDetail ? (
            <>
              <section className="dynasty-book" aria-label="Season in review">
                {perspective === "program" ? (
                  <>
                    <h3>
                      {activeArchiveDetail.seasonYear} ·{" "}
                      {dashboard.program.shortName}
                    </h3>
                    {activeArchiveDetail.controlledProgram && (
                      <p>
                        {record(
                          activeArchiveDetail.controlledProgram.wins,
                          activeArchiveDetail.controlledProgram.losses
                        )}{" "}
                        overall
                        {activeArchiveDetail.championProgramId ===
                        dashboard.program.id
                          ? " · National champion"
                          : activeArchiveDetail.secondaryChampionProgramId ===
                              dashboard.program.id
                            ? " · Secondary champion"
                            : ""}
                      </p>
                    )}
                    <button type="button" onClick={() => setPage("Games")}>
                      View results →
                    </button>
                  </>
                ) : (
                  <>
                    <h3>
                      {activeArchiveDetail.seasonYear} · National champion
                    </h3>
                    <p>
                      {activeArchiveDetail.championProgramId
                        ? (programById(
                            programs,
                            activeArchiveDetail.championProgramId
                          )?.displayName ?? "Unknown program")
                        : "Not published"}
                    </p>
                    <button type="button" onClick={() => setPage("Awards")}>
                      View awards →
                    </button>
                  </>
                )}
              </section>
              {perspective === "program" && (
                <SeasonBests
                  programs={programs}
                  dashboard={dashboard}
                  detail={activeArchiveDetail}
                  onOpenGame={openFinal}
                />
              )}
              <details
                className="book-index"
                key={perspective + activeSelection.key}
              >
                <summary>Search {activeSelection.year} archive</summary>
                <ArchivedSeasonDetailView
                  detail={activeArchiveDetail}
                  onOpenGame={openFinal}
                  key={perspective + activeSelection.key}
                  perspective={perspective}
                  programs={programs}
                  summary={selectedIndexEntry}
                />
              </details>
            </>
          ) : perspective === "program" ? (
            <CurrentSeasonHistory
              dashboard={dashboard}
              hasArchivedHistory={availableSelections.some(
                (candidate) => candidate.kind === "archive"
              )}
              league={league}
              onNavigate={onNavigate}
              onOpenGame={openFinal}
              programs={programs}
            />
          ) : (
            <CurrentNationalHistory
              dashboard={dashboard}
              hasArchivedHistory={availableSelections.some(
                (candidate) => candidate.kind === "archive"
              )}
              league={league}
              onNavigate={onNavigate}
              programs={programs}
            />
          )}
        </div>
      </div>
    </section>
  );
}

export function SeasonHonors({
  detail,
  page,
  scope,
  programs,
  year,
  onNational
}: {
  detail: HistorySeasonDetail;
  page: "Awards" | "Records";
  scope: HistoryPerspective;
  programs: ProgramView[];
  year: number;
  onNational: () => void;
}) {
  const rows =
    page === "Awards"
      ? detail.awards.map((a) => ({
          id: a.awardId + "-" + a.place,
          entity: a.winner,
          label: awardKindLabel(a.kind),
          value: "#" + a.place,
          meta: "Ballot score " + a.voteScore
        }))
      : detail.records.map((r) => ({
          id: r.recordId,
          entity: r.holder,
          label: recordCategoryLabel(r.category),
          value: r.value,
          meta: recordScopeLabel(r.scope)
        }));
  const visible = rows.filter(
    (r) =>
      scope === "national" ||
      (r.entity.entityType === "program" &&
        r.entity.entityId === detail.controlledProgram?.programId)
  );
  return (
    <section className="dynasty-book" aria-label={year + " " + page}>
      <h3>
        {year} · {page}
      </h3>
      {!visible.length ? (
        <p>
          No {scope === "program" ? "team " : ""}
          {page.toLowerCase()} listed for {year}.
        </p>
      ) : (
        <ol>
          {visible.map((r) => (
            <li key={r.id}>
              <span>
                <strong>{r.label}</strong>
                <small>
                  {historyEntityName(r.entity, programs)} · {r.meta}
                </small>
              </span>
              <b>{r.value}</b>
            </li>
          ))}
        </ol>
      )}
      {scope === "program" && (
        <button type="button" onClick={onNational}>
          See national {page.toLowerCase()} →
        </button>
      )}
    </section>
  );
}
