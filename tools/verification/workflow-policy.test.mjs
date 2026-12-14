import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  auditRepositoryWorkflows,
  auditWorkflowText
} from "./workflow-policy.mjs";

test("repository workflows satisfy the reviewed release policy", async () => {
  const result = await auditRepositoryWorkflows();
  assert.deepEqual(result.files, [
    "ci.yml",
    "package.yml",
    "play-internal.yml"
  ]);
  assert.deepEqual(result.failures, []);
});

test("only main and manual runs build the native package matrix", async () => {
  const workflow = await readFile(
    new URL("../../.github/workflows/package.yml", import.meta.url),
    "utf8"
  );
  const triggers = workflow.split("permissions:")[0];
  assert.doesNotMatch(triggers, /pull_request/);
  assert.match(triggers, /push:\s+branches:\s+- main/);
  assert.match(triggers, /workflow_dispatch:/);
});

test("mutable or unreviewed actions fail closed", () => {
  const failures = auditWorkflowText(
    "other.yml",
    `
permissions:
  contents: read
concurrency:
  cancel-in-progress: true
env:
  NODE_VERSION: 24.18.0
  NPM_VERSION: 11.16.0
  RUST_VERSION: 1.97.1
steps:
  - uses: actions/checkout@v4
  - uses: unknown/example@1111111111111111111111111111111111111111
  - run: npm ci
`
  );
  assert.ok(
    failures.includes(
      "actions/checkout must use an immutable 40-character commit"
    )
  );
  assert.ok(
    failures.includes("unknown/example is not in the reviewed action allowlist")
  );
});

test("privileged triggers, publishing, and shell secret interpolation fail", () => {
  const failures = auditWorkflowText(
    "other.yml",
    `
pull_request_target:
permissions:
  contents: write
concurrency:
  cancel-in-progress: true
env:
  NODE_VERSION: 24.18.0
  NPM_VERSION: 11.16.0
  RUST_VERSION: 1.97.1
steps:
  - run: |
      npm ci
      echo "\${{ secrets.RELEASE_KEY }}"
      electron-builder --publish always
`
  );
  assert.ok(
    failures.includes("pull_request_target is prohibited for repository code")
  );
  assert.ok(
    failures.includes(
      "verification/package workflows may not grant write access"
    )
  );
  assert.ok(
    failures.includes("secrets may not be interpolated into shell commands")
  );
  assert.ok(
    failures.includes(
      "package publication is prohibited in verification workflows"
    )
  );
});

test("Linux routing rejects generic self-hosted machines and missing fork isolation", async () => {
  const ci = await readFile(
    new URL("../../.github/workflows/ci.yml", import.meta.url),
    "utf8"
  );
  for (const changed of [
    ci.replace("runs-on: *linux-runner", "runs-on: self-hosted"),
    ci.replace("!= github.repository", "== github.repository")
  ]) {
    assert.ok(
      auditWorkflowText("ci.yml", changed).some((failure) =>
        failure.includes("Linux jobs must use Sengi")
      )
    );
  }
});

test("Play publication requires verified main and isolated signing", async () => {
  const play = await readFile(
    new URL("../../.github/workflows/play-internal.yml", import.meta.url),
    "utf8"
  );
  for (const change of [
    play.replace("&&", "||"),
    play.replace("environment: play-internal", "# environment: play-internal"),
    play.replaceAll("if: steps.latest.outputs.current == 'true'", ""),
    play + "\n  extra:\n    permissions:\n      id-token: write",
    play.replace("workflow_dispatch:", "push:"),
    play.replace("required: true", "required: false"),
    play.replace("refs/heads/main", "refs/heads/feature"),
    play.replace("inputs.revision == github.sha", "true"),
    play.replace("event=push", "event=pull_request"),
    play.replace("head_sha=$GITHUB_SHA", "head_sha=other"),
    play.replace("== success", "== failure"),
    play.replace(
      "      - name: Require",
      "      - if: false\n        name: Require"
    ),
    play.replace(
      "      - name: Require",
      "      - continue-on-error: true\n        name: Require"
    ),
    play.replace("environment: play-internal", ""),
    play.replace("actions: read", "id-token: write"),
    play.replace("actions: read", "actions: write"),
    play.replace("cancel-in-progress: false", "cancel-in-progress: true")
  ]) {
    assert.ok(auditWorkflowText("play-internal.yml", change).length);
  }
});
