import type { EconomyView } from "@cbb/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  buildEconomyAdvanceMarketRequest,
  buildEconomyAgreementProposalRequest,
  buildEconomyBuyoutQuoteRequest,
  buildEconomyCutPlayerRequest,
  buildEconomyEndorsementProposalRequest,
  buildEconomyPayAgreementRequest,
  economyAgreementEligibility,
  economyCommandNoticePresentation,
  economyErrorMessage,
  findAgreementProspect,
  EconomyRequestCoordinator,
  EconomyViewRoute
} from "./economy-view.js";

const digest = "a".repeat(64);
const checkpointDigest = "b".repeat(64);

const economyView: EconomyView = {
  budgets: [
    {
      collective_allocation: 1_750_000_00,
      institutional_allocation: 3_250_000_00,
      recruiting_reserve: 75_000_00,
      retention_reserve: 85_000_00,
      season: 2026
    }
  ],
  capCharges: [],
  cash: {
    collective: 1_850_000_00,
    institutional: 4_200_000_00,
    operating: 760_000_00
  },
  checkpointDigest,
  checkpointSequence: 9,
  currentSeason: 2026,
  digest,
  endorsementMarket: {
    base_annual_potential: 5_100_000_00,
    current_annual_potential: 6_450_000_00,
    drivers: {
      exposure: 740,
      fan_engagement: 780,
      marketing_quality: 690,
      recent_success: 810,
      reputation: 760,
      star_power: 830
    },
    history: [],
    schema_version: 1,
    signed_deals: {
      "deal-social-1": {
        annual_value: 1_150_000_00,
        category: "social-content",
        id: "deal-social-1",
        player_id: "player-malik-hayes",
        portability: "program-market-dependent",
        schema_version: 1,
        signed: true,
        term_years: 2
      }
    }
  },
  agreements: [
    {
      buyout: { basis_points: 5000, clause: "remaining-percent" },
      coach_change_clause: { clause: "none" },
      guaranteed: true,
      history: [],
      id: "agreement-malik-2026",
      liability_suspended_on_transfer: 0,
      paid_year_indices: [],
      player_id: "player-malik-hayes",
      program_id: "program-bay-state",
      schema_version: 1,
      start_season: 2026,
      status: "active",
      terms: {
        collective_annual: [450_000_00, 450_000_00],
        institutional_annual: [850_000_00, 850_000_00]
      }
    },
    {
      buyout: { clause: "none" },
      coach_change_clause: { clause: "none" },
      guaranteed: false,
      history: [],
      id: "agreement-completed",
      liability_suspended_on_transfer: 0,
      paid_year_indices: [0],
      player_id: "player-completed",
      program_id: "program-bay-state",
      schema_version: 1,
      start_season: 2025,
      status: "completed",
      terms: {
        collective_annual: [100_000_00],
        institutional_annual: [200_000_00]
      }
    }
  ],
  liabilities: {
    collective: 850_000_00,
    institutional: 1_600_000_00,
    operating: 0
  },
  programId: "program-bay-state",
  recentLedgerEntries: [
    {
      event_key: "agreement:agreement-malik-2026",
      id: "ledger-agreement-malik",
      narrative: "Recorded the Malik Hayes player obligation.",
      postings: [
        {
          account_id: "institutional-cash",
          amount: 850_000_00,
          side: "credit"
        },
        {
          account_id: "institutional-liability",
          amount: 850_000_00,
          side: "debit"
        }
      ],
      season: 2026
    }
  ],
  revision: 14
};

describe("agreement prospect lookup", () => {
  it("focuses the full class on the exact player and rejects a different result", async () => {
    const prospect = {
      playerId: "prospect-200",
      firstName: "Jay",
      lastName: "Garcia"
    };
    const load = vi
      .fn()
      .mockResolvedValue({ board: { prospects: [prospect] } });
    expect(await findAgreementProspect(load, prospect.playerId)).toEqual(
      prospect
    );
    expect(load.mock.calls[0]?.[0]).toMatchObject({
      query: { desk: "board", focus: prospect.playerId },
      limit: 1
    });
    expect(await findAgreementProspect(load, "missing-player")).toBeUndefined();
  });
});

