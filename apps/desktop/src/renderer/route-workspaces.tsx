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

import { NavigationIcon } from "./identity-system.js";
import {
  CapitalPlanningLoop,
  type CapitalPlanningSummary
} from "./capital-planning-loop.js";
import {
  PlayerSeasonStatistics,
  type PlayerSeasonStatisticsView
} from "./player-season-statistics-view.js";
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
  icon: string;
  id: SectionId;
  label: string;
}

interface RouteWorkspaceProps<SectionId extends string> {
  activeId: SectionId;
  ariaLabel: string;
  eyebrow: string;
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
  eyebrow,
  onSelect,
  sections,
  title,
  workspace
}: RouteWorkspaceProps<SectionId>): React.JSX.Element {
  const idPrefix = useId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeIndex = Math.max(
    0,
    sections.findIndex((section) => section.id === activeId)
  );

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
        <div className="route-workspace__heading">
          <span>{eyebrow}</span>
          <strong>{title}</strong>
        </div>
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
                <NavigationIcon name={section.icon} />
                <span>
                  <strong>{section.label}</strong>
                  <small>{section.description}</small>
                </span>
              </button>
            );
          })}
        </div>
        <span className="route-workspace__count">
          {String(activeIndex + 1).padStart(2, "0")}
          <i aria-hidden="true">/</i>
          {String(sections.length).padStart(2, "0")}
        </span>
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
  playerStatistics?: PlayerSeasonStatisticsView | undefined;
  programs?: ProgramView[] | undefined;
  variant: TeamStatisticsVariant;
}

type StatisticsSection = "players" | "teams";

export function StatisticsWorkspace({
  activeProgramId,
  availablePlayerSeasons = [],
  league,
  onSelectPlayerSeason,
  playerStatistics,
  programs,
  variant
}: StatisticsWorkspaceProps): React.JSX.Element {
  const [selectedSections, setSelectedSections] = useState<
    Record<TeamStatisticsVariant, StatisticsSection>
  >({ leaderboards: "teams", statistics: "players" });
  const selectedSection = selectedSections[variant];
  const activeSection =
    selectedSection === "players" && playerStatistics === undefined
      ? "teams"
      : selectedSection;

  if (playerStatistics === undefined) {
    return (
      <TeamStatisticsView
        activeProgramId={activeProgramId}
        league={league}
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
            status="ready"
            view={playerStatistics}
          />
        </>
      ),
      description: "Individual leaders",
      icon: "statistics",
      id: "players",
      label: "Players"
    },
    {
      content: (
        <TeamStatisticsView
          activeProgramId={activeProgramId}
          league={league}
          programs={programs}
          variant={variant}
        />
      ),
      description: "Program aggregates",
      icon: "standings",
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
      eyebrow={
        variant === "leaderboards" ? "Record book index" : "Current season"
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
      icon: "nil-retention",
      id: "player-ledger",
      label: phone ? "Players" : "Player ledger"
    },
    {
      content: boosterOperations,
      description: "Institutional support",
      icon: "finances-boosters",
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
        eyebrow="Program finance desk"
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
