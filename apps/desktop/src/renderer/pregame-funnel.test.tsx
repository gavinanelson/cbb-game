import type { ProgramView, WeekDashboard } from "@cbb/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { PregameFunnel, pregameNextIndex } from "./pregame-funnel.js";

const controlledProgram: ProgramView = {
  arenaCapacity: 9_400,
  arenaId: "arena_north",
  arenaLocation: "North Harbor",
  arenaName: "Mariners Pavilion",
  conferenceId: "conference_atlantic",
  conferenceName: "Atlantic Foundry",
  displayName: "North Harbor Mariners",
  id: "prg_00000001",
  locationName: "North Harbor",
  primaryColor: "#f06418",
  rosterCount: 12,
  secondaryColor: "#17314a",
  shortName: "North Harbor"
};

const opponent: ProgramView = {
  arenaCapacity: 11_200,
  arenaId: "arena_dawn",
  arenaLocation: "Dawn",
  arenaName: "Dawn Fieldhouse",
  conferenceId: "conference_atlantic",
  conferenceName: "Atlantic Foundry",
  displayName: "Dawn State Comets",
  id: "prg_00000002",
  locationName: "Dawn",
  primaryColor: "#3667b1",
  rosterCount: 13,
  secondaryColor: "#e7e9f2",
  shortName: "Dawn State"
};

const nextGame: NonNullable<WeekDashboard["nextGame"]> = {
  day: 42,
  gameId: "game_00000042",
  opponentName: opponent.displayName,
  opponentProgramId: opponent.id,
  status: "scheduled",
  venue: "away"
};

function renderFunnel(
  overrides: Partial<React.ComponentProps<typeof PregameFunnel>> = {}
): string {
  return renderToStaticMarkup(
    <PregameFunnel
      activeRoute="rotation"
      allocatedMinutes={200}
      availablePlayers={11}
      controlledProgram={controlledProgram}
      controlledRecord="18–5"
      gameIsAtCalendarGate
      gamePlanRevision={4}
      gamePlanState="saved"
      nextGame={nextGame}
      onNavigate={vi.fn()}
      opponent={opponent}
      opponentRecord="20–3"
      plannedPlayers={9}
      rosterCount={12}
      {...overrides}
    />
  );
}

describe("PregameFunnel", () => {
  it("offers both program pages from the game preview", () => {
    const html = renderFunnel({ activeRoute: "live-game", onScout: vi.fn() });
    expect(html).toContain("Open Dawn State program");
    expect(html).toContain("Open North Harbor program");
  });

  it("offers a separate scrimmage only from a scheduled game preview", () => {
    expect(renderFunnel({ activeRoute: "live-game" })).toContain(
      "5-on-5 scrimmage"
    );
    expect(renderFunnel()).not.toContain("5-on-5 scrimmage");
    expect(
      renderFunnel({
        activeRoute: "live-game",
        nextGame: {
          ...nextGame,
          status: "final",
          teamScore: 77,
          opponentScore: 68
        }
      })
    ).not.toContain("5-on-5 scrimmage");
  });
  it("presents one authoritative path from matchup through game mode", () => {
    const markup = renderFunnel();

    expect(markup).toContain("North Harbor");
    expect(markup).toContain("18–5");
    expect(markup).toContain("Dawn State");
    expect(markup).toContain("20–3");
    expect(markup).toContain("Away · scheduled matchup");
    expect(markup).toContain("200/200 set");
    expect(markup).toContain("Latest plan saved");
    expect(markup).toContain("Stopped at tipoff");
    expect(markup).toContain(
      "This matchup stays at the calendar gate until you start a game mode."
    );
    expect(markup.match(/class="pregame-step"/g)).toHaveLength(5);
  });

  it("distinguishes the next game plan when scouting a later date", () => {
    expect(renderFunnel({ planForNextGame: true })).toContain("Next game plan");
    expect(renderFunnel()).toContain(">Game Plan</strong>");
  });

  it("uses one keyboard tab stop and identifies the current step", () => {
    const markup = renderFunnel({ activeRoute: "game-plan" });

    expect(markup.match(/tabindex="0"/g)).toHaveLength(1);
    expect(markup.match(/tabindex="-1"/g)).toHaveLength(4);
    expect(markup).toContain('aria-current="step"');
    expect(markup).toContain('data-active-route="game-plan"');
  });

  it("labels incomplete preparation as review without inventing a blocker", () => {
    const markup = renderFunnel({
      allocatedMinutes: 168,
      gameIsAtCalendarGate: false,
      gamePlanState: "dirty",
      plannedPlayers: 7
    });

    expect(markup).toContain("168/200 · 7 players");
    expect(markup).toContain("Unsaved changes");
    expect(markup).toContain("Scheduled");
    expect(markup).not.toContain("Advance blocked");
  });

  it("uses the exact launch blocker instead of contradictory tipoff copy", () => {
    const reason =
      "Dawn State is scheduled for day 42. Advance the calendar to day 42 before starting this game.";
    const markup = renderFunnel({
      gameIsAtCalendarGate: false,
      launchBlockReason: reason
    });

    expect(markup).toContain(reason);
    expect(markup).not.toContain(
      "This matchup stays at the calendar gate until you start a game mode."
    );
  });

  it("wraps arrow navigation and supports Home and End", () => {
    expect(pregameNextIndex("ArrowRight", 4)).toBe(0);
    expect(pregameNextIndex("ArrowLeft", 0)).toBe(4);
    expect(pregameNextIndex("Home", 3)).toBe(0);
    expect(pregameNextIndex("End", 1)).toBe(4);
  });
});