describe("EconomyRequestCoordinator", () => {
  it("invalidates stale loads and program-switch responses", () => {
    const coordinator = new EconomyRequestCoordinator();
    const firstProgramLoad = coordinator.begin();
    const secondProgramLoad = coordinator.begin();

    expect(coordinator.isCurrent(firstProgramLoad)).toBe(false);
    expect(coordinator.isCurrent(secondProgramLoad)).toBe(true);

    coordinator.invalidate();
    expect(coordinator.isCurrent(secondProgramLoad)).toBe(false);
  });

  it("allows only one financial mutation at a time", () => {
    const coordinator = new EconomyRequestCoordinator();
    const mutation = coordinator.beginMutation();

    expect(mutation).toBeTypeOf("number");
    expect(coordinator.beginMutation()).toBeUndefined();
    if (mutation === undefined) throw new Error("expected a mutation ticket");

    coordinator.finishMutation(mutation);
    expect(coordinator.beginMutation()).toBeTypeOf("number");
  });
});

describe("economy command builders", () => {
  it("derives the current unpaid agreement year from persisted seasons", () => {
    const active = economyView.agreements[0]!;
    expect(economyAgreementEligibility(economyView, active)).toEqual({
      completedYears: 0,
      payable: true,
      paymentAmount: 1_300_000_00,
      paymentReason: "The current-season installment is due now.",
      quoteable: true,
      yearIndex: 0
    });
    expect(
      economyAgreementEligibility(economyView, economyView.agreements[1]!)
    ).toMatchObject({
      payable: false,
      quoteable: false
    });
  });

  it("builds payment, quote, and cut commands with exact view witnesses", () => {
    const agreement = economyView.agreements[0]!;
    expect(
      buildEconomyPayAgreementRequest(economyView, agreement, "pay-1")
    ).toEqual({
      agreementId: agreement.id,
      checkpointAction: "continue",
      contractVersion: 1,
      expectedCheckpointDigest: checkpointDigest,
      expectedDigest: digest,
      expectedRevision: 14,
      requestId: "pay-1",
      yearIndex: 0
    });
    expect(
      buildEconomyBuyoutQuoteRequest(economyView, agreement, "quote-1")
    ).toEqual({
      agreementId: agreement.id,
      completedYears: 0,
      contractVersion: 1,
      expectedCheckpointDigest: checkpointDigest,
      expectedDigest: digest,
      expectedRevision: 14,
      requestId: "quote-1"
    });
    expect(
      buildEconomyCutPlayerRequest(economyView, agreement, "cut-1")
    ).toEqual({
      agreementId: agreement.id,
      checkpointAction: "continue",
      contractVersion: 1,
      expectedCheckpointDigest: checkpointDigest,
      expectedDigest: digest,
      expectedRevision: 14,
      requestId: "cut-1"
    });
  });

  it("creates only explicitly entered roster agreement terms", () => {
    expect(
      buildEconomyAgreementProposalRequest(
        economyView,
        {
          buyout: { basisPoints: 4500, kind: "remaining-percent" },
          collectiveAnnual: 250_000_00,
          coachChange: {
            basisPoints: 2500,
            coachId: "coach-bay-state",
            kind: "set-percent-if-named-coach-leaves"
          },
          guaranteed: true,
          institutionalAnnual: 500_000_00,
          playerId: "player-isaiah-brooks",
          purpose: "retention",
          termYears: 2
        },
        "agreement-isaiah-2026",
        "sign-agreement-1",
        { coachId: "coach-bay-state", displayName: "Avery Morgan" }
      )
    ).toEqual({
      agreement: {
        agreementId: "agreement-isaiah-2026",
        buyout: { basisPoints: 4500, kind: "remaining-percent" },
        coachChangeClause: {
          basisPoints: 2500,
          coachId: "coach-bay-state",
          kind: "set-percent-if-named-coach-leaves"
        },
        collectiveAnnual: [250_000_00, 250_000_00],
        guaranteed: true,
        institutionalAnnual: [500_000_00, 500_000_00],
        playerId: "player-isaiah-brooks",
        programId: economyView.programId,
        startSeason: 2026
      },
      checkpointAction: "continue",
      contractVersion: 1,
      expectedCheckpointDigest: checkpointDigest,
      expectedDigest: digest,
      expectedRevision: 14,
      purpose: "retention",
      requestId: "sign-agreement-1"
    });
  });

  it("rejects a named-coach clause without the controlled coach source entity", () => {
    expect(() =>
      buildEconomyAgreementProposalRequest(
        economyView,
        {
          buyout: { kind: "none" },
          coachChange: {
            coachId: "coach-not-controlled",
            kind: "eliminate-if-named-coach-leaves"
          },
          collectiveAnnual: 100_000_00,
          guaranteed: true,
          institutionalAnnual: 200_000_00,
          playerId: "player-isaiah-brooks",
          purpose: "retention",
          termYears: 1
        },
        "agreement-unsafe-coach",
        "sign-agreement-unsafe-coach",
        { coachId: "coach-bay-state", displayName: "Avery Morgan" }
      )
    ).toThrow("Named-coach protection requires a valid coach identity.");
  });

  it("creates only explicitly entered endorsement terms", () => {
    expect(
      buildEconomyEndorsementProposalRequest(
        economyView,
        {
          annualValue: 125_000_00,
          category: "regional-partnership",
          playerId: "player-malik-hayes",
          portability: "portable-national",
          termYears: 3
        },
        "deal-malik-regional",
        "sign-endorsement-1"
      )
    ).toMatchObject({
      deal: {
        annualValue: 125_000_00,
        category: "regional-partnership",
        dealId: "deal-malik-regional",
        playerId: "player-malik-hayes",
        portability: "portable-national",
        termYears: 3
      },
      expectedRevision: 14,
      programId: economyView.programId,
      requestId: "sign-endorsement-1"
    });
  });

  it("reposts only the six persisted market drivers", () => {
    expect(
      buildEconomyAdvanceMarketRequest(economyView, "market-1")
    ).toMatchObject({
      drivers: {
        exposure: 740,
        fanEngagement: 780,
        marketingQuality: 690,
        recentSuccess: 810,
        reputation: 760,
        starPower: 830
      },
      expectedRevision: 14,
      programId: economyView.programId,
      requestId: "market-1"
    });
  });
});

