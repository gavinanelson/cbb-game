import {
  extractBacktickCommands,
  extractMarkdownLinks,
  extractRequirementIds,
  parseMarkdownTable
} from "./markdown.mjs";

export const ALLOWED_STATUSES = new Set([
  "Not started",
  "In progress",
  "Blocked",
  "Implemented",
  "Verified"
]);

const EXPECTED_MILESTONES = Array.from(
  { length: 15 },
  (_, index) => `M${index}`
);
const EXPECTED_SCENARIOS = Array.from(
  { length: 25 },
  (_, index) => `AS${String(index + 1).padStart(2, "0")}`
);
const CLAIM_STATUSES = new Set(["Implemented", "Verified"]);
const REQUIRED_VERIFICATION_GATES = new Map([
  [
    "M0",
    [
      "integration",
      "platform:linux",
      "platform:windows",
      "platform:macos",
      "performance",
      "accessibility"
    ]
  ],
  ["M4", ["integration", "performance"]],
  ["M5", ["integration", "accessibility"]],
  ["M12", ["integration", "performance"]],
  [
    "M14",
    [
      "integration",
      "platform:linux",
      "platform:windows",
      "platform:macos",
      "performance",
      "accessibility"
    ]
  ]
]);
const DISQUALIFYING_EVIDENCE = /\b(?:skipped|quarantined|not implemented)\b/i;

export function parseProgressDocument(progressText) {
  const milestoneTable = parseMarkdownTable(
    progressText,
    "## Milestone traceability"
  );
  const scenarioTable = parseMarkdownTable(
    progressText,
    "## Critical acceptance scenarios"
  );
  const evidenceTable = parseMarkdownTable(progressText, "## Evidence log");
  return {
    evidence: evidenceTable.rows.map(({ line, values }) => ({
      artifacts: extractMarkdownLinks(values.Artifacts ?? ""),
      commands: extractBacktickCommands(values.Commands ?? ""),
      date: values.Date ?? "",
      gates: (values["Scope / gates"] ?? "")
        .split(",")
        .map((gate) => gate.trim())
        .filter(Boolean),
      line,
      requirementIds: extractRequirementIds(values["Requirement IDs"] ?? ""),
      result: values["Result and explicit gaps"] ?? ""
    })),
    milestones: parseRequirementRows(milestoneTable.rows, "milestone"),
    scenarios: parseRequirementRows(scenarioTable.rows, "scenario")
  };
}

export function auditTraceability({
  artifactRecords = new Map(),
  markerFindings = [],
  progressText
}) {
  const findings = [];
  let parsed;
  try {
    parsed = parseProgressDocument(progressText);
  } catch (error) {
    return {
      claimIntegrity: "red",
      evidence: [],
      findings: [finding("error", "progress-parse", error.message)],
      releaseReadiness: "red",
      requirements: []
    };
  }
  validateRequirementSet(
    parsed.milestones,
    EXPECTED_MILESTONES,
    "milestone",
    findings
  );
  validateRequirementSet(
    parsed.scenarios,
    EXPECTED_SCENARIOS,
    "acceptance scenario",
    findings
  );
  validateEvidenceRows(parsed.evidence, artifactRecords, findings);
  const requirements = [...parsed.milestones, ...parsed.scenarios];
  const evidenceByRequirement = indexEvidence(parsed.evidence);
  for (const requirement of requirements) {
    if (!ALLOWED_STATUSES.has(requirement.status)) {
      findings.push(
        finding(
          "error",
          "invalid-status",
          `${requirement.id} uses unsupported status "${requirement.status}"`,
          requirement.id,
          requirement.line
        )
      );
      continue;
    }
    if (!CLAIM_STATUSES.has(requirement.status)) {
      continue;
    }
    const supportingRows = (
      evidenceByRequirement.get(requirement.id) ?? []
    ).filter(
      (row) =>
        isDated(row.date) &&
        row.commands.length > 0 &&
        row.artifacts.length > 0 &&
        !DISQUALIFYING_EVIDENCE.test(row.result)
    );
    if (supportingRows.length === 0) {
      findings.push(
        finding(
          "error",
          "claim-without-evidence",
          `${requirement.id} is ${requirement.status} without a dated command and artifact evidence row`,
          requirement.id,
          requirement.line
        )
      );
      continue;
    }
    if (requirement.status === "Verified") {
      validateVerifiedClaim(
        requirement,
        supportingRows,
        artifactRecords,
        findings
      );
    }
  }
  for (const marker of markerFindings) {
    findings.push(
      finding(
        "warning",
        "known-incomplete-marker",
        `${marker.path}:${marker.line} contains ${marker.marker}`,
        undefined,
        marker.line
      )
    );
  }
  if (
    requirements.some(
      ({ id, status }) => id === "M14" && status === "Verified"
    ) &&
    markerFindings.length > 0
  ) {
    findings.push(
      finding(
        "error",
        "verified-with-markers",
        "M14 cannot be Verified while known placeholder, skeleton, TODO, or unverified markers remain",
        "M14"
      )
    );
  }
  const errors = findings.filter(({ severity }) => severity === "error");
  const allReleaseClaimsVerified =
    requirements.length === 40 &&
    requirements.every(({ status }) => status === "Verified");
  return {
    claimIntegrity: errors.length === 0 ? "green" : "red",
    evidence: parsed.evidence,
    findings: sortFindings(findings),
    releaseReadiness:
      errors.length === 0 && allReleaseClaimsVerified ? "green" : "red",
    requirements
  };
}

