import { lstat, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import Ajv2020 from "ajv/dist/2020.js";
import {
  REPO_ROOT,
  SHA256_PATTERN,
  isPlainObject,
  readJson,
  relativeRepoPath,
  resolveRepoPath,
  sha256File,
  treeDigest,
  unique
} from "./common.mjs";
import { EVIDENCE_CODES, REASON_CODES, TASK_STATES } from "./reason-codes.mjs";
import {
  deriveBuildFingerprint,
  deriveEvidenceFingerprint,
  sourceFingerprint
} from "./fingerprint.mjs";

const MANIFEST_DIGEST_KINDS = new Map([
  ["file-sha256", "file"],
  ["tree-sha256", "directory"]
]);
const LEDGER_DIGEST_KINDS = new Map([
  ...MANIFEST_DIGEST_KINDS,
  ["legacy-fnd001-tree-sha256", "directory"],
  ["fnd004-tree-sha256", "directory"]
]);
export const INPUT_MODE_COMPATIBILITY = Object.freeze([
  Object.freeze({
    executionClass: "non-ui-command",
    modes: Object.freeze(["non-ui-command"])
  }),
  Object.freeze({
    executionClass: "packaged-visible-control",
    modes: Object.freeze([
      "packaged-visible-control",
      "CDP physical pointer events at visible element coordinates",
      "cdp-physical-pointer-to-visible-electron-controls",
      "playwright-visible-control-over-packaged-electron-cdp"
    ])
  }),
  Object.freeze({
    executionClass: "browser-dev-diagnostic",
    modes: Object.freeze([
      "browser-dev-diagnostic",
      "visible-controls",
      "keyboard-visible-controls",
      "t3-visible-controls",
      "playwright-visible-control-over-electron-cdp"
    ])
  })
]);
const INPUT_MODE_CLASS = new Map(
  INPUT_MODE_COMPATIBILITY.flatMap((entry) =>
    entry.modes.map((mode) => [mode, entry.executionClass])
  )
);
const DIRECT_CALL_COUNT_FIELDS = Object.freeze([
  "directMutationCalls",
  "directStateInjections",
  "directNativeCommandCalls",
  "shortcutCalls"
]);
const SCHEMA_FILES = Object.freeze({
  "work-items": "quality/schemas/work-items.schema.json",
  "orchestration-state": "quality/schemas/orchestration-state.schema.json",
  "evidence-ledger": "quality/schemas/evidence-ledger.schema.json",
  "interaction-inventory": "quality/schemas/interaction-inventory.schema.json",
  "evidence-manifest": "quality/schemas/evidence-manifest.schema.json"
});
let compiledSchemasPromise;

function issue(code, path_, message) {
  return { code, path: path_, message };
}

function hasString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function hasSha(value) {
  return typeof value === "string" && SHA256_PATTERN.test(value);
}

function passResult(subject, extra = {}) {
  return {
    subject,
    valid: true,
    reasonCodes: [REASON_CODES.ACCEPTED],
    issues: [],
    ...extra
  };
}

function failResult(subject, issues, extra = {}) {
  return {
    subject,
    valid: false,
    reasonCodes: unique(issues.map((entry) => entry.code)),
    issues,
    ...extra
  };
}

export function validateInputModeContract(environment, actionTrace) {
  const environmentMode = environment?.inputMode;
  const actionMode = actionTrace?.inputMode;
  const environmentClass = INPUT_MODE_CLASS.get(environmentMode);
  const actionClass = INPUT_MODE_CLASS.get(actionMode);
  const nonzeroCounts = [];
  for (const [sourceName, source] of [
    ["environment", environment],
    ["uiActionTrace", actionTrace]
  ]) {
    for (const field of DIRECT_CALL_COUNT_FIELDS) {
      if (source && field in source && source[field] !== 0) {
        nonzeroCounts.push(`${sourceName}.${field}`);
      }
    }
  }
  const sharedCountMismatches = DIRECT_CALL_COUNT_FIELDS.filter(
    (field) =>
      environment &&
      actionTrace &&
      field in environment &&
      field in actionTrace &&
      environment[field] !== actionTrace[field]
  );
  const valid =
    Boolean(environmentClass) &&
    Boolean(actionClass) &&
    environmentClass === actionClass &&
    nonzeroCounts.length === 0 &&
    sharedCountMismatches.length === 0;
  return {
    valid,
    environmentMode,
    actionMode,
    environmentClass: environmentClass ?? null,
    actionClass: actionClass ?? null,
    nonzeroCounts,
    sharedCountMismatches
  };
}

function isInside(root, candidate) {
  return candidate === root || candidate.startsWith(`${root}${path.sep}`);
}

function isCanonicalRelativePath(candidate) {
  return (
    hasString(candidate) &&
    !path.isAbsolute(candidate) &&
    !candidate.includes("\\") &&
    !candidate.includes("\0") &&
    path.posix.normalize(candidate) === candidate &&
    candidate !== "." &&
    !candidate.startsWith("../")
  );
}

export async function resolveContainedPath(root, candidate, expectedType) {
  if (!isCanonicalRelativePath(candidate)) {
    return {
      valid: false,
      code: REASON_CODES.MANIFEST_PATH_INVALID,
      message: "Path must be a canonical repository-relative path."
    };
  }
  let realRoot;
  let realCandidate;
  try {
    realRoot = await realpath(root);
    realCandidate = await realpath(path.resolve(root, candidate));
  } catch {
    return {
      valid: false,
      code: REASON_CODES.EVIDENCE_FILE_MISSING,
      message: "Registered path is missing or unreadable."
    };
  }
  if (!isInside(realRoot, realCandidate)) {
    return {
      valid: false,
      code: REASON_CODES.MANIFEST_PATH_INVALID,
      message: "Resolved path escapes its allowed root."
    };
  }
  try {
    const metadata = await lstat(realCandidate);
    if (
      (expectedType === "file" && !metadata.isFile()) ||
      (expectedType === "directory" && !metadata.isDirectory())
    ) {
      return {
        valid: false,
        code: REASON_CODES.MANIFEST_PATH_INVALID,
        message: `Registered path is not a ${expectedType}.`
      };
    }
  } catch {
    return {
      valid: false,
      code: REASON_CODES.EVIDENCE_FILE_MISSING,
      message: "Registered path is missing or unreadable."
    };
  }
  return { valid: true, path: realCandidate };
}

async function digestContainedPath(root, candidate, digestKind, kinds) {
  const expectedType = kinds.get(digestKind);
  if (!expectedType) {
    return {
      valid: false,
      code: REASON_CODES.PACKAGE_DIGEST_MISSING,
      message: `Unsupported digest kind ${String(digestKind)}.`
    };
  }
  const resolved = await resolveContainedPath(root, candidate, expectedType);
  if (!resolved.valid) return resolved;
  try {
    const sha256 =
      expectedType === "directory"
        ? (await treeDigest(resolved.path, digestKind)).sha256
        : await sha256File(resolved.path);
    return { valid: true, path: resolved.path, sha256 };
  } catch {
    return {
      valid: false,
      code: REASON_CODES.EVIDENCE_FILE_MISSING,
      message: "Registered path could not be hashed."
    };
  }
}

async function compiledSchemas() {
  compiledSchemasPromise ??= (async () => {
    const ajv = new Ajv2020({
      allErrors: true,
      strict: false,
      validateFormats: false
    });
    const validators = new Map();
    for (const [name, schemaPath] of Object.entries(SCHEMA_FILES)) {
      validators.set(name, ajv.compile(await readJson(schemaPath)));
    }
    return validators;
  })();
  return compiledSchemasPromise;
}

async function validateWithSchema(name, value) {
  try {
    const validator = (await compiledSchemas()).get(name);
    const valid = validator(value);
    if (valid) return passResult(`schema:${name}`);
    return failResult(
      `schema:${name}`,
      (validator.errors ?? []).map((error) =>
        issue(
          REASON_CODES.SCHEMA_VALIDATION_FAILED,
          `${name}${error.instancePath || "$"}`,
          error.message ?? "Schema validation failed."
        )
      )
    );
  } catch (error) {
    return failResult(`schema:${name}`, [
      issue(
        REASON_CODES.SCHEMA_VALIDATION_FAILED,
        SCHEMA_FILES[name] ?? name,
        `Schema could not be compiled or applied: ${error.message}`
      )
    ]);
  }
}

function detectCycles(itemsById) {
  const visiting = new Set();
  const visited = new Set();
  const cycles = [];
  const visit = (taskId, trail) => {
    if (visiting.has(taskId)) {
      cycles.push([...trail, taskId]);
      return;
    }
    if (visited.has(taskId)) return;
    visiting.add(taskId);
    const item = itemsById.get(taskId);
    for (const dependency of item?.dependencies ?? []) {
      if (itemsById.has(dependency)) visit(dependency, [...trail, taskId]);
    }
    visiting.delete(taskId);
    visited.add(taskId);
  };
  for (const taskId of itemsById.keys()) visit(taskId, []);
  return cycles;
}

export function validateWorkItems(registry) {
  const issues = [];
  if (
    !isPlainObject(registry) ||
    registry.schemaVersion !== 2 ||
    !Array.isArray(registry.workItems)
  ) {
    return failResult("work-items", [
      issue(
        REASON_CODES.REGISTRY_SCHEMA_INVALID,
        "$",
        "Expected schemaVersion 2 and workItems array."
      )
    ]);
  }
  if (registry.canonicalTaskCount !== 87 || registry.workItems.length !== 87) {
    issues.push(
      issue(
        REASON_CODES.REGISTRY_TASK_MISSING,
        "$.workItems",
        `Canonical registry must contain exactly 87 tasks; found ${registry.workItems.length}.`
      )
    );
  }
  const itemsById = new Map();
  registry.workItems.forEach((item, index) => {
    const itemPath = `$.workItems[${index}]`;
    if (
      !isPlainObject(item) ||
      !hasString(item.id) ||
      !["P0", "P1"].includes(item.priority) ||
      !Array.isArray(item.dependencies) ||
      !Array.isArray(item.requiredEvidence) ||
      !Array.isArray(item.acceptanceScenarios) ||
      item.acceptanceScenarios.length === 0 ||
      !isPlainObject(item.scope) ||
      !Array.isArray(item.scope.owned) ||
      item.scope.owned.length === 0 ||
      !Array.isArray(item.scope.dependent)
    ) {
      issues.push(
        issue(
          REASON_CODES.REGISTRY_SCHEMA_INVALID,
          itemPath,
          "Task registry entry is incomplete."
        )
      );
      return;
    }
    if (itemsById.has(item.id)) {
      issues.push(
        issue(
          REASON_CODES.REGISTRY_TASK_DUPLICATE,
          `${itemPath}.id`,
          `Duplicate task ${item.id}.`
        )
      );
    }
    if (item.requiredEvidence.some((code) => !EVIDENCE_CODES.includes(code))) {
      issues.push(
        issue(
          REASON_CODES.REGISTRY_SCHEMA_INVALID,
          `${itemPath}.requiredEvidence`,
          `Task ${item.id} has an unknown evidence code.`
        )
      );
    }
    itemsById.set(item.id, item);
  });
  for (const [taskId, item] of itemsById) {
    for (const dependency of item.dependencies) {
      if (!itemsById.has(dependency)) {
        issues.push(
          issue(
            REASON_CODES.REGISTRY_DEPENDENCY_UNKNOWN,
            `$.workItems.${taskId}.dependencies`,
            `Unknown dependency ${dependency}.`
          )
        );
      }
    }
  }
  for (const cycle of detectCycles(itemsById)) {
    issues.push(
      issue(
        REASON_CODES.REGISTRY_DEPENDENCY_CYCLE,
        "$.workItems",
        cycle.join(" -> ")
      )
    );
  }
  return issues.length === 0
    ? passResult("work-items", { taskCount: itemsById.size, itemsById })
    : failResult("work-items", issues, {
        taskCount: itemsById.size,
        itemsById
      });
}

export function validateOrchestrationState(state, registry, ledger) {
  const issues = [];
  const registryResult = validateWorkItems(registry);
  if (!registryResult.valid)
    return failResult("orchestration-state", registryResult.issues);
  if (
    !isPlainObject(state) ||
    state.schemaVersion !== 2 ||
    !Array.isArray(state.tasks)
  ) {
    return failResult("orchestration-state", [
      issue(
        REASON_CODES.STATE_SCHEMA_INVALID,
        "$",
        "Expected schemaVersion 2 and tasks array."
      )
    ]);
  }
  const stateById = new Map();
  state.tasks.forEach((entry, index) => {
    const entryPath = `$.tasks[${index}]`;
    if (
      !isPlainObject(entry) ||
      !hasString(entry.taskId) ||
      !TASK_STATES.includes(entry.status)
    ) {
      issues.push(
        issue(
          REASON_CODES.STATE_STATUS_INVALID,
          entryPath,
          "Invalid task state entry."
        )
      );
      return;
    }
    if (stateById.has(entry.taskId)) {
      issues.push(
        issue(
          REASON_CODES.STATE_TASK_SET_MISMATCH,
          entryPath,
          "Duplicate task state."
        )
      );
    }
    stateById.set(entry.taskId, entry);
  });
  const registryIds = [...registryResult.itemsById.keys()].sort();
  const stateIds = [...stateById.keys()].sort();
  if (JSON.stringify(registryIds) !== JSON.stringify(stateIds)) {
    issues.push(
      issue(
        REASON_CODES.STATE_TASK_SET_MISMATCH,
        "$.tasks",
        "State task IDs must exactly match the immutable task registry."
      )
    );
  }
  const acceptedLedgerIds = new Set(
    (ledger?.entries ?? [])
      .filter(
        (entry) =>
          entry.verdict === "PASS" && entry.evidenceCurrency === "CURRENT"
      )
      .map((entry) => entry.ledgerId)
  );
  for (const [taskId, entry] of stateById) {
    const item = registryResult.itemsById.get(taskId);
    if (!item) continue;
    if (
      ["IN_PROGRESS", "INTERRUPTED", "IN_REVIEW"].includes(entry.status) &&
      !hasString(entry.owner)
    ) {
      issues.push(
        issue(
          REASON_CODES.STATE_SCHEMA_INVALID,
          `$.tasks.${taskId}.owner`,
          `${entry.status} requires an owner.`
        )
      );
    }
    if (entry.status === "BLOCKED" && !hasString(entry.blockedReason)) {
      issues.push(
        issue(
          REASON_CODES.STATE_SCHEMA_INVALID,
          `$.tasks.${taskId}.blockedReason`,
          "BLOCKED requires an external/user-decision reason."
        )
      );
    }
    if (
      entry.status === "REVERIFY" &&
      entry.evidenceCurrency !== "SCOPE_INVALIDATED"
    ) {
      issues.push(
        issue(
          REASON_CODES.SCOPE_INVALIDATED,
          `$.tasks.${taskId}.evidenceCurrency`,
          "REVERIFY must declare scope-invalidated evidence."
        )
      );
    }
    if (entry.status === "PASS") {
      for (const dependency of item.dependencies) {
        if (stateById.get(dependency)?.status !== "PASS") {
          issues.push(
            issue(
              REASON_CODES.STATE_DEPENDENCY_UNSATISFIED,
              `$.tasks.${taskId}`,
              `PASS task ${taskId} depends on non-PASS ${dependency}.`
            )
          );
        }
      }
      if (
        !hasString(entry.currentEvidenceLedgerId) ||
        !acceptedLedgerIds.has(entry.currentEvidenceLedgerId)
      ) {
        issues.push(
          issue(
            REASON_CODES.REGISTRY_IMMUTABLE_ENTRY_MISSING,
            `$.tasks.${taskId}.currentEvidenceLedgerId`,
            "PASS requires one current immutable accepted ledger entry."
          )
        );
      }
      if (entry.evidenceCurrency !== "CURRENT") {
        issues.push(
          issue(
            REASON_CODES.EVIDENCE_STALE,
            `$.tasks.${taskId}.evidenceCurrency`,
            "PASS evidence must be CURRENT."
          )
        );
      }
    }
  }
  return issues.length === 0
    ? passResult("orchestration-state", { stateById })
    : failResult("orchestration-state", issues, { stateById });
}

async function pathExists(filePath) {
  try {
    await lstat(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function validateEvidenceLedger(ledger, registry, options = {}) {
  const issues = [];
  const registryResult = validateWorkItems(registry);
  if (!registryResult.valid)
    return failResult("evidence-ledger", registryResult.issues);
  if (
    !isPlainObject(ledger) ||
    ledger.schemaVersion !== 2 ||
    !Array.isArray(ledger.entries)
  ) {
    return failResult("evidence-ledger", [
      issue(
        REASON_CODES.EVIDENCE_LEDGER_INVALID,
        "$",
        "Expected schemaVersion 2 and entries array."
      )
    ]);
  }
  const entriesById = new Map();
  const entriesByTask = new Map();
  for (const [index, entry] of ledger.entries.entries()) {
    const entryPath = `$.entries[${index}]`;
    if (
      !isPlainObject(entry) ||
      !hasString(entry.ledgerId) ||
      !registryResult.itemsById.has(entry.taskId) ||
      entry.immutable !== true ||
      entry.verdict !== "PASS" ||
      entry.evidenceCurrency !== "CURRENT" ||
      !Array.isArray(entry.supportingManifests) ||
      entry.supportingManifests.length < 2 ||
      !isPlainObject(entry.package) ||
      !hasString(entry.package.path) ||
      !LEDGER_DIGEST_KINDS.has(entry.package.digestKind) ||
      !hasSha(entry.package.sha256) ||
      !isPlainObject(entry.save) ||
      !hasString(entry.save.fixture) ||
      !hasSha(entry.save.sourceSha256) ||
      !Array.isArray(entry.requiredEvidence) ||
      !Array.isArray(entry.acceptanceResults) ||
      entry.acceptanceResults.length === 0 ||
      !hasString(entry.implementer) ||
      !hasString(entry.independentReviewer) ||
      !Array.isArray(entry.dependencyLedgerIds)
    ) {
      issues.push(
        issue(
          REASON_CODES.EVIDENCE_LEDGER_INVALID,
          entryPath,
          "Incomplete accepted evidence ledger entry."
        )
      );
      continue;
    }
    if (entriesById.has(entry.ledgerId)) {
      issues.push(
        issue(
          REASON_CODES.EVIDENCE_LEDGER_DUPLICATE,
          entryPath,
          `Duplicate ${entry.ledgerId}.`
        )
      );
    }
    entriesById.set(entry.ledgerId, entry);
    const taskEntries = entriesByTask.get(entry.taskId) ?? [];
    taskEntries.push(entry);
    entriesByTask.set(entry.taskId, taskEntries);
    if (entry.implementer === entry.independentReviewer) {
      issues.push(
        issue(
          REASON_CODES.REVIEWER_NOT_INDEPENDENT,
          `${entryPath}.independentReviewer`,
          "Implementer cannot independently review their own work."
        )
      );
    }
    if (entry.acceptanceResults.some((result) => result.result !== "PASS")) {
      issues.push(
        issue(
          REASON_CODES.ACCEPTANCE_FAILED,
          `${entryPath}.acceptanceResults`,
          "Accepted ledger results must all PASS."
        )
      );
    }
    const task = registryResult.itemsById.get(entry.taskId);
    const required = unique([...task.requiredEvidence, "F", "M"]);
    for (const code of required) {
      if (!entry.requiredEvidence.includes(code)) {
        issues.push(
          issue(
            REASON_CODES.REQUIRED_EVIDENCE_MISSING,
            `${entryPath}.requiredEvidence`,
            `${entry.taskId} lacks ${code}.`
          )
        );
      }
    }
    const supportingPaths = new Set();
    for (const reference of entry.supportingManifests) {
      if (
        !isPlainObject(reference) ||
        !hasString(reference.path) ||
        !hasSha(reference.sha256)
      ) {
        issues.push(
          issue(
            REASON_CODES.EVIDENCE_LEDGER_INVALID,
            `${entryPath}.supportingManifests`,
            "Malformed supporting manifest reference."
          )
        );
        continue;
      }
      if (supportingPaths.has(reference.path)) {
        issues.push(
          issue(
            REASON_CODES.MANIFEST_PATH_INVALID,
            reference.path,
            "Supporting manifest path is duplicated."
          )
        );
        continue;
      }
      supportingPaths.add(reference.path);
      if (!isCanonicalRelativePath(reference.path)) {
        issues.push(
          issue(
            REASON_CODES.MANIFEST_PATH_INVALID,
            reference.path,
            "Supporting manifest path must be canonical and repository-relative."
          )
        );
        continue;
      }
      if (options.sampleMode) continue;
      const resolved = await resolveContainedPath(
        REPO_ROOT,
        reference.path,
        "file"
      );
      if (!resolved.valid) {
        issues.push(issue(resolved.code, reference.path, resolved.message));
        continue;
      }
      const normalized = relativeRepoPath(resolved.path);
      if (
        !normalized.startsWith(`artifacts/acceptance/${entry.taskId}/`) ||
        !normalized.endsWith("/manifest.json")
      ) {
        issues.push(
          issue(
            REASON_CODES.MANIFEST_PATH_INVALID,
            reference.path,
            "Supporting manifest is outside its immutable task run path."
          )
        );
      } else {
        try {
          if ((await sha256File(resolved.path)) !== reference.sha256) {
            issues.push(
              issue(
                REASON_CODES.EVIDENCE_HASH_MISMATCH,
                reference.path,
                "Supporting manifest digest changed."
              )
            );
          }
        } catch {
          issues.push(
            issue(
              REASON_CODES.EVIDENCE_FILE_MISSING,
              reference.path,
              "Supporting manifest could not be hashed."
            )
          );
        }
      }
    }
    if (!isCanonicalRelativePath(entry.package.path)) {
      issues.push(
        issue(
          REASON_CODES.MANIFEST_PATH_INVALID,
          entry.package.path,
          "Accepted package path must be canonical and repository-relative."
        )
      );
      continue;
    }
    if (options.sampleMode) continue;
    const packageDigest = await digestContainedPath(
      REPO_ROOT,
      entry.package.path,
      entry.package.digestKind,
      LEDGER_DIGEST_KINDS
    );
    if (!packageDigest.valid) {
      issues.push(
        issue(
          packageDigest.code === REASON_CODES.PACKAGE_DIGEST_MISSING
            ? REASON_CODES.EVIDENCE_LEDGER_INVALID
            : packageDigest.code,
          entry.package.path,
          packageDigest.message
        )
      );
    } else if (packageDigest.sha256 !== entry.package.sha256) {
      issues.push(
        issue(
          REASON_CODES.EVIDENCE_HASH_MISMATCH,
          entry.package.path,
          "Accepted package digest changed."
        )
      );
    }
  }
  for (const taskEntries of entriesByTask.values()) {
    if (taskEntries.length > 1) {
      issues.push(
        issue(
          REASON_CODES.EVIDENCE_LEDGER_INVALID,
          "$.entries",
          `Multiple CURRENT accepted entries exist for ${taskEntries[0].taskId}.`
        )
      );
    }
  }
  for (const entry of ledger.entries) {
    if (!isPlainObject(entry) || !Array.isArray(entry.dependencyLedgerIds)) {
      continue;
    }
    const task = registryResult.itemsById.get(entry.taskId);
    if (!task) continue;
    const actualIds = entry.dependencyLedgerIds;
    if (new Set(actualIds).size !== actualIds.length) {
      issues.push(
        issue(
          REASON_CODES.EVIDENCE_LEDGER_INVALID,
          `$.entries.${entry.ledgerId}.dependencyLedgerIds`,
          "Dependency ledger IDs must be unique."
        )
      );
    }
    const expectedIds = [];
    for (const dependencyTaskId of task.dependencies) {
      const dependencyEntries = entriesByTask.get(dependencyTaskId) ?? [];
      if (dependencyEntries.length !== 1) {
        issues.push(
          issue(
            REASON_CODES.DEPENDENCY_MANIFEST_MISSING,
            `$.entries.${entry.ledgerId}.dependencyLedgerIds`,
            `Exactly one CURRENT accepted ledger entry is required for ${dependencyTaskId}.`
          )
        );
        continue;
      }
      expectedIds.push(dependencyEntries[0].ledgerId);
    }
    for (const dependencyId of actualIds) {
      const dependency = entriesById.get(dependencyId);
      if (!dependency) {
        issues.push(
          issue(
            REASON_CODES.DEPENDENCY_MANIFEST_MISSING,
            `$.entries.${entry.ledgerId}`,
            `Missing ${dependencyId}.`
          )
        );
      }
    }
    const missingIds = expectedIds.filter((id) => !actualIds.includes(id));
    const extraIds = actualIds.filter((id) => !expectedIds.includes(id));
    if (missingIds.length > 0) {
      issues.push(
        issue(
          REASON_CODES.DEPENDENCY_MANIFEST_MISSING,
          `$.entries.${entry.ledgerId}.dependencyLedgerIds`,
          `Missing required dependency ledger IDs: ${missingIds.join(", ")}.`
        )
      );
    }
    if (extraIds.length > 0) {
      issues.push(
        issue(
          REASON_CODES.DEPENDENCY_MANIFEST_CONFLICT,
          `$.entries.${entry.ledgerId}.dependencyLedgerIds`,
          `Unexpected dependency ledger IDs: ${extraIds.join(", ")}.`
        )
      );
    }
  }
  return issues.length === 0
    ? passResult("evidence-ledger", {
        entriesById,
        entryCount: entriesById.size
      })
    : failResult("evidence-ledger", issues, {
        entriesById,
        entryCount: entriesById.size
      });
}

function validateManifestShape(manifest, task, options) {
  const issues = [];
  if (!isPlainObject(manifest) || manifest.schemaVersion !== 2) {
    return [
      issue(
        REASON_CODES.MANIFEST_SCHEMA_INVALID,
        "$",
        "Evidence manifest must use schemaVersion 2."
      )
    ];
  }
  const requiredTopLevel = [
    "runId",
    "taskId",
    "verdict",
    "requiredEvidence",
    "evidence",
    "dependencyManifests",
    "build",
    "save",
    "acceptance",
    "uiActionTrace",
    "commands",
    "processLifecycle",
    "console",
    "screenshots",
    "review",
    "scope",
    "firstFailure",
    "retryOfRunId",
    "retryHistory",
    "remainingFailures"
  ];
  for (const field of requiredTopLevel) {
    if (!(field in manifest))
      issues.push(
        issue(
          REASON_CODES.MANIFEST_INCOMPLETE,
          `$.${field}`,
          `Missing ${field}.`
        )
      );
  }
  if (manifest.taskId !== task.id) {
    issues.push(
      issue(
        REASON_CODES.MANIFEST_TASK_UNKNOWN,
        "$.taskId",
        `Expected ${task.id}.`
      )
    );
  }
  if (
    !hasString(manifest.runId) ||
    !["PASS", "FAIL", "INTERRUPTED", "IN_REVIEW"].includes(manifest.verdict)
  ) {
    issues.push(
      issue(
        REASON_CODES.MANIFEST_SCHEMA_INVALID,
        "$",
        "Invalid run identity or verdict."
      )
    );
  }
  if (
    !Array.isArray(manifest.requiredEvidence) ||
    !isPlainObject(manifest.evidence)
  ) {
    issues.push(
      issue(
        REASON_CODES.MANIFEST_SCHEMA_INVALID,
        "$.evidence",
        "Evidence registry is malformed."
      )
    );
  } else {
    const required =
      manifest.verdict === "PASS"
        ? unique([...task.requiredEvidence, "F", "M"])
        : manifest.requiredEvidence;
    for (const code of required) {
      const references = manifest.evidence[code];
      if (
        !manifest.requiredEvidence.includes(code) ||
        !Array.isArray(references) ||
        references.length === 0
      ) {
        issues.push(
          issue(
            REASON_CODES.REQUIRED_EVIDENCE_MISSING,
            `$.evidence.${code}`,
            `Required evidence ${code} is absent.`
          )
        );
      }
    }
    const evidencePaths = new Map();
    for (const [code, references] of Object.entries(manifest.evidence)) {
      if (!EVIDENCE_CODES.includes(code) || !Array.isArray(references)) {
        issues.push(
          issue(
            REASON_CODES.MANIFEST_SCHEMA_INVALID,
            `$.evidence.${code}`,
            "Invalid evidence code or references."
          )
        );
        continue;
      }
      for (const reference of references) {
        if (
          !isPlainObject(reference) ||
          !hasString(reference.path) ||
          !hasSha(reference.sha256)
        ) {
          issues.push(
            issue(
              REASON_CODES.MANIFEST_SCHEMA_INVALID,
              `$.evidence.${code}`,
              "Evidence references require path and SHA-256."
            )
          );
          continue;
        }
        if (!isCanonicalRelativePath(reference.path)) {
          issues.push(
            issue(
              REASON_CODES.MANIFEST_PATH_INVALID,
              `$.evidence.${code}`,
              "Evidence paths must be canonical run-relative paths."
            )
          );
          continue;
        }
        if (evidencePaths.has(reference.path)) {
          const existing = evidencePaths.get(reference.path);
          issues.push(
            ...(existing.sha256 !== reference.sha256 || existing.code === code
              ? [
                  issue(
                    existing.sha256 === reference.sha256
                      ? REASON_CODES.MANIFEST_PATH_INVALID
                      : REASON_CODES.EVIDENCE_HASH_MISMATCH,
                    `$.evidence.${code}`,
                    "Evidence path is duplicated or has conflicting digests."
                  )
                ]
              : [])
          );
        } else {
          evidencePaths.set(reference.path, {
            code,
            sha256: reference.sha256
          });
        }
      }
    }
  }
  const build = manifest.build;
  if (
    !isPlainObject(build) ||
    !hasSha(build.sourceFingerprint) ||
    !hasSha(build.buildFingerprint) ||
    !hasSha(build.evidenceFingerprint)
  ) {
    issues.push(
      issue(
        REASON_CODES.FINGERPRINT_MISSING,
        "$.build",
        "Source, build, and evidence fingerprints are mandatory."
      )
    );
  }
  if (isPlainObject(build?.fingerprintInputs)) {
    const expectedBuildFingerprint = deriveBuildFingerprint({
      sourceFingerprint: build.sourceFingerprint,
      toolchain: build.fingerprintInputs.toolchain,
      outputs: build.fingerprintInputs.outputs
    });
    const expectedEvidenceFingerprint = deriveEvidenceFingerprint({
      buildFingerprint: build.buildFingerprint,
      fixture: build.fingerprintInputs.fixture,
      scenario: build.fingerprintInputs.scenario,
      environment: build.fingerprintInputs.environment
    });
    if (
      expectedBuildFingerprint !== build.buildFingerprint ||
      expectedEvidenceFingerprint !== build.evidenceFingerprint
    ) {
      issues.push(
        issue(
          REASON_CODES.FINGERPRINT_MISMATCH,
          "$.build.fingerprintInputs",
          "Declared identities do not match their canonical inputs."
        )
      );
    }
  } else {
    issues.push(
      issue(
        REASON_CODES.FINGERPRINT_MISSING,
        "$.build.fingerprintInputs",
        "Canonical fingerprint inputs are mandatory."
      )
    );
  }
  if (
    !isPlainObject(build?.package) ||
    !hasString(build.package.path) ||
    !isCanonicalRelativePath(build.package.path) ||
    !["file-sha256", "tree-sha256"].includes(build.package.digestKind) ||
    !hasSha(build.package.sha256)
  ) {
    issues.push(
      issue(
        REASON_CODES.PACKAGE_DIGEST_MISSING,
        "$.build.package",
        "Package path requires a binary/tree SHA-256 digest."
      )
    );
  }
  if (
    isPlainObject(build?.package) &&
    hasString(build.package.path) &&
    !isCanonicalRelativePath(build.package.path)
  ) {
    issues.push(
      issue(
        REASON_CODES.MANIFEST_PATH_INVALID,
        "$.build.package.path",
        "Package path must be canonical and repository-relative."
      )
    );
  }
  const save = manifest.save;
  if (
    !isPlainObject(save) ||
    !hasString(save.fixture) ||
    !hasSha(save.sourceSha256) ||
    !hasSha(save.beforeDigest) ||
    !hasSha(save.afterDigest) ||
    !hasSha(save.relaunchDigest)
  ) {
    issues.push(
      issue(
        REASON_CODES.SAVE_FINGERPRINT_MISSING,
        "$.save",
        "Save/fixture source and before/after/relaunch fingerprints are mandatory."
      )
    );
  }
  if (!Array.isArray(manifest.acceptance) || manifest.acceptance.length === 0) {
    issues.push(
      issue(
        REASON_CODES.ACCEPTANCE_RESULT_MISSING,
        "$.acceptance",
        "Acceptance results are mandatory."
      )
    );
  } else if (
    manifest.verdict === "PASS" &&
    manifest.acceptance.some((result) => result.result !== "PASS")
  ) {
    issues.push(
      issue(
        REASON_CODES.ACCEPTANCE_FAILED,
        "$.acceptance",
        "PASS manifests require every acceptance result to PASS."
      )
    );
  }
  if (
    !isPlainObject(manifest.review) ||
    !hasString(manifest.review.implementer)
  ) {
    issues.push(
      issue(
        REASON_CODES.REVIEWER_MISSING,
        "$.review",
        "Implementer identity is mandatory."
      )
    );
  } else if (manifest.verdict === "PASS") {
    if (
      !hasString(manifest.review.independentReviewer) ||
      manifest.review.independentReviewer.includes("pending") ||
      !hasString(manifest.review.reviewedAt)
    ) {
      issues.push(
        issue(
          REASON_CODES.REVIEWER_MISSING,
          "$.review",
          "PASS requires a completed independent review."
        )
      );
    } else if (
      manifest.review.implementer === manifest.review.independentReviewer
    ) {
      issues.push(
        issue(
          REASON_CODES.REVIEWER_NOT_INDEPENDENT,
          "$.review.independentReviewer",
          "Implementer self-review is forbidden."
        )
      );
    }
  }
  if (
    !isPlainObject(manifest.uiActionTrace) ||
    manifest.uiActionTrace.directMutationCalls !== 0 ||
    manifest.uiActionTrace.directStateInjections !== 0 ||
    !hasString(manifest.uiActionTrace.inputMode) ||
    !hasString(manifest.uiActionTrace.path)
  ) {
    issues.push(
      issue(
        REASON_CODES.DIRECT_MUTATION_SHORTCUT,
        "$.uiActionTrace",
        "Acceptance cannot use direct mutation or state injection."
      )
    );
  }
  const inputModeContract = validateInputModeContract(
    manifest.build?.fingerprintInputs?.environment,
    manifest.uiActionTrace
  );
  if (!inputModeContract.valid) {
    issues.push(
      issue(
        REASON_CODES.DIRECT_MUTATION_SHORTCUT,
        "$.build.fingerprintInputs.environment.inputMode",
        `Fingerprint/action input claims are incompatible or declare shortcuts: ${JSON.stringify(inputModeContract)}.`
      )
    );
  }
  if (!Array.isArray(manifest.screenshots)) {
    issues.push(
      issue(
        REASON_CODES.MANIFEST_SCHEMA_INVALID,
        "$.screenshots",
        "Screenshots must be an array."
      )
    );
  } else {
    for (const [index, screenshot] of manifest.screenshots.entries()) {
      if (
        screenshot.reviewStatus !== "APPROVED" ||
        screenshot.reviewerVerdict !== "PASS"
      ) {
        issues.push(
          issue(
            REASON_CODES.SCREENSHOT_NOT_APPROVED,
            `$.screenshots[${index}]`,
            "Captured screenshots require independent approval."
          )
        );
      }
      if (screenshot.reviewer === manifest.review?.implementer) {
        issues.push(
          issue(
            REASON_CODES.SCREENSHOT_SELF_APPROVED,
            `$.screenshots[${index}].reviewer`,
            "Implementer cannot approve screenshots."
          )
        );
      }
    }
  }
  if (
    !isPlainObject(manifest.scope) ||
    !Array.isArray(manifest.scope.owned) ||
    !Array.isArray(manifest.scope.dependent) ||
    !Array.isArray(manifest.scope.invalidatedBy)
  ) {
    issues.push(
      issue(
        REASON_CODES.MANIFEST_SCHEMA_INVALID,
        "$.scope",
        "Scope snapshot is mandatory."
      )
    );
  } else {
    if (manifest.scope.invalidatedBy.length > 0) {
      issues.push(
        issue(
          REASON_CODES.SCOPE_INVALIDATED,
          "$.scope.invalidatedBy",
          "Evidence scope has been invalidated."
        )
      );
    }
    if (
      JSON.stringify(manifest.scope.owned) !== JSON.stringify(task.scope.owned)
    ) {
      issues.push(
        issue(
          REASON_CODES.SCOPE_INVALIDATED,
          "$.scope.owned",
          "Owned scope differs from registry."
        )
      );
    }
    if (
      JSON.stringify(manifest.scope.dependent) !==
      JSON.stringify(task.scope.dependent)
    ) {
      issues.push(
        issue(
          REASON_CODES.SCOPE_INVALIDATED,
          "$.scope.dependent",
          "Dependent scope differs from registry."
        )
      );
    }
  }
  if (manifest.evidenceCurrency !== "CURRENT") {
    issues.push(
      issue(
        REASON_CODES.EVIDENCE_STALE,
        "$.evidenceCurrency",
        "PASS evidence must be CURRENT."
      )
    );
  }
  if (
    manifest.verdict === "PASS" &&
    (manifest.firstFailure !== null || manifest.remainingFailures?.length > 0)
  ) {
    issues.push(
      issue(
        REASON_CODES.ACCEPTANCE_FAILED,
        "$.firstFailure",
        "PASS task evidence cannot retain task-scope failures."
      )
    );
  }
  if (!options.sampleMode && !Array.isArray(manifest.commands)) {
    issues.push(
      issue(
        REASON_CODES.MANIFEST_INCOMPLETE,
        "$.commands",
        "Command registry is mandatory."
      )
    );
  }
  if (
    ["PASS", "IN_REVIEW"].includes(manifest.verdict) &&
    (!Array.isArray(manifest.commands) ||
      manifest.commands.length === 0 ||
      manifest.commands.some(
        (command) =>
          !isPlainObject(command) ||
          !hasString(command.command) ||
          command.exitCode !== 0
      ))
  ) {
    issues.push(
      issue(
        REASON_CODES.ACCEPTANCE_FAILED,
        "$.commands",
        "PASS and IN_REVIEW manifests require successful recorded commands."
      )
    );
  }
  return issues;
}

export async function validateManifest(manifest, context) {
  const {
    registry,
    ledger,
    manifestPath,
    sampleMode = false,
    currentSourceFingerprint
  } = context;
  const registryResult = validateWorkItems(registry);
  if (!registryResult.valid)
    return failResult("manifest", registryResult.issues);
  const task = registryResult.itemsById.get(manifest?.taskId);
  if (!task) {
    return failResult("manifest", [
      issue(
        REASON_CODES.MANIFEST_TASK_UNKNOWN,
        "$.taskId",
        "Task is not in the immutable registry."
      )
    ]);
  }
  const manifestSchemaResult = await validateWithSchema(
    "evidence-manifest",
    manifest
  );
  const issues = [
    ...validateManifestShape(manifest, task, { sampleMode }),
    ...manifestSchemaResult.issues
  ];
  const ledgerEntries = new Map(
    (ledger?.entries ?? []).map((entry) => [entry.ledgerId, entry])
  );
  const dependencies = Array.isArray(manifest.dependencyManifests)
    ? manifest.dependencyManifests
    : [];
  const dependenciesByTask = new Map();
  for (const [index, reference] of dependencies.entries()) {
    if (
      !isPlainObject(reference) ||
      !hasString(reference.taskId) ||
      !hasString(reference.ledgerId) ||
      !hasSha(reference.manifestSha256)
    ) {
      issues.push(
        issue(
          REASON_CODES.MANIFEST_SCHEMA_INVALID,
          `$.dependencyManifests[${index}]`,
          "Dependency references require task, ledger, and manifest identities."
        )
      );
      continue;
    }
    const references = dependenciesByTask.get(reference.taskId) ?? [];
    references.push(reference);
    dependenciesByTask.set(reference.taskId, references);
  }
  for (const dependencyTask of task.dependencies) {
    const references = dependenciesByTask.get(dependencyTask) ?? [];
    if (references.length === 0) {
      issues.push(
        issue(
          REASON_CODES.DEPENDENCY_MANIFEST_MISSING,
          "$.dependencyManifests",
          `Missing dependency ${dependencyTask}.`
        )
      );
      continue;
    }
    if (references.length !== 1) {
      issues.push(
        issue(
          REASON_CODES.DEPENDENCY_MANIFEST_CONFLICT,
          "$.dependencyManifests",
          `Exactly one dependency reference is required for ${dependencyTask}; found ${references.length}.`
        )
      );
      continue;
    }
    const reference = references[0];
    const ledgerEntry = ledgerEntries.get(reference.ledgerId);
    if (
      !ledgerEntry ||
      ledgerEntry.taskId !== dependencyTask ||
      ledgerEntry.verdict !== "PASS" ||
      ledgerEntry.evidenceCurrency !== "CURRENT" ||
      reference.manifestSha256 !==
        ledgerEntry.supportingManifests.at(-1)?.sha256
    ) {
      issues.push(
        issue(
          REASON_CODES.DEPENDENCY_MANIFEST_UNSATISFIED,
          "$.dependencyManifests",
          `${dependencyTask} evidence is not current and accepted.`
        )
      );
    }
  }
  const unexpectedDependencyTasks = [...dependenciesByTask.keys()].filter(
    (taskId) => !task.dependencies.includes(taskId)
  );
  if (unexpectedDependencyTasks.length > 0) {
    issues.push(
      issue(
        REASON_CODES.DEPENDENCY_MANIFEST_CONFLICT,
        "$.dependencyManifests",
        `Unexpected dependency references: ${unexpectedDependencyTasks.join(", ")}.`
      )
    );
  }
  if (!sampleMode || currentSourceFingerprint) {
    let currentSource = currentSourceFingerprint;
    try {
      currentSource ??= (await sourceFingerprint()).sha256;
      if (manifest.build?.sourceFingerprint !== currentSource) {
        issues.push(
          issue(
            REASON_CODES.FINGERPRINT_MISMATCH,
            "$.build.sourceFingerprint",
            "Manifest source fingerprint does not match the current repository source."
          ),
          issue(
            REASON_CODES.EVIDENCE_STALE,
            "$.build.sourceFingerprint",
            "Evidence was produced from a non-current source tree."
          )
        );
      }
    } catch {
      issues.push(
        issue(
          REASON_CODES.FINGERPRINT_MISSING,
          "$.build.sourceFingerprint",
          "Current repository source identity could not be derived."
        )
      );
    }
  }
  if (!sampleMode && manifestPath) {
    const manifestRelativePath = path.isAbsolute(manifestPath)
      ? relativeRepoPath(manifestPath)
      : manifestPath;
    const resolvedManifest = await resolveContainedPath(
      REPO_ROOT,
      manifestRelativePath,
      "file"
    );
    const absolutePath = resolvedManifest.valid
      ? resolvedManifest.path
      : resolveRepoPath(manifestRelativePath);
    const relativePath = resolvedManifest.valid
      ? relativeRepoPath(resolvedManifest.path)
      : manifestRelativePath;
    const expectedPrefix = `artifacts/acceptance/${manifest.taskId}/${manifest.build?.evidenceFingerprint}/${manifest.runId}/`;
    if (
      !resolvedManifest.valid ||
      relativePath !== `${expectedPrefix}manifest.json`
    ) {
      issues.push(
        issue(
          REASON_CODES.MANIFEST_PATH_INVALID,
          manifestPath,
          resolvedManifest.valid
            ? `Expected immutable path ${expectedPrefix}manifest.json.`
            : resolvedManifest.message
        )
      );
    }
    if (resolvedManifest.valid) {
      try {
        const parsedAgain = JSON.parse(await readFile(absolutePath, "utf8"));
        if (JSON.stringify(parsedAgain) !== JSON.stringify(manifest)) {
          issues.push(
            issue(
              REASON_CODES.MANIFEST_NOT_IMMUTABLE,
              manifestPath,
              "Validated content differs from on-disk manifest."
            )
          );
        }
      } catch {
        issues.push(
          issue(
            REASON_CODES.EVIDENCE_FILE_MISSING,
            manifestPath,
            "Manifest path is missing or unreadable."
          )
        );
      }
    }
    const runDirectory = path.dirname(absolutePath);
    for (const references of Object.values(manifest.evidence ?? {})) {
      if (!Array.isArray(references)) continue;
      for (const reference of references) {
        if (!hasString(reference?.path) || !hasSha(reference?.sha256)) continue;
        const resolvedEvidence = await resolveContainedPath(
          runDirectory,
          reference.path,
          "file"
        );
        if (!resolvedEvidence.valid) {
          issues.push(
            issue(
              resolvedEvidence.code,
              reference.path,
              resolvedEvidence.message
            )
          );
        } else {
          try {
            if (
              (await sha256File(resolvedEvidence.path)) !== reference.sha256
            ) {
              issues.push(
                issue(
                  REASON_CODES.EVIDENCE_HASH_MISMATCH,
                  reference.path,
                  "Registered evidence file digest changed."
                )
              );
            }
          } catch {
            issues.push(
              issue(
                REASON_CODES.EVIDENCE_FILE_MISSING,
                reference.path,
                "Registered evidence file could not be hashed."
              )
            );
          }
        }
      }
    }
    if (
      isPlainObject(manifest.build?.package) &&
      hasString(manifest.build.package.path)
    ) {
      const packageDigest = await digestContainedPath(
        REPO_ROOT,
        manifest.build.package.path,
        manifest.build.package.digestKind,
        MANIFEST_DIGEST_KINDS
      );
      if (!packageDigest.valid) {
        issues.push(
          issue(
            packageDigest.code,
            manifest.build.package.path,
            packageDigest.message
          )
        );
      } else if (
        hasSha(manifest.build.package.sha256) &&
        packageDigest.sha256 !== manifest.build.package.sha256
      ) {
        issues.push(
          issue(
            REASON_CODES.EVIDENCE_HASH_MISMATCH,
            manifest.build.package.path,
            "Named package digest changed."
          )
        );
      }
      const outputs = manifest.build.fingerprintInputs?.outputs;
      const packageMatchesOutput =
        Array.isArray(outputs) &&
        outputs.some(
          (output) =>
            output?.path === manifest.build.package.path &&
            output?.kind === manifest.build.package.digestKind &&
            output?.sha256 === manifest.build.package.sha256
        );
      if (!packageMatchesOutput) {
        issues.push(
          issue(
            REASON_CODES.FINGERPRINT_MISMATCH,
            "$.build.fingerprintInputs.outputs",
            "Named package is not an exact declared build output."
          )
        );
      }
      for (const [index, output] of (outputs ?? []).entries()) {
        const outputDigest = await digestContainedPath(
          REPO_ROOT,
          output?.path,
          output?.kind,
          MANIFEST_DIGEST_KINDS
        );
        if (!outputDigest.valid) {
          issues.push(
            issue(
              outputDigest.code,
              `$.build.fingerprintInputs.outputs[${index}]`,
              outputDigest.message
            )
          );
        } else if (outputDigest.sha256 !== output.sha256) {
          issues.push(
            issue(
              REASON_CODES.FINGERPRINT_MISMATCH,
              `$.build.fingerprintInputs.outputs[${index}]`,
              "Declared build output does not match current bytes."
            )
          );
        }
      }
    }
    for (const key of ["fixture", "scenario"]) {
      const descriptor = manifest.build?.fingerprintInputs?.[key];
      if (!isPlainObject(descriptor)) continue;
      const resolvedDescriptor = await resolveContainedPath(
        REPO_ROOT,
        descriptor.path,
        "file"
      );
      if (!resolvedDescriptor.valid) {
        issues.push(
          issue(
            resolvedDescriptor.code,
            `$.build.fingerprintInputs.${key}`,
            resolvedDescriptor.message
          )
        );
      } else {
        try {
          if (
            (await sha256File(resolvedDescriptor.path)) !== descriptor.sha256
          ) {
            issues.push(
              issue(
                REASON_CODES.FINGERPRINT_MISMATCH,
                `$.build.fingerprintInputs.${key}`,
                `Declared ${key} does not match current bytes.`
              )
            );
          }
        } catch {
          issues.push(
            issue(
              REASON_CODES.EVIDENCE_FILE_MISSING,
              `$.build.fingerprintInputs.${key}`,
              `Declared ${key} could not be hashed.`
            )
          );
        }
      }
    }
    const toolchain = manifest.build?.fingerprintInputs?.toolchain;
    if (
      !isPlainObject(toolchain) ||
      toolchain.node !== process.version ||
      toolchain.platform !== `${process.platform}-${process.arch}`
    ) {
      issues.push(
        issue(
          REASON_CODES.FINGERPRINT_MISMATCH,
          "$.build.fingerprintInputs.toolchain",
          "Declared Node/platform toolchain is not the current verifier toolchain."
        )
      );
    }
  }
  return issues.length === 0
    ? passResult(manifest.runId)
    : failResult(manifest.runId ?? "manifest", issues);
}

export async function validateRepository(options = {}) {
  const registry =
    options.registry ?? (await readJson("quality/work-items.json"));
  const ledger =
    options.ledger ?? (await readJson("quality/evidence-ledger.json"));
  const state =
    options.state ?? (await readJson("quality/orchestration-state.json"));
  const interactionInventory =
    options.interactionInventory ??
    (await readJson("quality/interaction-inventory.json"));
  const acceptedManifest =
    options.acceptedManifest ??
    (await readJson("quality/samples/evidence/accepted-complete.json"));
  const registryResult = validateWorkItems(registry);
  const ledgerResult = await validateEvidenceLedger(ledger, registry);
  const stateResult = validateOrchestrationState(state, registry, ledger);
  const reservedInputsResult = await validateReservedInputs(ledger);
  const schemaResults = await Promise.all([
    validateWithSchema("work-items", registry),
    validateWithSchema("orchestration-state", state),
    validateWithSchema("evidence-ledger", ledger),
    validateWithSchema("interaction-inventory", interactionInventory),
    validateWithSchema("evidence-manifest", acceptedManifest)
  ]);
  const results = [
    registryResult,
    ledgerResult,
    stateResult,
    reservedInputsResult,
    ...schemaResults
  ];
  const issues = results.flatMap((result) => result.issues);
  return issues.length === 0
    ? passResult("repository", { results })
    : failResult("repository", issues, { results });
}

export async function validateReservedInputs(ledger) {
  const issues = [];
  const interactionInventory = await readJson(
    "quality/interaction-inventory.json"
  );
  const migration = interactionInventory.registryMigration;
  if (
    !Array.isArray(interactionInventory.records) ||
    interactionInventory.records.length !== 471 ||
    !isPlainObject(migration) ||
    !hasString(migration.sourcePath) ||
    !hasSha(migration.sourceSha256)
  ) {
    issues.push(
      issue(
        REASON_CODES.REGISTRY_SCHEMA_INVALID,
        "quality/interaction-inventory.json",
        "Migrated FND-002 inventory is incomplete."
      )
    );
  } else {
    const sourcePath = resolveRepoPath(migration.sourcePath);
    if (!(await pathExists(sourcePath))) {
      issues.push(
        issue(
          REASON_CODES.EVIDENCE_FILE_MISSING,
          migration.sourcePath,
          "Accepted FND-002 inventory source is missing."
        )
      );
    } else if ((await sha256File(sourcePath)) !== migration.sourceSha256) {
      issues.push(
        issue(
          REASON_CODES.EVIDENCE_HASH_MISMATCH,
          migration.sourcePath,
          "Accepted FND-002 inventory source changed."
        )
      );
    } else {
      const sourceInventory = await readJson(migration.sourcePath);
      if (
        !isDeepStrictEqual(
          sourceInventory.records,
          interactionInventory.records
        )
      ) {
        issues.push(
          issue(
            REASON_CODES.EVIDENCE_HASH_MISMATCH,
            "quality/interaction-inventory.json",
            "Migrated interaction records differ semantically from accepted FND-002 evidence."
          )
        );
      }
    }
  }

  const fixturePointer = await readJson(
    "quality/fixtures/catalog-pointer.json"
  );
  for (const pointer of [
    fixturePointer.catalogPath,
    fixturePointer.goldenManifestPath
  ]) {
    if (!hasString(pointer) || !(await pathExists(resolveRepoPath(pointer)))) {
      issues.push(
        issue(
          REASON_CODES.EVIDENCE_FILE_MISSING,
          pointer ?? "quality/fixtures/catalog-pointer.json",
          "FND-003 fixture pointer target is missing."
        )
      );
    }
  }
  const fnd003 = (ledger.entries ?? []).find(
    (entry) => entry.taskId === "FND-003"
  );
  if (
    !fnd003 ||
    fixturePointer.mutableSavesAllowed !== false ||
    fixturePointer.goldenManifestPath !== fnd003.package.path ||
    (await sha256File(resolveRepoPath(fixturePointer.goldenManifestPath))) !==
      fnd003.package.sha256
  ) {
    issues.push(
      issue(
        REASON_CODES.EVIDENCE_HASH_MISMATCH,
        "quality/fixtures/catalog-pointer.json",
        "FND-003 fixture pointer does not match current accepted immutable evidence."
      )
    );
  }

  const fnd004Scenario = await readJson(
    "quality/scenarios/fnd004-packaged-play.json"
  );
  if (
    fnd004Scenario.schemaVersion !== 2 ||
    fnd004Scenario.taskId !== "FND-004" ||
    fnd004Scenario.authoritativeRuntime !== "fresh-packaged-electron" ||
    fnd004Scenario.fixture?.goldenManifest !==
      fixturePointer.goldenManifestPath ||
    fnd004Scenario.fixture?.generationFingerprint !==
      fnd003?.evidenceFingerprint ||
    !Array.isArray(fnd004Scenario.prohibitedShortcuts) ||
    !fnd004Scenario.prohibitedShortcuts.some((entry) =>
      entry.includes("direct native command")
    )
  ) {
    issues.push(
      issue(
        REASON_CODES.REGISTRY_SCHEMA_INVALID,
        "quality/scenarios/fnd004-packaged-play.json",
        "FND-004 scenario does not preserve its accepted real-runtime and no-shortcut contract."
      )
    );
  }
  return issues.length === 0
    ? passResult("reserved-inputs", {
        interactionRecordCount: interactionInventory.records?.length ?? 0
      })
    : failResult("reserved-inputs", issues);
}

export async function validateSamples() {
  const registry = await readJson("quality/work-items.json");
  const ledger = await readJson("quality/evidence-ledger.json");
  const sampleIndex = await readJson("quality/samples/evidence/index.json");
  const results = [];
  for (const sample of sampleIndex.samples) {
    const manifest = await readJson(`quality/samples/evidence/${sample.file}`);
    const result = await validateManifest(manifest, {
      registry,
      ledger,
      sampleMode: true
    });
    const expectationMet = sample.expectValid
      ? result.valid
      : !result.valid &&
        sample.expectedReasonCodes.every((code) =>
          result.reasonCodes.includes(code)
        );
    results.push({ ...sample, expectationMet, actual: result });
  }
  const acceptedManifest = await readJson(
    "quality/samples/evidence/accepted-complete.json"
  );
  const adversarialIndex = await readJson(
    "quality/samples/adversarial/index.json"
  );
  for (const file of adversarialIndex.samples) {
    const sample = await readJson(`quality/samples/adversarial/${file}`);
    let result;
    if (sample.subject === "manifest") {
      const manifest = structuredClone(acceptedManifest);
      if (sample.mutation === "duplicate-dependency") {
        const duplicate = structuredClone(manifest.dependencyManifests.at(-1));
        duplicate.ledgerId = "fnd003-current-acceptance";
        manifest.dependencyManifests.push(duplicate);
      } else if (sample.mutation === "direct-input-mode") {
        manifest.uiActionTrace.inputMode = "direct-native-command";
      } else if (sample.mutation === "contradictory-environment-input-mode") {
        manifest.build.fingerprintInputs.environment.inputMode =
          "direct-native-command";
        manifest.build.evidenceFingerprint = deriveEvidenceFingerprint({
          buildFingerprint: manifest.build.buildFingerprint,
          fixture: manifest.build.fingerprintInputs.fixture,
          scenario: manifest.build.fingerprintInputs.scenario,
          environment: manifest.build.fingerprintInputs.environment
        });
      } else if (sample.mutation === "failed-command") {
        manifest.commands[0].exitCode = 1;
      } else if (sample.mutation === "unsupported-package-digest") {
        manifest.build.package.digestKind = "evil-tree-sha256";
      } else if (sample.mutation === "noncurrent-source") {
        manifest.build.sourceFingerprint = "e".repeat(64);
        manifest.build.buildFingerprint = deriveBuildFingerprint({
          sourceFingerprint: manifest.build.sourceFingerprint,
          toolchain: manifest.build.fingerprintInputs.toolchain,
          outputs: manifest.build.fingerprintInputs.outputs
        });
        manifest.build.evidenceFingerprint = deriveEvidenceFingerprint({
          buildFingerprint: manifest.build.buildFingerprint,
          fixture: manifest.build.fingerprintInputs.fixture,
          scenario: manifest.build.fingerprintInputs.scenario,
          environment: manifest.build.fingerprintInputs.environment
        });
      } else if (sample.mutation === "outside-package") {
        manifest.build.package.path = "/tmp/cbb-fnd005-outside-package";
      }
      result = await validateManifest(manifest, {
        registry,
        ledger,
        sampleMode: true,
        currentSourceFingerprint:
          sample.mutation === "noncurrent-source"
            ? acceptedManifest.build.sourceFingerprint
            : undefined
      });
    } else {
      const mutatedLedger = structuredClone(ledger);
      const fnd004 = mutatedLedger.entries.find(
        (entry) => entry.taskId === "FND-004"
      );
      if (sample.mutation === "unsupported-digest") {
        fnd004.package.digestKind = "evil-tree-sha256";
      } else if (sample.mutation === "weakened-dependencies") {
        fnd004.dependencyLedgerIds = [];
      } else if (sample.mutation === "outside-package") {
        fnd004.package.path = "/tmp/cbb-fnd005-outside-package";
      }
      result = await validateEvidenceLedger(mutatedLedger, registry, {
        sampleMode: true
      });
    }
    const expectationMet =
      !result.valid &&
      sample.expectedReasonCodes.every((code) =>
        result.reasonCodes.includes(code)
      );
    results.push({ ...sample, file, expectationMet, actual: result });
  }
  const failures = results.filter((result) => !result.expectationMet);
  return failures.length === 0
    ? passResult("samples", { results })
    : failResult(
        "samples",
        failures.map((failure) =>
          issue(
            REASON_CODES.MANIFEST_SCHEMA_INVALID,
            failure.file,
            "Sample did not produce its declared validation result."
          )
        ),
        { results }
      );
}

export async function retrovalidateAcceptedEvidence() {
  const registry = await readJson("quality/work-items.json");
  const ledger = await readJson("quality/evidence-ledger.json");
  const ledgerResult = await validateEvidenceLedger(ledger, registry);
  const expectedTasks = ["FND-001", "FND-002", "FND-003", "FND-004"];
  const present = new Set((ledger.entries ?? []).map((entry) => entry.taskId));
  const issues = [...ledgerResult.issues];
  for (const taskId of expectedTasks) {
    if (!present.has(taskId)) {
      issues.push(
        issue(
          REASON_CODES.REGISTRY_IMMUTABLE_ENTRY_MISSING,
          "$.entries",
          `Missing retrovalidated ${taskId}.`
        )
      );
    }
  }
  return issues.length === 0
    ? passResult("retrovalidation", {
        taskIds: expectedTasks,
        entryCount: ledger.entries.length
      })
    : failResult("retrovalidation", issues);
}
