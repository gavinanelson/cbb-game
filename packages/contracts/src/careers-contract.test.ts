import { describe, expect, it } from "vitest";

import {
  CONTRACT_VERSION,
  applyCareersActionRequestSchema,
  boundaryErrorEnvelopeSchema,
  careersCommandResultSchema,
  careersViewSchema,
  initializeCareersRequestSchema,
  redactedTransferRiskSchema
} from "./index.js";

const digest = (value: string): string => value.repeat(64);

function careersView() {
  return {
    index: {
      schemaVersion: 1,
      simulationVersion: "0.1.0",
      revision: 4,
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
      mock_draft: null,
      mock_draft_history: [],
      draft_state: { state: "college-eligible" },
      history: []
    },
    checkpointSequence: 7
  };
}

describe("Careers v1 contracts", () => {
  it("strictly versions initialization and mock-draft mutation requests", () => {
    expect(
      initializeCareersRequestSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "careers-init-001",
        programId: "prg_00000000",
        authorityMode: "program",
        expectedCheckpointDigest: digest("a"),
        checkpointAction: "continue"
      }).success
    ).toBe(true);
    expect(
      initializeCareersRequestSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "careers-init-001",
        programId: "prg_00000000",
        authorityMode: "program",
        expectedCheckpointDigest: digest("a"),
        checkpointAction: "continue",
        databasePath: "/private/save.sqlite"
      }).success
    ).toBe(false);

    const mutation = {
      contractVersion: CONTRACT_VERSION,
      requestId: "careers-draft-001",
      expectedRevision: 4,
      expectedPlayerRevision: 2,
      checkpointAction: "continue",
      action: {
        action: "update-mock-draft",
        action_id: "careers-draft-001",
        player_id: "ply_00000001",
        evaluation_id: "evaluation-001"
      }
    };
    expect(applyCareersActionRequestSchema.safeParse(mutation).success).toBe(
      true
    );
    expect(
      applyCareersActionRequestSchema.safeParse({
        ...mutation,
        action: { ...mutation.action, action_id: "spoofed-action" }
      }).success
    ).toBe(false);
    expect(
      applyCareersActionRequestSchema.safeParse({
        ...mutation,
        expectedDigest: digest("b")
      }).success
    ).toBe(false);
    expect(
      applyCareersActionRequestSchema.safeParse({
        ...mutation,
        action: {
          ...mutation.action,
          inputs: { current_ability: 1_000 }
        }
      }).success
    ).toBe(false);

    for (const action of [
      {
        action: "publish-portal-offer",
        action_id: "careers-portal-publish-001",
        player_id: "ply_00000001"
      },
      {
        action: "accept-portal-offer",
        action_id: "careers-portal-accept-001",
        player_id: "ply_00000001",
        offer_id: "portal-offer-authoritative-001"
      }
    ]) {
      expect(
        applyCareersActionRequestSchema.safeParse({
          contractVersion: CONTRACT_VERSION,
          requestId: action.action_id,
          expectedRevision: 4,
          expectedPlayerRevision: 2,
          checkpointAction: "continue",
          action
        }).success
      ).toBe(true);
    }
  });

  it("accepts the sharded Careers view while rejecting player hidden truth", () => {
    const view = careersView();
    expect(careersViewSchema.safeParse(view).success).toBe(true);
    expect(
      careersCommandResultSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "careers-load-001",
        status: "loaded",
        idempotentReplay: false,
        careers: view
      }).success
    ).toBe(true);
    expect(
      careersViewSchema.safeParse({
        ...view,
        player: {
          ...view.player,
          exactInternalRisk: 847
        }
      }).success
    ).toBe(false);
    expect(
      careersViewSchema.safeParse({
        ...view,
        player: {
          ...view.player,
          eligibility: {
            ...view.player.eligibility,
            exact_internal_risk: 847
          }
        }
      }).success
    ).toBe(false);
    expect(
      careersViewSchema.safeParse({
        ...view,
        index: {
          ...view.index,
          seed: 42,
          authoritativeDigest: digest("9")
        }
      }).success
    ).toBe(false);
  });

  it("allows only the public transfer-risk range across the renderer boundary", () => {
    const publicRisk = {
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
    };
    expect(redactedTransferRiskSchema.safeParse(publicRisk).success).toBe(true);
    expect(
      redactedTransferRiskSchema.safeParse({
        ...publicRisk,
        exactInternalRisk: 647
      }).success
    ).toBe(false);
    expect(
      redactedTransferRiskSchema.safeParse({
        ...publicRisk,
        exact_internal_risk: 647
      }).success
    ).toBe(false);
    expect(
      redactedTransferRiskSchema.safeParse({
        ...publicRisk,
        contributions: [
          {
            factor: "role-dissatisfaction",
            explanation: "Playing-time expectations remain unsettled.",
            input: 900,
            weight_basis_points: 2_100,
            contribution: 1_890
          }
        ]
      }).success
    ).toBe(false);
  });

  it("carries the stable atomic-authority error as a safe boundary DTO", () => {
    expect(
      boundaryErrorEnvelopeSchema.safeParse({
        errorVersion: 1,
        contractVersion: CONTRACT_VERSION,
        requestId: "careers-portal-001",
        code: "atomic-authority-unavailable",
        message:
          "This decision is unavailable until its Basketball and Economy authorities can commit atomically.",
        retryable: false
      }).success
    ).toBe(true);
  });
});
