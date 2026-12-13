import { describe, expect, it } from "vitest";

import { applyProgramsActionRequestSchema } from "./index.js";

const digest = "a".repeat(64);

function request() {
  return {
    contractVersion: 1,
    requestId: "facility-advance-1",
    expectedRevision: 4,
    expectedDigest: digest,
    expectedOrchestrationRefsHash: digest,
    expectedCheckpointDigest: digest,
    checkpointAction: "continue",
    action: {
      action: "advance-facility-project",
      action_id: "facility-advance-1",
      program_id: "prg_00000001",
      project_id: "facility_project_1"
    }
  };
}

describe("public Programs action contract", () => {
  it("accepts only the already-authorized facility advancement shape", () => {
    expect(applyProgramsActionRequestSchema.parse(request())).toEqual(
      request()
    );
  });

  it("requires the durable request and action IDs to match", () => {
    const mismatched = request();
    mismatched.action.action_id = "different-action";
    expect(() => applyProgramsActionRequestSchema.parse(mismatched)).toThrow();
  });

  it.each(["fire-coach", "accept-job-offer", "resolve-carousel-decision"])(
    "keeps unsupported cross-domain action %s outside the public boundary",
    (action) => {
      const unsupported = request() as Record<string, unknown>;
      unsupported.action = {
        action,
        action_id: "facility-advance-1",
        offer_id: "offer_1",
        program_id: "prg_00000001",
        reason: "change"
      };
      expect(() =>
        applyProgramsActionRequestSchema.parse(unsupported)
      ).toThrow();
    }
  );
});
