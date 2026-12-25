import { usePhone } from "./phone-navigation.js";
import type {
  LeagueSnapshotView,
  ProgramsView,
  ProgramView
} from "@cbb/contracts";
import {
  type KeyboardEvent,
  type ReactNode,
  useId,
  useRef,
  useState
} from "react";

import {
  type AwardCandidate,
  computeAwardRaces,
  type StatLeaderboard
} from "./award-races.js";
import {
  CapitalPlanningLoop,
  type CapitalPlanningSummary
} from "./capital-planning-loop.js";
import { RouteState } from "./command-state.js";
import {
  PlayerSeasonStatistics,
  PlayerStatisticsDossier,
  type PlayerSeasonStatisticsRow,
  type PlayerSeasonStatisticsView
} from "./player-season-statistics-view.js";
import { ProgramMark } from "./program-mark.js";
import { SeasonContext } from "./season-context.js";
import {
  TeamStatisticsView,
  type TeamStatisticsVariant
} from "./team-statistics-view.js";
import { programsCapitalPlanningSummary } from "./programs-operations-view.js";
import "./route-workspaces.css";

type WorkspaceArrowKey = "ArrowLeft" | "ArrowRight" | "End" | "Home";

interface WorkspaceSection<SectionId extends string> {
  content: ReactNode;
  description: string;
  id: SectionId;
  label: string;
}

interface RouteWorkspaceProps<SectionId extends string> {
  activeId: SectionId;
  ariaLabel: string;
  onSelect: (id: SectionId) => void;
  sections: readonly WorkspaceSection<SectionId>[];
  title: string;
  workspace: string;
}

export function nextWorkspaceTabIndex(
  currentIndex: number,
  count: number,
  key: WorkspaceArrowKey
): number {
  if (count <= 1) return 0;
  switch (key) {
    case "Home":
      return 0;
    case "End":
      return count - 1;
    case "ArrowLeft":
      return (currentIndex - 1 + count) % count;
    case "ArrowRight":
      return (currentIndex + 1) % count;
  }
}

