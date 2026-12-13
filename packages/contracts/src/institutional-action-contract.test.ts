import { describe, expect, it } from "vitest";

import {
  applyInstitutionalActionRequestSchema,
  programsCommandSchema
} from "./index.js";

const digest = "a".repeat(64);

const base = {
  contractVersion: 1 as const,
  requestId: "facility-action-001",
  expectedProgramsRevision: 7,
  expectedProgramsDigest: digest,
  expectedProgramsOrchestrationRefsHash: digest,
  expectedEconomyRevision: 5,
  expectedEconomyDigest: digest,
  expectedCheckpointDigest: digest,
  checkpointAction: "continue" as const
};

describe("institutional action contract", () => {
  it("accepts a funded capital project with explicit Economy and Programs CAS witnesses", () => {
    const request = {
      ...base,
      action: {
        action: "start-funded-facility-project" as const,
        authorizationId: "facility-auth-001",
        projectId: "facility-project-001",
        programId: "prg_0001",
        resourceSource: "institutional" as const,
        amount: 250_000_000,
        validThroughDay: 90,
        category: "training-strength" as const,
        targetLevel: 4,
        minimumStageDays: 7
      }
    };

    expect(applyInstitutionalActionRequestSchema.parse(request)).toEqual(
      request
    );
    expect(
      programsCommandSchema.safeParse({
        kind: "apply-institutional-action",
        contractVersion: 1,
        databasePath: "/tmp/cbb.sqlite",
        request
      }).success
    ).toBe(true);
  });

  it("accepts funded maintenance and rejects Collective or non-positive spending", () => {
    const request = {
      ...base,
      action: {
        action: "maintain-funded-facility" as const,
        authorizationId: "facility-maintenance-auth-001",
        maintenanceId: "facility-maintenance-001",
        programId: "prg_0001",
        resourceSource: "operating" as const,
        amount: 12_500_000,
        validThroughDay: 45,
        category: "sports-medicine" as const
      }
    };
    expect(
      applyInstitutionalActionRequestSchema.safeParse(request).success
    ).toBe(true);
    expect(
      applyInstitutionalActionRequestSchema.safeParse({
        ...request,
        action: { ...request.action, resourceSource: "collective" }
      }).success
    ).toBe(false);
    expect(
      applyInstitutionalActionRequestSchema.safeParse({
        ...request,
        action: { ...request.action, amount: 0 }
      }).success
    ).toBe(false);
  });

  it("accepts explicit coach employment, salary, and separation decisions", () => {
    const employment = {
      ...base,
      action: {
        action: "employ-funded-coach" as const,
        authorizationId: "coach-employment-auth-001",
        programId: "prg_0001",
        coachId: "coach_0002",
        contractId: "coach-contract-002",
        resourceSource: "institutional" as const,
        termYears: 4,
        annualSalary: 300_000_000,
        buyout: 450_000_000,
        baselineJobSecurity: 650,
        validThroughDay: 45
      }
    };
    const payment = {
      ...base,
      action: {
        action: "pay-coach-contract-season" as const,
        paymentEventId: "coach-payment-2027",
        employmentAuthorizationId: "coach-employment-auth-001",
        programId: "prg_0001",
        coachId: "coach_0002",
        contractId: "coach-contract-002",
        season: 2027,
        paymentDay: 0
      }
    };
    const separation = {
      ...base,
      action: {
        action: "fire-coach-with-settlement" as const,
        settlementAuthorizationId: "coach-separation-auth-001",
        settlementEventId: "coach-separation-event-001",
        employmentAuthorizationId: "coach-employment-auth-001",
        programId: "prg_0001",
        reason: "Leadership change after the annual review.",
        settlementDay: 32,
        validThroughDay: 40
      }
    };
    expect(
      applyInstitutionalActionRequestSchema.safeParse(employment).success
    ).toBe(true);
    expect(
      applyInstitutionalActionRequestSchema.safeParse(payment).success
    ).toBe(true);
    expect(
      applyInstitutionalActionRequestSchema.safeParse(separation).success
    ).toBe(true);
  });

  it("accepts an exact funded coach-career destination move", () => {
    const acceptance = {
      ...base,
      action: {
        action: "accept-funded-job-offer" as const,
        authorizationId: "destination-employment-auth-001",
        departureAuthorizationId: "departure-employment-auth-001",
        offerId: "career-offer-001",
        destinationProgramId: "prg_0002"
      }
    };
    expect(
      applyInstitutionalActionRequestSchema.safeParse(acceptance).success
    ).toBe(true);
    expect(
      applyInstitutionalActionRequestSchema.safeParse({
        ...acceptance,
        action: { ...acceptance.action, departureAuthorizationId: "" }
      }).success
    ).toBe(false);
  });
});
