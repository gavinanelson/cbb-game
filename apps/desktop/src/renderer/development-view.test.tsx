import {
  CONTRACT_VERSION,
  developmentViewSchema,
  type DevelopmentPlayerView,
  type DevelopmentView
} from "@cbb/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  DevelopmentIdentityMark,
  DevelopmentReadyView,
  DevelopmentRequestCoordinator,
  developmentAvailabilitySummary,
  developmentErrorMessage,
  developmentHydrationKey,
  developmentRosterNextIndex,
  developmentTabNextSection,
  resolveDevelopmentSelectedId,
  trainingPlanChanges
} from "./development-view.js";

function player(
  playerId: string,
  firstName: string,
  lastName: string
): DevelopmentPlayerView {
  return {
    playerId,
    firstName,
    lastName,
    classYear: "sophomore",
    primaryPosition: "pointGuard",
    overall: 82,
    attributes: {
      finishing: 80,
      midrange: 72,
      threePoint: 84,
      freeThrow: 82,
      ballHandling: 86,
      passing: 85,
      perimeterDefense: 76,
      interiorDefense: 45,
      offensiveRebounding: 40,
      defensiveRebounding: 57,
      speed: 84,
      strength: 63,
      athleticism: 81,
      stamina: 88,
      basketballIq: 86
    },
    tendencies: {
      usage: 75,
      passVersusShoot: 58,
      rimFrequency: 52,
      midrangeFrequency: 24,
      threePointFrequency: 62,
      catchAndShoot: 58,
      pullUp: 68,
      driveFrequency: 71,
      postUpFrequency: 8,
      pickAndRollHandler: 82,
      pickAndRollScreener: 6,
      isolationFrequency: 48,
      offBallMovement: 56,
      transitionAggression: 73,
      offensiveReboundAggression: 18,
      onBallPressure: 69,
      helpAggression: 58,
      stealAttempts: 64,
      blockAttempts: 11,
      foulAggression: 31,
      reboundingCommitment: 44,
      switchingComfort: 66
    },
    archetype: "floorGeneral",
    personalityArchetype: "quietLeader",
    potentialRange: [84, 91],
    potentialConfidence: 760,
    trainingPlan: {
      skillFocus: "passing",
      tendencyFocus: "morePassing",
      intensity: 720,
      conditioningEmphasis: 610,
      recoveryEmphasis: 690
    },
    morale: 820,
    coachTrust: 790,
    roleSatisfaction: 780,
    portalRisk: 160,
    availability: {
      shortTermFatigue: 240,
      longTermWorkload: 410,
      injury: null,
      available: true
    },
    academics: {
      standing: 780,
      supportLevel: 640,
      eligibilityRisk: 80,
      eligible: true
    },
    discipline: {
      conduct: 860,
      incidentRisk: 70,
      activeSuspensionGames: 0,
      incidentCount: 0
    },
    latestDevelopment: null,
    inbox: []
  };
}

function readyView(): DevelopmentView {
  return {
    revision: 4,
    digest: "a".repeat(64),
    checkpointDigest: "b".repeat(64),
    checkpointSequence: 9,
    seasonId: "ssn_00002026",
    programId: "prg_00000000",
    team: {
      averageOverall: 80,
      averageMorale: 780,
      averageCoachTrust: 760,
      trackedPairCount: 1,
      sharedFloor: [
        {
          first: "ply_00000002",
          second: "ply_00000001",
          possessions: 200,
          practices: 4
        }
      ],
      averagePairFamiliarity: 670,
      actionableDecisionCount: 0,
      leadershipStatus: "balanced"
    },
    players: [
      player("ply_00000001", "Miles", "Kelly"),
      player("ply_00000002", "Dylan", "Cardwell")
    ]
  };
}

