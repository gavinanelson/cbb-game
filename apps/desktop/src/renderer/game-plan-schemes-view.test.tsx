import type { GamePlanStrategy, GamePlanView } from "@cbb/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  defensiveSchemeDefinitions,
  offensiveSchemeDefinitions,
  StrategyView,
  strategyTabNextIndex,
  type StrategySaveState,
  type StrategySourceContext
} from "./game-plan-schemes-view.js";

const strategy: GamePlanStrategy = {
  pace: "balanced",
  offense: "motion",
  defense: "packLine",
  threePointEmphasis: 58,
  rimPressure: 67,
  defensivePressure: 54
};

const gamePlan: GamePlanView = {
  gameId: "game_00000042",
  persisted: true,
  programId: "prg_00000001",
  revision: 4,
  seasonId: "season-2026",
  seasonYear: 2026,
  strategySource: "game-override",
  strategy
};

const source: StrategySourceContext = {
  controlledTeam: {
    displayName: "North Harbor University",
    programId: "prg_00000001",
    recordLabel: "18–5",
    shortName: "North Harbor",
    standingLabel: "2nd Atlantic Foundry"
  },
  dateLabel: "Saturday · 8:00 PM",
  opponent: {
    displayName: "Dawn State University",
    programId: "prg_00000002",
    recordLabel: "20–3",
    shortName: "Dawn State",
    standingLabel: "No. 11"
  },
  rotation: {
    allocatedMinutes: 200,
    availablePlayers: 11,
    plannedPlayers: 8,
    summary:
      "The supplied eight-player rotation is complete, with one frontcourt absence.",
    unavailablePlayers: 1
  },
  siteLabel: "Foundry Pavilion · Home"
};

function renderStrategy(
  section: "game-plan" | "schemes",
  saveState: StrategySaveState = {
    kind: "dirty",
    message: "Three-point emphasis changed from the saved revision."
  }
): string {
  return renderToStaticMarkup(
    <StrategyView
      draft={strategy}
      gamePlan={gamePlan}
      onChangeStrategy={vi.fn()}
      onReload={vi.fn()}
      onReset={vi.fn()}
      onSave={vi.fn()}
      onSectionChange={vi.fn()}
      saveState={saveState}
      section={section}
      source={source}
    />
  );
}

