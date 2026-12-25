import { SeasonContext } from "./season-context.js";
import { useMemo, useRef, useState, type KeyboardEvent } from "react";

import { usePhone } from "./phone-navigation.js";
import { PhonePlayerProfile } from "./phone-player-profile.js";
import { PlayerIdentity } from "./identity-system.js";
import { PlayerDossierOverlay } from "./player-dossier-overlay.js";
import { ProgramMark } from "./program-mark.js";
import { RouteState } from "./command-state.js";
import "./player-season-statistics-view.css";

export type PlayerStatisticsScope = "current" | "archived";

export interface PlayerStatisticsProgramIdentity {
  displayName: string;
  programId: string;
  shortName: string;
}

export interface PlayerSeasonStatisticsRow {
  assists: number;
  blocks: number;
  fieldGoalsAttempted: number;
  fieldGoalsMade: number;
  freeThrowsAttempted: number;
  freeThrowsMade: number;
  games: number;
  minutes: number;
  playerId: string;
  playerName: string;
  points: number;
  position: string;
  program: PlayerStatisticsProgramIdentity;
  rebounds: number;
  steals: number;
  threePointersAttempted: number;
  threePointersMade: number;
  turnovers: number;
}

export interface PlayerStatisticsProvenance {
  asOfDay: number;
  authority: "basketball";
  checkpointSequence: number;
  datasetId: string;
  revision: number;
}

export interface PlayerSeasonStatisticsView {
  minimumGames: number;
  players: readonly PlayerSeasonStatisticsRow[];
  provenance: PlayerStatisticsProvenance;
  scope: PlayerStatisticsScope;
  season: number;
}

export interface PlayerSeasonStatisticsRequest {
  minimumGames: number;
  programId?: string | undefined;
  scope: PlayerStatisticsScope;
  season: number;
}

export type LoadPlayerSeasonStatistics = (
  request: PlayerSeasonStatisticsRequest
) => Promise<PlayerSeasonStatisticsView>;

export type PlayerStatisticsSortKey =
  | "games"
  | "minutesPerGame"
  | "pointsPerGame"
  | "reboundsPerGame"
  | "assistsPerGame"
  | "stealsPerGame"
  | "blocksPerGame"
  | "turnoversPerGame"
  | "fieldGoalPercentage"
  | "threePointPercentage"
  | "freeThrowPercentage";

export type PlayerStatisticsSortDirection = "ascending" | "descending";

export interface PlayerStatisticsFilter {
  minimumGames: number;
  qualifiedOnly: boolean;
  query: string;
}

export type PlayerSeasonStatisticsViewProps = {
  activeProgramId?: string | undefined;
  onSelectProgram?: ((programId: string) => void) | undefined;
} & (
  | {
      message?: string | undefined;
      onRetry?: (() => void) | undefined;
      status: "loading";
    }
  | {
      message: string;
      onRetry?: (() => void) | undefined;
      status: "error";
    }
  | {
      onRetry?: (() => void) | undefined;
      status: "ready";
      view: PlayerSeasonStatisticsView;
    }
);

const sortLabels: Record<
  PlayerStatisticsSortKey,
  { label: string; longLabel: string }
> = {
  games: { label: "GP", longLabel: "games played" },
  minutesPerGame: { label: "MIN", longLabel: "minutes per game" },
  pointsPerGame: { label: "PTS", longLabel: "points per game" },
  reboundsPerGame: { label: "REB", longLabel: "rebounds per game" },
  assistsPerGame: { label: "AST", longLabel: "assists per game" },
  stealsPerGame: { label: "STL", longLabel: "steals per game" },
  blocksPerGame: { label: "BLK", longLabel: "blocks per game" },
  turnoversPerGame: { label: "TO", longLabel: "turnovers per game" },
  fieldGoalPercentage: {
    label: "FG",
    longLabel: "field goal percentage"
  },
  threePointPercentage: {
    label: "3PT",
    longLabel: "three-point percentage"
  },
  freeThrowPercentage: {
    label: "FT",
    longLabel: "free throw percentage"
  }
};

