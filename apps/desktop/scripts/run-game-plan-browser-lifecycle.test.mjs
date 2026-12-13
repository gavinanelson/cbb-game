import assert from "node:assert/strict";
import test from "node:test";

import {
  cleanupHarnessCreatedOverride,
  openSidebarRoute,
  preserveLifecycleFailure
} from "./run-game-plan-browser-lifecycle.mjs";

function gamePlan(strategySource, revision) {
  return {
    gameId: "gam_2026_001",
    revision,
    seasonId: "season-2026",
    strategySource
  };
}

test("cleanup leaves an inherited matchup untouched", async () => {
  let clearCalls = 0;
  const cleanup = await cleanupHarnessCreatedOverride({
    clearOverride: async () => {
      clearCalls += 1;
    },
    gameId: "gam_2026_001",
    loadStrategy: async () => gamePlan("season-default", 4),
    programId: "program-1"
  });

  assert.equal(cleanup.status, "passed");
  assert.equal(cleanup.action, "already-inherited");
  assert.equal(cleanup.attempts.length, 1);
  assert.equal(clearCalls, 0);
});

test("cleanup CAS-clears and authoritatively verifies a created override", async () => {
  let authoritative = gamePlan("game-override", 5);
  const expectedRevisions = [];
  const cleanup = await cleanupHarnessCreatedOverride({
    clearOverride: async (_programId, current) => {
      expectedRevisions.push(current.revision);
      authoritative = gamePlan("season-default", current.revision + 1);
      return authoritative;
    },
    gameId: authoritative.gameId,
    loadStrategy: async () => structuredClone(authoritative),
    programId: "program-1"
  });

  assert.equal(cleanup.status, "passed");
  assert.equal(cleanup.action, "cleared");
  assert.deepEqual(expectedRevisions, [5]);
  assert.equal(cleanup.after.strategySource, "season-default");
  assert.equal(cleanup.attempts[0].expectedRevision, 5);
});

test("cleanup reloads authority after one CAS conflict and stays bounded", async () => {
  let authoritative = gamePlan("game-override", 7);
  const expectedRevisions = [];
  const cleanup = await cleanupHarnessCreatedOverride({
    clearOverride: async (_programId, current) => {
      expectedRevisions.push(current.revision);
      if (expectedRevisions.length === 1) {
        authoritative = gamePlan("game-override", 8);
        throw new Error("revision conflict");
      }
      authoritative = gamePlan("season-default", current.revision + 1);
      return authoritative;
    },
    gameId: authoritative.gameId,
    loadStrategy: async () => structuredClone(authoritative),
    maximumAttempts: 2,
    programId: "program-1"
  });

  assert.equal(cleanup.status, "passed");
  assert.deepEqual(expectedRevisions, [7, 8]);
  assert.equal(cleanup.attempts.length, 2);
  assert.equal(cleanup.attempts[0].expectedRevision, 7);
  assert.match(cleanup.attempts[0].error.message, /revision conflict/);
});

test("cleanup reports a bounded failure instead of throwing", async () => {
  let clearCalls = 0;
  const cleanup = await cleanupHarnessCreatedOverride({
    clearOverride: async () => {
      clearCalls += 1;
      throw new Error("database busy");
    },
    gameId: "gam_2026_001",
    loadStrategy: async () => gamePlan("game-override", clearCalls + 2),
    maximumAttempts: 2,
    programId: "program-1"
  });

  assert.equal(cleanup.status, "failed");
  assert.equal(cleanup.action, "clear-failed");
  assert.equal(cleanup.attempts.length, 2);
  assert.equal(clearCalls, 2);
  assert.match(cleanup.error.message, /database busy/);
});

test("cleanup failure never masks the original lifecycle failure", () => {
  const originalFailure = {
    message: "save acknowledgement timed out",
    name: "TimeoutError"
  };
  const cleanup = {
    error: { message: "database busy", name: "Error" },
    status: "failed"
  };

  assert.equal(
    preserveLifecycleFailure(originalFailure, cleanup),
    originalFailure
  );
  assert.deepEqual(preserveLifecycleFailure(undefined, cleanup), {
    message: "Authoritative cleanup failed: database busy",
    name: "HarnessCleanupError",
    stack: undefined
  });
});

test("Game Plan navigation waits for the real heading and save control", async () => {
  const events = [];
  const page = {
    getByRole(role, options) {
      return {
        async waitFor() {
          events.push({ options, role });
        }
      };
    },
    locator(selector) {
      if (selector.includes("sidebar-link")) {
        return {
          first() {
            return {
              async click() {
                events.push({ selector, type: "click" });
              }
            };
          }
        };
      }
      return {
        getByRole(role, options) {
          return {
            async waitFor() {
              events.push({ options, role, selector });
            }
          };
        }
      };
    },
    async waitForFunction(_predicate, label) {
      events.push({ label, type: "aria-current" });
    }
  };

  await openSidebarRoute(page, "Game Plan");

  assert.equal(
    events.some((event) => event.type === "aria-current"),
    true
  );
  assert.equal(
    events.some(
      (event) =>
        event.role === "heading" &&
        event.options.level === 1 &&
        event.options.name === "Game Plan"
    ),
    true
  );
  assert.equal(
    events.some(
      (event) =>
        event.role === "button" && event.options.name === "Save game plan"
    ),
    true
  );
});