function parseRequirementRows(rows, kind) {
  return rows.map(({ line, values }) => ({
    evidencePlan: values["Planned tests / required evidence"] ?? "",
    id: values.ID ?? "",
    kind,
    line,
    requirement:
      values[
        kind === "milestone"
          ? "Milestone requirement and gate"
          : "Required scenario"
      ],
    source: values.Source ?? "",
    status: values.Status ?? ""
  }));
}

function validateRequirementSet(requirements, expectedIds, label, findings) {
  const actualIds = requirements.map(({ id }) => id);
  if (requirements.length !== expectedIds.length) {
    findings.push(
      finding(
        "error",
        "requirement-count",
        `Expected ${expectedIds.length} ${label} rows, found ${requirements.length}`
      )
    );
  }
  const duplicates = actualIds.filter(
    (id, index) => actualIds.indexOf(id) !== index
  );
  for (const duplicate of new Set(duplicates)) {
    findings.push(
      finding(
        "error",
        "duplicate-requirement",
        `Duplicate ${label} ${duplicate}`
      )
    );
  }
  const missing = expectedIds.filter((id) => !actualIds.includes(id));
  const unexpected = actualIds.filter((id) => !expectedIds.includes(id));
  for (const id of missing) {
    findings.push(
      finding("error", "missing-requirement", `Missing ${label} ${id}`)
    );
  }
  for (const id of unexpected) {
    findings.push(
      finding("error", "unexpected-requirement", `Unexpected ${label} ${id}`)
    );
  }
}

function validateEvidenceRows(evidence, artifactRecords, findings) {
  for (const row of evidence) {
    if (!isDated(row.date)) {
      findings.push(
        finding(
          "error",
          "invalid-evidence-date",
          `Evidence row ${row.line} lacks an ISO date`,
          undefined,
          row.line
        )
      );
    }
    if (row.requirementIds.length === 0) {
      findings.push(
        finding(
          "error",
          "evidence-without-requirement",
          `Evidence row ${row.line} references no requirement ID`,
          undefined,
          row.line
        )
      );
    }
    if (row.commands.length === 0) {
      findings.push(
        finding(
          "error",
          "evidence-without-command",
          `Evidence row ${row.line} contains no executable command reference`,
          undefined,
          row.line
        )
      );
    }
    if (row.artifacts.length === 0) {
      findings.push(
        finding(
          "error",
          "evidence-without-artifact",
          `Evidence row ${row.line} contains no artifact link`,
          undefined,
          row.line
        )
      );
    }
    for (const artifact of row.artifacts) {
      const record = artifactRecords.get(artifact);
      if (!record?.exists) {
        findings.push(
          finding(
            "error",
            "missing-artifact",
            `Evidence artifact does not exist: ${artifact}`,
            undefined,
            row.line
          )
        );
      }
    }
  }
}

function validateVerifiedClaim(
  requirement,
  evidenceRows,
  artifactRecords,
  findings
) {
  const artifacts = evidenceRows.flatMap((row) => row.artifacts);
  for (const artifact of artifacts) {
    const record = artifactRecords.get(artifact);
    if (!record?.exists || !record.committed) {
      findings.push(
        finding(
          "error",
          "verified-uncommitted-artifact",
          `${requirement.id} cannot be Verified because ${artifact} is missing or uncommitted`,
          requirement.id,
          requirement.line
        )
      );
    }
  }
  const declaredGates = new Set(evidenceRows.flatMap((row) => row.gates));
  const requiredGates = requirement.id.startsWith("AS")
    ? ["integration"]
    : (REQUIRED_VERIFICATION_GATES.get(requirement.id) ?? ["integration"]);
  for (const gate of requiredGates) {
    if (!declaredGates.has(gate)) {
      findings.push(
        finding(
          "error",
          "verified-missing-gate",
          `${requirement.id} cannot be Verified without ${gate} evidence`,
          requirement.id,
          requirement.line
        )
      );
    }
  }
}

function indexEvidence(evidence) {
  const index = new Map();
  for (const row of evidence) {
    for (const id of row.requirementIds) {
      const rows = index.get(id) ?? [];
      rows.push(row);
      index.set(id, rows);
    }
  }
  return index;
}

function isDated(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function finding(severity, code, message, requirementId, line) {
  return {
    code,
    ...(line === undefined ? {} : { line }),
    message,
    ...(requirementId === undefined ? {} : { requirementId }),
    severity
  };
}

function sortFindings(findings) {
  const severityOrder = { error: 0, warning: 1, info: 2 };
  return findings.sort(
    (left, right) =>
      severityOrder[left.severity] - severityOrder[right.severity] ||
      (left.requirementId ?? "").localeCompare(right.requirementId ?? "") ||
      left.code.localeCompare(right.code) ||
      left.message.localeCompare(right.message)
  );
}
