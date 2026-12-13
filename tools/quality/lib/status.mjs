import { readJson } from "./common.mjs";
import {
  validateEvidenceLedger,
  validateOrchestrationState,
  validateWorkItems
} from "./validator.mjs";

function dependencyState(item, stateById) {
  const unsatisfied = item.dependencies.filter(
    (dependency) => stateById.get(dependency)?.status !== "PASS"
  );
  return { ready: unsatisfied.length === 0, unsatisfied };
}

export async function getStatus(options = {}) {
  const registry =
    options.registry ?? (await readJson("quality/work-items.json"));
  const state =
    options.state ?? (await readJson("quality/orchestration-state.json"));
  const ledger =
    options.ledger ?? (await readJson("quality/evidence-ledger.json"));
  const registryResult = validateWorkItems(registry);
  const ledgerResult = await validateEvidenceLedger(ledger, registry);
  const stateResult = validateOrchestrationState(state, registry, ledger);
  if (!registryResult.valid || !ledgerResult.valid || !stateResult.valid) {
    return {
      valid: false,
      issues: [
        ...registryResult.issues,
        ...ledgerResult.issues,
        ...stateResult.issues
      ]
    };
  }
  const rows = registry.workItems.map((item) => {
    const taskState = stateResult.stateById.get(item.id);
    const dependency = dependencyState(item, stateResult.stateById);
    return {
      taskId: item.id,
      priority: item.priority,
      status: taskState.status,
      owner: taskState.owner,
      reviewer: taskState.reviewer,
      evidenceCurrency: taskState.evidenceCurrency,
      dependencyReady: dependency.ready,
      unsatisfiedDependencies: dependency.unsatisfied,
      exactNextAction: taskState.exactNextAction
    };
  });
  return { valid: true, generatedAt: new Date().toISOString(), rows };
}

export function resumeAdvice(status) {
  if (!status.valid) {
    return {
      valid: false,
      action: "REPAIR_MACHINE_STATE",
      issues: status.issues
    };
  }
  const activeAudit = status.rows.filter((row) =>
    ["IN_PROGRESS", "INTERRUPTED"].includes(row.status)
  );
  if (activeAudit.length > 0) {
    return {
      valid: true,
      action: "AUDIT_ACTIVE_OR_INTERRUPTED",
      tasks: activeAudit,
      rationale:
        "Existing IN_PROGRESS or INTERRUPTED ownership must be audited before unrelated work."
    };
  }
  const reviews = status.rows.filter((row) => row.status === "IN_REVIEW");
  if (reviews.length > 0) {
    return {
      valid: true,
      action: "ASSIGN_INDEPENDENT_REVIEW",
      tasks: reviews,
      rationale:
        "Implementation evidence exists but a different reviewer has not certified it."
    };
  }
  const reverify = status.rows.filter(
    (row) => row.status === "REVERIFY" && row.dependencyReady
  );
  if (reverify.length > 0) {
    return {
      valid: true,
      action: "REVERIFY_SCOPE_INVALIDATED",
      tasks: reverify,
      rationale:
        "Historical evidence cannot certify the changed owned/dependent scope."
    };
  }
  const ready = status.rows.filter(
    (row) => row.status === "TODO" && row.dependencyReady
  );
  if (ready.length > 0) {
    const highestPriority = ready.some((row) => row.priority === "P0")
      ? "P0"
      : "P1";
    return {
      valid: true,
      action: "START_DEPENDENCY_READY",
      tasks: ready.filter((row) => row.priority === highestPriority),
      rationale: `These ${highestPriority} tasks have satisfied dependencies.`
    };
  }
  const blocked = status.rows.filter((row) => row.status === "BLOCKED");
  if (blocked.length > 0) {
    return {
      valid: true,
      action: "WAIT_FOR_EXTERNAL_OR_USER_DECISION",
      tasks: blocked,
      rationale:
        "Only genuine external dependencies or required user decisions may remain BLOCKED."
    };
  }
  return { valid: true, action: "NO_DEPENDENCY_READY_WORK", tasks: [] };
}

export function formatStatusTable(status) {
  if (!status.valid) return JSON.stringify(status, null, 2);
  const header = ["TASK", "PRI", "STATUS", "DEPS", "OWNER", "REVIEWER"];
  const rows = status.rows.map((row) => [
    row.taskId,
    row.priority,
    row.status,
    row.dependencyReady ? "ready" : row.unsatisfiedDependencies.join(","),
    row.owner ?? "—",
    row.reviewer ?? "—"
  ]);
  const widths = header.map((value, index) =>
    Math.max(value.length, ...rows.map((row) => String(row[index]).length))
  );
  const line = (row) =>
    row.map((value, index) => String(value).padEnd(widths[index])).join("  ");
  return [line(header), ...rows.map(line)].join("\n");
}
