import type { ProgramView, TournamentHistoryView } from "@cbb/contracts";
import { useEffect, useMemo, useState } from "react";

import { CommandStatus, RouteState } from "./command-state.js";
import { ProgramMark } from "./program-mark.js";
import "./tournament-bracket.css";

export type TournamentBracket = NonNullable<TournamentHistoryView["bracket"]>;
export type BracketGame = TournamentBracket["games"][number];
export type BracketRegion = TournamentBracket["regions"][number];

export interface BracketRoundGroup {
  games: BracketGame[];
  id: string;
  label: string;
  order: number;
}

export interface RegionalBracketTree {
  playInRounds: BracketRoundGroup[];
  region: BracketRegion;
  treeRounds: BracketRoundGroup[];
}

export interface ProgramAdvancement {
  champion: boolean;
  eliminated: boolean;
  roundLabel: string;
}

export interface BracketStructure {
  championGame: BracketGame | undefined;
  controlledRegionId: string | undefined;
  nationalRounds: BracketRoundGroup[];
  programAdvancement: Map<string, ProgramAdvancement>;
  regionalTrees: Map<string, RegionalBracketTree>;
  rounds: Array<{ id: string; label: string; order: number }>;
  seedMap: Map<string, number>;
}

export interface TournamentBracketViewProps {
  activeProgramId: string;
  bracket: TournamentBracket;
  initialView?: string | undefined;
  onOpenGame?: ((gameId: string, seasonId: string) => void) | undefined;
  onSelectProgram?: ((id: string) => void) | undefined;
  programs: ProgramView[];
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

function bracketGameStatusLabel(status: BracketGame["status"]): string {
  switch (status) {
    case "scheduled":
      return "Scheduled";
    case "inProgress":
      return "In progress";
    case "final":
      return "Final";
  }
}

function shortRoundLabel(label: string): string {
  switch (label.toLowerCase()) {
    case "round of 64":
      return "First Round";
    case "round of 32":
      return "Second Round";
    case "sweet 16":
      return "Sweet 16";
    case "elite eight":
      return "Elite 8";
    case "final four":
      return "Final Four";
    case "championship":
      return "Championship";
    default:
      return label;
  }
}

export function buildBracketStructure(
  bracket: TournamentBracket,
  activeProgramId: string
): BracketStructure {
  const configuredRounds = bracket.rounds
    .toSorted((left, right) => left.order - right.order)
    .map((round) => ({
      id: round.id,
      label: round.label,
      order: round.order
    }));
  const configuredIds = new Set(configuredRounds.map((round) => round.id));
  const extraRounds = [
    ...new Set(
      bracket.games
        .map((game) => game.roundId)
        .filter((roundId) => !configuredIds.has(roundId))
    )
  ].map((roundId, index) => ({
    id: roundId,
    label: roundId,
    order: configuredRounds.length + index + 10
  }));
  const rounds = [...configuredRounds, ...extraRounds];
  const roundOrder = new Map(rounds.map((round) => [round.id, round.order]));
  const roundLabelMap = new Map(rounds.map((round) => [round.id, round.label]));

  const seedMap = new Map<string, number>();
  let controlledRegionId: string | undefined;

  for (const region of bracket.regions) {
    for (const slot of region.slots) {
      if (slot.programId !== undefined) {
        seedMap.set(slot.programId, slot.seed);
        if (slot.programId === activeProgramId) {
          controlledRegionId = region.id;
        }
      }
    }
  }

  if (controlledRegionId === undefined) {
    const controlledGame = bracket.games.find(
      (game) =>
        game.regionId !== undefined &&
        (game.homeProgramId === activeProgramId ||
          game.awayProgramId === activeProgramId)
    );
    controlledRegionId = controlledGame?.regionId;
  }

  const regionalTrees = new Map<string, RegionalBracketTree>();
  for (const region of bracket.regions) {
    const regionGames = bracket.games.filter(
      (game) => game.regionId === region.id
    );
    const groups: BracketRoundGroup[] = rounds
      .map((round) => ({
        id: round.id,
        label: round.label,
        order: round.order,
        games: regionGames
          .filter((game) => game.roundId === round.id)
          .toSorted((left, right) => left.slotOrder - right.slotOrder)
      }))
      .filter((group) => group.games.length > 0);

    const playInRounds: BracketRoundGroup[] = [];
    const treeRounds: BracketRoundGroup[] = [];
    for (let index = 0; index < groups.length; index += 1) {
      const group = groups[index]!;
      const next = groups[index + 1];
      const isPlayIn =
        group.id === "first-four" ||
        (group.order === 0 &&
          next !== undefined &&
          next.games.length > group.games.length);
      if (isPlayIn) {
        playInRounds.push(group);
      } else {
        treeRounds.push(group);
      }
    }

    regionalTrees.set(region.id, {
      region,
      playInRounds,
      treeRounds
    });
  }

  const nationalGames = bracket.games.filter(
    (game) => game.regionId === undefined
  );
  const nationalRounds: BracketRoundGroup[] = rounds
    .map((round) => ({
      id: round.id,
      label: round.label,
      order: round.order,
      games: nationalGames
        .filter((game) => game.roundId === round.id)
        .toSorted((left, right) => left.slotOrder - right.slotOrder)
    }))
    .filter((group) => group.games.length > 0);

  const lastNationalRound = nationalRounds[nationalRounds.length - 1];
  const championGame =
    lastNationalRound !== undefined && lastNationalRound.games.length === 1
      ? lastNationalRound.games[0]
      : undefined;

  const programAdvancement = new Map<string, ProgramAdvancement>();
  const sortedGames = bracket.games.toSorted(
    (left, right) =>
      (roundOrder.get(left.roundId) ?? 0) - (roundOrder.get(right.roundId) ?? 0)
  );
  for (const game of sortedGames) {
    const label = shortRoundLabel(
      roundLabelMap.get(game.roundId) ?? game.roundId
    );
    const participants = [game.homeProgramId, game.awayProgramId].filter(
      (id): id is string => id !== undefined
    );
    for (const participantId of participants) {
      const isFinal =
        game.status === "final" && game.winnerProgramId !== undefined;
      const won = isFinal && game.winnerProgramId === participantId;
      const isChamp = won && championGame?.id === game.id;
      programAdvancement.set(participantId, {
        champion: isChamp,
        eliminated: isFinal && !won,
        roundLabel: isChamp ? "Champion" : label
      });
    }
  }

  return {
    championGame,
    controlledRegionId,
    nationalRounds,
    programAdvancement,
    regionalTrees,
    rounds,
    seedMap
  };
}

export function defaultBracketView(
  bracket: TournamentBracket,
  activeProgramId: string
): string {
  const structure = buildBracketStructure(bracket, activeProgramId);
  if (bracket.games.length === 0) {
    return bracket.regions.length > 0 ? "full-field" : "final-four";
  }
  if (structure.controlledRegionId !== undefined) {
    const controlledTree = structure.regionalTrees.get(
      structure.controlledRegionId
    );
    if (
      controlledTree !== undefined &&
      (controlledTree.treeRounds.length > 0 ||
        controlledTree.playInRounds.length > 0)
    ) {
      return `region:${structure.controlledRegionId}`;
    }
  }
  for (const region of bracket.regions) {
    const tree = structure.regionalTrees.get(region.id);
    if (
      tree !== undefined &&
      (tree.treeRounds.length > 0 || tree.playInRounds.length > 0)
    ) {
      return `region:${region.id}`;
    }
  }
  if (structure.nationalRounds.length > 0) {
    return "final-four";
  }
  return bracket.regions.length > 0 ? "full-field" : "final-four";
}

function BracketConnector({
  activeProgramId,
  sourceGames,
  targetGames
}: {
  activeProgramId: string;
  sourceGames: BracketGame[];
  targetGames: BracketGame[];
}): React.JSX.Element {
  const sourceCount = sourceGames.length;
  const targetCount = targetGames.length;

  if (targetCount === 0 || sourceCount === 0) {
    return <div aria-hidden="true" className="tb-connector-col" />;
  }

  if (sourceCount === targetCount * 2) {
    const viewHeight = sourceCount * 100;
    return (
      <div aria-hidden="true" className="tb-connector-col">
        <svg
          className="tb-connector-svg"
          preserveAspectRatio="none"
          viewBox={`0 0 32 ${viewHeight}`}
        >
          {targetGames.map((targetGame, pairIndex) => {
            const topGame = sourceGames[pairIndex * 2];
            const bottomGame = sourceGames[pairIndex * 2 + 1];
            const yTop = (pairIndex * 2 + 0.5) * 100;
            const yBottom = (pairIndex * 2 + 1.5) * 100;
            const yMid = (pairIndex * 2 + 1) * 100;

            const topIsUser =
              topGame?.winnerProgramId === activeProgramId ||
              (topGame?.status !== "final" &&
                (topGame?.homeProgramId === activeProgramId ||
                  topGame?.awayProgramId === activeProgramId));
            const bottomIsUser =
              bottomGame?.winnerProgramId === activeProgramId ||
              (bottomGame?.status !== "final" &&
                (bottomGame?.homeProgramId === activeProgramId ||
                  bottomGame?.awayProgramId === activeProgramId));
            const trunkIsUser =
              targetGame.homeProgramId === activeProgramId ||
              targetGame.awayProgramId === activeProgramId ||
              topIsUser ||
              bottomIsUser;

            const topClass = topIsUser
              ? "tb-connector-line tb-connector-line--user"
              : topGame?.status === "final"
                ? "tb-connector-line tb-connector-line--decided"
                : "tb-connector-line";
            const bottomClass = bottomIsUser
              ? "tb-connector-line tb-connector-line--user"
              : bottomGame?.status === "final"
                ? "tb-connector-line tb-connector-line--decided"
                : "tb-connector-line";
            const trunkClass = trunkIsUser
              ? "tb-connector-line tb-connector-line--user"
              : topGame?.status === "final" || bottomGame?.status === "final"
                ? "tb-connector-line tb-connector-line--decided"
                : "tb-connector-line";

            return (
              <g key={targetGame.id}>
                <path
                  className={topClass}
                  d={`M 0 ${yTop} H 16 V ${yMid}`}
                  vectorEffect="non-scaling-stroke"
                />
                <path
                  className={bottomClass}
                  d={`M 0 ${yBottom} H 16 V ${yMid}`}
                  vectorEffect="non-scaling-stroke"
                />
                <path
                  className={trunkClass}
                  d={`M 16 ${yMid} H 32`}
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            );
          })}
        </svg>
      </div>
    );
  }

  if (sourceCount === targetCount) {
    const viewHeight = sourceCount * 100;
    return (
      <div aria-hidden="true" className="tb-connector-col">
        <svg
          className="tb-connector-svg"
          preserveAspectRatio="none"
          viewBox={`0 0 32 ${viewHeight}`}
        >
          {sourceGames.map((sourceGame, index) => {
            const y = (index + 0.5) * 100;
            const isUser =
              sourceGame.winnerProgramId === activeProgramId ||
              sourceGame.homeProgramId === activeProgramId ||
              sourceGame.awayProgramId === activeProgramId;
            return (
              <path
                className={
                  isUser
                    ? "tb-connector-line tb-connector-line--user"
                    : sourceGame.status === "final"
                      ? "tb-connector-line tb-connector-line--decided"
                      : "tb-connector-line"
                }
                d={`M 0 ${y} H 32`}
                key={sourceGame.id}
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
        </svg>
      </div>
    );
  }

  return <div aria-hidden="true" className="tb-connector-col" />;
}

function formatSeasonLabel(seasonId: string): string {
  const cleaned = seasonId.replace(/^season[-_]?/i, "").trim();
  return cleaned.length > 0 ? `Season ${cleaned}` : `Season ${seasonId}`;
}

function BracketTeamLine({
  controlled,
  eliminated,
  isWinner,
  onSelectProgram,
  program,
  programId,
  score,
  seed
}: {
  controlled: boolean;
  eliminated: boolean;
  isWinner: boolean;
  onSelectProgram?: ((id: string) => void) | undefined;
  program?: ProgramView | undefined;
  programId?: string | undefined;
  score?: number | undefined;
  seed?: number | undefined;
}): React.JSX.Element {
  const displayName = program?.displayName ?? "Program unavailable";
  const labelName =
    program?.shortName ?? program?.displayName ?? "Program unavailable";
  const classNames = [
    "bracket-team",
    isWinner ? "is-winner" : "",
    eliminated ? "is-eliminated" : "",
    controlled ? "is-user-affiliated" : "",
    "tb-team"
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={classNames} data-winner={isWinner || undefined}>
      <span className="bracket-team__seed tb-team__seed">
        {seed === undefined ? "—" : seed}
      </span>
      <div className="tb-team__identity">
        {programId === undefined ? (
          <span className="bracket-team__pending tb-team__pending">TBD</span>
        ) : onSelectProgram !== undefined && program !== undefined ? (
          <button
            aria-label={`Open ${displayName} program`}
            className="tb-team__button"
            onClick={() => onSelectProgram(programId)}
            type="button"
          >
            <ProgramMark
              className="tb-team__mark"
              decorative
              displayName={displayName}
              programId={programId}
            />
            <span className="tb-team__name">{labelName}</span>
          </button>
        ) : (
          <span className="tb-team__static">
            <ProgramMark
              className="tb-team__mark"
              decorative
              displayName={displayName}
              programId={programId}
            />
            <span className="tb-team__name">{labelName}</span>
          </span>
        )}
        {controlled && (
          <span className="tb-team__you">
            You<span className="sr-only"> · Your team</span>
          </span>
        )}
      </div>
      <strong className="bracket-team__score tb-team__score">
        {score === undefined ? "—" : score}
      </strong>
    </div>
  );
}

function BracketMatchupCard({
  activeProgramId,
  game,
  headerNote,
  onOpenGame,
  onSelectProgram,
  programMap,
  seasonId,
  seedMap
}: {
  activeProgramId: string;
  game: BracketGame;
  headerNote: string;
  onOpenGame?: ((gameId: string, seasonId: string) => void) | undefined;
  onSelectProgram?: ((id: string) => void) | undefined;
  programMap: Map<string, ProgramView>;
  seasonId: string;
  seedMap: Map<string, number>;
}): React.JSX.Element {
  const controlledGame =
    game.homeProgramId === activeProgramId ||
    game.awayProgramId === activeProgramId;
  const homeWinner =
    game.homeProgramId !== undefined &&
    game.winnerProgramId === game.homeProgramId;
  const awayWinner =
    game.awayProgramId !== undefined &&
    game.winnerProgramId === game.awayProgramId;
  const decided = game.status === "final" && game.winnerProgramId !== undefined;
  const homeProgram =
    game.homeProgramId === undefined
      ? undefined
      : programMap.get(game.homeProgramId);
  const awayProgram =
    game.awayProgramId === undefined
      ? undefined
      : programMap.get(game.awayProgramId);
  const statusText =
    game.scheduledWeek === undefined
      ? bracketGameStatusLabel(game.status)
      : `Week ${game.scheduledWeek} · ${bracketGameStatusLabel(game.status)}`;
  const canOpenBox =
    game.status === "final" && onOpenGame !== undefined && controlledGame;

  return (
    <article
      className={`tb-matchup${controlledGame ? " is-controlled is-user-affiliated" : ""}${decided ? " is-final" : ""}`}
      data-game-id={game.id}
    >
      <header className="tb-matchup__meta">
        <span>{headerNote}</span>
        <span>{statusText}</span>
      </header>
      <div className="tb-matchup__teams">
        <BracketTeamLine
          controlled={game.homeProgramId === activeProgramId}
          eliminated={decided && !homeWinner}
          isWinner={homeWinner}
          onSelectProgram={onSelectProgram}
          program={homeProgram}
          programId={game.homeProgramId}
          score={game.homeScore}
          seed={
            game.homeProgramId === undefined
              ? undefined
              : seedMap.get(game.homeProgramId)
          }
        />
        <BracketTeamLine
          controlled={game.awayProgramId === activeProgramId}
          eliminated={decided && !awayWinner}
          isWinner={awayWinner}
          onSelectProgram={onSelectProgram}
          program={awayProgram}
          programId={game.awayProgramId}
          score={game.awayScore}
          seed={
            game.awayProgramId === undefined
              ? undefined
              : seedMap.get(game.awayProgramId)
          }
        />
      </div>
      {canOpenBox && (
        <footer className="tb-matchup__footer">
          <button
            aria-label={`Open box score for ${homeProgram?.shortName ?? "Home"} vs ${awayProgram?.shortName ?? "Away"}`}
            className="tb-matchup__box"
            onClick={() => onOpenGame(game.id, seasonId)}
            type="button"
          >
            Box
          </button>
        </footer>
      )}
    </article>
  );
}

function ChampionBanner({
  activeProgramId,
  championProgramId,
  onSelectProgram,
  programMap,
  seasonId,
  seedMap
}: {
  activeProgramId: string;
  championProgramId: string;
  onSelectProgram?: ((id: string) => void) | undefined;
  programMap: Map<string, ProgramView>;
  seasonId: string;
  seedMap: Map<string, number>;
}): React.JSX.Element {
  const program = programMap.get(championProgramId);
  const displayName = program?.displayName ?? "Program unavailable";
  const seed = seedMap.get(championProgramId);
  const isUser = championProgramId === activeProgramId;

  return (
    <aside
      aria-label="National Champion"
      className={`tb-champion${isUser ? " is-user-affiliated" : ""}`}
    >
      <div className="tb-champion__eyebrow">
        <svg
          aria-hidden="true"
          className="tb-champion__trophy"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.75"
          viewBox="0 0 24 24"
        >
          <path d="M8 21h8" />
          <path d="M12 17v4" />
          <path d="M7 4h10v5a5 5 0 0 1-10 0V4Z" />
          <path d="M7 6H4v2a3 3 0 0 0 3 3" />
          <path d="M17 6h3v2a3 3 0 0 1-3 3" />
        </svg>
        <span>National Champion</span>
      </div>
      <div className="tb-champion__identity">
        <ProgramMark
          className="tb-champion__mark"
          decorative
          displayName={displayName}
          programId={championProgramId}
        />
        <div className="tb-champion__copy">
          {onSelectProgram !== undefined && program !== undefined ? (
            <button
              aria-label={`Open ${displayName} program`}
              className="tb-champion__link"
              onClick={() => onSelectProgram(championProgramId)}
              type="button"
            >
              {displayName}
            </button>
          ) : (
            <strong>{displayName}</strong>
          )}
          <small>
            {seed === undefined
              ? formatSeasonLabel(seasonId)
              : `No. ${seed} seed · ${formatSeasonLabel(seasonId)}`}
            {isUser ? " · You" : ""}
          </small>
        </div>
      </div>
    </aside>
  );
}

function BracketTree({
  activeProgramId,
  championProgramId,
  onOpenGame,
  onSelectProgram,
  programMap,
  roundHeaderNote,
  rounds,
  seasonId,
  seedMap
}: {
  activeProgramId: string;
  championProgramId?: string | undefined;
  onOpenGame?: ((gameId: string, seasonId: string) => void) | undefined;
  onSelectProgram?: ((id: string) => void) | undefined;
  programMap: Map<string, ProgramView>;
  roundHeaderNote: (
    round: BracketRoundGroup,
    game: BracketGame,
    index: number
  ) => string;
  rounds: BracketRoundGroup[];
  seasonId: string;
  seedMap: Map<string, number>;
}): React.JSX.Element {
  const showChampion = championProgramId !== undefined;
  const colTemplate = [
    ...rounds.flatMap((_round, index) =>
      index < rounds.length - 1
        ? ["var(--tb-col-width)", "var(--tb-connector-width)"]
        : ["var(--tb-col-width)"]
    ),
    ...(showChampion
      ? ["var(--tb-connector-width)", "var(--tb-champ-width)"]
      : [])
  ].join(" ");

  return (
    <div
      className="tb-scroll"
      tabIndex={0}
      aria-label="Scrollable tournament bracket"
    >
      <div className="tb-tree" style={{ gridTemplateColumns: colTemplate }}>
        {rounds.flatMap((round, index) => {
          const headerCell = (
            <div className="tb-round-header" key={`hdr-${round.id}`}>
              <h5>{round.label}</h5>
              <span>
                {round.games.length}{" "}
                {round.games.length === 1 ? "game" : "games"}
              </span>
            </div>
          );
          if (index < rounds.length - 1) {
            return [
              headerCell,
              <div
                aria-hidden="true"
                className="tb-round-header-gap"
                key={`hdr-gap-${round.id}`}
              />
            ];
          }
          return [headerCell];
        })}
        {showChampion && (
          <>
            <div aria-hidden="true" className="tb-round-header-gap" />
            <div className="tb-round-header">
              <h5>Champion</h5>
              <span>Title</span>
            </div>
          </>
        )}

        {rounds.flatMap((round, roundIndex) => {
          const nextRound = rounds[roundIndex + 1];
          const col = (
            <div
              className="tb-round-col"
              key={`col-${round.id}`}
              style={{
                gridTemplateRows: `repeat(${round.games.length}, minmax(var(--tb-slot-min), 1fr))`
              }}
            >
              {round.games.map((game, gameIndex) => (
                <div className="tb-slot" key={game.id}>
                  <BracketMatchupCard
                    activeProgramId={activeProgramId}
                    game={game}
                    headerNote={roundHeaderNote(round, game, gameIndex)}
                    onOpenGame={onOpenGame}
                    onSelectProgram={onSelectProgram}
                    programMap={programMap}
                    seasonId={seasonId}
                    seedMap={seedMap}
                  />
                </div>
              ))}
            </div>
          );

          if (nextRound !== undefined) {
            return [
              col,
              <BracketConnector
                activeProgramId={activeProgramId}
                key={`conn-${round.id}-${nextRound.id}`}
                sourceGames={round.games}
                targetGames={nextRound.games}
              />
            ];
          }
          return [col];
        })}

        {showChampion && (
          <>
            <div aria-hidden="true" className="tb-connector-col">
              <svg
                className="tb-connector-svg"
                preserveAspectRatio="none"
                viewBox="0 0 32 100"
              >
                <path
                  className={
                    championProgramId === activeProgramId
                      ? "tb-connector-line tb-connector-line--user"
                      : "tb-connector-line tb-connector-line--decided"
                  }
                  d="M 0 50 H 32"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
            </div>
            <div className="tb-champion-col">
              <ChampionBanner
                activeProgramId={activeProgramId}
                championProgramId={championProgramId}
                onSelectProgram={onSelectProgram}
                programMap={programMap}
                seasonId={seasonId}
                seedMap={seedMap}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function TournamentBracketView({
  activeProgramId,
  bracket,
  initialView,
  onOpenGame,
  onSelectProgram,
  programs
}: TournamentBracketViewProps): React.JSX.Element {
  const programMap = useMemo(
    () => new Map(programs.map((program) => [program.id, program])),
    [programs]
  );
  const structure = useMemo(
    () => buildBracketStructure(bracket, activeProgramId),
    [bracket, activeProgramId]
  );

  const computedDefault = useMemo(
    () => initialView ?? defaultBracketView(bracket, activeProgramId),
    [activeProgramId, bracket, initialView]
  );

  const [view, setView] = useState(computedDefault);

  const validViews = useMemo(() => {
    const views = new Set<string>(
      bracket.regions.map((region) => `region:${region.id}`)
    );
    if (structure.nationalRounds.length > 0 || bracket.regions.length > 1) {
      views.add("final-four");
    }
    if (bracket.regions.length > 0) {
      views.add("full-field");
    }
    if (views.size === 0) {
      views.add("final-four");
    }
    return views;
  }, [bracket.regions, structure.nationalRounds.length]);

  useEffect(() => {
    if (!validViews.has(view)) {
      setView(computedDefault);
    }
  }, [computedDefault, validViews, view]);

  const activeView = validViews.has(view) ? view : computedDefault;
  const activeRegionId = activeView.startsWith("region:")
    ? activeView.slice("region:".length)
    : undefined;
  const activeRegionTree =
    activeRegionId === undefined
      ? undefined
      : structure.regionalTrees.get(activeRegionId);

  const controlledSeed = structure.seedMap.get(activeProgramId);
  const controlledRegion =
    structure.controlledRegionId === undefined
      ? undefined
      : bracket.regions.find(
          (region) => region.id === structure.controlledRegionId
        );

  const semifinalRegionLabels = useMemo(() => {
    if (bracket.regions.length >= 4) {
      return [
        `${bracket.regions[0]!.name} / ${bracket.regions[1]!.name}`,
        `${bracket.regions[2]!.name} / ${bracket.regions[3]!.name}`
      ];
    }
    return [];
  }, [bracket.regions]);

  return (
    <div className="authoritative-bracket tb-root">
      <CommandStatus
        label="Published bracket"
        message={`${bracketStatusLabel(bracket.status)} · ${bracket.games.length} games · ${bracket.regions.length} regions.`}
        state={bracket.status === "complete" ? "saved" : "neutral"}
      />

      <header className="tb-header">
        <div className="tb-header__copy">
          <span className="section-kicker">
            {formatSeasonLabel(bracket.seasonId)}
          </span>
          <h3>Tournament bracket</h3>
          <p>
            {controlledRegion !== undefined
              ? `Your team · No. ${controlledSeed ?? "—"} seed in ${controlledRegion.name}. Tap any school to open its program.`
              : "Switch regions or Final Four below. Tap any school to open its program."}
          </p>
        </div>
        <span className="bracket-status">
          {bracketStatusLabel(bracket.status)}
        </span>
      </header>

      <nav aria-label="Bracket regions and views" className="tb-switcher">
        {bracket.regions.map((region) => {
          const regionViewKey = `region:${region.id}`;
          const isUserRegion = structure.controlledRegionId === region.id;
          return (
            <button
              aria-pressed={activeView === regionViewKey}
              className={`tb-switcher__btn${isUserRegion ? " is-user-region" : ""}`}
              key={region.id}
              onClick={() => setView(regionViewKey)}
              type="button"
            >
              <span>{region.name}</span>
              {isUserRegion && <small>You</small>}
            </button>
          );
        })}
        {(structure.nationalRounds.length > 0 ||
          bracket.regions.length > 1 ||
          bracket.regions.length === 0) && (
          <button
            aria-pressed={activeView === "final-four"}
            className="tb-switcher__btn"
            onClick={() => setView("final-four")}
            type="button"
          >
            Final Four
          </button>
        )}
        {bracket.regions.length > 0 && (
          <button
            aria-pressed={activeView === "full-field"}
            className="tb-switcher__btn"
            onClick={() => setView("full-field")}
            type="button"
          >
            Full Field
          </button>
        )}
      </nav>

      {activeRegionTree !== undefined ? (
        <section
          aria-label={`${activeRegionTree.region.name} region bracket`}
          className="tb-stage"
        >
          {activeRegionTree.playInRounds.length > 0 && (
            <div className="tb-playin">
              <header className="tb-playin__header">
                <h4>Opening Round · {activeRegionTree.region.name}</h4>
                <span>Play-in matchups</span>
              </header>
              <div className="tb-playin__grid">
                {activeRegionTree.playInRounds.flatMap((round) =>
                  round.games.map((game, index) => (
                    <BracketMatchupCard
                      activeProgramId={activeProgramId}
                      game={game}
                      headerNote={`${activeRegionTree.region.name} · Play-in ${index + 1}`}
                      key={game.id}
                      onOpenGame={onOpenGame}
                      onSelectProgram={onSelectProgram}
                      programMap={programMap}
                      seasonId={bracket.seasonId}
                      seedMap={structure.seedMap}
                    />
                  ))
                )}
              </div>
            </div>
          )}

          {activeRegionTree.treeRounds.length === 0 ? (
            bracket.games.length === 0 ? (
              <RouteState
                kicker="Tournament games"
                message="The tournament field is set, but no bracket games are scheduled yet."
                state="empty"
                title="No bracket games published"
              />
            ) : (
              <div className="tb-empty">
                <p>
                  No regional games are listed in {activeRegionTree.region.name}{" "}
                  for this bracket.
                </p>
                <div className="tb-empty__actions">
                  {structure.nationalRounds.length > 0 && (
                    <button onClick={() => setView("final-four")} type="button">
                      View Final Four →
                    </button>
                  )}
                  <button onClick={() => setView("full-field")} type="button">
                    View Full Field →
                  </button>
                </div>
              </div>
            )
          ) : (
            <BracketTree
              activeProgramId={activeProgramId}
              onOpenGame={onOpenGame}
              onSelectProgram={onSelectProgram}
              programMap={programMap}
              roundHeaderNote={(_round, _game, index) =>
                `${activeRegionTree.region.name} · Game ${index + 1}`
              }
              rounds={activeRegionTree.treeRounds}
              seasonId={bracket.seasonId}
              seedMap={structure.seedMap}
            />
          )}
        </section>
      ) : activeView === "final-four" ? (
        <section aria-label="Final Four and Championship" className="tb-stage">
          {structure.nationalRounds.length === 0 ? (
            bracket.games.length === 0 ? (
              <RouteState
                kicker="Tournament games"
                message="The tournament field is set, but no bracket games are scheduled yet."
                state="empty"
                title="No bracket games published"
              />
            ) : (
              <div className="tb-empty">
                <p>
                  Final Four matchups appear once regional brackets advance.
                </p>
                {bracket.regions[0] !== undefined && (
                  <button
                    onClick={() => setView(`region:${bracket.regions[0]!.id}`)}
                    type="button"
                  >
                    Open {bracket.regions[0]!.name} bracket →
                  </button>
                )}
              </div>
            )
          ) : (
            <BracketTree
              activeProgramId={activeProgramId}
              championProgramId={structure.championGame?.winnerProgramId}
              onOpenGame={onOpenGame}
              onSelectProgram={onSelectProgram}
              programMap={programMap}
              roundHeaderNote={(round, _game, index) => {
                if (round.games.length === 1) {
                  return round.label;
                }
                const pairLabel = semifinalRegionLabels[index];
                return pairLabel === undefined
                  ? `Semifinal ${index + 1}`
                  : `Semifinal ${index + 1} · ${pairLabel}`;
              }}
              rounds={structure.nationalRounds}
              seasonId={bracket.seasonId}
              seedMap={structure.seedMap}
            />
          )}
        </section>
      ) : (
        <section aria-label="Full tournament field" className="tb-field">
          <div className="tb-field__grid">
            {bracket.regions.map((region) => {
              const sortedSlots = region.slots.toSorted(
                (left, right) => left.seed - right.seed
              );
              return (
                <section
                  aria-label={`${region.name} region`}
                  className="tb-field__region"
                  key={region.id}
                >
                  <header className="tb-field__region-header">
                    <h4>{region.name}</h4>
                    <button
                      onClick={() => setView(`region:${region.id}`)}
                      type="button"
                    >
                      Bracket →
                    </button>
                  </header>
                  {sortedSlots.length === 0 ? (
                    <p className="tb-field__empty">
                      No seeded slots published.
                    </p>
                  ) : (
                    <ol className="tb-field__list">
                      {sortedSlots.map((slot) => {
                        const program =
                          slot.programId === undefined
                            ? undefined
                            : programMap.get(slot.programId);
                        const isUser = slot.programId === activeProgramId;
                        const advancement =
                          slot.programId === undefined
                            ? undefined
                            : structure.programAdvancement.get(slot.programId);
                        const displayName =
                          program?.displayName ?? "Program unavailable";
                        return (
                          <li
                            className={`tb-field__row${isUser ? " is-user-affiliated" : ""}${advancement?.eliminated ? " is-eliminated" : ""}`}
                            key={`${region.id}-${slot.seed}-${slot.programId ?? slot.sourceLabel ?? "slot"}`}
                          >
                            <span className="tb-field__seed">{slot.seed}</span>
                            {slot.programId === undefined ? (
                              <span className="tb-field__source">
                                {slot.sourceLabel ?? "TBD"}
                              </span>
                            ) : onSelectProgram !== undefined &&
                              program !== undefined ? (
                              <button
                                aria-label={`Open ${displayName} program`}
                                className="tb-field__team-btn"
                                onClick={() => onSelectProgram(slot.programId!)}
                                type="button"
                              >
                                <ProgramMark
                                  className="tb-team__mark"
                                  decorative
                                  displayName={displayName}
                                  programId={slot.programId}
                                />
                                <span>{program.shortName}</span>
                                {isUser && (
                                  <small className="tb-team__you">
                                    You
                                    <span className="sr-only">
                                      {" "}
                                      · Your team
                                    </span>
                                  </small>
                                )}
                              </button>
                            ) : (
                              <span className="tb-field__team-static">
                                <ProgramMark
                                  className="tb-team__mark"
                                  decorative
                                  displayName={displayName}
                                  programId={slot.programId}
                                />
                                <span>{program?.shortName ?? displayName}</span>
                                {isUser && (
                                  <small className="tb-team__you">
                                    You
                                    <span className="sr-only">
                                      {" "}
                                      · Your team
                                    </span>
                                  </small>
                                )}
                              </span>
                            )}
                            {advancement !== undefined && (
                              <span
                                className={`tb-field__adv${advancement.champion ? " is-champion" : ""}`}
                              >
                                {advancement.roundLabel}
                              </span>
                            )}
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </section>
              );
            })}
          </div>
          {bracket.games.length === 0 && (
            <RouteState
              kicker="Tournament games"
              message="The tournament field is set, but no bracket games are scheduled yet."
              state="empty"
              title="No bracket games published"
            />
          )}
        </section>
      )}
    </div>
  );
}
