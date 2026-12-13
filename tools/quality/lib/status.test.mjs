import assert from "node:assert/strict";
import { test } from "node:test";
import { readJson } from "./common.mjs";
import { getStatus, resumeAdvice } from "./status.mjs";

test("status preserves all seven canonical states and reports active work first", async () => {
  const state = await readJson("quality/orchestration-state.json");
  const status = await getStatus();
  assert.equal(status.valid, true);
  assert.equal(status.rows.length, 87);
  const byId = new Map(status.rows.map((row) => [row.taskId, row]));
  assert.equal(byId.get("FND-004").status, "PASS");
  for (const taskId of ["FND-005", "FND-006"]) {
    assert.equal(
      byId.get(taskId).status,
      state.tasks.find((entry) => entry.taskId === taskId).status
    );
  }
  assert.equal(byId.get("LOOP-001").status, "TODO");
  assert.equal(byId.get("LOOP-001").dependencyReady, false);
  const advice = resumeAdvice(status);
  const expectedActive = status.rows.filter((row) =>
    ["IN_PROGRESS", "INTERRUPTED"].includes(row.status)
  );
  if (expectedActive.length > 0) {
    assert.equal(advice.action, "AUDIT_ACTIVE_OR_INTERRUPTED");
    assert.deepEqual(advice.tasks, expectedActive);
  }
});

test("status and resume survive the FND-005 implementation-to-review transition", async () => {
  const registry = await readJson("quality/work-items.json");
  const ledger = await readJson("quality/evidence-ledger.json");
  const liveState = await readJson("quality/orchestration-state.json");
  for (const statusValue of ["IN_PROGRESS", "IN_REVIEW"]) {
    const state = structuredClone(liveState);
    for (const entry of state.tasks) {
      if (["IN_PROGRESS", "INTERRUPTED", "IN_REVIEW"].includes(entry.status)) {
        entry.status = "TODO";
        entry.owner = null;
        entry.reviewer = null;
      }
    }
    const fnd005 = state.tasks.find((entry) => entry.taskId === "FND-005");
    fnd005.status = statusValue;
    fnd005.owner = "/root/fnd005_registry_validator";
    const status = await getStatus({ registry, ledger, state });
    assert.equal(status.valid, true);
    assert.equal(
      status.rows.find((row) => row.taskId === "FND-005").status,
      statusValue
    );
    assert.equal(
      resumeAdvice(status).action,
      statusValue === "IN_PROGRESS"
        ? "AUDIT_ACTIVE_OR_INTERRUPTED"
        : "ASSIGN_INDEPENDENT_REVIEW"
    );
  }
});

test("resume prioritizes independent review, reverify, ready work, then genuine blocks", () => {
  const row = (taskId, status, priority = "P1", dependencyReady = true) => ({
    taskId,
    status,
    priority,
    dependencyReady
  });
  assert.equal(
    resumeAdvice({ valid: true, rows: [row("A", "IN_REVIEW")] }).action,
    "ASSIGN_INDEPENDENT_REVIEW"
  );
  assert.equal(
    resumeAdvice({ valid: true, rows: [row("A", "REVERIFY")] }).action,
    "REVERIFY_SCOPE_INVALIDATED"
  );
  assert.equal(
    resumeAdvice({
      valid: true,
      rows: [row("A", "TODO", "P1"), row("B", "TODO", "P0")]
    }).tasks[0].taskId,
    "B"
  );
  assert.equal(
    resumeAdvice({ valid: true, rows: [row("A", "BLOCKED")] }).action,
    "WAIT_FOR_EXTERNAL_OR_USER_DECISION"
  );
});