describe("Development renderer safety and identity", () => {
  it("admits one mutation and rejects stale completions", () => {
    const coordinator = new DevelopmentRequestCoordinator();
    const first = coordinator.beginMutation();

    expect(first).toBeTypeOf("number");
    expect(coordinator.beginMutation()).toBeUndefined();
    expect(coordinator.isCurrent(first!)).toBe(true);

    coordinator.finishMutation(first!);
    const second = coordinator.beginMutation();
    expect(second).toBeTypeOf("number");
    coordinator.invalidate();
    expect(coordinator.isCurrent(second!)).toBe(false);
  });

  it("keeps StrictMode hydration stable across status and message renders", () => {
    const initial = developmentHydrationKey("prg_00000000", 0);
    const loadingRender = developmentHydrationKey("prg_00000000", 0);
    const readyRender = developmentHydrationKey("prg_00000000", 0);

    expect(loadingRender).toBe(initial);
    expect(readyRender).toBe(initial);
    expect(developmentHydrationKey("prg_00000000", 1)).not.toBe(initial);
    expect(developmentHydrationKey("prg_00000001", 0)).not.toBe(initial);

    const coordinator = new DevelopmentRequestCoordinator();
    const strictModeFirstEffect = coordinator.begin();
    coordinator.invalidate();
    const strictModeSecondEffect = coordinator.begin();
    expect(coordinator.isCurrent(strictModeFirstEffect)).toBe(false);
    expect(coordinator.isCurrent(strictModeSecondEffect)).toBe(true);
  });

  it("does not fabricate a program identity when the public display name is absent", () => {
    const markup = renderToStaticMarkup(<DevelopmentIdentityMark />);

    expect(markup).toContain('data-development-identity="neutral-basketball"');
    expect(markup).toContain("<svg");
    expect(markup).not.toContain("Program development");
    expect(markup).not.toContain("program-mark-status");
  });

  it("requires at least one player before a ready development view can cross the boundary", () => {
    const result = developmentViewSchema.safeParse({
      revision: 0,
      digest: "a".repeat(64),
      checkpointDigest: "b".repeat(64),
      checkpointSequence: 0,
      seasonId: "ssn_00002026",
      programId: "prg_00000000",
      team: {
        averageOverall: 75,
        averageMorale: 700,
        averageCoachTrust: 700,
        trackedPairCount: 0,
        averagePairFamiliarity: null,
        actionableDecisionCount: 0,
        leadershipStatus: "balanced"
      },
      players: []
    });

    expect(result.success).toBe(false);
  });

  it("renders keyboard-selectable roster rows, tabs, controls, and a polite live region", () => {
    const view = readyView();
    const markup = renderToStaticMarkup(
      <DevelopmentReadyView
        message="Authoritative player development loaded."
        onRecordSharedFloor={vi.fn()}
        onRunCheckpoint={vi.fn()}
        onRunPeopleCheckpoint={vi.fn()}
        onRunRecoveryCheckpoint={vi.fn()}
        onSavePlan={vi.fn()}
        section="training"
        selectedId="ply_00000001"
        setSection={vi.fn()}
        setSelectedId={vi.fn()}
        view={view}
      />
    );

    expect(markup).toContain('role="tablist"');
    expect(markup).toContain('role="tabpanel"');
    expect(markup).toContain('aria-pressed="true"');
    expect(markup).toContain('aria-controls="development-player-profile"');
    expect(markup).toContain('aria-live="polite"');
    expect(markup).toContain("player-identity--row");
    expect(markup).toContain("player-identity--profile");
    expect(markup).toContain("<small>PG · So.</small>");
    expect(markup).toContain("<small>OVR</small>");
    expect(markup).toContain("Save training plan");
    expect(markup).toContain("Run weekly checkpoint");
    expect(markup).toContain("Staff potential range");
    expect(markup.match(/player-identity--profile/g)).toHaveLength(1);
    expect(markup.indexOf("Save training plan")).toBeLessThan(
      markup.indexOf("Staff potential range")
    );
    expect(markup).toContain("Ratings, eligibility and workload");
    expect(markup).not.toContain("development-plan-impact");
    expect(markup).toContain("Game-night status");
    expect(markup).toContain("No active injury");
    expect(markup).toContain("Eligible · 8% risk");
    expect(markup).toContain("24% fatigue · 41% workload");
    expect(markup).toContain("Checkpoint ready");
    expect(markup).not.toContain("trueCeiling");
    expect(markup).not.toContain("personalityDimensions");
  });

  it("shows shared-floor errors beside the action", () => {
    const markup = renderToStaticMarkup(
      <DevelopmentReadyView
        commandState="error"
        lastAction="Shared-floor work"
        message="Could not save this pair."
        onRecordSharedFloor={vi.fn()}
        onRunCheckpoint={vi.fn()}
        onRunPeopleCheckpoint={vi.fn()}
        onRunRecoveryCheckpoint={vi.fn()}
        onSavePlan={vi.fn()}
        section="chemistry"
        selectedId="ply_00000001"
        setSection={vi.fn()}
        setSelectedId={vi.fn()}
        view={readyView()}
      />
    );
    expect(markup).toContain("200 shared possessions · 4 practices together");
    expect(markup.indexOf("Record shared-floor work</button>")).toBeLessThan(
      markup.indexOf("Could not save this pair.")
    );
    expect(markup.indexOf("Could not save this pair.")).toBeLessThan(
      markup.indexOf("Run people checkpoint")
    );
    expect(markup).toContain('role="alert"');
  });

  it("compares just the edited practice settings, including conditioning and tendency", () => {
    const saved = readyView().players[0]!.trainingPlan;
    expect(trainingPlanChanges(saved, saved)).toEqual([]);
    expect(
      trainingPlanChanges(saved, {
        ...saved,
        conditioningEmphasis: 680,
        tendencyFocus: null
      })
    ).toEqual([
      {
        label: "Tendency focus",
        before: "More Passing",
        after: "No tendency intervention"
      },
      { label: "Conditioning", before: 61, after: 68 }
    ]);
  });

  it("keeps a preferred roster identity when development hydrates", () => {
    const players = readyView().players;

    expect(
      resolveDevelopmentSelectedId(players, "missing-current", "ply_00000002")
    ).toBe("ply_00000002");
    expect(
      resolveDevelopmentSelectedId(players, "ply_00000001", "ply_00000002")
    ).toBe("ply_00000001");
    expect(
      resolveDevelopmentSelectedId(players, "missing-current", "missing")
    ).toBe("ply_00000001");
  });

  it("publishes exact injury, fatigue, workload, and eligibility signals", () => {
    const injured = player("ply_00000003", "Ari", "Stone");
    injured.availability = {
      available: false,
      injury: {
        bodyArea: "right ankle",
        daysRemaining: 12,
        medicalConfidence: 840,
        playingThrough: false,
        recurrenceRisk: 220,
        severity: 430
      },
      longTermWorkload: 670,
      shortTermFatigue: 580
    };
    injured.academics = {
      ...injured.academics,
      eligible: false,
      eligibilityRisk: 730
    };

    expect(developmentAvailabilitySummary(injured)).toEqual({
      eligibility: "Ineligible · 73% risk",
      gameStatus: "Academic restriction",
      injury: "right ankle · 12d · 84% confidence",
      load: "58% fatigue · 67% workload"
    });
  });

  it("wraps roster keyboard navigation and supports Home and End", () => {
    expect(developmentRosterNextIndex("ArrowDown", 1, 2)).toBe(0);
    expect(developmentRosterNextIndex("ArrowUp", 0, 2)).toBe(1);
    expect(developmentRosterNextIndex("Home", 1, 2)).toBe(0);
    expect(developmentRosterNextIndex("End", 0, 2)).toBe(1);
  });

  it("supports the complete keyboard tab pattern", () => {
    expect(developmentTabNextSection("ArrowRight", "training")).toBe(
      "chemistry"
    );
    expect(developmentTabNextSection("ArrowLeft", "chemistry")).toBe(
      "training"
    );
    expect(developmentTabNextSection("Home", "chemistry")).toBe("training");
    expect(developmentTabNextSection("End", "training")).toBe("chemistry");
  });

  it("maps raw failures to stable copy without leaking private details", () => {
    const raw = "SQLITE_CORRUPT /private/save.sqlite hidden digest";
    expect(
      developmentErrorMessage(
        Object.assign(new Error(raw), { code: "conflict" })
      )
    ).toContain("plan moved");
    expect(developmentErrorMessage(new Error(raw))).not.toContain("SQLITE");
    expect(developmentErrorMessage(new Error(raw))).toContain(
      "previous player plan is unchanged"
    );
    expect(CONTRACT_VERSION).toBe(1);
  });
});