const sortKeys = Object.keys(sortLabels) as PlayerStatisticsSortKey[];

function perGame(total: number, games: number): number {
  return games === 0 ? 0 : total / games;
}

function shootingPercentage(made: number, attempted: number): number {
  return attempted === 0 ? -1 : made / attempted;
}

export function playerStatisticsSortValue(
  player: PlayerSeasonStatisticsRow,
  key: PlayerStatisticsSortKey
): number {
  switch (key) {
    case "games":
      return player.games;
    case "minutesPerGame":
      return perGame(player.minutes, player.games);
    case "pointsPerGame":
      return perGame(player.points, player.games);
    case "reboundsPerGame":
      return perGame(player.rebounds, player.games);
    case "assistsPerGame":
      return perGame(player.assists, player.games);
    case "stealsPerGame":
      return perGame(player.steals, player.games);
    case "blocksPerGame":
      return perGame(player.blocks, player.games);
    case "turnoversPerGame":
      return perGame(player.turnovers, player.games);
    case "fieldGoalPercentage":
      return shootingPercentage(
        player.fieldGoalsMade,
        player.fieldGoalsAttempted
      );
    case "threePointPercentage":
      return shootingPercentage(
        player.threePointersMade,
        player.threePointersAttempted
      );
    case "freeThrowPercentage":
      return shootingPercentage(
        player.freeThrowsMade,
        player.freeThrowsAttempted
      );
  }
}

export function sortPlayerSeasonStatistics(
  players: readonly PlayerSeasonStatisticsRow[],
  key: PlayerStatisticsSortKey,
  direction: PlayerStatisticsSortDirection
): PlayerSeasonStatisticsRow[] {
  const multiplier = direction === "descending" ? -1 : 1;
  return players.toSorted((left, right) => {
    const difference =
      playerStatisticsSortValue(left, key) -
      playerStatisticsSortValue(right, key);
    if (difference !== 0) return difference * multiplier;
    if (left.games !== right.games) return (left.games - right.games) * -1;
    return left.playerName.localeCompare(right.playerName);
  });
}

export function filterPlayerSeasonStatistics(
  players: readonly PlayerSeasonStatisticsRow[],
  filter: PlayerStatisticsFilter
): PlayerSeasonStatisticsRow[] {
  const normalizedQuery = filter.query.trim().toLocaleLowerCase("en-US");
  return players.filter((player) => {
    if (filter.qualifiedOnly && player.games < filter.minimumGames)
      return false;
    if (normalizedQuery === "") return true;
    return [
      player.playerName,
      player.position,
      player.program.displayName,
      player.program.shortName
    ].some((value) =>
      value.toLocaleLowerCase("en-US").includes(normalizedQuery)
    );
  });
}

function decimal(value: number): string {
  return value.toFixed(1);
}

function percentage(made: number, attempted: number): string {
  return attempted === 0 ? "—" : `${((made / attempted) * 100).toFixed(1)}%`;
}

export function playerStatisticsKeyboardTargetIndex(
  currentIndex: number,
  rowCount: number,
  key: "ArrowDown" | "ArrowUp" | "End" | "Home"
): number {
  if (rowCount <= 0) return -1;
  if (key === "Home") return 0;
  if (key === "End") return rowCount - 1;
  return key === "ArrowDown"
    ? (currentIndex + 1) % rowCount
    : (currentIndex - 1 + rowCount) % rowCount;
}

function RateCell({
  games,
  total
}: {
  games: number;
  total: number;
}): React.JSX.Element {
  return (
    <span className="player-statistics__rate">
      <strong>
        {Number.isInteger(total)
          ? total.toLocaleString("en-US")
          : total.toFixed(1)}
      </strong>
      <small>{decimal(perGame(total, games))}/G</small>
    </span>
  );
}

function ShootingCell({
  attempted,
  made
}: {
  attempted: number;
  made: number;
}): React.JSX.Element {
  return (
    <span className="player-statistics__shooting">
      <strong>{percentage(made, attempted)}</strong>
      <small>
        {made}/{attempted}
      </small>
    </span>
  );
}

