import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, realpath, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { writeEvidence } from "../../../tools/verification/lib/evidence.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const DESKTOP_ROOT = resolve(HERE, "..");
const require = createRequire(import.meta.url);
const MAX_CAPTURED_OUTPUT_CHARACTERS = 64 * 1024;
const FULL_SUITE_TIMEOUT_MILLISECONDS = 10 * 60_000;
const JOURNEY_TIMEOUT_MILLISECONDS = 120_000;
const requestedScope = process.argv[2];
const outerTimeoutMilliseconds =
  requestedScope === "desktop-journey" ||
  requestedScope === "first-run-boundary"
    ? JOURNEY_TIMEOUT_MILLISECONDS
    : FULL_SUITE_TIMEOUT_MILLISECONDS;

if (
  requestedScope !== undefined &&
  requestedScope !== "desktop-journey" &&
  requestedScope !== "first-run-boundary"
) {
  throw new TypeError(
    `Unsupported utility integration scope: ${requestedScope}`
  );
}

function appendOutput(existing, chunk) {
  const combined = `${existing}${String(chunk)}`;
  return combined.slice(-MAX_CAPTURED_OUTPUT_CHARACTERS);
}

function hasCommand(command) {
  const probe =
    process.platform === "win32"
      ? spawnSync("where.exe", [command], { stdio: "ignore" })
      : spawnSync("sh", ["-c", `command -v ${command}`], {
          stdio: "ignore"
        });
  return probe.status === 0;
}

function electronInvocation(electronPath, fixturePath, userDataPath) {
  const electronArguments = [
    fixturePath,
    `--user-data-dir=${userDataPath}`,
    "--disable-gpu"
  ];
  if (
    process.platform === "linux" &&
    process.env.DISPLAY === undefined &&
    process.env.WAYLAND_DISPLAY === undefined
  ) {
    if (!hasCommand("xvfb-run")) {
      throw new Error(
        "Electron utility integration requires DISPLAY, WAYLAND_DISPLAY, or xvfb-run on Linux"
      );
    }
    return {
      args: ["--auto-servernum", electronPath, ...electronArguments],
      command: "xvfb-run"
    };
  }
  return { args: electronArguments, command: electronPath };
}

function runElectron(invocation, env) {
  return new Promise((resolveRun, rejectRun) => {
    let stderr = "";
    let stdout = "";
    let timedOut = false;
    const child = spawn(invocation.command, invocation.args, {
      cwd: DESKTOP_ROOT,
      env,
      shell: false,
      stdio: ["ignore", "pipe", "pipe"]
    });
    child.stdout.on("data", (chunk) => {
      stdout = appendOutput(stdout, chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr = appendOutput(stderr, chunk);
    });
    child.once("error", rejectRun);

    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 2_000).unref();
    }, outerTimeoutMilliseconds);

    child.once("exit", (code, signal) => {
      clearTimeout(timeout);
      resolveRun({ code, signal, stderr, stdout, timedOut });
    });
  });
}