function RouteWorkspace<SectionId extends string>({
  activeId,
  ariaLabel,
  onSelect,
  sections,
  title,
  workspace
}: RouteWorkspaceProps<SectionId>): React.JSX.Element {
  const idPrefix = useId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  function handleKeyDown(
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
    const nextIndex = nextWorkspaceTabIndex(
      currentIndex,
      sections.length,
      event.key
    );
    const nextSection = sections[nextIndex];
    if (nextSection === undefined) return;
    onSelect(nextSection.id);
    tabRefs.current[nextIndex]?.focus();
  }

  return (
    <div className="route-workspace" data-route-workspace={workspace}>
      <header className="route-workspace__switcher">
        <h2 className="sr-only">{title}</h2>
        <div
          aria-label={ariaLabel}
          className="route-workspace__tabs"
          role="tablist"
        >
          {sections.map((section, index) => {
            const selected = section.id === activeId;
            return (
              <button
                aria-controls={`${idPrefix}-${section.id}-panel`}
                aria-selected={selected}
                id={`${idPrefix}-${section.id}-tab`}
                key={section.id}
                onClick={() => onSelect(section.id)}
                onKeyDown={(event) => handleKeyDown(event, index)}
                ref={(element) => {
                  tabRefs.current[index] = element;
                }}
                role="tab"
                tabIndex={selected ? 0 : -1}
                type="button"
              >
                <span>
                  <strong>{section.label}</strong>
                  <small className="sr-only">{section.description}</small>
                </span>
              </button>
            );
          })}
        </div>
      </header>

      <div className="route-workspace__panels">
        {sections.map((section) => {
          const selected = section.id === activeId;
          return (
            <div
              aria-labelledby={`${idPrefix}-${section.id}-tab`}
              className="route-workspace__panel"
              hidden={!selected}
              id={`${idPrefix}-${section.id}-panel`}
              key={section.id}
              role="tabpanel"
              tabIndex={0}
            >
              {section.content}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface StatisticsWorkspaceProps {
  activeProgramId?: string | undefined;
  availablePlayerSeasons?:
    | readonly {
        label: string;
        scope: "archived" | "current";
        season: number;
      }[]
    | undefined;
  league?: LeagueSnapshotView | undefined;
  onSelectPlayerSeason?:
    ((season: number, scope: "archived" | "current") => void) | undefined;
  onSelectProgram?: ((programId: string) => void) | undefined;
  playerStatistics?: PlayerSeasonStatisticsView | undefined;
  programs?: ProgramView[] | undefined;
  variant: TeamStatisticsVariant;
}

type StatisticsSection = "players" | "awards" | "teams";

function AwardCandidateList({
  activeProgramId,
  candidates,
  onOpenPlayer,
  onSelectProgram,
  subtitle,
  title
}: {
  activeProgramId?: string | undefined;
  candidates: readonly AwardCandidate[];
  onOpenPlayer: (
    player: PlayerSeasonStatisticsRow,
    trigger: HTMLButtonElement
  ) => void;
  onSelectProgram?: ((programId: string) => void) | undefined;
  subtitle: string;
  title: string;
}): React.JSX.Element {
  return (
    <section className="award-races__section" aria-label={title}>
      <header className="award-races__section-head">
        <h3>{title}</h3>
        <span>{subtitle}</span>
      </header>
      <ol className="award-races__list">
        {candidates.slice(0, 5).map((candidate) => {
          const { player } = candidate;
          const isUser = player.program.programId === activeProgramId;
          return (
            <li
              className={`award-races__row${isUser ? " is-user-affiliated" : ""}`}
              data-leader={candidate.rank === 1 ? "true" : undefined}
              data-user-affiliation={isUser ? "true" : undefined}
              key={player.playerId}
            >
              <span className="award-races__rank">{candidate.rank}</span>
              <div className="award-races__identity">
                <button
                  aria-label={`Open ${player.playerName} player dossier`}
                  className="award-races__player-btn"
                  onClick={(event) => onOpenPlayer(player, event.currentTarget)}
                  type="button"
                >
                  <strong>{player.playerName}</strong>
                  <small>{player.position}</small>
                </button>
                <div className="award-races__team-row">
                  {onSelectProgram !== undefined ? (
                    <button
                      aria-label={`Open ${player.program.displayName} program`}
                      className="award-races__team-btn"
                      onClick={() => onSelectProgram(player.program.programId)}
                      type="button"
                    >
                      <ProgramMark
                        decorative
                        displayName={player.program.displayName}
                        programId={player.program.programId}
                      />
                      <span>{player.program.displayName}</span>
                    </button>
                  ) : (
                    <span className="award-races__team-label">
                      <ProgramMark
                        decorative
                        displayName={player.program.displayName}
                        programId={player.program.programId}
                      />
                      <span>{player.program.displayName}</span>
                    </span>
                  )}
                  {isUser && (
                    <span className="award-races__your-team">Your team</span>
                  )}
                  {candidate.teamContext !== undefined && (
                    <span className="award-races__team-meta">
                      {candidate.teamContext}
                    </span>
                  )}
                </div>
              </div>
              <span className="award-races__statline">
                {candidate.statLine}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function StatLeaderCategoryCard({
  activeProgramId,
  board,
  onOpenPlayer,
  onSelectProgram
}: {
  activeProgramId?: string | undefined;
  board: StatLeaderboard;
  onOpenPlayer: (
    player: PlayerSeasonStatisticsRow,
    trigger: HTMLButtonElement
  ) => void;
  onSelectProgram?: ((programId: string) => void) | undefined;
}): React.JSX.Element {
  return (
    <section
      className="award-races__leader-card"
      aria-label={`${board.label} leaders`}
    >
      <header className="award-races__section-head">
        <h3>{board.label}</h3>
        <span>{board.shortLabel}</span>
      </header>
      <ol className="award-races__list">
        {board.leaders.slice(0, 3).map((entry) => {
          const { player } = entry;
          const isUser = player.program.programId === activeProgramId;
          return (
            <li
              className={`award-races__leader-row${isUser ? " is-user-affiliated" : ""}`}
              data-user-affiliation={isUser ? "true" : undefined}
              key={player.playerId}
            >
              <span className="award-races__rank">{entry.rank}</span>
              <div className="award-races__identity">
                <button
                  aria-label={`Open ${player.playerName} player dossier`}
                  className="award-races__player-btn"
                  onClick={(event) => onOpenPlayer(player, event.currentTarget)}
                  type="button"
                >
                  <strong>{player.playerName}</strong>
                  <small>{player.position}</small>
                </button>
                <div className="award-races__team-row">
                  {onSelectProgram !== undefined ? (
                    <button
                      aria-label={`Open ${player.program.displayName} program`}
                      className="award-races__team-btn"
                      onClick={() => onSelectProgram(player.program.programId)}
                      type="button"
                    >
                      <ProgramMark
                        decorative
                        displayName={player.program.displayName}
                        programId={player.program.programId}
                      />
                      <span>{player.program.shortName}</span>
                    </button>
                  ) : (
                    <span className="award-races__team-label">
                      <ProgramMark
                        decorative
                        displayName={player.program.displayName}
                        programId={player.program.programId}
                      />
                      <span>{player.program.shortName}</span>
                    </span>
                  )}
                  {isUser && (
                    <span className="award-races__your-team">Your team</span>
                  )}
                </div>
              </div>
              <strong className="award-races__leader-value">
                {entry.displayValue}
              </strong>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function AwardRacesPanel({
  activeProgramId,
  league,
  onSelectProgram,
  playerStatistics
}: {
  activeProgramId?: string | undefined;
  league?: LeagueSnapshotView | undefined;
  onSelectProgram?: ((programId: string) => void) | undefined;
  playerStatistics: PlayerSeasonStatisticsView;
}): React.JSX.Element {
  const [dossierPlayer, setDossierPlayer] =
    useState<PlayerSeasonStatisticsRow>();
  const lastTriggerRef = useRef<HTMLButtonElement | null>(null);
  const races = computeAwardRaces(playerStatistics, league);

  function openPlayer(
    player: PlayerSeasonStatisticsRow,
    trigger: HTMLButtonElement
  ): void {
    lastTriggerRef.current = trigger;
    setDossierPlayer(player);
  }

  return (
    <section
      aria-label="Award races and league leaders"
      className="award-races"
      data-award-races
    >
      <SeasonContext label="Award races status">
        <span>
          {races.season} ·{" "}
          {playerStatistics.scope === "current" ? "Live races" : "Archive"}
        </span>
        <span>{races.qualifiedCount} qualified players</span>
        <span>Min {races.minimumGames} GP</span>
      </SeasonContext>

      {races.qualifiedCount === 0 ? (
        <RouteState
          kicker="Award races"
          message={`Award candidates and league leaders open once players reach the ${races.minimumGames}-game qualifier.`}
          state="empty"
          title="No qualified award candidates yet"
        />
      ) : (
        <>
          <div className="award-races__primary">
            <AwardCandidateList
              activeProgramId={activeProgramId}
              candidates={races.poy}
              onOpenPlayer={openPlayer}
              onSelectProgram={onSelectProgram}
              subtitle="Top 5 · Production, efficiency & team success"
              title="National Player of the Year"
            />
            <AwardCandidateList
              activeProgramId={activeProgramId}
              candidates={races.dpoy}
              onOpenPlayer={openPlayer}
              onSelectProgram={onSelectProgram}
              subtitle="Top 5 · Steals, blocks, boards & team defense"
              title="Defensive Player of the Year"
            />
          </div>

          <section
            aria-label="League stat leaders"
            className="award-races__section"
          >
            <header className="award-races__section-head">
              <h3>League Stat Leaders</h3>
              <span>Top 3 qualified per category</span>
            </header>
            <div className="award-races__leaders-grid">
              {races.statLeaderList.map((board) => (
                <StatLeaderCategoryCard
                  activeProgramId={activeProgramId}
                  board={board}
                  key={board.id}
                  onOpenPlayer={openPlayer}
                  onSelectProgram={onSelectProgram}
                />
              ))}
            </div>
          </section>
        </>
      )}

      {dossierPlayer !== undefined ? (
        <PlayerStatisticsDossier
          activeProgramId={activeProgramId}
          onClose={() => setDossierPlayer(undefined)}
          onSelectProgram={onSelectProgram}
          player={dossierPlayer}
          returnFocusTo={lastTriggerRef.current}
          season={playerStatistics.season}
        />
      ) : null}
    </section>
  );
}

export function StatisticsWorkspace({
  activeProgramId,
  availablePlayerSeasons = [],
  league,
  onSelectPlayerSeason,
  onSelectProgram,
  playerStatistics,
  programs,
  variant
}: StatisticsWorkspaceProps): React.JSX.Element {
  const [selectedSections, setSelectedSections] = useState<
    Record<TeamStatisticsVariant, StatisticsSection>
  >({ leaderboards: "teams", statistics: "players" });
  const selectedSection = selectedSections[variant];
  const activeSection =
    (selectedSection === "players" || selectedSection === "awards") &&
    playerStatistics === undefined
      ? "teams"
      : selectedSection;

  if (playerStatistics === undefined) {
    return (
      <TeamStatisticsView
        activeProgramId={activeProgramId}
        league={league}
        onSelectProgram={onSelectProgram}
        programs={programs}
        variant={variant}
      />
    );
  }

  const sections: readonly WorkspaceSection<StatisticsSection>[] = [
    {
      content: (
        <>
          {availablePlayerSeasons.length > 1 &&
            onSelectPlayerSeason !== undefined && (
              <div className="statistics-season-switcher">
                <label htmlFor="statistics-player-season">
                  <span>Player record book</span>
                  <strong>
                    {playerStatistics.scope === "current"
                      ? `Live season · Day ${playerStatistics.provenance.asOfDay}`
                      : `Archived season · ${playerStatistics.season}`}
                  </strong>
                </label>
                <select
                  id="statistics-player-season"
                  onChange={(event) => {
                    const selected = availablePlayerSeasons.find(
                      (candidate) =>
                        `${candidate.scope}:${candidate.season}` ===
                        event.currentTarget.value
                    );
                    if (selected !== undefined) {
                      onSelectPlayerSeason(selected.season, selected.scope);
                    }
                  }}
                  value={`${playerStatistics.scope}:${playerStatistics.season}`}
                >
                  {availablePlayerSeasons.map((candidate) => (
                    <option
                      key={`${candidate.scope}:${candidate.season}`}
                      value={`${candidate.scope}:${candidate.season}`}
                    >
                      {candidate.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          <PlayerSeasonStatistics
            activeProgramId={activeProgramId}
            onSelectProgram={onSelectProgram}
            status="ready"
            view={playerStatistics}
          />
        </>
      ),
      description: "Individual leaders",
      id: "players",
      label: "Players"
    },
    {
      content: (
        <AwardRacesPanel
          activeProgramId={activeProgramId}
          league={league}
          onSelectProgram={onSelectProgram}
          playerStatistics={playerStatistics}
        />
      ),
      description: "POY, DPOY & stat leaders",
      id: "awards",
      label: "Awards"
    },
    {
      content: (
        <TeamStatisticsView
          activeProgramId={activeProgramId}
          league={league}
          onSelectProgram={onSelectProgram}
          programs={programs}
          variant={variant}
        />
      ),
      description: "Program aggregates",
      id: "teams",
      label: "Teams"
    }
  ];

  return (
    <RouteWorkspace
      activeId={activeSection}
      ariaLabel={
        variant === "leaderboards"
          ? "Leaderboard record books"
          : "Statistics views"
      }
      onSelect={(section) =>
        setSelectedSections((current) => ({
          ...current,
          [variant]: section
        }))
      }
      sections={sections}
      title={
        variant === "leaderboards"
          ? "Current-season national leaders"
          : "Player and team record books"
      }
      workspace={variant}
    />
  );
}

type FinanceSection = "player-ledger" | "booster-operations";

export function FinanceWorkspace({
  boosterOperations,
  capitalSummary,
  onOpenFacilities,
  playerLedger,
  programsView
}: {
  boosterOperations?: ReactNode | undefined;
  capitalSummary?: CapitalPlanningSummary | undefined;
  onOpenFacilities?: (() => void) | undefined;
  playerLedger: ReactNode;
  programsView?: ProgramsView | undefined;
}): React.JSX.Element {
  const phone = usePhone();
  const [activeSection, setActiveSection] =
    useState<FinanceSection>("player-ledger");
  const resolvedCapitalSummary =
    capitalSummary ??
    (programsView === undefined
      ? undefined
      : programsCapitalPlanningSummary(programsView));

  if (boosterOperations === undefined) {
    return <>{playerLedger}</>;
  }

  const sections: readonly WorkspaceSection<FinanceSection>[] = [
    {
      content: playerLedger,
      description: "Agreements & market",
      id: "player-ledger",
      label: phone ? "Players" : "Player ledger"
    },
    {
      content: boosterOperations,
      description: "Institutional support",
      id: "booster-operations",
      label: phone ? "Boosters" : "Booster operations"
    }
  ];

  return (
    <div className="finance-capital-workspace">
      {!phone && resolvedCapitalSummary !== undefined && (
        <CapitalPlanningLoop
          activeArea="finance"
          onOpenFacilities={() => onOpenFacilities?.()}
          onOpenFinance={() => undefined}
          summary={resolvedCapitalSummary}
        />
      )}
      <RouteWorkspace
        activeId={activeSection}
        ariaLabel="Finance views"
        onSelect={setActiveSection}
        sections={sections}
        title="Commitments and institutional leverage"
        workspace="finance"
      />
      {phone && resolvedCapitalSummary && (
        <details className="phone-facilities">
          <summary>Facility costs and projects</summary>
          <CapitalPlanningLoop
            activeArea="finance"
            onOpenFacilities={() => onOpenFacilities?.()}
            onOpenFinance={() => undefined}
            summary={resolvedCapitalSummary}
          />
          {onOpenFacilities && (
            <button type="button" onClick={onOpenFacilities}>
              Open facilities
            </button>
          )}
        </details>
      )}
    </div>
  );
}