describe("EconomyViewRoute", () => {
  it("renders payment, native quote inspection, explicit proposals, and blocked boundaries", () => {
    const markup = renderToStaticMarkup(
      <EconomyViewRoute
        initialView={economyView}
        namedCoach={{
          coachId: "coach-bay-state",
          displayName: "Avery Morgan"
        }}
        onOpenSchedule={() => undefined}
        onOpenStaff={() => undefined}
        onOpenTransfers={() => undefined}
        programId={economyView.programId}
      />
    );

    expect(markup).toContain("2026 program finance");
    expect(markup.indexOf("1 due now")).toBeLessThan(
      markup.indexOf("Institutional cash")
    );
    expect(markup).toContain("Institutional cash");
    expect(markup).toContain("Pay current year");
    expect(markup).toContain("1 due now");
    expect(markup).toContain("Review next payment");
    expect(markup).toContain("Review buyout");
    expect(markup).toContain("1 year · 2025");
    expect(markup).not.toContain("1 years");
    expect(markup).not.toContain("Review release at quoted buyout");
    expect(markup).toContain("Proposed obligation");
    expect(markup).toContain("This does not represent an external offer");
    expect(markup).toContain("No offer is synthesized");
    expect(markup).toContain("Coach-change protection");
    expect(markup).toContain("Named coach protection available · Avery Morgan");
    expect(markup).toContain("Complete transfer");
    expect(markup).toContain("Record coach departure");
    expect(markup).toContain("Advance economy season");
    expect(markup).toContain("Choose the destination and player terms");
    expect(markup).toContain("Open Transfer Portal");
    expect(markup).toContain("Open Staff &amp; Contracts");
    expect(markup).toContain("Open Schedule");
  });

  it("maps idle, pending, saved, conflict, and error to accessible command states", () => {
    expect(
      economyCommandNoticePresentation({
        kind: "idle",
        message: "Ready"
      })
    ).toEqual({ label: "Finance update", state: "neutral" });
    expect(
      economyCommandNoticePresentation({
        kind: "pending",
        label: "Scheduled payment",
        message: "Posting"
      })
    ).toEqual({ label: "Scheduled payment", state: "pending" });
    expect(
      economyCommandNoticePresentation({
        kind: "saved",
        label: "Scheduled payment",
        message: "Posted"
      })
    ).toEqual({ label: "Scheduled payment", state: "saved" });
    expect(
      economyCommandNoticePresentation({
        kind: "conflict",
        message: "Reload"
      })
    ).toEqual({ label: "Finances changed", state: "warning" });
    expect(
      economyCommandNoticePresentation({
        kind: "error",
        message: "Retry"
      })
    ).toEqual({ label: "Finance action not completed", state: "error" });
  });
});

describe("economyErrorMessage", () => {
  it("maps boundary codes to safe user-facing copy", () => {
    expect(
      economyErrorMessage({ code: "conflict", message: "raw-native" })
    ).toBe("Finances changed elsewhere. Reload before trying again.");
    expect(
      economyErrorMessage({
        code: "utility-exited",
        message: "private utility details"
      })
    ).not.toContain("private utility details");
  });

  it("never surfaces unknown native error text", () => {
    expect(economyErrorMessage(new Error("sqlite path /private/save.db"))).toBe(
      "That financial action could not be completed. No balances changed."
    );
  });
});
