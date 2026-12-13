import { useId, useRef, type KeyboardEvent } from "react";

import { NavigationIcon } from "./identity-system.js";
import "./capital-planning-loop.css";

export interface CapitalPlanningSummary {
  annualOperatingCost: number;
  approvedSupport: number;
  boosterRequestCount: number;
  facilityCount: number;
  lowestCondition?: number | undefined;
  pendingBoosterRequests: number;
  projectAuthorization: number;
  projectCount: number;
  readyProjectCount: number;
}

export type CapitalPlanningArea = "facilities" | "finance";
export type CapitalPlanningNavigationKey =
  "ArrowLeft" | "ArrowRight" | "Home" | "End";

export function capitalPlanningNextIndex(
  key: CapitalPlanningNavigationKey,
  currentIndex: number,
  count = 2
): number {
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return key === "ArrowRight"
    ? (currentIndex + 1) % count
    : (currentIndex - 1 + count) % count;
}

export function capitalPlanningNextEnabledIndex(
  key: CapitalPlanningNavigationKey,
  currentIndex: number,
  enabled: readonly boolean[]
): number | undefined {
  if (key === "Home") {
    const firstEnabledIndex = enabled.findIndex(Boolean);
    return firstEnabledIndex === -1 ? undefined : firstEnabledIndex;
  }
  if (key === "End") {
    for (let index = enabled.length - 1; index >= 0; index -= 1) {
      if (enabled[index]) return index;
    }
    return undefined;
  }

  const direction = key === "ArrowRight" ? 1 : -1;
  for (let offset = 1; offset <= enabled.length; offset += 1) {
    const candidate =
      (currentIndex + direction * offset + enabled.length) % enabled.length;
    if (enabled[candidate]) return candidate;
  }
  return undefined;
}

function money(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    currency: "USD",
    maximumFractionDigits: 0,
    style: "currency"
  }).format(cents / 100);
}

export function CapitalPlanningLoop({
  activeArea,
  onOpenFacilities,
  onOpenFinance,
  summary
}: {
  activeArea: CapitalPlanningArea;
  onOpenFacilities: () => void;
  onOpenFinance: () => void;
  summary: CapitalPlanningSummary;
}): React.JSX.Element {
  const titleId = useId();
  const routeRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const routes = [
    {
      area: "facilities" as const,
      detail: `${summary.facilityCount} assets · ${money(summary.annualOperatingCost)} annual upkeep`,
      icon: "facilities",
      label: "Facilities",
      onClick: onOpenFacilities
    },
    {
      area: "finance" as const,
      detail: `${summary.boosterRequestCount} requests · support and obligations`,
      icon: "finances-boosters",
      label: "Finance desk",
      onClick: onOpenFinance
    }
  ];

  function handleKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number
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
    const nextIndex = capitalPlanningNextEnabledIndex(
      event.key as CapitalPlanningNavigationKey,
      index,
      routes.map(
        (_, routeIndex) => routeRefs.current[routeIndex]?.disabled === false
      )
    );
    if (nextIndex !== undefined) routeRefs.current[nextIndex]?.focus();
  }

  const readiness =
    summary.projectCount === 0
      ? "No active gates"
      : `${summary.readyProjectCount}/${summary.projectCount} gates ready`;
  const condition =
    summary.lowestCondition === undefined
      ? "Not published"
      : `${summary.lowestCondition}/1000 lowest`;

  return (
    <section
      aria-labelledby={titleId}
      className="capital-planning-loop"
      data-capital-area={activeArea}
    >
      <header className="capital-planning-loop__heading">
        <span className="capital-planning-loop__icon" aria-hidden="true">
          <NavigationIcon name="facilities" />
        </span>
        <div>
          <span className="section-kicker">Capital planning loop</span>
          <h3 id={titleId}>Plan the next program investment</h3>
          <p>
            Compare facility condition, annual upkeep, available cash, and donor
            support before approving a project.
          </p>
        </div>
      </header>

      <nav
        aria-label="Capital planning workspaces"
        className="capital-planning-loop__routes"
      >
        {routes.map((route, index) => {
          const active = route.area === activeArea;
          return (
            <button
              aria-current={active ? "page" : undefined}
              disabled={active}
              key={route.area}
              onClick={route.onClick}
              onKeyDown={(event) => handleKeyDown(event, index)}
              ref={(button) => {
                routeRefs.current[index] = button;
              }}
              tabIndex={active ? -1 : 0}
              type="button"
            >
              <NavigationIcon name={route.icon} />
              <span>
                <strong>{route.label}</strong>
                <small>{route.detail}</small>
              </span>
              <b aria-hidden="true">{active ? "Current" : "Open →"}</b>
            </button>
          );
        })}
      </nav>

      <dl className="capital-planning-loop__metrics">
        <div>
          <dt>Maintenance exposure</dt>
          <dd>{money(summary.annualOperatingCost)}</dd>
          <small>{condition}</small>
        </div>
        <div>
          <dt>Project stage</dt>
          <dd>{readiness}</dd>
          <small>{summary.projectCount} active projects</small>
        </div>
        <div>
          <dt>Authorized capital</dt>
          <dd>{money(summary.projectAuthorization)}</dd>
          <small>Existing project records</small>
        </div>
        <div>
          <dt>Published support</dt>
          <dd>{money(summary.approvedSupport)}</dd>
          <small>{summary.pendingBoosterRequests} requests still pending</small>
        </div>
      </dl>

      <p className="capital-planning-loop__boundary">
        <strong>How funding works:</strong> advancing a project uses its
        approved budget. Booster support is tracked separately and is never
        assigned to a project without a coaching-office decision.
      </p>
    </section>
  );
}
