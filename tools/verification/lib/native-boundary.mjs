import assert from "node:assert/strict";

const REQUIRED_METADATA_STRINGS = [
  "simulation_version",
  "ruleset_version",
  "rng_version",
  "generated_universe_version"
];
const CURRENT_SAVE_SCHEMA_VERSION = 21;

export function validateSimulationResult(result, request) {
  assert.equal(result.contractVersion, request.contractVersion);
  assert.equal(result.requestId, request.requestId);
  assert.equal(result.gameId, request.game.gameId);
  assert.equal(typeof result.simulationVersion, "string");
  assert.ok(result.simulationVersion.length > 0);
  assert.match(result.checksum, /^[a-f0-9]{64}$/);
  assert.equal(result.home.teamId, request.game.home.id);
  assert.equal(result.away.teamId, request.game.away.id);
}

export function validatePersistenceSnapshot(snapshot, result) {
  assert.equal(snapshot.journalMode.toLowerCase(), "wal");
  assert.equal(snapshot.userVersion, CURRENT_SAVE_SCHEMA_VERSION);
  assert.deepEqual(
    snapshot.migrations,
    Array.from(
      { length: CURRENT_SAVE_SCHEMA_VERSION },
      (_unused, index) => index + 1
    )
  );

  const metadata = snapshot.metadata;
  assert.equal(metadata.schema_version, snapshot.userVersion);
  assert.equal(metadata.contract_version, result.contractVersion);
  assert.equal(metadata.simulation_version, result.simulationVersion);
  assert.equal(metadata.pack_schema_version, 1);
  for (const field of REQUIRED_METADATA_STRINGS) {
    assert.equal(typeof metadata[field], "string");
    assert.ok(metadata[field].length > 0, `${field} must be non-empty`);
  }

  const stored = snapshot.gameResult;
  assert.equal(stored.game_id, result.gameId);
  assert.equal(stored.request_id, result.requestId);
  assert.equal(stored.contract_version, result.contractVersion);
  assert.equal(stored.simulation_version, result.simulationVersion);
  assert.equal(stored.checksum, result.checksum);
  assert.deepEqual(JSON.parse(stored.payload_json), result);
}