async function main() {
  const createdTemporaryDirectory = await mkdtemp(
    join(tmpdir(), "cbb-utility-integration-")
  );
  // macOS exposes its temporary root through /var, which is a symlink to
  // /private/var. Canonicalize before passing the database path to SQLite's
  // NOFOLLOW boundary so the fixture exercises the same symlink-safe path
  // policy as the real app-owned user-data directory.
  const temporaryDirectory = await realpath(createdTemporaryDirectory);
  const userDataPath = join(temporaryDirectory, "user-data");
  const databasePath = join(temporaryDirectory, "utility.sqlite");
  const resultPath = join(temporaryDirectory, "result.json");
  const fixturePath = resolve(
    DESKTOP_ROOT,
    "build/verification/utility-integration-fixture.cjs"
  );
  const utilityHostPath = resolve(
    DESKTOP_ROOT,
    "dist-electron/utility-host.cjs"
  );
  const nativeLoaderPath = resolve(DESKTOP_ROOT, "build/native/index.cjs");
  const electronPath = require("electron");
  let evidence;
  let execution;
  let fixtureResult;

  try {
    await mkdir(userDataPath, { recursive: true });
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.VITE_DEV_SERVER_URL;
    delete env.CBB_UTILITY_TEST_SCOPE;
    Object.assign(env, {
      CBB_SIM_BINDINGS_PATH: nativeLoaderPath,
      CBB_UTILITY_PROCESS_INTEGRATION: "1",
      CBB_UTILITY_TEST_DATABASE: databasePath,
      CBB_UTILITY_TEST_HOST: utilityHostPath,
      CBB_UTILITY_TEST_RESULT: resultPath,
      CBB_UTILITY_TEST_USER_DATA: userDataPath,
      NODE_ENV: "test"
    });
    if (requestedScope !== undefined) {
      env.CBB_UTILITY_TEST_SCOPE = requestedScope;
    }

    const invocation = electronInvocation(
      electronPath,
      fixturePath,
      userDataPath
    );
    execution = await runElectron(invocation, env);
    if (execution.timedOut) {
      throw new Error(
        `Electron utility integration exceeded ${outerTimeoutMilliseconds}ms`
      );
    }
    try {
      fixtureResult = JSON.parse(await readFile(resultPath, "utf8"));
    } catch {
      fixtureResult = undefined;
    }
    if (execution.code !== 0) {
      const fixtureDetail =
        fixtureResult?.error?.stack ?? fixtureResult?.error?.message;
      throw new Error(
        `Electron utility integration exited with ${execution.code ?? execution.signal}\n${
          fixtureResult?.activeScenario === undefined
            ? ""
            : `Scenario: ${fixtureResult.activeScenario}\n`
        }${fixtureDetail ?? execution.stderr}`
      );
    }

    assert.ok(fixtureResult, "Electron fixture did not write a JSON result");
    assert.equal(fixtureResult.status, "passed");
    evidence = {
      ...fixtureResult,
      launch: {
        command: invocation.command,
        fixturePath,
        nativeLoaderPath,
        utilityHostPath
      },
      status: "passed"
    };
    if (fixtureResult.scope === "desktop-journey") {
      const journey = fixtureResult.scenarios.desktopJourney;
      assert.equal(journey.instantPersisted, true);
      assert.equal(journey.dashboardReloadFinal, true);
      assert.equal(journey.recordAfter, journey.recordBefore + 1);
      assert.equal(journey.utilityDisposed, true);
      console.log(
        `PASS desktop journey: save=${journey.createdSaveId}, program=${journey.programId}, game=${journey.dueGameId}, record=${journey.recordBefore}->${journey.recordAfter}, roster=${journey.reloadedRosterPlayers}, instant-persisted=${journey.instantPersisted}, dashboard-reloaded=${journey.dashboardReloadFinal}, utility-disposed=${journey.utilityDisposed}`
      );
      return;
    }
    if (fixtureResult.scope === "first-run-boundary") {
      const boundary = fixtureResult.scenarios.firstRunBoundary;
      assert.equal(boundary.createdControlConfigured, false);
      assert.equal(boundary.loadedControlConfigured, false);
      assert.equal(boundary.programCount, 364);
      console.log(
        `PASS first-run utility boundary: save=${boundary.saveId}, programs=${boundary.programCount}, utility=${boundary.utilityProcessId}`
      );
      return;
    }
    console.log(
      `PASS Electron utility process: Electron ${fixtureResult.process.electron}, main PID ${fixtureResult.process.mainProcessId}`
    );
    console.log(
      `PASS cooperative cancellation: checkpoint ${fixtureResult.scenarios.cancellation.persistedCheckpoint} of ${fixtureResult.scenarios.cancellation.total}`
    );
    console.log(
      `PASS utility restart: PID ${fixtureResult.scenarios.crashRecovery.originalUtilityProcessId} -> ${fixtureResult.scenarios.crashRecovery.restartedUtilityProcessId}`
    );
    console.log(
      `PASS dynasty reopen: ${fixtureResult.scenarios.dynasty.programId}, rollback=${fixtureResult.scenarios.dynasty.invalidRollbackDigest}, revision=${fixtureResult.scenarios.dynasty.savedBasketballRevision}`
    );
    console.log(
      `PASS editor pack authority: parent=${fixtureResult.scenarios.editorPack.currentParentPackId}, revision=${fixtureResult.scenarios.editorPack.revision}, receipts=${fixtureResult.scenarios.editorPack.receiptCount}`
    );
    console.log(
      `PASS recruiting: ${fixtureResult.scenarios.recruiting.prospectCount} prospects, deterministic=${fixtureResult.scenarios.recruiting.deterministicDigest}, offer-blocked=${fixtureResult.scenarios.recruiting.offerBlockedWithoutMutation}, restart=${fixtureResult.scenarios.recruiting.reopenedAfterUtilityRestart}`
    );
    console.log(
      `PASS development: ${fixtureResult.scenarios.development.initializedPlayers} players, revision=${fixtureResult.scenarios.development.revision}, persisted=${fixtureResult.scenarios.development.mutationPersisted}, restart=${fixtureResult.scenarios.development.reopenedAfterUtilityRestart}`
    );
    console.log(
      `PASS careers: player=${fixtureResult.scenarios.careers.playerId}, revision=${fixtureResult.scenarios.careers.indexRevision}, exact-player=${fixtureResult.scenarios.careers.playerProjectionReopenedExactly}, exact-risk=${fixtureResult.scenarios.careers.riskProjectionReopenedExactly}, hidden-truth=${fixtureResult.scenarios.careers.hiddenTruthExcluded}`
    );
    console.log(
      `PASS live game: ${fixtureResult.scenarios.liveGame.persistedGameId}, instant-persisted=${fixtureResult.scenarios.liveGame.instantPersisted}, dashboard-reloaded=${fixtureResult.scenarios.liveGame.dashboardReloadFinal}, instant-watch=${fixtureResult.scenarios.liveGame.instantMatchesWatch}, halftime-prefix=${fixtureResult.scenarios.liveGame.halftimePrefixEvents}, utility-cleanup=${fixtureResult.scenarios.liveGame.utilityExitCleanup}`
    );
    console.log(
      `PASS save backup: ${fixtureResult.scenarios.saveBackup.baseBackupId} restored=${fixtureResult.scenarios.saveBackup.exactDigestRestored}, corrupt-fallback=${fixtureResult.scenarios.saveBackup.corruptNewestBackupId}, live-lease=${fixtureResult.scenarios.saveBackup.liveLeaseBlockedRestore}, future-schema=${fixtureResult.scenarios.saveBackup.futureSchemaErrorCode}`
    );
  } catch (error) {
    evidence = {
      error:
        error instanceof Error
          ? { message: error.message, stack: error.stack }
          : String(error),
      execution,
      fixtureResult,
      generatedAt: new Date().toISOString(),
      platform: {
        architecture: process.arch,
        node: process.version,
        os: process.platform
      },
      status: "failed"
    };
    throw error;
  } finally {
    if (evidence !== undefined) {
      const evidenceFileName =
        fixtureResult?.scope === "desktop-journey"
          ? "desktop-journey.json"
          : fixtureResult?.scope === "first-run-boundary"
            ? "first-run-boundary.json"
            : "utility-process.json";
      const evidencePath = await writeEvidence(evidenceFileName, evidence);
      if (evidencePath !== null) {
        console.log(`Evidence: ${evidencePath}`);
      }
    }
    await rm(temporaryDirectory, { force: true, recursive: true });
  }
}

await main();
