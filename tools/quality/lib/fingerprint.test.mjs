import assert from "node:assert/strict";
import { test } from "node:test";
import {
  deriveBuildFingerprint,
  deriveEvidenceFingerprint
} from "./fingerprint.mjs";

const digest = (character) => character.repeat(64);

test("three identity layers are deterministic and domain separated", () => {
  const sourceFingerprint = digest("a");
  const toolchain = { node: "v24.18.0", platform: "darwin-arm64" };
  const outputs = [{ path: "package.app", sha256: digest("b") }];
  const buildFingerprint = deriveBuildFingerprint({
    sourceFingerprint,
    toolchain,
    outputs
  });
  assert.equal(
    buildFingerprint,
    deriveBuildFingerprint({ sourceFingerprint, toolchain, outputs })
  );
  assert.notEqual(
    buildFingerprint,
    deriveBuildFingerprint({ sourceFingerprint, toolchain, outputs: [] })
  );

  const evidenceInput = {
    buildFingerprint,
    fixture: { path: "fixture.json", sha256: digest("c") },
    scenario: { path: "scenario.json", sha256: digest("d") },
    environment: {
      viewport: "1280x800",
      inputMode: "pointer",
      evidenceSchemaVersion: 2
    }
  };
  const evidenceFingerprint = deriveEvidenceFingerprint(evidenceInput);
  assert.notEqual(sourceFingerprint, buildFingerprint);
  assert.notEqual(buildFingerprint, evidenceFingerprint);
  assert.notEqual(
    evidenceFingerprint,
    deriveEvidenceFingerprint({
      ...evidenceInput,
      environment: { ...evidenceInput.environment, viewport: "1440x900" }
    })
  );
});
