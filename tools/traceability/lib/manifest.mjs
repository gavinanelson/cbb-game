export function renderEvidenceMarkdown(manifest) {
  const lines = [
    "# Requirements Evidence Manifest",
    "",
    `- Claim integrity: **${manifest.claimIntegrity.toUpperCase()}**`,
    `- Release readiness: **${manifest.releaseReadiness.toUpperCase()}**`,
    `- Requirements: ${manifest.summary.requirements}`,
    `- Verified: ${manifest.summary.verified}`,
    `- Implemented slices: ${manifest.summary.implemented}`,
    `- Errors: ${manifest.summary.errors}`,
    `- Warnings: ${manifest.summary.warnings}`,
    `- Source digest: \`${manifest.sourceDigest}\``,
    "",
    "## Requirement status",
    "",
    "| ID | Kind | Status | Evidence rows |",
    "|---|---|---|---:|"
  ];
  for (const requirement of manifest.requirements) {
    lines.push(
      `| ${requirement.id} | ${requirement.kind} | ${requirement.status} | ${requirement.evidenceRows} |`
    );
  }
  lines.push(
    "",
    "## Findings",
    "",
    "| Severity | Code | Requirement | Message |",
    "|---|---|---|---|"
  );
  if (manifest.findings.length === 0) {
    lines.push("| info | none | - | No claim-integrity findings. |");
  } else {
    for (const item of manifest.findings) {
      lines.push(
        `| ${item.severity} | ${item.code} | ${item.requirementId ?? "-"} | ${escapeCell(item.message)} |`
      );
    }
  }
  lines.push(
    "",
    "## Remaining release gates",
    "",
    ...manifest.releaseGatesRemaining.map((gate) => `- ${gate}`),
    "",
    "## Toolchain and lockfiles",
    "",
    "| Item | Expected | Observed | SHA-256 |",
    "|---|---|---|---|"
  );
  for (const item of manifest.toolchain) {
    lines.push(
      `| ${item.name} | ${item.expected ?? "-"} | ${item.observed ?? "-"} | ${item.sha256 ?? "-"} |`
    );
  }
  lines.push(
    "",
    "## Evidence artifact hashes",
    "",
    "| Path | Exists | Committed | SHA-256 |",
    "|---|---:|---:|---|"
  );
  for (const artifact of manifest.artifacts) {
    lines.push(
      `| ${escapeCell(artifact.reference)} | ${artifact.exists} | ${artifact.committed} | ${artifact.sha256 ?? "-"} |`
    );
  }
  lines.push(
    "",
    "This manifest audits requirement claims and evidence metadata. It does not",
    "turn incomplete milestones, local fixture tests, or uncommitted artifacts",
    "into release verification.",
    ""
  );
  return lines.join("\n");
}

function escapeCell(value) {
  return String(value).replaceAll("|", "\\|").replaceAll("\n", " ");
}
