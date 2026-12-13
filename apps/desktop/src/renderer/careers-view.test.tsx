import {
  CONTRACT_VERSION,
  careersViewSchema,
  type ProgramView,
  type ProgramRosterView
} from "@cbb/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  CareersReadyView,
  careersAuthorityModeForDynasty,
  careersErrorMessage,
  careersRosterNextIndex,
  loadCareersCheckpoint
} from "./careers-view.js";
import { careersDecisionAvailability } from "./careers-decision-model.js";
import {
  CareersRequestCoordinator,
  careersReducer,
  createCareersState
} from "./careers-store.js";

const digest = (value: string): string => value.repeat(64);

describe("Careers authority mapping", () => {
  it("initializes coach-controlled dynasties with coach-career authority", () => {
    expect(careersAuthorityModeForDynasty("coach")).toBe("coach-career");
    expect(careersAuthorityModeForDynasty("program")).toBe("program");
  });
});

function roster(): ProgramRosterView {
  return {
    summary: {
      saveId: "sav_00000000",
      seed: "42",
      worldRevision: 0,
      basketballRevision: 0,
      seasonRevision: 0,
      seasonId: "ssn_00002026",
      seasonYear: 2026,
      day: 88,
      phase: "conference",
      rulesHash: digest("a"),
      authoritativeDigest: digest("b"),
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
      rosterCount: 5
    },
    basketballRevision: 0,
    regulationMinutes: 40,
    players: [
      {
        id: "ply_00000001",
        firstName: "Miles",
        lastName: "Kelly",
        jerseyNumber: "02",
        primaryPosition: "pointGuard",
        secondaryPositions: ["shootingGuard"],
        classYear: "sophomore",
        heightInches: 75,
        weightPounds: 190,
        overall: 84,
        eligibility: "eligible",
        availability: "available",
        canCompete: true
      },
      {
        id: "ply_00000002",
        firstName: "Dylan",
        lastName: "Cardwell",
        jerseyNumber: "04",
        primaryPosition: "center",
        secondaryPositions: [],
        classYear: "junior",
        heightInches: 82,
        weightPounds: 242,
        overall: 82,
        eligibility: "eligible",
        availability: "available",
        canCompete: true
      },
      {
        id: "ply_00000003",
        firstName: "Johni",
        lastName: "Broome",
        jerseyNumber: "44",
        primaryPosition: "powerForward",
        secondaryPositions: ["center"],
        classYear: "senior",
        heightInches: 82,
        weightPounds: 240,
        overall: 89,
        eligibility: "eligible",
        availability: "available",
        canCompete: true
      },
      {
        id: "ply_00000004",
        firstName: "Tahaad",
        lastName: "Pettiford",
        jerseyNumber: "00",
        primaryPosition: "shootingGuard",
        secondaryPositions: ["pointGuard"],
        classYear: "freshman",
        heightInches: 73,
        weightPounds: 175,
        overall: 78,
        eligibility: "eligible",
        availability: "available",
        canCompete: true
      },
      {
        id: "ply_00000005",
        firstName: "Denver",
        lastName: "Jones",
        jerseyNumber: "12",
        primaryPosition: "smallForward",
        secondaryPositions: [],
        classYear: "freshman",
        heightInches: 78,
        weightPounds: 205,
        overall: 76,
        eligibility: "eligible",
        availability: "limited",
        canCompete: true
      }
    ],
    assignments: [
      {
        playerId: "ply_00000001",
        positionMinutes: [{ position: "pointGuard", minutes: 30 }],
        totalMinutes: 30
      },
      {
        playerId: "ply_00000002",
        positionMinutes: [{ position: "center", minutes: 30 }],
        totalMinutes: 30
      },
      {
        playerId: "ply_00000003",
        positionMinutes: [{ position: "powerForward", minutes: 30 }],
        totalMinutes: 30
      },
      {
        playerId: "ply_00000004",
        positionMinutes: [{ position: "shootingGuard", minutes: 30 }],
        totalMinutes: 30
      },
      {
        playerId: "ply_00000005",
        positionMinutes: [{ position: "smallForward", minutes: 30 }],
        totalMinutes: 30
      }
    ]
  };
}

