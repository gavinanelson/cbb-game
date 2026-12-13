import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

import { writeEvidence } from "./lib/evidence.mjs";
import {
  validatePersistenceSnapshot,
  validateSimulationResult
} from "./lib/native-boundary.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");
const ADDON_PATH = resolve(ROOT, "apps/desktop/build/native/index.cjs");
const FIXTURE_PATH = resolve(
  ROOT,
  "packages/contracts/fixtures/simulate-game-request.v1.json"
);
const require = createRequire(import.meta.url);

function readSnapshot(databasePath, gameId) {
  const database = new DatabaseSync(databasePath);
  try {
    const journalMode = database
      .prepare("PRAGMA journal_mode")
      .get().journal_mode;
    const userVersion = database
      .prepare("PRAGMA user_version")
      .get().user_version;
    const migrations = database
      .prepare("SELECT version FROM schema_migrations ORDER BY version")
      .all()
      .map(({ version }) => version);
    const metadata = database
      .prepare(
        `SELECT
          schema_version,
          contract_version,
          simulation_version,
          ruleset_version,
          rng_version,
          pack_schema_version,
          generated_universe_version
        FROM save_metadata
        WHERE singleton = 1`
      )
      .get();
    const gameResult = database
      .prepare(
        `SELECT
          game_id,
          request_id,
          contract_version,
          simulation_version,
          checksum,
          payload_json
        FROM game_results
        WHERE game_id = ?`
      )
      .get(gameId);
    assert.ok(metadata, "save_metadata singleton was not persisted");
    assert.ok(gameResult, `game result ${gameId} was not persisted`);
    return { gameResult, journalMode, metadata, migrations, userVersion };
  } finally {
    database.close();
  }
}

async function run() {
  const temporaryDirectory = await mkdtemp(
    join(tmpdir(), "cbb-native-boundary-")
  );
  const databasePath = join(temporaryDirectory, "boundary-smoke.sqlite");
  let evidence;

  try {
    const requestText = await readFile(FIXTURE_PATH, "utf8");
    const request = JSON.parse(requestText);
    const addon = require(ADDON_PATH);
    assert.equal(
      typeof addon.simulateGameAndPersist,
      "function",
      "native addon does not export simulateGameAndPersist"
    );

    const resultText = await addon.simulateGameAndPersist(
      requestText,
      databasePath
    );
    const result = JSON.parse(resultText);
    validateSimulationResult(result, request);

    const initialSnapshot = readSnapshot(databasePath, result.gameId);
    validatePersistenceSnapshot(initialSnapshot, result);

    const reopenedSnapshot = readSnapshot(databasePath, result.gameId);
    validatePersistenceSnapshot(reopenedSnapshot, result);
    assert.deepEqual(reopenedSnapshot, initialSnapshot);

    evidence = {
      addonPath: ADDON_PATH,
      database: {
        journalMode: reopenedSnapshot.journalMode,
        migrations: reopenedSnapshot.migrations,
        reopenedAfterNativeCompletion: true,
        schemaVersion: reopenedSnapshot.userVersion,
        metadata: reopenedSnapshot.metadata
      },
      generatedAt: new Date().toISOString(),
      platform: {
        arch: process.arch,
        node: process.version,
        os: process.platform
      },
      result: {
        checksum: result.checksum,
        gameId: result.gameId,
        requestId: result.requestId
      },
      status: "passed"
    };
    console.log(
      `PASS native persistence boundary: ${result.gameId} (${result.checksum.slice(0, 12)}…)`
    );
    console.log(
      `PASS SQLite close/reopen: WAL, schema ${reopenedSnapshot.userVersion}, migrations ${reopenedSnapshot.migrations.join(",")}`
    );
  } catch (caught) {
    evidence = {
      addonPath: ADDON_PATH,
      error:
        caught instanceof Error
          ? { message: caught.message, stack: caught.stack }
          : String(caught),
      generatedAt: new Date().toISOString(),
      platform: {
        arch: process.arch,
        node: process.version,
        os: process.platform
      },
      status: "failed"
    };
    throw caught;
  } finally {
    if (evidence) {
      const evidencePath = await writeEvidence(
        "native-boundary.json",
        evidence
      );
      if (evidencePath) {
        console.log(`Evidence: ${evidencePath}`);
      }
    }
    await rm(temporaryDirectory, { force: true, recursive: true });
  }
}

await run();