export function PlayerStatisticsDossier({
  activeProgramId,
  onClose,
  onSelectProgram,
  player,
  returnFocusTo,
  season
}: {
  activeProgramId?: string | undefined;
  onClose: () => void;
  onSelectProgram?: ((programId: string) => void) | undefined;
  player: PlayerSeasonStatisticsRow;
  returnFocusTo?: HTMLElement | null | undefined;
  season: number;
}): React.JSX.Element {
  const isUserPlayer = player.program.programId === activeProgramId;
  if (usePhone())
    return (
      <PhonePlayerProfile
        key={player.playerId}
        playerId={player.playerId}
        name={player.playerName}
        team={player.program}
        season={season}
        position={player.position}
        row={player}
        onClose={onClose}
      />
    );
  return (
    <PlayerDossierOverlay
      description={`${player.playerName} season statistics. Press Escape to close.`}
      dialogId="player-statistics-detail-drawer"
      identity={{
        detail: `${player.position} · ${season} · ${player.games} GP`,
        identityKey: player.playerId,
        name: player.playerName,
        position: player.position,
        status: isUserPlayer ? "Your team" : player.program.shortName
      }}
      onClose={onClose}
      returnFocusTo={returnFocusTo}
    >
      <section
        aria-label="Player program"
        className={`player-statistics__dossier-program${
          isUserPlayer ? " is-user-affiliated" : ""
        }`}
      >
        <ProgramMark
          displayName={player.program.displayName}
          programId={player.program.programId}
        />
        <span>
          <small>Program</small>
          {onSelectProgram !== undefined ? (
            <button
              aria-label={`Open ${player.program.displayName} program`}
              className="player-statistics__dossier-program-link"
              onClick={() => {
                onClose();
                onSelectProgram(player.program.programId);
              }}
              type="button"
            >
              {player.program.displayName}
            </button>
          ) : (
            <strong>{player.program.displayName}</strong>
          )}
        </span>
        {isUserPlayer ? <b>Your team</b> : null}
      </section>
      <dl className="drawer-summary">
        <div>
          <dt>Games</dt>
          <dd>{player.games}</dd>
        </div>
        <div>
          <dt>Minutes</dt>
          <dd>
            {Number.isInteger(player.minutes)
              ? player.minutes.toLocaleString("en-US")
              : player.minutes.toFixed(1)}{" "}
            · {decimal(perGame(player.minutes, player.games))}/G
          </dd>
        </div>
        <div>
          <dt>Points</dt>
          <dd>
            {player.points.toLocaleString("en-US")} ·{" "}
            {decimal(perGame(player.points, player.games))}/G
          </dd>
        </div>
        <div>
          <dt>Rebounds</dt>
          <dd>
            {player.rebounds.toLocaleString("en-US")} ·{" "}
            {decimal(perGame(player.rebounds, player.games))}/G
          </dd>
        </div>
        <div>
          <dt>Assists</dt>
          <dd>
            {player.assists.toLocaleString("en-US")} ·{" "}
            {decimal(perGame(player.assists, player.games))}/G
          </dd>
        </div>
      </dl>
      <section
        aria-label="Per-game production"
        className="drawer-development player-statistics__dossier-production"
      >
        <span>Per-game production</span>
        <strong>
          {decimal(perGame(player.points, player.games))} PTS ·{" "}
          {decimal(perGame(player.rebounds, player.games))} REB ·{" "}
          {decimal(perGame(player.assists, player.games))} AST
        </strong>
      </section>
      <dl className="drawer-summary player-statistics__dossier-shooting">
        <div>
          <dt>FG</dt>
          <dd>
            {percentage(player.fieldGoalsMade, player.fieldGoalsAttempted)} ·{" "}
            {player.fieldGoalsMade}/{player.fieldGoalsAttempted}
          </dd>
        </div>
        <div>
          <dt>3PT</dt>
          <dd>
            {percentage(
              player.threePointersMade,
              player.threePointersAttempted
            )}{" "}
            · {player.threePointersMade}/{player.threePointersAttempted}
          </dd>
        </div>
        <div>
          <dt>FT</dt>
          <dd>
            {percentage(player.freeThrowsMade, player.freeThrowsAttempted)} ·{" "}
            {player.freeThrowsMade}/{player.freeThrowsAttempted}
          </dd>
        </div>
      </dl>
    </PlayerDossierOverlay>
  );
}

