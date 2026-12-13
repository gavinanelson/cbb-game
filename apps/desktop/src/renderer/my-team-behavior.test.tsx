import type { ProgramRosterView } from "@cbb/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  currentMyTeamRotationDraft,
  deriveAuthoritativeStarterIds,
  myTeamDepthPriority,
  myTeamRotationDraftKey,
  MyTeamView,
  rosterAvailabilityLabel,
  rosterKeyboardTargetIndex,
  type AuthoritativeRotationDraft
} from "./App.js";
import { PlayerScouting, Training } from "./player-profile-details.js";
import { DEVELOPMENT_PREVIEW_VIEW } from "./development-preview.js";
import { createInitialPreviewState } from "./preview-model.js";
import { reallocateRotationMinutes } from "./rotation-minutes.js";

type RosterPlayer = ProgramRosterView["players"][number];

describe("My Team roster behavior", () => {
  it("keeps the selected player's positional minutes and zero workload, including older saves", () => {
    const roster = authoritativeRoster();
    const starter = roster.players[0]!;
    const render = () =>
      renderToStaticMarkup(
        <PlayerScouting roster={roster} playerId={starter.id} />
      );
    expect(render()).not.toContain("Position ratings");
    Object.assign(starter, {
      positionOveralls: [91, 84, 72, 64, 54],
      stamina: 92,
      workload: 0
    });
    const html = render();
    expect(html).toContain("PG 91");
    expect(html).toContain("C 54");
    expect(html).toContain("30 min");
    expect(html).toContain("0%");
    expect(html).not.toContain("Fatigue");
  });

  it("shows saved skill ratings and scales development scores only once", () => {
    const player = DEVELOPMENT_PREVIEW_VIEW.players[0]!;
    const html = renderToStaticMarkup(
      <Training player={{ ...player, morale: 750, portalRisk: 0 }} />
    );
    expect(html).toContain("75%");
    expect(html).toContain("0%");
    expect(html).toContain("Basketball IQ");
    expect(html).toContain(player.potentialRange.join("–"));
    expect(html).toContain("Passing");
  });

  it("derives a stable position-based starting five and keeps saved minutes read-only", () => {
    const roster = authoritativeRoster();
    const markup = renderToStaticMarkup(
      <MyTeamView
        authoritativeRoster={roster}
        dispatch={vi.fn()}
        onSaveRotation={vi.fn().mockResolvedValue(undefined)}
        state={{
          ...createInitialPreviewState(),
          route: "my-team"
        }}
      />
    );
    expect(deriveAuthoritativeStarterIds(roster)).toEqual([
      "ply_00000001",
      "ply_00000003",
      "ply_00000004",
      "ply_00000005",
      "ply_00000006"
    ]);
    expect(markup).toContain("Personnel ledger");
    expect(markup).toContain("Miles Player");
    expect(markup).toContain("Tahaad Player");
    expect(markup).toContain("Mason Player");
    expect(markup.match(/data-lineup-group="[^"]+"/g)).toEqual([
      'data-lineup-group="Starters"',
      'data-lineup-group="Bench"',
      'data-lineup-group="Reserves"'
    ]);
    expect(markup.indexOf("Denver Player")).toBeLessThan(
      markup.indexOf("Miles Player")
    );
    expect(markup.indexOf("Dylan Player")).toBeLessThan(
      markup.indexOf("Tahaad Player")
    );
    expect(markup).not.toContain("Quartz Falls");
    expect(markup).toContain("Starter");
    expect(markup).toContain("Depth");
    expect(markup).toContain('aria-label="Tahaad Player, 20 assigned minutes"');
    expect(markup).not.toContain('type="range"');
    expect(markup).not.toContain("Save rotation");
    expect(markup).toContain("Open Rotation editor");
    expect(markup).toContain("This roster is read-only");
    expect(markup).not.toContain('id="player-detail-drawer"');
    expect(markup).not.toContain("Authoritative generated player");
    expect(markup).not.toContain("Authoritative player model");
    expect(markup).not.toContain("NIL estimate");
    expect(markup).not.toContain("<dt>Morale</dt>");
    expect(markup).not.toContain("<dt>Chemistry</dt>");
    expect(markup).toContain('aria-current="true"');
    expect(markup).toContain('aria-pressed="true"');
  });

  it("keeps availability and eligibility as separate exact signals", () => {
    const limited = authoritativeRoster().players[1]!;
    expect(rosterAvailabilityLabel(limited)).toBe("Limited · Eligible");
    expect(
      rosterAvailabilityLabel({
        ...limited,
        availability: "out",
        canCompete: false,
        eligibility: "redshirting"
      })
    ).toBe("Out · Redshirting");
  });

  it("wraps roster identity navigation and supports first/last shortcuts", () => {
    expect(rosterKeyboardTargetIndex(0, 7, "ArrowDown")).toBe(1);
    expect(rosterKeyboardTargetIndex(6, 7, "ArrowDown")).toBe(0);
    expect(rosterKeyboardTargetIndex(0, 7, "ArrowUp")).toBe(6);
    expect(rosterKeyboardTargetIndex(3, 7, "Home")).toBe(0);
    expect(rosterKeyboardTargetIndex(3, 7, "End")).toBe(6);
    expect(rosterKeyboardTargetIndex(0, 0, "ArrowDown")).toBe(-1);
  });

  it("uses forward depth priority so freed minutes reach the next player, not the deepest player", () => {
    const result = reallocateRotationMinutes(
      [
        {
          id: "starter",
          minutes: 40,
          rotationPriority: myTeamDepthPriority(0)
        },
        {
          id: "next",
          minutes: 30,
          rotationPriority: myTeamDepthPriority(1)
        },
        {
          id: "deep",
          minutes: 30,
          rotationPriority: myTeamDepthPriority(2)
        },
        { id: "fixed", minutes: 100, maxMinutes: 100, locked: true }
      ],
      "starter",
      35
    );

    expect(result.ok).toBe(true);
    expect(result.minutesByPlayerId).toEqual({
      starter: 35,
      next: 35,
      deep: 30,
      fixed: 100
    });
  });

  it("rejects drafts from another program or basketball revision", () => {
    const roster = authoritativeRoster();
    const draft: AuthoritativeRotationDraft = {
      assignments: roster.assignments.map((assignment) => ({
        playerId: assignment.playerId,
        positionMinutes: assignment.positionMinutes
      })),
      key: myTeamRotationDraftKey(roster),
      minutes: Object.fromEntries(
        roster.assignments.map((assignment) => [
          assignment.playerId,
          assignment.totalMinutes
        ])
      )
    };

    expect(currentMyTeamRotationDraft(draft, roster)).toBe(draft);
    expect(
      currentMyTeamRotationDraft(draft, {
        ...roster,
        basketballRevision: roster.basketballRevision + 1
      })
    ).toBeUndefined();
    expect(
      currentMyTeamRotationDraft(draft, {
        ...roster,
        program: { ...roster.program, id: "prg_00000099" }
      })
    ).toBeUndefined();
  });
});

