import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  CapitalPlanningLoop,
  capitalPlanningNextEnabledIndex,
  capitalPlanningNextIndex,
  type CapitalPlanningSummary
} from "./capital-planning-loop.js";

const summary: CapitalPlanningSummary = {
  annualOperatingCost: 8_570_000_00,
  approvedSupport: 1_000_000_00,
  boosterRequestCount: 2,
  facilityCount: 6,
  lowestCondition: 790,
  pendingBoosterRequests: 1,
  projectAuthorization: 3_500_000_00,
  projectCount: 1,
  readyProjectCount: 0
};

describe("CapitalPlanningLoop", () => {
  it("connects persisted infrastructure and finance without inventing funding", () => {
    const markup = renderToStaticMarkup(
      <CapitalPlanningLoop
        activeArea="facilities"
        onOpenFacilities={vi.fn()}
        onOpenFinance={vi.fn()}
        summary={summary}
      />
    );

    expect(markup).toContain("Plan the next program investment");
    expect(markup).toContain("6 assets · $8,570,000 annual upkeep");
    expect(markup).toContain("0/1 gates ready");
    expect(markup).toContain("$3,500,000");
    expect(markup).toContain("$1,000,000");
    expect(markup).toContain("1 requests still pending");
    expect(markup).toContain("Booster support is tracked separately");
  });

  it("uses one current route and one roving keyboard tab stop", () => {
    const markup = renderToStaticMarkup(
      <CapitalPlanningLoop
        activeArea="finance"
        onOpenFacilities={vi.fn()}
        onOpenFinance={vi.fn()}
        summary={summary}
      />
    );

    expect(markup.match(/aria-current="page"/g)).toHaveLength(1);
    expect(markup.match(/tabindex="0"/g)).toHaveLength(1);
    expect(markup.match(/tabindex="-1"/g)).toHaveLength(1);
    expect(markup).toContain('data-capital-area="finance"');
    expect(markup).toContain('aria-current="page" disabled=""');
  });

  it("wraps arrows and supports Home and End", () => {
    expect(capitalPlanningNextIndex("ArrowRight", 1)).toBe(0);
    expect(capitalPlanningNextIndex("ArrowLeft", 0)).toBe(1);
    expect(capitalPlanningNextIndex("Home", 1)).toBe(0);
    expect(capitalPlanningNextIndex("End", 0)).toBe(1);
  });

  it("skips disabled routes and preserves a complete keyboard cycle", () => {
    const enabled = [true, false, true, false];

    expect(capitalPlanningNextEnabledIndex("ArrowRight", 0, enabled)).toBe(2);
    expect(capitalPlanningNextEnabledIndex("ArrowRight", 2, enabled)).toBe(0);
    expect(capitalPlanningNextEnabledIndex("ArrowLeft", 0, enabled)).toBe(2);
    expect(capitalPlanningNextEnabledIndex("ArrowLeft", 2, enabled)).toBe(0);
    expect(capitalPlanningNextEnabledIndex("Home", 2, enabled)).toBe(0);
    expect(capitalPlanningNextEnabledIndex("End", 0, enabled)).toBe(2);
  });

  it("keeps focus on the only available route and handles no available route", () => {
    const oneEnabled = [false, true];

    expect(capitalPlanningNextEnabledIndex("ArrowRight", 1, oneEnabled)).toBe(
      1
    );
    expect(capitalPlanningNextEnabledIndex("ArrowLeft", 1, oneEnabled)).toBe(1);
    expect(capitalPlanningNextEnabledIndex("Home", 1, oneEnabled)).toBe(1);
    expect(capitalPlanningNextEnabledIndex("End", 1, oneEnabled)).toBe(1);
    expect(
      capitalPlanningNextEnabledIndex("ArrowRight", 0, [false, false])
    ).toBeUndefined();
  });
});
