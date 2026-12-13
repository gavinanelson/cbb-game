import assert from "node:assert/strict";
import test from "node:test";

import { auditTraceability, parseProgressDocument } from "./auditor.mjs";

test("parses exactly fifteen milestones and twenty-five scenarios", () => {
  const parsed = parseProgressDocument(progressDocument());
  assert.equal(parsed.milestones.length, 15);
  assert.equal(parsed.scenarios.length, 25);
  assert.deepEqual(
    parsed.milestones.map(({ id }) => id),
    Array.from({ length: 15 }, (_, index) => `M${index}`)
  );
  assert.equal(parsed.scenarios.at(-1).id, "AS25");
});

test("rejects unsupported statuses and implemented claims without evidence", () => {
  const invalidStatus = auditTraceability({
    progressText: progressDocument({ milestoneOverrides: { M3: "Done" } })
  });
  assert.equal(invalidStatus.claimIntegrity, "red");
  assert(invalidStatus.findings.some(({ code }) => code === "invalid-status"));

  const missingEvidence = auditTraceability({
    progressText: progressDocument({
      scenarioOverrides: { AS01: "Implemented" }
    })
  });
  assert.equal(missingEvidence.claimIntegrity, "red");
  assert(
    missingEvidence.findings.some(
      ({ code, requirementId }) =>
        code === "claim-without-evidence" && requirementId === "AS01"
    )
  );
});

test("accepts an honest implemented slice but keeps release readiness red", () => {
  const artifactRecords = new Map([
    [
      "../crates/example/tests/scenario.rs",
      {
        committed: false,
        exists: true,
        reference: "../crates/example/tests/scenario.rs",
        sha256: "a".repeat(64)
      }
    ]
  ]);
  const result = auditTraceability({
    artifactRecords,
    progressText: progressDocument({
      evidenceRows: [
        "| 2026-07-29 | AS01 | `cargo test -p example` | [fixture](../crates/example/tests/scenario.rs) | fixture | Isolated fixture passed; integration remains. |"
      ],
      scenarioOverrides: { AS01: "Implemented" }
    })
  });
  assert.equal(result.claimIntegrity, "green");
  assert.equal(result.releaseReadiness, "red");
});

test("verified claims require committed artifacts and declared gates", () => {
  const artifactRecords = new Map([
    [
      "../crates/example/tests/scenario.rs",
      {
        committed: false,
        exists: true,
        reference: "../crates/example/tests/scenario.rs",
        sha256: "b".repeat(64)
      }
    ]
  ]);
  const result = auditTraceability({
    artifactRecords,
    progressText: progressDocument({
      evidenceRows: [
        "| 2026-07-29 | AS01 | `cargo test -p example` | [fixture](../crates/example/tests/scenario.rs) | fixture | Fixture passed. |"
      ],
      scenarioOverrides: { AS01: "Verified" }
    })
  });
  assert.equal(result.claimIntegrity, "red");
  assert(
    result.findings.some(({ code }) => code === "verified-uncommitted-artifact")
  );
  assert(result.findings.some(({ code }) => code === "verified-missing-gate"));
});

test("verified foundation milestones require platform performance and accessibility gates", () => {
  const artifactRecords = new Map([
    [
      "../tools/release/report.json",
      {
        committed: true,
        exists: true,
        reference: "../tools/release/report.json",
        sha256: "d".repeat(64)
      }
    ]
  ]);
  const result = auditTraceability({
    artifactRecords,
    progressText: progressDocument({
      evidenceRows: [
        "| 2026-07-29 | M0 | `npm run verify` | [report](../tools/release/report.json) | integration | Local integration passed. |"
      ],
      milestoneOverrides: { M0: "Verified" }
    })
  });
  const missingGateMessages = result.findings
    .filter(({ code }) => code === "verified-missing-gate")
    .map(({ message }) => message);
  assert(
    missingGateMessages.some((message) => message.includes("platform:windows"))
  );
  assert(
    missingGateMessages.some((message) => message.includes("performance"))
  );
  assert(
    missingGateMessages.some((message) => message.includes("accessibility"))
  );
});

test("known incomplete markers prevent an M14 verified claim", () => {
  const artifactRecords = new Map([
    [
      "../tools/release/report.json",
      {
        committed: true,
        exists: true,
        reference: "../tools/release/report.json",
        sha256: "c".repeat(64)
      }
    ]
  ]);
  const result = auditTraceability({
    artifactRecords,
    markerFindings: [
      { line: 10, marker: "placeholder", path: "apps/desktop/src/App.tsx" }
    ],
    progressText: progressDocument({
      evidenceRows: [
        "| 2026-07-29 | M14 | `npm run verify` | [report](../tools/release/report.json) | integration, platform:linux, platform:windows, platform:macos, performance, accessibility | All release gates passed. |"
      ],
      milestoneOverrides: { M14: "Verified" }
    })
  });
  assert.equal(result.claimIntegrity, "red");
  assert(result.findings.some(({ code }) => code === "verified-with-markers"));
});

function progressDocument({
  evidenceRows = [],
  milestoneOverrides = {},
  scenarioOverrides = {}
} = {}) {
  const lines = [
    "# Traceability",
    "",
    "## Milestone traceability",
    "",
    "| ID | Milestone requirement and gate | Source | Status | Planned tests / required evidence |",
    "|---|---|---|---|---|"
  ];
  for (let index = 0; index < 15; index += 1) {
    const id = `M${index}`;
    lines.push(
      `| ${id} | Milestone ${index} | Source | ${milestoneOverrides[id] ?? "Not started"} | Tests |`
    );
  }
  lines.push(
    "",
    "## Critical acceptance scenarios",
    "",
    "| ID | Required scenario | Status | Planned test / evidence |",
    "|---|---|---|---|"
  );
  for (let index = 1; index <= 25; index += 1) {
    const id = `AS${String(index).padStart(2, "0")}`;
    lines.push(
      `| ${id} | Scenario ${index} | ${scenarioOverrides[id] ?? "Not started"} | Tests |`
    );
  }
  lines.push(
    "",
    "## Evidence log",
    "",
    "| Date | Requirement IDs | Commands | Artifacts | Scope / gates | Result and explicit gaps |",
    "|---|---|---|---|---|---|",
    ...evidenceRows,
    ""
  );
  return lines.join("\n");
}