function authoritativeRoster(): ProgramRosterView {
  return {
    summary: {
      saveId: "sav_00000000",
      seed: "42",
      worldRevision: 0,
      basketballRevision: 7,
      seasonRevision: 0,
      seasonId: "ssn_00002026",
      seasonYear: 2026,
      day: 88,
      phase: "conference",
      rulesHash: "a".repeat(64),
      authoritativeDigest: "b".repeat(64),
      programCount: 364,
      defaultProgramId: "prg_00000000",
      control: {
        configured: true,
        mode: "program",
        programId: "prg_00000000"
      }
    },
    program: {
      id: "prg_00000000",
      locationName: "North Harbor",
      displayName: "North Harbor Breakers",
      shortName: "Breakers",
      conferenceId: "conf_00000000",
      conferenceName: "Atlantic Foundry",
      arenaId: "arena_00000000",
      arenaName: "Breakwater Pavilion",
      arenaLocation: "North Harbor",
      arenaCapacity: 12_500,
      primaryColor: "#F06418",
      secondaryColor: "#2F789D",
      rosterCount: 7
    },
    basketballRevision: 7,
    regulationMinutes: 40,
    players: [
      player("ply_00000001", "pointGuard", ["shootingGuard"], "Miles"),
      {
        ...player("ply_00000002", "pointGuard", ["shootingGuard"], "Tahaad"),
        availability: "limited"
      },
      player("ply_00000003", "shootingGuard", ["smallForward"], "Dylan"),
      player("ply_00000004", "smallForward", ["powerForward"], "Denver"),
      player("ply_00000005", "powerForward", ["center"], "Johni"),
      player("ply_00000006", "center", ["powerForward"], "Derrin"),
      player("ply_00000007", "center", [], "Mason")
    ],
    assignments: [
      {
        playerId: "ply_00000001",
        totalMinutes: 30,
        positionMinutes: [{ position: "pointGuard", minutes: 30 }]
      },
      {
        playerId: "ply_00000002",
        totalMinutes: 20,
        positionMinutes: [
          { position: "pointGuard", minutes: 10 },
          { position: "shootingGuard", minutes: 10 }
        ]
      },
      {
        playerId: "ply_00000003",
        totalMinutes: 30,
        positionMinutes: [{ position: "shootingGuard", minutes: 30 }]
      },
      {
        playerId: "ply_00000004",
        totalMinutes: 40,
        positionMinutes: [{ position: "smallForward", minutes: 40 }]
      },
      {
        playerId: "ply_00000005",
        totalMinutes: 40,
        positionMinutes: [{ position: "powerForward", minutes: 40 }]
      },
      {
        playerId: "ply_00000006",
        totalMinutes: 40,
        positionMinutes: [{ position: "center", minutes: 40 }]
      }
    ]
  };
}

function player(
  id: string,
  primaryPosition: RosterPlayer["primaryPosition"],
  secondaryPositions: RosterPlayer["secondaryPositions"],
  firstName: string
): RosterPlayer {
  return {
    id,
    firstName,
    lastName: "Player",
    jerseyNumber: id.slice(-2),
    primaryPosition,
    secondaryPositions,
    classYear: "junior",
    heightInches: 78,
    weightPounds: 205,
    overall: 80,
    eligibility: "eligible",
    availability: "available",
    canCompete: true
  };
}