function programs(): ProgramView[] {
  const origin = roster().program;
  return [
    origin,
    {
      ...origin,
      id: "prg_00000099",
      locationName: "Copper Ridge",
      displayName: "Copper Ridge Owls",
      shortName: "Owls",
      arenaId: "arena_00000099",
      arenaName: "The Roost",
      arenaLocation: "Copper Ridge",
      primaryColor: "#243665",
      secondaryColor: "#f2a900"
    }
  ];
}

function view() {
  return careersViewSchema.parse({
    index: {
      schemaVersion: 1,
      simulationVersion: "0.1.0",
      revision: 3,
      day: 88,
      calendar: {
        portal_open_day: 90,
        portal_close_day: 120,
        portal_commitment_deadline: 124,
        enrollment_deadline: 130,
        draft_declaration_deadline: 96,
        draft_withdrawal_deadline: 110,
        draft_day: 140
      },
      controlledProgramId: "prg_00000000",
      authorityMode: "program",
      playerCount: 14,
      programCount: 364
    },
    player: {
      schema_version: 1,
      player_revision: 2,
      player_id: "ply_00000001",
      original_program_id: "prg_00000000",
      current_program_id: "prg_00000000",
      eligibility: {
        remaining_seasons: 2,
        academically_eligible: true,
        transfer_eligible: true,
        draft_test_return_available: true,
        college_eligible: true
      },
      retention_credit: 240,
      portal_state: { state: "not-in-portal" },
      contacts: {},
      offers: {},
      mock_draft: {
        evaluation_id: "evaluation-001",
        player_id: "ply_00000001",
        tier: "first-round",
        board_estimate: 21,
        board_low: 14,
        board_high: 32,
        draft_probability_basis_points: 7_200,
        confidence: 760,
        expected_return_value: 420,
        strengths: ["Passing feel"],
        concerns: ["Finishing through contact"],
        contributions: [
          {
            factor: "production",
            explanation: "Current production supports the projection."
          }
        ]
      },
      mock_draft_history: [],
      draft_state: { state: "college-eligible" },
      history: []
    },
    checkpointSequence: 9
  });
}

