import assert from "node:assert/strict";
import test from "node:test";

import {
  validatePersistenceSnapshot,
  validateSimulationResult
} from "./native-boundary.mjs";

const request = {
  contractVersion: 1,
  game: {
    away: { id: "away" },
    gameId: "game-1",
    home: { id: "home" }
  },
  requestId: "request-1"
};
const result = {
  away: { teamId: "away" },
  checksum: "a".repeat(64),
  contractVersion: 1,
  gameId: "game-1",
  home: { teamId: "home" },
  requestId: "request-1",
  simulationVersion: "0.1.0"
};
const snapshot = {
  gameResult: {
    checksum: result.checksum,
    contract_version: 1,
    game_id: "game-1",
    payload_json: JSON.stringify(result),
    request_id: "request-1",
    simulation_version: "0.1.0"
  },
  journalMode: "wal",
  metadata: {
    contract_version: 1,
    generated_universe_version: "1",
    pack_schema_version: 1,
    rng_version: "1",
    ruleset_version: "1",
    schema_version: 21,
    simulation_version: "0.1.0"
  },
  migrations: Array.from({ length: 21 }, (_unused, index) => index + 1),
  userVersion: 21
};

test("native boundary validation accepts a complete persisted result", () => {
  assert.doesNotThrow(() => validateSimulationResult(result, request));
  assert.doesNotThrow(() => validatePersistenceSnapshot(snapshot, result));
});

test("native boundary validation rejects non-WAL and mismatched payloads", () => {
  assert.throws(
    () =>
      validatePersistenceSnapshot(
        { ...snapshot, journalMode: "delete" },
        result
      ),
    /Expected values to be strictly equal/
  );
  assert.throws(
    () =>
      validatePersistenceSnapshot(
        {
          ...snapshot,
          gameResult: {
            ...snapshot.gameResult,
            payload_json: JSON.stringify({ ...result, gameId: "other" })
          }
        },
        result
      ),
    /Expected values to be strictly deep-equal/
  );
});

test("native boundary validation rejects a stale save schema", () => {
  assert.throws(
    () =>
      validatePersistenceSnapshot(
        {
          ...snapshot,
          metadata: { ...snapshot.metadata, schema_version: 20 },
          migrations: snapshot.migrations.slice(0, 20),
          userVersion: 20
        },
        result
      ),
    /Expected values to be strictly equal/
  );
});