describe("StrategyView", () => {
  it("wraps keyboard navigation across the two strategy sections", () => {
    expect(strategyTabNextIndex("ArrowRight", 1, 2)).toBe(0);
    expect(strategyTabNextIndex("ArrowLeft", 0, 2)).toBe(1);
    expect(strategyTabNextIndex("Home", 1, 2)).toBe(0);
    expect(strategyTabNextIndex("End", 0, 2)).toBe(1);
  });

  it("renders the persisted source, exact draft values, rotation context, and explicit save action", () => {
    const markup = renderStrategy("game-plan");

    expect(markup).toContain("North Harbor");
    expect(markup).toContain("Dawn State");
    expect(markup).toContain("Matchup plan");
    expect(markup).toContain("Dawn State University");
    expect(markup).toContain("Foundry Pavilion · Home · Saturday · 8:00 PM");
    expect(markup).toContain("Plan type");
    expect(markup).toContain("Opponent override");
    expect(markup).toContain("This matchup only");
    expect(markup).not.toContain(gamePlan.gameId);
    expect(markup).not.toContain("r4");
    expect(markup).toContain("Motion");
    expect(markup).toContain("Pack Line");
    expect(markup).toContain('value="58"');
    expect(markup).toContain('value="67"');
    expect(markup).toContain('value="54"');
    expect(markup).toContain("8");
    expect(markup).toContain("200 min");
    expect(markup).toContain(
      "Context only · rotation changes remain in My Team."
    );
    expect(markup).toContain('data-save-state="dirty"');
    expect(markup).toContain("Save game plan");
    expect(markup).not.toContain('disabled="" onClick');
  });

  it("uses one tab stop and explicit accessible controls for tabs, pace, and priorities", () => {
    const markup = renderStrategy("game-plan");

    expect(markup.match(/role="tab"/g)).toHaveLength(2);
    expect(markup.match(/tabindex="0"/g)).toHaveLength(2);
    expect(markup.match(/tabindex="-1"/g)).toHaveLength(1);
    expect(markup).toContain('role="tabpanel"');
    expect(markup).toContain('type="radio"');
    expect(markup.match(/type="range"/g)).toHaveLength(3);
    expect(markup).toContain('aria-valuetext="Balanced, 58 of 100"');
    expect(markup).toContain('aria-valuetext="Press, 67 of 100"');
  });

  it("renders every contract-defined offense and defense without invented fit ratings", () => {
    const markup = renderStrategy("schemes");

    expect(offensiveSchemeDefinitions).toHaveLength(10);
    expect(defensiveSchemeDefinitions).toHaveLength(10);
    for (const definition of [
      ...offensiveSchemeDefinitions,
      ...defensiveSchemeDefinitions
    ]) {
      expect(markup).toContain(`data-scheme-id="${definition.id}"`);
    }
    expect(markup.match(/class="strategy-scheme-card"/g)).toHaveLength(20);
    expect(markup.match(/aria-pressed="true"/g)).toHaveLength(3);
    expect(markup).not.toContain("roster fit");
    expect(markup).not.toContain("scheme-meter");
  });

  it.each([
    ["clean", "Current", "disabled"],
    ["saving", "Saving", "disabled"],
    ["saved", "Saved", "disabled"],
    ["conflict", "Reload required", "Reload current plan"],
    ["error", "Not saved", "Save game plan"]
  ] as const)(
    "surfaces %s command feedback without claiming a successful mutation",
    (kind, label, action) => {
      const markup = renderStrategy("game-plan", {
        kind,
        message: `Status is ${kind}.`
      });

      expect(markup).toContain(`data-save-state="${kind}"`);
      expect(markup).toContain(label);
      expect(markup).toContain(`Status is ${kind}.`);
      expect(markup).toContain(action);
    }
  );

  it("identifies a revision-zero plan as a coach-derived default", () => {
    const markup = renderToStaticMarkup(
      <StrategyView
        draft={strategy}
        gamePlan={{
          ...gamePlan,
          gameId: null,
          persisted: false,
          revision: 0,
          strategySource: "generated-default"
        }}
        saveState={{
          kind: "clean",
          message: "No saved game plan exists yet."
        }}
        section="game-plan"
        source={{
          controlledTeam: source.controlledTeam,
          rotation: source.rotation
        }}
      />
    );

    expect(markup).toContain("Coach default");
    expect(markup).toContain("Season plan");
    expect(markup).toContain("North Harbor University");
    expect(markup).toContain("Season 2026 · program baseline");
    expect(markup).toContain("Every matchup");
    expect(markup).not.toContain(
      `<strong>${source.controlledTeam.programId}</strong>`
    );
    expect(markup).toContain("coach-derived default");
    expect(markup).toContain("No opponent scheduled");
    expect(markup).toContain("Open date");
    expect(markup).toContain(
      'disabled="" type="button">Save game plan</button>'
    );
  });

  it("distinguishes an inherited season plan from an exact opponent override", () => {
    const markup = renderToStaticMarkup(
      <StrategyView
        draft={strategy}
        gamePlan={{
          ...gamePlan,
          persisted: false,
          revision: 0,
          strategySource: "season-default"
        }}
        saveState={{
          kind: "dirty",
          message: "Opponent adjustments are ready to save."
        }}
        section="game-plan"
        source={source}
      />
    );

    expect(markup).toContain("Inherited season default");
    expect(markup).toContain("This matchup only");
    expect(markup).toContain(
      "Dawn State · Foundry Pavilion · Home · Saturday · 8:00 PM · save to create a matchup plan"
    );
    expect(markup).not.toContain("saved opponent override r0");
  });

  it("exposes independently editable season and matchup scopes plus override reset", () => {
    const markup = renderToStaticMarkup(
      <StrategyView
        draft={strategy}
        gamePlan={gamePlan}
        onChangeStrategy={vi.fn()}
        onClearOverride={vi.fn()}
        onSave={vi.fn()}
        onScopeChange={vi.fn()}
        saveState={{ kind: "clean", message: "Override loaded." }}
        scope="matchup"
        section="game-plan"
        source={source}
      />
    );

    expect(markup).toContain('aria-label="Game plan scope"');
    expect(markup).toContain("Season default");
    expect(markup).toContain("This matchup");
    expect(markup).toContain('aria-pressed="false"');
    expect(markup).toContain('aria-pressed="true"');
    expect(markup).toContain(
      'aria-controls="strategy-clear-override-confirmation"'
    );
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toContain("Use season default");
    expect(markup).not.toContain('data-override-confirmation="open"');
    expect(markup).not.toContain("Confirm clear");
  });
});