describe("Careers renderer boundary and controls", () => {
  it("renders the persisted career file without hidden risk truth", () => {
    const markup = renderToStaticMarkup(
      <CareersReadyView
        message="Authoritative player career loaded."
        onApplyAction={vi.fn()}
        onEvaluateRisk={vi.fn()}
        onRefreshDraft={vi.fn()}
        onSelectPlayer={vi.fn()}
        risk={{
          displayedEstimate: 620,
          displayedLow: 510,
          displayedHigh: 710,
          informationConfidence: 730,
          tier: "high",
          retentionCredit: 240,
          contributions: [
            {
              factor: "role-dissatisfaction",
              explanation: "Playing-time expectations remain unsettled."
            }
          ]
        }}
        roster={roster()}
        selectedPlayerId="ply_00000001"
        view={view()}
      />
    );

    expect(markup).toContain("Roster Retention");
    expect(markup).toContain("Roster decisions");
    expect(markup).toContain("Players under your control");
    expect(markup).toContain("Transfer risk range");
    expect(markup).toContain("Range 51%–71%");
    expect(markup).toContain("exact internal risk");
    expect(markup).toContain("Refresh draft board");
    expect(markup).not.toContain("Projection update unavailable");
    expect(markup).toContain("What can happen next");
    expect(markup).toContain("Hold retention conversation");
    expect(markup).toContain("Test the draft process");
    expect(markup).toContain("Declare permanently");
    expect(markup).toContain('data-window-state="upcoming"');
    expect(markup).not.toContain("Commands not exposed");
    expect(markup).not.toContain("<button disabled");
    expect(markup).toContain('aria-pressed="true"');
    expect(markup).toContain('aria-controls="careers-player-profile"');
    expect(markup).toContain('aria-live="polite"');
    expect(markup).toContain("player-identity--row");
    expect(markup).toContain("player-identity--profile");
    expect(markup).toContain("<small>PG · So.</small>");
    expect(markup).toContain("<small>OVR</small>");
    expect(markup).toContain("Player decision");
    expect(markup).toContain("Not In Portal · 0 active");
    expect(markup).toContain("No active outside offers");
    expect(markup).toContain("Before");
    expect(markup).toContain("After commit");
    expect(markup.indexOf("player-identity--profile")).toBeLessThan(
      markup.indexOf("What can happen next")
    );
    expect(markup).not.toContain("data-offseason-return");
    expect(markup).not.toContain("exactInternalRisk");
    expect(markup).not.toContain("exact_internal_risk");
    expect(markup).not.toContain("647");
  });

  it("returns to a retained offseason review only when that route is published", () => {
    const markup = renderToStaticMarkup(
      <CareersReadyView
        message="Authoritative player career loaded."
        offseasonReviewSeason={2026}
        onApplyAction={vi.fn()}
        onEvaluateRisk={vi.fn()}
        onReturnToOffseasonReview={vi.fn()}
        onSelectPlayer={vi.fn()}
        risk={undefined}
        roster={roster()}
        selectedPlayerId="ply_00000001"
        view={view()}
      />
    );

    expect(markup).toContain('data-offseason-return="available"');
    expect(markup).toContain("2026 review");
    expect(markup).toContain("Player decision");
    expect(markup).toContain("Miles Kelly · Not In Portal · College Eligible");
    expect(markup).toContain("Back to offseason review");
    expect(markup).toContain("2027 season commit");
  });

  it("shows only published portal offers and explains unavailable authority", () => {
    const offerView = view();
    if (offerView.player === undefined) throw new Error("missing player");
    offerView.player.offers["offer-1"] = {
      schema_version: 1,
      id: "offer-1",
      program_id: "prg_00000099",
      player_id: "ply_00000001",
      quoted_terms: {
        schema_version: 1,
        source_quote_id: "quote-1",
        institutional_guarantee: 150_000_00,
        collective_guarantee: 350_000_00,
        estimated_endorsement_opportunity: 200_000_00,
        required_old_program_buyout: 0,
        term_years: 1,
        valid_through_day: 92
      },
      expected_role: "Starting lead guard",
      role_fit: 840,
      system_fit: 790,
      relationship_fit: 720,
      explanation: []
    };
    const markup = renderToStaticMarkup(
      <CareersReadyView
        message="Read-only career record."
        onEvaluateRisk={vi.fn()}
        onSelectPlayer={vi.fn()}
        risk={undefined}
        roster={roster()}
        selectedPlayerId="ply_00000001"
        view={offerView}
      />
    );

    expect(markup).toContain("Not In Portal · 1 published");
    expect(markup).toContain("Starting lead guard · through day 92");
    expect(markup).toContain(
      "player moves are unavailable until the connected dynasty enables both roster and financial decisions"
    );
    expect(markup).toContain('aria-describedby="careers-decisions-authority"');
    expect(markup).toContain('disabled=""');
  });

  it("presents authoritative portal publication and acceptance with program identity", () => {
    const entered = view();
    entered.index.day = 95;
    if (entered.player === undefined) throw new Error("missing player");
    entered.player.portal_state = {
      state: "entered",
      entered_day: 95,
      intent: "intends-to-leave"
    };
    const enteredMarkup = renderToStaticMarkup(
      <CareersReadyView
        message="Portal entry persisted."
        onApplyAction={vi.fn()}
        onEvaluateRisk={vi.fn()}
        onSelectPlayer={vi.fn()}
        programs={programs()}
        risk={undefined}
        roster={roster()}
        selectedPlayerId="ply_00000001"
        view={entered}
      />
    );
    expect(enteredMarkup).toContain("Request market offer");
    expect(enteredMarkup).toContain(
      "Destination program sets and reserves terms"
    );

    const offered = view();
    offered.index.day = 96;
    if (offered.player === undefined) throw new Error("missing player");
    offered.player.portal_state = {
      state: "contactable",
      entered_day: 95,
      intent: "intends-to-leave"
    };
    offered.player.offers["offer-authoritative-1"] = {
      schema_version: 1,
      id: "offer-authoritative-1",
      program_id: "prg_00000099",
      player_id: "ply_00000001",
      quoted_terms: {
        schema_version: 1,
        source_quote_id: "quote-authoritative-1",
        institutional_guarantee: 2_500_000,
        collective_guarantee: 1_000_000,
        estimated_endorsement_opportunity: 500_000,
        required_old_program_buyout: 0,
        term_years: 1,
        valid_through_day: 124
      },
      expected_role: "Rotation pathway",
      role_fit: 800,
      system_fit: 760,
      relationship_fit: 720,
      explanation: []
    };
    const offeredMarkup = renderToStaticMarkup(
      <CareersReadyView
        message="Authoritative offer published."
        onApplyAction={vi.fn()}
        onEvaluateRisk={vi.fn()}
        onSelectPlayer={vi.fn()}
        programs={programs()}
        risk={undefined}
        roster={roster()}
        selectedPlayerId="ply_00000001"
        view={offered}
      />
    );
    expect(offeredMarkup).toContain("North Harbor Breakers");
    expect(offeredMarkup).toContain("Copper Ridge Owls");
    expect(offeredMarkup).toContain('data-program-mark-status="monogram"');
    expect(offeredMarkup).toContain("$35,000 guaranteed");
    expect(offeredMarkup).toContain(
      "quote quote-authoritative-1 through day 124"
    );
    expect(offeredMarkup).toContain("Accept offer");
    expect(offeredMarkup).toContain(
      "No destination or terms are invented at commit"
    );
  });

  it("supports wrapping roster keyboard navigation and Home/End", () => {
    expect(careersRosterNextIndex("ArrowDown", 4, 5)).toBe(0);
    expect(careersRosterNextIndex("ArrowUp", 0, 5)).toBe(4);
    expect(careersRosterNextIndex("Home", 3, 5)).toBe(0);
    expect(careersRosterNextIndex("End", 1, 5)).toBe(4);
    expect(careersRosterNextIndex("ArrowDown", 0, 0)).toBe(0);
  });

  it("derives legal portal and draft actions from persisted state and deadlines", () => {
    const beforePortal = careersDecisionAvailability(view());
    expect(beforePortal).toMatchObject({
      canApplyRetention: true,
      canEnterPortal: false,
      canResolvePortalChoice: false,
      canDeclareTesting: true,
      canDeclareFinal: true
    });

    const portalOpen = view();
    portalOpen.index.day = 95;
    expect(careersDecisionAvailability(portalOpen)).toMatchObject({
      canEnterPortal: true,
      canResolvePortalChoice: true
    });

    const draftTesting = view();
    draftTesting.index.day = 100;
    if (draftTesting.player === undefined) throw new Error("missing player");
    draftTesting.player.draft_state = {
      state: "testing",
      declaration_day: 96,
      preserve_eligibility: true
    };
    expect(careersDecisionAvailability(draftTesting)).toMatchObject({
      canWithdrawFromDraft: true,
      canFinalizeDraftDeclaration: false
    });

    draftTesting.index.day = 111;
    expect(careersDecisionAvailability(draftTesting)).toMatchObject({
      canWithdrawFromDraft: false,
      canFinalizeDraftDeclaration: true
    });

    const portalReturn = view();
    portalReturn.index.day = 100;
    if (portalReturn.player === undefined) throw new Error("missing player");
    portalReturn.player.current_program_id = null;
    portalReturn.player.portal_state = {
      state: "committed",
      program_id: "prg_00000099",
      offer_id: "offer-99",
      committed_day: 99,
      return_possible: true
    };
    expect(careersDecisionAvailability(portalReturn)).toMatchObject({
      canApplyRetention: false,
      canReturnToOriginalProgram: true
    });
  });

  it("renders legal portal commands and explicit command lifecycle states", () => {
    const portalOpen = view();
    portalOpen.index.day = 95;
    const conflictMarkup = renderToStaticMarkup(
      <CareersReadyView
        commandState="conflict"
        message="The persisted checkpoint moved."
        onApplyAction={vi.fn()}
        onEvaluateRisk={vi.fn()}
        onReload={vi.fn()}
        onRefreshDraft={vi.fn()}
        onSelectPlayer={vi.fn()}
        risk={undefined}
        roster={roster()}
        selectedPlayerId="ply_00000001"
        view={portalOpen}
      />
    );

    expect(conflictMarkup).toContain("Resolve player choice");
    expect(conflictMarkup).toContain("Enter transfer portal");
    expect(conflictMarkup).toContain("Reload player decisions");
    expect(conflictMarkup).toContain('data-careers-command-state="conflict"');
    expect(conflictMarkup).toContain('data-command-state="warning"');

    const busyMarkup = renderToStaticMarkup(
      <CareersReadyView
        busy
        commandState="busy"
        message="Committing…"
        onApplyAction={vi.fn()}
        onEvaluateRisk={vi.fn()}
        onRefreshDraft={vi.fn()}
        onSelectPlayer={vi.fn()}
        risk={undefined}
        roster={roster()}
        selectedPlayerId="ply_00000001"
        view={portalOpen}
      />
    );
    expect(busyMarkup).toContain('aria-busy="true"');
    expect(busyMarkup).toContain('data-command-state="pending"');
    expect(busyMarkup).toContain('disabled=""');
  });

  it("reads exactly one authoritative orchestration checkpoint for initialization", async () => {
    const loadOrchestration = vi.fn(async (request: { requestId: string }) => ({
      contractVersion: CONTRACT_VERSION,
      requestId: request.requestId,
      boundary: {
        sequence: 9,
        checkpointDigest: digest("5"),
        previousCheckpointDigest: digest("4"),
        worldRevision: 1,
        seasonRevision: 1,
        seasonId: "ssn_00002026",
        seasonYear: 2026,
        day: 88,
        phase: "conference",
        worldDigest: digest("2"),
        seasonDigest: digest("3"),
        blockers: [
          "recruiting",
          "economy",
          "careers",
          "development",
          "programs",
          "postseason",
          "ai",
          "editor"
        ].map((domain) => ({ domain, reason: "Ready" }))
      }
    }));
    const initializeRecruiting = vi.fn();
    const loadRecruitingBoard = vi.fn();
    const loadEconomy = vi.fn();
    const loadDevelopment = vi.fn();

    await expect(
      loadCareersCheckpoint({
        loadOrchestration,
        initializeRecruiting,
        loadRecruitingBoard,
        loadEconomy,
        loadDevelopment
      } as unknown as Pick<NonNullable<Window["cbb"]>, "loadOrchestration">)
    ).resolves.toBe(digest("5"));

    expect(loadOrchestration).toHaveBeenCalledTimes(1);
    expect(loadOrchestration).toHaveBeenCalledWith({
      contractVersion: CONTRACT_VERSION,
      requestId: expect.stringMatching(
        /^careers-ui-.+-orchestration-checkpoint-\d+$/
      )
    });
    expect(initializeRecruiting).not.toHaveBeenCalled();
    expect(loadRecruitingBoard).not.toHaveBeenCalled();
    expect(loadEconomy).not.toHaveBeenCalled();
    expect(loadDevelopment).not.toHaveBeenCalled();
  });

  it("invalidates stale player loads and admits only one mutation", () => {
    const coordinator = new CareersRequestCoordinator();
    const first = coordinator.begin();
    const second = coordinator.begin();
    expect(coordinator.isCurrent(first)).toBe(false);
    expect(coordinator.isCurrent(second)).toBe(true);
    const mutation = coordinator.beginMutation();
    expect(mutation).toBeTypeOf("number");
    expect(coordinator.beginMutation()).toBeUndefined();
    coordinator.invalidate();
    expect(coordinator.isCurrent(mutation!)).toBe(false);
  });

  it("clears stale risk when the selected player or persisted view changes", () => {
    const initial = createCareersState();
    const accepted = careersReducer(initial, {
      type: "accepted",
      view: view(),
      selectedPlayerId: "ply_00000001",
      message: "loaded"
    });
    const evaluated = careersReducer(accepted, {
      type: "risk",
      risk: {
        displayedEstimate: 620,
        displayedLow: 510,
        displayedHigh: 710,
        informationConfidence: 730,
        tier: "high",
        retentionCredit: 240,
        contributions: []
      },
      message: "evaluated"
    });
    expect(evaluated.risk?.tier).toBe("high");
    const selected = careersReducer(evaluated, {
      type: "selected",
      playerId: "ply_00000002",
      message: "loading"
    });
    expect(selected.risk).toBeUndefined();

    const saved = careersReducer(accepted, {
      type: "accepted",
      view: view(),
      status: "saved",
      message: "committed"
    });
    expect(saved.status).toBe("saved");
    const conflicted = careersReducer(saved, {
      type: "conflict",
      message: "reload"
    });
    expect(conflicted.status).toBe("conflict");
    expect(conflicted.view).toBeDefined();
  });

  it("maps typed failures to stable copy without native detail leakage", () => {
    const raw = "/private/save.sqlite SQL corruption";
    expect(
      careersErrorMessage({
        code: "atomic-authority-unavailable",
        message: raw
      })
    ).toContain("roster and financial decisions");
    expect(
      careersErrorMessage({
        code: "dependency-not-initialized",
        message: raw
      })
    ).toContain("Player decisions are not ready yet");
    expect(careersErrorMessage(new Error(raw))).not.toContain("/private");
    expect(CONTRACT_VERSION).toBe(1);
  });
});
