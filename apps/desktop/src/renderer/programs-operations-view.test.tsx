import type {
  EconomyView,
  ProgramsCommandResult,
  ProgramsView
} from "@cbb/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { demoLeaguePrograms } from "./league-view.js";
import {
  BoosterSubmissionNotice,
  buildBoosterSubmitRequest,
  buildInstitutionalOperationsCommand,
  buildProgramsOperationsCommand,
  ProgramsOperationsNotice,
  ProgramsOperationsView,
  programsActionUnavailableReason,
  programsCapitalPlanningSummary,
  programsTabNextIndex,
  readBoosterRequests,
  readFacilityProjects
} from "./programs-operations-view.js";

const program = demoLeaguePrograms[0]!;
const destinationProgram = {
  ...demoLeaguePrograms[1]!,
  id: "program-lakeside",
  displayName: "Lakeside State Admirals",
  shortName: "Lakeside State"
};
const quote = {
  schema_version: 1 as const,
  source_quote_id: "quote-facility-2026",
  source_revision: 14,
  source_state_digest: "d".repeat(64),
  payload_hash: "e".repeat(64),
  amount: 3_500_000_00,
  purpose: "Expand the development analytics center",
  valid_through_day: 118
};

const contract = {
  schema_version: 1 as const,
  id: "contract-coach-2026",
  coach_id: "coach-rivera",
  program_id: program.id,
  start_season: 2026,
  term_years: 5,
  annual_salary_quote: 2_400_000_00,
  buyout_quote: 6_000_000_00,
  baseline_job_security: 680,
  expectations: [
    {
      metric: "wins" as const,
      target: 24,
      promise_weight: 600,
      explanation: "Win at least 24 games during the 2026 season."
    }
  ],
  resource_commitments: [quote],
  status: "active" as const
};

const view: ProgramsView = {
  revision: 14,
  digest: "a".repeat(64),
  orchestrationRefsHash: "b".repeat(64),
  checkpointDigest: "c".repeat(64),
  checkpointSequence: 9,
  season: 2026,
  day: 91,
  mode: "program",
  controlledProgram: {
    schema_version: 1,
    id: program.id,
    region: "Northeast",
    preferred_style: "Motion offense",
    head_coach_id: "coach-rivera",
    active_contract_id: contract.id,
    reputation: {
      historical_prestige: 735,
      momentum: 84,
      donor_confidence: 710,
      institutional_reputation: 760,
      financial_consequence_points: 215
    },
    facilities: {
      analytics: {
        category: "development-analytics",
        level: 6,
        condition: 845,
        annual_operating_cost_quote: 850_000_00
      },
      medicine: {
        category: "sports-medicine",
        level: 7,
        condition: 910,
        annual_operating_cost_quote: 1_050_000_00
      }
    },
    projects: {
      "analytics-expansion": {
        schema_version: 1,
        id: "analytics-expansion",
        program_id: program.id,
        category: "development-analytics",
        from_level: 6,
        target_level: 7,
        stage: "construction",
        authorization: quote,
        stage_started_day: 84,
        minimum_stage_days: 21,
        history: []
      }
    },
    booster_requests: {
      "request-postseason": {
        request: {
          schema_version: 1,
          id: "request-postseason",
          program_id: program.id,
          requesting_coach_id: "coach-rivera",
          requested_amount: 1_250_000_00,
          purpose: "postseason-push",
          coach_credibility: 760,
          fundraising_ability: 82,
          estimated_probability_low_basis_points: 5_500,
          estimated_probability_high_basis_points: 7_500,
          expectation: {
            metric: "postseason-round",
            target: 3,
            promise_weight: 700,
            explanation: "Reach the third national postseason round."
          },
          submitted_day: 82,
          resolution_day: 96
        },
        status: "funded",
        support_quote: {
          ...quote,
          source_quote_id: "quote-postseason-2026",
          amount: 1_000_000_00,
          purpose: "Postseason travel and scouting support"
        },
        resolution: null,
        expectation_outcome: {
          season: 2026,
          met: true,
          job_security_contribution: 40,
          donor_confidence_contribution: 30,
          explanation: "The postseason-round promise was met."
        }
      }
    },
    coach_relationships: { "coach-rivera": 880 },
    external_resource_quotes: [quote],
    season_evaluations: {},
    history: []
  },
  controlledCoach: {
    schema_version: 1,
    id: "coach-rivera",
    current_program_id: program.id,
    abilities: {
      recruiting: 82,
      evaluation: 78,
      development: 88,
      offense: 91,
      defense: 74,
      game_management: 86,
      adaptability: 79,
      motivation_culture: 84,
      fundraising: 82,
      media_management: 76
    },
    reputation: 790,
    donor_reputation: 740,
    preferred_style: "Motion offense",
    preferred_region: "Northeast",
    career_history: []
  },
  controlledContract: contract,
  currentJobSecurity: 742,
  coachIdentities: {
    "coach-rivera": {
      coachId: "coach-rivera",
      displayName: "Elena Rivera",
      firstName: "Elena",
      lastName: "Rivera"
    }
  },
  relevantJobOffers: [
    {
      schema_version: 1,
      id: "offer-lakeside",
      coach_id: "coach-rivera",
      program_id: "program-lakeside",
      contract: {
        ...contract,
        id: "contract-lakeside",
        program_id: "program-lakeside"
      },
      resource_commitment: quote,
      total_fit: 815,
      interest_probability_basis_points: 6_750,
      valid_through_day: 104,
      status: "open",
      factors: []
    }
  ]
};