function StatisticsRouteState({
  message,
  onRetry,
  state
}: {
  message: string;
  onRetry?: (() => void) | undefined;
  state: "loading" | "error";
}): React.JSX.Element {
  return (
    <RouteState
      actions={
        state === "error" && onRetry !== undefined ? (
          <button
            className="button button--secondary"
            onClick={onRetry}
            type="button"
          >
            Retry statistics load
          </button>
        ) : undefined
      }
      className="player-statistics__route-state"
      kicker="Basketball statistics"
      message={message}
      state={state}
      title={
        state === "loading"
          ? "Loading player totals"
          : "Player statistics unavailable"
      }
    />
  );
}

export function PlayerSeasonStatistics({
  ...props
}: PlayerSeasonStatisticsViewProps): React.JSX.Element {
  if (props.status === "loading") {
    return (
      <StatisticsRouteState
        message={
          props.message ?? "Reading the requested season totals from this save…"
        }
        onRetry={props.onRetry}
        state="loading"
      />
    );
  }
  if (props.status === "error") {
    return (
      <StatisticsRouteState
        message={props.message}
        onRetry={props.onRetry}
        state="error"
      />
    );
  }
  return (
    <PlayerSeasonStatisticsReady
      activeProgramId={props.activeProgramId}
      onSelectProgram={props.onSelectProgram}
      view={props.view}
    />
  );
}

