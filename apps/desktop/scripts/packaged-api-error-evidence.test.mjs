import assert from "node:assert/strict";
import test from "node:test";

import { describePackagedApiError } from "./packaged-api-error-evidence.mjs";

test("preserves the redacted context-bridge boundary DTO", () => {
  const described = describePackagedApiError({
    name: "SimulationBoundaryError",
    message: "Simulation engine returned an invalid or mismatched result",
    code: "protocol-error",
    envelope: {
      errorVersion: 1,
      contractVersion: 1,
      requestId: "packaged-history-0001",
      code: "protocol-error",
      message: "Simulation engine returned an invalid or mismatched result",
      retryable: false,
      secret: "/private/save/path"
    },
    stack: "/private/save/path"
  });

  assert.deepEqual(described, {
    name: "SimulationBoundaryError",
    message: "Simulation engine returned an invalid or mismatched result",
    code: "protocol-error",
    envelope: {
      errorVersion: 1,
      contractVersion: 1,
      requestId: "packaged-history-0001",
      code: "protocol-error",
      message: "Simulation engine returned an invalid or mismatched result",
      retryable: false
    }
  });
  assert.equal(JSON.stringify(described).includes("/private/save/path"), false);
});

test("keeps bounded schema issues without stringifying unknown objects", () => {
  const described = describePackagedApiError({
    name: "ZodError",
    issues: [
      {
        code: "invalid_format",
        message: "Round ID did not match the public contract",
        path: ["tournament", "bracket", "rounds", 0, "id"],
        receivedSecret: "do-not-copy"
      }
    ]
  });

  assert.equal(
    described.message,
    "Packaged API rejected without a structured message"
  );
  assert.deepEqual(described.issues, [
    {
      code: "invalid_format",
      message: "Round ID did not match the public contract",
      path: ["tournament", "bracket", "rounds", 0, "id"]
    }
  ]);
  assert.notEqual(described.message, "[object Object]");
  assert.equal(JSON.stringify(described).includes("do-not-copy"), false);
});
