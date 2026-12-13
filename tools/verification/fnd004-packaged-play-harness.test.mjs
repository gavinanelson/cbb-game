import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

import {
  classifyCaseOutcome,
  fingerprintValue,
  includeSourcePath,
  modeMember,
  packageOutputRelativePath,
  positiveControlMember
} from "./fnd004-packaged-play-harness.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPOSITORY_ROOT = resolve(HERE, "../..");

describe("FND-004 packaged Play harness contract", () => {
  it("maps every assigned mode to the exact reported save and keeps the positive control separate", () => {
    assert.equal(
      modeMember("instant"),
      "reported-play-failure/primary.sqlite.gz"
    );
    assert.equal(
      modeMember("watch"),
      "reported-play-failure/primary.sqlite.gz"
    );
    assert.equal(
      modeMember("liveCoach"),
      "reported-play-failure/primary.sqlite.gz"
    );
    assert.equal(
      positiveControlMember(),
      "regular-season-due-game/mode-instant.sqlite.gz"
    );
    assert.throws(() => modeMember("unknown"), /Unknown FND-004 game mode/);
  });

  it("uses a unique package output instead of the stale default release", () => {
    const output = packageOutputRelativePath(
      "a".repeat(64),
      "producer-20260804t080102003z"
    );
    assert.equal(
      output,
      "release/fnd004-aaaaaaaaaaaaaaaa-producer-20260804t080102003z"
    );
    assert.notEqual(output, "release/mac-arm64");
  });

  it("excludes generated outputs but includes owned source and golden inputs", () => {
    assert.equal(includeSourcePath("apps/desktop/release/mac-arm64/a"), false);
    assert.equal(includeSourcePath("apps/desktop/dist/index.js"), false);
    assert.equal(includeSourcePath("artifacts/acceptance/FND-004/x"), false);
    assert.equal(includeSourcePath("target/release/native.node"), false);
    assert.equal(
      includeSourcePath(
        "packages/test-fixtures/golden/v1/regular-season-due-game/mode-watch.sqlite.gz"
      ),
      true
    );
    assert.equal(
      includeSourcePath("tools/verification/fnd004-packaged-play-harness.mjs"),
      true
    );
  });

  it("passes a defect target only with visible failure evidence and relaunch", () => {
    assert.deepEqual(
      classifyCaseOutcome({
        expectation: "defect-target",
        reachedStartControl: true,
        clickedStartControl: true,
        gameSessionStarted: false,
        visibleFailureRecorded: true,
        relaunchInspected: true
      }),
      {
        harnessVerdict: "PASS",
        productFlowVerdict: "FAIL",
        classification: "CAUGHT_REPORTED_PLAY_FAILURE"
      }
    );
    assert.equal(
      classifyCaseOutcome({
        expectation: "defect-target",
        reachedStartControl: false,
        clickedStartControl: false,
        gameSessionStarted: false,
        visibleFailureRecorded: false,
        relaunchInspected: true
      }).classification,
      "DEFECT_TARGET_FAILURE_NOT_PROVED"
    );
    assert.equal(
      classifyCaseOutcome({
        expectation: "defect-target",
        reachedStartControl: true,
        clickedStartControl: true,
        gameSessionStarted: true,
        visibleFailureRecorded: false,
        relaunchInspected: true
      }).classification,
      "DEFECT_TARGET_UNEXPECTEDLY_STARTED"
    );
    assert.equal(
      classifyCaseOutcome({
        expectation: "defect-target",
        reachedStartControl: true,
        clickedStartControl: true,
        gameSessionStarted: false,
        visibleFailureRecorded: true,
        relaunchInspected: false
      }).classification,
      "RELAUNCH_NOT_PROVED"
    );
  });

  it("requires the separate generated positive control to start a real session", () => {
    assert.deepEqual(
      classifyCaseOutcome({
        expectation: "positive-control",
        reachedStartControl: true,
        clickedStartControl: true,
        gameSessionStarted: true,
        visibleFailureRecorded: false,
        relaunchInspected: true
      }),
      {
        harnessVerdict: "PASS",
        productFlowVerdict: "PASS",
        classification: "POSITIVE_CONTROL_STARTED"
      }
    );
    assert.equal(
      classifyCaseOutcome({
        expectation: "positive-control",
        reachedStartControl: true,
        clickedStartControl: true,
        gameSessionStarted: false,
        visibleFailureRecorded: true,
        relaunchInspected: true
      }).classification,
      "POSITIVE_CONTROL_FAILED"
    );
  });

  it("produces stable domain-separated fingerprints", () => {
    const left = fingerprintValue("domain-a", { z: 1, a: [2, 3] });
    const same = fingerprintValue("domain-a", { a: [2, 3], z: 1 });
    const otherDomain = fingerprintValue("domain-b", { a: [2, 3], z: 1 });
    assert.match(left, /^[a-f0-9]{64}$/);
    assert.equal(left, same);
    assert.notEqual(left, otherDomain);
  });

  it("ships a one-command local-driver scenario with no forbidden browser lookup", async () => {
    const [rootPackageText, scenarioText, harnessText] = await Promise.all([
      readFile(resolve(REPOSITORY_ROOT, "package.json"), "utf8"),
      readFile(
        resolve(REPOSITORY_ROOT, "quality/scenarios/fnd004-packaged-play.json"),
        "utf8"
      ),
      readFile(
        resolve(
          REPOSITORY_ROOT,
          "tools/verification/fnd004-packaged-play-harness.mjs"
        ),
        "utf8"
      )
    ]);
    const rootPackage = JSON.parse(rootPackageText);
    const scenario = JSON.parse(scenarioText);
    assert.equal(
      rootPackage.scripts["test:fnd004:packaged-play"],
      "node tools/verification/fnd004-packaged-play-harness.mjs"
    );
    assert.equal(rootPackage.devDependencies["playwright-core"], "1.62.1");
    assert.equal(scenario.taskId, "FND-004");
    assert.deepEqual(scenario.requiredEvidence, ["R", "P", "C", "A", "F"]);
    assert.equal(scenario.defectTarget.modes.length, 3);
    assert.equal(
      scenario.defectTarget.goldenMember,
      "reported-play-failure/primary.sqlite.gz"
    );
    assert.equal(
      scenario.positiveControl.goldenMember,
      "regular-season-due-game/mode-instant.sqlite.gz"
    );
    assert.doesNotMatch(harnessText, /npm\s+root\s+-g/);
    assert.doesNotMatch(harnessText, /Google Chrome|chromium\.launch\s*\(/);
    assert.doesNotMatch(harnessText, /window\.cbb|__cbb-preview-api/);
    assert.match(
      harnessText,
      /\.live-game-mode-picker label[\s\S]*\.filter\(\{ has: radio \}\)/
    );
    assert.doesNotMatch(
      harnessText,
      /locator:\s*radio,[\s\S]{0,160}step:\s*"choose-mode"/
    );
    assert.doesNotMatch(harnessText, /force:\s*true/);
    assert.match(harnessText, /01-test-harness-contract/);
    assert.match(harnessText, /fnd004-packaged-play-harness\.test\.mjs/);
    assert.match(harnessText, /Loading dynasty control/);
    assert.match(harnessText, /Loading your dynasty/);
    assert.match(harnessText, /\[role="status"\]:visible/);
    assert.doesNotMatch(harnessText, /\/Create your dynasty\/i\.test\(text\)/);
    assert.match(harnessText, /chromium\.connectOverCDP/);
    assert.match(harnessText, /--config\.directories\.output=/);
  });
});