function PlayerSeasonStatisticsReady({
  activeProgramId,
  onSelectProgram,
  view
}: {
  activeProgramId?: string | undefined;
  onSelectProgram?: ((programId: string) => void) | undefined;
  view: PlayerSeasonStatisticsView;
}): React.JSX.Element {
  const isPhone = usePhone();
  const [query, setQuery] = useState("");
  const [qualifiedOnly, setQualifiedOnly] = useState(true);
  const [sortKey, setSortKey] =
    useState<PlayerStatisticsSortKey>("pointsPerGame");
  const [sortDirection, setSortDirection] =
    useState<PlayerStatisticsSortDirection>("descending");
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | undefined>(
    view.players[0]?.playerId
  );
  const [dossierPlayerId, setDossierPlayerId] = useState<string | undefined>();
  const lastDossierTriggerRef = useRef<HTMLButtonElement | null>(null);
  const playerButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const qualifiedCount = view.players.filter(
    (player) => player.games >= view.minimumGames
  ).length;
  const visiblePlayers = useMemo(() => {
    const filtered = filterPlayerSeasonStatistics(view.players, {
      minimumGames: view.minimumGames,
      qualifiedOnly,
      query
    });
    return sortPlayerSeasonStatistics(filtered, sortKey, sortDirection);
  }, [
    qualifiedOnly,
    query,
    sortDirection,
    sortKey,
    view.minimumGames,
    view.players
  ]);
  function selectSort(key: PlayerStatisticsSortKey): void {
    if (sortKey === key) {
      setSortDirection((current) =>
        current === "descending" ? "ascending" : "descending"
      );
      return;
    }
    setSortKey(key);
    setSortDirection("descending");
  }
  const dossierPlayer = view.players.find(
    (player) => player.playerId === dossierPlayerId
  );

  function openPlayerDossier(
    playerId: string,
    trigger: HTMLButtonElement
  ): void {
    lastDossierTriggerRef.current = trigger;
    setSelectedPlayerId(playerId);
    setDossierPlayerId(playerId);
  }

  function handlePlayerKeyDown(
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
    const currentIndex = visiblePlayers.findIndex(
      (player) => player.playerId === playerId
    );
    const targetIndex = playerStatisticsKeyboardTargetIndex(
      currentIndex,
      visiblePlayers.length,
      event.key
    );
    const target = visiblePlayers[targetIndex];
    if (target === undefined) return;
    setSelectedPlayerId(target.playerId);
    playerButtonRefs.current.get(target.playerId)?.focus();
  }

  return (
    <>
      <section
        aria-labelledby="player-statistics-title"
        className="player-statistics"
        data-statistics-scope={view.scope}
      >
        <h2 id="player-statistics-title" className="sr-only">
          {view.season} player statistics
        </h2>
        <SeasonContext label="Player statistics">
          <span>
            {view.season} ·{" "}
            {view.scope === "current" ? "Current season" : "Archive"}
          </span>
          <span>
            {qualifiedCount} of {view.players.length} qualified
          </span>
          <span>Minimum games · {view.minimumGames}</span>
        </SeasonContext>

        <p className="player-statistics__provenance sr-only">
          {view.scope === "current"
            ? "Season totals from the current save."
            : "Season archive."}{" "}
          Published through day {view.provenance.asOfDay}.
        </p>

        {view.players.length === 0 ? (
          <RouteState
            className="player-statistics__empty"
            kicker="Player statistics"
            message="No player season rows have been published for this season."
            state="empty"
            title="No statistics published"
          />
        ) : (
          <>
            <div className="player-statistics__controls">
              <label>
                <span>Search player or program</span>
                <input
                  onChange={(event) => setQuery(event.currentTarget.value)}
                  placeholder="Search the record book"
                  type="search"
                  value={query}
                />
              </label>
              <label className="player-statistics__qualifier">
                <input
                  checked={qualifiedOnly}
                  onChange={(event) =>
                    setQualifiedOnly(event.currentTarget.checked)
                  }
                  type="checkbox"
                />
                <span>
                  <strong>Qualified leaders only</strong>
                  <small>Minimum {view.minimumGames} games played</small>
                </span>
              </label>
              <span className="player-statistics__result-count">
                <strong>{visiblePlayers.length}</strong>
                <small>rows shown</small>
              </span>
            </div>

            {visiblePlayers.length === 0 ? (
              <RouteState
                className="player-statistics__empty"
                kicker="Filtered leaderboard"
                message="Clear the search or include players below the minimum-game qualifier."
                state="empty"
                title="No matching player rows"
              />
            ) : (
              <div className="player-statistics__table-shell">
                <p className="sr-only" id="player-statistics-keyboard-help">
                  Use Up and Down Arrow to move between players, Home for the
                  first player, End for the last player, and Enter to open the
                  selected player dossier.
                </p>
                <table className="player-statistics__table">
                  <caption className="sr-only">
                    {view.season} player season statistics from the current save
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Rank</th>
                      <th scope="col">Player</th>
                      {sortKeys.map((key) => (
                        <th
                          aria-sort={sortKey === key ? sortDirection : "none"}
                          key={key}
                          scope="col"
                        >
                          <button
                            aria-label={`Sort by ${sortLabels[key].longLabel}`}
                            onClick={() => selectSort(key)}
                            type="button"
                          >
                            {sortLabels[key].label}
                            <span aria-hidden="true">
                              {sortKey === key
                                ? sortDirection === "descending"
                                  ? "↓"
                                  : "↑"
                                : "↕"}
                            </span>
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {visiblePlayers.map((player, index) => {
                      const qualified = player.games >= view.minimumGames;
                      const selected = player.playerId === selectedPlayerId;
                      return (
                        <tr
                          className={[
                            player.program.programId === activeProgramId
                              ? "is-user-affiliated"
                              : undefined,
                            selected ? "is-selected" : undefined
                          ]
                            .filter(Boolean)
                            .join(" ")}
                          data-qualified={qualified}
                          key={player.playerId}
                        >
                          <td>
                            <span className="player-statistics__rank">
                              {index + 1}
                            </span>
                          </td>
                          <th scope="row">
                            <div className="player-statistics__player">
                              <button
                                aria-controls="player-statistics-detail-drawer"
                                aria-current={selected ? "true" : undefined}
                                aria-describedby="player-statistics-keyboard-help"
                                aria-expanded={
                                  dossierPlayerId === player.playerId
                                }
                                aria-label={`Open ${player.playerName} player dossier`}
                                className="player-statistics__player-button"
                                onClick={(event) =>
                                  openPlayerDossier(
                                    player.playerId,
                                    event.currentTarget
                                  )
                                }
                                onKeyDown={(event) =>
                                  handlePlayerKeyDown(event, player.playerId)
                                }
                                ref={(element) => {
                                  if (element === null) {
                                    playerButtonRefs.current.delete(
                                      player.playerId
                                    );
                                  } else {
                                    playerButtonRefs.current.set(
                                      player.playerId,
                                      element
                                    );
                                  }
                                }}
                                type="button"
                              >
                                <PlayerIdentity
                                  detail={`${player.games} GP`}
                                  identityKey={player.playerId}
                                  name={player.playerName}
                                  position={player.position}
                                  status={
                                    isPhone && qualified
                                      ? undefined
                                      : qualified
                                        ? "Qualified"
                                        : `Below ${view.minimumGames}-game minimum`
                                  }
                                  variant="row"
                                />
                              </button>
                              {onSelectProgram !== undefined ? (
                                <button
                                  aria-label={`Open ${player.program.displayName} program`}
                                  className="player-statistics__program player-statistics__program--link"
                                  onClick={() =>
                                    onSelectProgram(player.program.programId)
                                  }
                                  type="button"
                                >
                                  <ProgramMark
                                    decorative
                                    displayName={player.program.displayName}
                                    programId={player.program.programId}
                                  />
                                  <span>
                                    <strong>{player.program.shortName}</strong>
                                    <small>
                                      {player.program.programId ===
                                      activeProgramId
                                        ? "Your team"
                                        : player.program.displayName}
                                    </small>
                                  </span>
                                </button>
                              ) : (
                                <span className="player-statistics__program">
                                  <ProgramMark
                                    displayName={player.program.displayName}
                                    programId={player.program.programId}
                                  />
                                  <span>
                                    <strong>{player.program.shortName}</strong>
                                    <small>
                                      {player.program.programId ===
                                      activeProgramId
                                        ? "Your team"
                                        : "Program"}
                                    </small>
                                  </span>
                                </span>
                              )}
                            </div>
                          </th>
                          <td>{player.games}</td>
                          <td>
                            <RateCell
                              games={player.games}
                              total={player.minutes}
                            />
                          </td>
                          <td>
                            <RateCell
                              games={player.games}
                              total={player.points}
                            />
                          </td>
                          <td>
                            <RateCell
                              games={player.games}
                              total={player.rebounds}
                            />
                          </td>
                          <td>
                            <RateCell
                              games={player.games}
                              total={player.assists}
                            />
                          </td>
                          <td>
                            <RateCell
                              games={player.games}
                              total={player.steals}
                            />
                          </td>
                          <td>
                            <RateCell
                              games={player.games}
                              total={player.blocks}
                            />
                          </td>
                          <td>
                            <RateCell
                              games={player.games}
                              total={player.turnovers}
                            />
                          </td>
                          <td>
                            <ShootingCell
                              attempted={player.fieldGoalsAttempted}
                              made={player.fieldGoalsMade}
                            />
                          </td>
                          <td>
                            <ShootingCell
                              attempted={player.threePointersAttempted}
                              made={player.threePointersMade}
                            />
                          </td>
                          <td>
                            <ShootingCell
                              attempted={player.freeThrowsAttempted}
                              made={player.freeThrowsMade}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>
      {dossierPlayer !== undefined ? (
        <PlayerStatisticsDossier
          activeProgramId={activeProgramId}
          onClose={() => setDossierPlayerId(undefined)}
          onSelectProgram={onSelectProgram}
          player={dossierPlayer}
          returnFocusTo={lastDossierTriggerRef.current}
          season={view.season}
        />
      ) : null}
    </>
  );
}