const appliedResult: ProgramsCommandResult = {
  contractVersion: 1,
  requestId: "programs-submit-1",
  status: "applied",
  idempotentReplay: false,
  programs: view,
  actionResult: { result: "applied" }
};

const economy: EconomyView = {
  agreements: [],
  budgets: [
    {
      collective_allocation: 0,
      institutional_allocation: 20_000_000_00,
      recruiting_reserve: 0,
      retention_reserve: 0,
      season: 2026
    }
  ],
  capCharges: [],
  cash: {
    collective: 0,
    institutional: 10_000_000_00,
    operating: 10_000_000_00
  },
  checkpointDigest: view.checkpointDigest,
  checkpointSequence: view.checkpointSequence,
  currentSeason: view.season,
  digest: "f".repeat(64),
  endorsementMarket: {
    base_annual_potential: 0,
    current_annual_potential: 0,
    drivers: {
      exposure: 0,
      fan_engagement: 0,
      marketing_quality: 0,
      recent_success: 0,
      reputation: 0,
      star_power: 0
    },
    history: [],
    schema_version: 1,
    signed_deals: {}
  },
  liabilities: { collective: 0, institutional: 0, operating: 0 },
  programId: program.id,
  recentLedgerEntries: [],
  revision: 22
};

describe("connected Programs operations view", () => {
  it("summarizes only readable persisted capital and support records", () => {
    expect(programsCapitalPlanningSummary(view)).toEqual({
      annualOperatingCost: 1_900_000_00,
      approvedSupport: 1_000_000_00,
      boosterRequestCount: 1,
      facilityCount: 2,
      lowestCondition: 845,
      pendingBoosterRequests: 0,
      projectAuthorization: 3_500_000_00,
      projectCount: 1,
      readyProjectCount: 0
    });
  });

  it("uses a single wrapping tab stop for the three operations sections", () => {
    expect(programsTabNextIndex("ArrowRight", 2, 3)).toBe(0);
    expect(programsTabNextIndex("ArrowLeft", 0, 3)).toBe(2);
    expect(programsTabNextIndex("Home", 2, 3)).toBe(0);
    expect(programsTabNextIndex("End", 0, 3)).toBe(2);
  });

  it("renders only persisted coach, ability, contract, security, and offer facts", () => {
    const markup = renderToStaticMarkup(
      <ProgramsOperationsView
        program={program}
        programs={[program, destinationProgram]}
        view={view}
      />
    );

    expect(markup).toContain(program.displayName);
    expect(markup).toContain("Elena Rivera");
    expect(markup).toContain("Head coach · basketball staff");
    expect(markup).toContain("Controlled head coach profile");
    expect(markup).toContain("Offense");
    expect(markup).toContain("Offense: 91, Elite");
    expect(markup).toContain("74 / 100");
    expect(markup).toContain("$2,400,000");
    expect(markup).toContain("Win at least 24 games");
    expect(markup).toContain("Lakeside State Admirals");
    expect(markup).toContain("Published job decisions");
    expect(markup).toContain("Program fit");
    expect(markup).toContain("FIT 82, Excellent");
    expect(markup).toContain("67.5%");
    expect(markup).toContain("Program relationship");
    expect(markup).toContain("REL 88, Excellent");
    expect(markup).toContain("Before · current assignment");
    expect(markup).toContain("Selected proposal");
    expect(markup).toContain("After authorized commit");
    expect(markup).toContain("13 days left");
    expect(markup).toContain("67.5% chance of acceptance; no move is promised");
    expect(markup).not.toContain("data-offseason-return");
    expect(markup).toContain('data-coach-role="head-coach"');
    expect(markup).toContain('data-contract-status="active"');
    expect(markup).toContain("Head coach status");
    expect(markup).toContain("Fire head coach");
    expect(markup).toContain("Resolve carousel");
    expect(markup).toContain(
      "This contract is missing the authenticated employment record"
    );
    expect(markup).toContain("This carousel decision cannot be completed yet");
    expect(markup).toMatch(/disabled=""[^>]*>Fire head coach/);
    expect(markup).not.toContain("replacement candidate");
    expect(markup.match(/role="tab"/g)).toHaveLength(4);
    expect(markup.match(/role="tabpanel"/g)).toHaveLength(2);
    expect(markup.match(/tabindex="0"/g)).toHaveLength(2);
  });

  it("publishes an authenticated zero-buyout firing decision without placeholder copy", () => {
    const employmentQuote = {
      ...quote,
      amount: contract.annual_salary_quote,
      purpose: "coach-employment",
      source_quote_id: "coach-employment-auth-2026"
    };
    const zeroBuyoutContract = {
      ...contract,
      buyout_quote: 0,
      resource_commitments: [employmentQuote]
    };
    const zeroBuyoutView: ProgramsView = {
      ...view,
      controlledContract: zeroBuyoutContract
    };
    const markup = renderToStaticMarkup(
      <ProgramsOperationsView
        economy={economy}
        onInstitutionalAction={vi.fn(async () => appliedResult)}
        program={program}
        view={zeroBuyoutView}
      />
    );

    expect(markup).toContain("Review the no-buyout firing decision");
    expect(markup).not.toContain("no-payment atomic path");
    expect(
      markup.match(
        /<input[^>]*placeholder="State the institutional decision"[^>]*>/
      )?.[0]
    ).not.toContain("disabled");
    expect(programsActionUnavailableReason("fire-coach")).toContain(
      "Head coach status"
    );
  });

  it("uses a safe coach label when a legacy view has no identity map", () => {
    const markup = renderToStaticMarkup(
      <ProgramsOperationsView
        program={program}
        view={{ ...view, coachIdentities: undefined }}
      />
    );

    expect(markup).toContain("Coach name unavailable");
    expect(markup).toContain("Head coach · name unavailable");
    expect(markup).not.toContain("<strong>coach-rivera</strong>");
  });

  it("keeps the coach decision linked to a published offseason review", () => {
    const markup = renderToStaticMarkup(
      <ProgramsOperationsView
        offseasonReviewSeason={2026}
        onReturnToOffseasonReview={vi.fn()}
        program={program}
        programs={[program, destinationProgram]}
        view={view}
      />
    );

    expect(markup).toContain('data-offseason-return="available"');
    expect(markup).toContain("2026 review");
    expect(markup).toContain("Coach decision");
    expect(markup).toContain("Elena Rivera · 1 open offer");
    expect(markup).toContain("Back to offseason review");
    expect(markup).toContain("2027 season commit");
  });

  it("reads known facility-project records and withholds unknown shapes", () => {
    const parsed = readFacilityProjects({
      ...view.controlledProgram.projects,
      unsupported: { status: "mystery" }
    });
    expect(parsed.readable).toHaveLength(1);
    expect(parsed.readable[0]).toMatchObject({
      category: "development-analytics",
      fromLevel: 6,
      stage: "construction",
      targetLevel: 7
    });
    expect(parsed.unsupportedCount).toBe(1);

    const markup = renderToStaticMarkup(
      <ProgramsOperationsView
        initialSection="facilities"
        program={program}
        view={view}
      />
    );
    expect(markup).toContain("Development analytics");
    expect(markup).toContain("Sports medicine");
    expect(markup).toContain("$850,000");
    expect(markup).toContain("Construction");
    expect(markup).toContain("6 → 7");
  });

  it("exposes facility gates only for persisted non-terminal projects", () => {
    const pendingMarkup = renderToStaticMarkup(
      <ProgramsOperationsView
        initialSection="facilities"
        onProgramsAction={vi.fn(async () => appliedResult)}
        program={program}
        view={view}
      />
    );
    expect(pendingMarkup).toContain("14 days until the Commissioning gate");
    expect(pendingMarkup).toContain("Advance project");
    expect(pendingMarkup).toMatch(/disabled=""[^>]*>Advance project/);

    const readyView: ProgramsView = { ...view, day: 105 };
    const readyMarkup = renderToStaticMarkup(
      <ProgramsOperationsView
        initialSection="facilities"
        onProgramsAction={vi.fn(async () => appliedResult)}
        program={program}
        view={readyView}
      />
    );
    expect(readyMarkup).toContain("Ready to enter Commissioning");
    expect(readyMarkup).not.toMatch(/disabled=""[^>]*>Advance project/);

    const terminalView: ProgramsView = {
      ...readyView,
      controlledProgram: {
        ...readyView.controlledProgram,
        projects: {
          completed: {
            ...(readyView.controlledProgram.projects[
              "analytics-expansion"
            ] as Record<string, unknown>),
            id: "completed",
            stage: "completed"
          }
        }
      }
    };
    const terminalMarkup = renderToStaticMarkup(
      <ProgramsOperationsView
        initialSection="facilities"
        onProgramsAction={vi.fn(async () => appliedResult)}
        program={program}
        view={terminalView}
      />
    );
    expect(terminalMarkup).toContain("Completed · no legal project transition");
    expect(terminalMarkup).not.toContain("Advance project");
  });

  it("switches an open controlled-coach offer to explicit acceptance in coach-career mode", () => {
    const coachCareerView: ProgramsView = { ...view, mode: "coach-career" };
    const markup = renderToStaticMarkup(
      <ProgramsOperationsView
        onProgramsAction={vi.fn(async () => appliedResult)}
        program={program}
        programs={[program, destinationProgram]}
        view={coachCareerView}
      />
    );
    expect(markup).toContain("Accept job offer");
    expect(markup).toContain(
      "Job acceptance requires a current contract and enough available funds"
    );
    expect(markup).toContain('disabled=""');
    expect(markup).not.toContain("Resolve carousel");
    expect(markup).not.toContain("Head coach status");

    const connected = renderToStaticMarkup(
      <ProgramsOperationsView
        economy={economy}
        onInstitutionalAction={vi.fn(async () => appliedResult)}
        program={program}
        programs={[program, destinationProgram]}
        view={coachCareerView}
      />
    );
    expect(connected).not.toMatch(/disabled=""[^>]*>.*Accept job offer/);
    expect(connected).toContain("Review the move before saving");
  });

  it("builds operations commands with exact Programs revision witnesses", () => {
    expect(
      buildProgramsOperationsCommand({
        action: {
          action: "advance-facility-project",
          action_id: "programs-project-1",
          program_id: program.id,
          project_id: "analytics-expansion"
        },
        view
      })
    ).toEqual({
      action: {
        action: "advance-facility-project",
        action_id: "programs-project-1",
        program_id: program.id,
        project_id: "analytics-expansion"
      },
      checkpointAction: "continue",
      contractVersion: 1,
      expectedCheckpointDigest: "c".repeat(64),
      expectedDigest: "a".repeat(64),
      expectedOrchestrationRefsHash: "b".repeat(64),
      expectedRevision: 14,
      requestId: "programs-project-1"
    });
  });

  it("builds institutional commands with exact Programs, Economy, and checkpoint witnesses", () => {
    expect(
      buildInstitutionalOperationsCommand({
        action: {
          action: "maintain-funded-facility",
          amount: 850_000_00,
          authorizationId: "facility-maintenance-auth-1",
          category: "development-analytics",
          maintenanceId: "facility-maintenance-1",
          programId: program.id,
          resourceSource: "institutional",
          validThroughDay: 121
        },
        economy,
        requestId: "institutional-maintenance-1",
        view
      })
    ).toEqual({
      action: {
        action: "maintain-funded-facility",
        amount: 850_000_00,
        authorizationId: "facility-maintenance-auth-1",
        category: "development-analytics",
        maintenanceId: "facility-maintenance-1",
        programId: program.id,
        resourceSource: "institutional",
        validThroughDay: 121
      },
      checkpointAction: "continue",
      contractVersion: 1,
      expectedCheckpointDigest: view.checkpointDigest,
      expectedEconomyDigest: economy.digest,
      expectedEconomyRevision: economy.revision,
      expectedProgramsDigest: view.digest,
      expectedProgramsOrchestrationRefsHash: view.orchestrationRefsHash,
      expectedProgramsRevision: view.revision,
      requestId: "institutional-maintenance-1"
    });
  });

  it("publishes funded facility controls only with aligned Economy authority", () => {
    const unavailable = renderToStaticMarkup(
      <ProgramsOperationsView
        initialSection="facilities"
        onInstitutionalAction={vi.fn(async () => appliedResult)}
        program={program}
        view={view}
      />
    );
    expect(unavailable).toContain("Load current program and finance data");
    expect(unavailable).toMatch(/disabled=""[^>]*>Fund maintenance/);

    const connected = renderToStaticMarkup(
      <ProgramsOperationsView
        economy={economy}
        initialSection="facilities"
        onInstitutionalAction={vi.fn(async () => appliedResult)}
        program={program}
        view={view}
      />
    );
    expect(connected).toContain("Ready to fund");
    expect(connected).toContain("Fund a facility decision");
    expect(connected).toContain('data-institutional-docket="facility-capital"');
    expect(connected).toContain("Facility record");
    expect(connected).toContain("Funding");
    expect(connected).toContain("Cash before");
    expect(connected).toContain("Cash after");
    expect(connected).toContain("Project funding");
    expect(connected).toContain("Maintenance work order");
    expect(connected).not.toMatch(/disabled=""[^>]*>Fund maintenance/);
  });

  it("publishes a candidate and exact cash witness before a funded hire can be staged", () => {
    const candidate = {
      ...view.controlledCoach!,
      current_program_id: null,
      id: "coach-available-hayes",
      preferred_region: "Southeast",
      preferred_style: "Pressure and pace"
    };
    const vacancyView: ProgramsView = {
      ...view,
      controlledCoach: null,
      controlledContract: null,
      currentJobSecurity: null,
      controlledProgram: {
        ...view.controlledProgram,
        active_contract_id: null,
        head_coach_id: null
      },
      eligibleCoaches: [candidate],
      coachIdentities: {
        ...view.coachIdentities,
        "coach-available-hayes": {
          coachId: "coach-available-hayes",
          displayName: "Marion Hayes",
          firstName: "Marion",
          lastName: "Hayes"
        }
      },
      relevantJobOffers: []
    };
    const markup = renderToStaticMarkup(
      <ProgramsOperationsView
        economy={economy}
        onInstitutionalAction={vi.fn(async () => appliedResult)}
        program={program}
        view={vacancyView}
      />
    );

    expect(markup).toContain('data-institutional-docket="coach-hire"');
    expect(markup).toContain("Coaching search");
    expect(markup).toContain("Selected candidate");
    expect(markup).toContain("Marion Hayes");
    expect(markup).toContain("Coaching candidate");
    expect(markup).not.toContain("coach-available-hayes</option>");
    expect(markup).toContain("Pressure and pace");
    expect(markup).toContain("Institutional cash");
    expect(markup).toContain("First-season debit");
    expect(markup).toContain("Cash after hire");
    expect(markup).toContain("Contract record");
    expect(markup).toContain(
      "Programs, Economy, and the selected candidate are ready for confirmation."
    );
    expect(markup).not.toMatch(/disabled=""[^>]*>Review funded hire/);
  });

  it("announces operations saving, saved, cancellation, and failure", () => {
    const saving = renderToStaticMarkup(
      <ProgramsOperationsNotice
        state={{ kind: "saving", label: "Facility project advancement" }}
      />
    );
    const saved = renderToStaticMarkup(
      <ProgramsOperationsNotice
        state={{
          idempotentReplay: false,
          kind: "saved",
          label: "Facility project advancement"
        }}
      />
    );
    const cancelled = renderToStaticMarkup(
      <ProgramsOperationsNotice
        state={{ kind: "cancelled", label: "Head coach firing" }}
      />
    );
    const error = renderToStaticMarkup(
      <ProgramsOperationsNotice
        state={{ kind: "error", message: "Reload persisted state." }}
      />
    );
    expect(saving).toContain('data-command-state="pending"');
    expect(saved).toContain('data-command-state="saved"');
    expect(cancelled).toContain('data-command-state="warning"');
    expect(error).toContain('role="alert"');
  });

  it("renders persisted booster status, support, promise, and outcome", () => {
    const parsed = readBoosterRequests(view.controlledProgram.booster_requests);
    expect(parsed.unsupportedCount).toBe(0);
    expect(parsed.readable[0]).toMatchObject({
      amount: 1_250_000_00,
      status: "funded",
      supportAmount: 1_000_000_00
    });

    const markup = renderToStaticMarkup(
      <ProgramsOperationsView
        initialSection="boosters"
        program={program}
        view={view}
      />
    );
    expect(markup).toContain("Funded");
    expect(markup).toContain("$1,250,000");
    expect(markup).toContain("$1,000,000");
    expect(markup).toContain("55.0–75.0%");
    expect(markup).toContain("Promise met");
    expect(markup).toContain("Job security +40");
    expect(markup).toContain("4.0★ · Power Contender");
    expect(markup).toContain("Prestige 74, Good");
    expect(markup).toContain("Rising (+84)");
    expect(markup).toContain("postseason");
    expect(markup).toContain("recruiting pull");
    expect(markup).toContain("Request submission unavailable");
    expect(markup).not.toContain("Review request");
  });

  it("shows only real submit controls when a callback is connected", () => {
    const markup = renderToStaticMarkup(
      <ProgramsOperationsView
        initialSection="boosters"
        onSubmitBoosterRequest={vi.fn(async () => appliedResult)}
        program={program}
        view={view}
      />
    );

    expect(markup).toContain("Draft a booster request");
    expect(markup).toContain("Requested dollars");
    expect(markup).toContain("Expectation target");
    expect(markup).toContain("Decision handling");
    expect(markup).toContain("Review request");
    expect(markup).not.toContain("Request submission unavailable");
    expect(markup).toContain("It does not invent approval");
  });

  it("embeds booster operations without repeating the Programs shell", () => {
    const markup = renderToStaticMarkup(
      <ProgramsOperationsView
        embedded
        initialSection="boosters"
        onSubmitBoosterRequest={vi.fn(async () => appliedResult)}
        program={program}
        view={view}
      />
    );

    expect(markup).toContain("Embedded booster operations");
    expect(markup).toContain("Booster request");
    expect(markup).toContain("Submitting records this request");
    expect(markup).not.toContain("Institution operations");
    expect(markup).not.toContain("Program operations sections");
  });

  it("builds the strict command with exact revision witnesses and draft values", () => {
    const request = buildBoosterSubmitRequest({
      boosterRequestId: "booster-test-1",
      draft: {
        checkpointAction: "continue",
        expectation: {
          explanation: "Win 25 games.",
          metric: "wins",
          promiseWeight: 650,
          target: 25
        },
        purpose: "postseason-push",
        requestedAmount: 2_000_000_00,
        resolutionDay: 99
      },
      requestId: "programs-test-1",
      view
    });

    expect(request).toEqual({
      boosterRequestId: "booster-test-1",
      checkpointAction: "continue",
      contractVersion: 1,
      expectation: {
        explanation: "Win 25 games.",
        metric: "wins",
        promiseWeight: 650,
        target: 25
      },
      expectedCheckpointDigest: "c".repeat(64),
      expectedDigest: "a".repeat(64),
      expectedOrchestrationRefsHash: "b".repeat(64),
      expectedRevision: 14,
      purpose: "postseason-push",
      requestId: "programs-test-1",
      requestedAmount: 2_000_000_00,
      resolutionDay: 99
    });
  });

  it("distinguishes saving, applied, replay, cancelled, and error command states", () => {
    const saving = renderToStaticMarkup(
      <BoosterSubmissionNotice state={{ kind: "saving" }} />
    );
    const applied = renderToStaticMarkup(
      <BoosterSubmissionNotice
        state={{
          idempotentReplay: false,
          kind: "applied",
          requestId: "request-1"
        }}
      />
    );
    const replay = renderToStaticMarkup(
      <BoosterSubmissionNotice
        state={{
          idempotentReplay: true,
          kind: "applied",
          requestId: "request-1"
        }}
      />
    );
    const cancelled = renderToStaticMarkup(
      <BoosterSubmissionNotice
        state={{ kind: "cancelled", requestId: "request-1" }}
      />
    );
    const error = renderToStaticMarkup(
      <BoosterSubmissionNotice
        state={{ kind: "error", message: "Revision conflict." }}
      />
    );

    expect(saving).toContain('data-command-state="pending"');
    expect(applied).toContain("Funding remains pending");
    expect(replay).toContain("Request replay verified");
    expect(replay).toContain("was not duplicated");
    expect(cancelled).toContain('data-command-state="warning"');
    expect(error).toContain('role="alert"');
    expect(error).toContain("Revision conflict.");
  });
});
