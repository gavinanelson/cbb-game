import assert from "node:assert/strict";
import test from "node:test";

import {
  assertExactManagementDomainPersistence,
  assertManagementDomainCoherence,
  assertSingleCalendarSuccessor
} from "./packaged-management-domain-evidence.mjs";

const digest = (character) => character.repeat(64);

function fixture({ day = 4, sequence = 9 } = {}) {
  const summary = {
    control: { configured: true, mode: "coach", programId: "program-1" },
    day,
    phase: "regular-season",
    seasonId: "season-2026",
    seasonRevision: 3,
    seasonYear: 2026,
    worldRevision: 2
  };
  return {
    authorityMode: "coach-career",
    careers: {
      checkpointSequence: sequence,
      index: {
        authorityMode: "coach-career",
        controlledProgramId: "program-1",
        day,
        playerCount: 4_732,
        revision: 1
      }
    },
    development: {
      checkpointDigest: digest("d"),
      checkpointSequence: sequence - 1,
      digest: digest("e"),
      players: [{ id: "player-1" }],
      programId: "program-1",
      revision: 1,
      seasonId: "season-2026"
    },
    economy: {
      checkpointDigest: digest("b"),
      checkpointSequence: sequence - 2,
      currentSeason: 2026,
      digest: digest("c"),
      programId: "program-1",
      revision: 1
    },
    orchestration: {
      boundary: {
        checkpointDigest: digest("f"),
        day,
        phase: "regular-season",
        previousCheckpointDigest: digest("a"),
        seasonId: "season-2026",
        seasonRevision: 3,
        seasonYear: 2026,
        sequence,
        worldRevision: 2
      }
    },
    programId: "program-1",
    programs: {
      checkpointDigest: digest("8"),
      checkpointSequence: sequence,
      controlledProgram: { id: "program-1" },
      day,
      digest: digest("9"),
      mode: "coach-career",
      revision: 2,
      season: 2026
    },
    recruiting: {
      checkpointDigest: digest("6"),
      digest: digest("7"),
      phase: "regular-season",
      program: { id: "program-1" },
      revision: 2,
      seasonYear: 2026,
      totalProspectCount: 1_000,
      week: 0
    },
    summary
  };
}

test("summarizes a coherent five-domain authority snapshot", () => {
  const evidence = assertManagementDomainCoherence(fixture());

  assert.equal(evidence.programId, "program-1");
  assert.equal(evidence.authority.day, 4);
  assert.equal(evidence.programs.day, 4);
  assert.equal(evidence.careers.day, 4);
  assert.equal(evidence.development.playerCount, 1);
});

test("rejects a connected domain clock that is stale", () => {
  const candidate = fixture();
  candidate.careers.index.day -= 1;

  assert.throws(
    () => assertManagementDomainCoherence(candidate),
    /Expected values to be strictly equal/
  );
});

test("requires one exact checkpoint successor for the first UI advance", () => {
  const previous = assertManagementDomainCoherence(
    fixture({ day: 0, sequence: 8 })
  );
  const currentFixture = fixture({ day: 4, sequence: 9 });
  currentFixture.orchestration.boundary.previousCheckpointDigest =
    previous.orchestration.checkpointDigest;
  const current = assertManagementDomainCoherence(currentFixture);

  assertSingleCalendarSuccessor(previous, current);
  assertExactManagementDomainPersistence(current, structuredClone(current));

  const skipped = structuredClone(current);
  skipped.orchestration.checkpointSequence += 1;
  assert.throws(
    () => assertSingleCalendarSuccessor(previous, skipped),
    /Expected values to be strictly equal/
  );
});
