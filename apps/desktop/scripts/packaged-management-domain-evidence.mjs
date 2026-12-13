import assert from "node:assert/strict";

const DIGEST_PATTERN = /^[a-f0-9]{64}$/;

function assertDigest(value, label) {
  assert.match(value, DIGEST_PATTERN, `${label} must be a SHA-256 digest`);
}

function assertCheckpointAtOrBeforeAuthority(view, boundary, label) {
  assert.ok(
    view.checkpointSequence <= boundary.sequence,
    `${label} checkpoint cannot be ahead of orchestration`
  );
  assertDigest(view.checkpointDigest, `${label} checkpoint`);
}

/**
 * Assert the public coherence guarantees shared by the five connected
 * management domains and return a compact, evidence-safe snapshot.
 */
export function assertManagementDomainCoherence({
  authorityMode,
  careers,
  development,
  economy,
  orchestration,
  programId,
  programs,
  recruiting,
  summary
}) {
  const boundary = orchestration.boundary;

  assert.equal(summary.control.configured, true);
  assert.equal(summary.control.programId, programId);
  assert.equal(boundary.worldRevision, summary.worldRevision);
  assert.equal(boundary.seasonRevision, summary.seasonRevision);
  assert.equal(boundary.seasonId, summary.seasonId);
  assert.equal(boundary.seasonYear, summary.seasonYear);
  assert.equal(boundary.day, summary.day);
  assert.equal(boundary.phase, summary.phase);
  assertDigest(boundary.checkpointDigest, "orchestration checkpoint");

  assert.equal(programs.controlledProgram.id, programId);
  assert.equal(programs.mode, authorityMode);
  assert.equal(programs.season, summary.seasonYear);
  assert.equal(programs.day, summary.day);
  assertCheckpointAtOrBeforeAuthority(programs, boundary, "Programs");

  assert.equal(recruiting.program.id, programId);
  assert.equal(recruiting.seasonYear, summary.seasonYear);
  assert.equal(recruiting.phase, summary.phase);
  assertDigest(recruiting.checkpointDigest, "Recruiting checkpoint");

  assert.equal(economy.programId, programId);
  assert.equal(economy.currentSeason, summary.seasonYear);
  assertCheckpointAtOrBeforeAuthority(economy, boundary, "Economy");

  assert.equal(development.programId, programId);
  assert.equal(development.seasonId, summary.seasonId);
  assertCheckpointAtOrBeforeAuthority(development, boundary, "Development");

  assert.equal(careers.index.controlledProgramId, programId);
  assert.equal(careers.index.authorityMode, authorityMode);
  assert.equal(careers.index.day, summary.day);
  assert.ok(
    careers.checkpointSequence <= boundary.sequence,
    "Careers checkpoint cannot be ahead of orchestration"
  );

  return {
    authority: {
      day: summary.day,
      phase: summary.phase,
      seasonId: summary.seasonId,
      seasonRevision: summary.seasonRevision,
      seasonYear: summary.seasonYear,
      worldRevision: summary.worldRevision
    },
    orchestration: {
      checkpointDigest: boundary.checkpointDigest,
      checkpointSequence: boundary.sequence,
      previousCheckpointDigest: boundary.previousCheckpointDigest
    },
    programs: {
      checkpointDigest: programs.checkpointDigest,
      checkpointSequence: programs.checkpointSequence,
      day: programs.day,
      digest: programs.digest,
      revision: programs.revision,
      season: programs.season
    },
    recruiting: {
      checkpointDigest: recruiting.checkpointDigest,
      digest: recruiting.digest,
      phase: recruiting.phase,
      prospectCount: recruiting.totalProspectCount,
      revision: recruiting.revision,
      seasonYear: recruiting.seasonYear,
      week: recruiting.week
    },
    economy: {
      checkpointDigest: economy.checkpointDigest,
      checkpointSequence: economy.checkpointSequence,
      currentSeason: economy.currentSeason,
      digest: economy.digest,
      revision: economy.revision
    },
    development: {
      checkpointDigest: development.checkpointDigest,
      checkpointSequence: development.checkpointSequence,
      digest: development.digest,
      playerCount: development.players.length,
      revision: development.revision,
      seasonId: development.seasonId
    },
    careers: {
      authorityMode: careers.index.authorityMode,
      checkpointSequence: careers.checkpointSequence,
      day: careers.index.day,
      playerCount: careers.index.playerCount,
      revision: careers.index.revision
    },
    programId
  };
}

export function assertSingleCalendarSuccessor(previous, current) {
  assert.ok(
    current.authority.day > previous.authority.day,
    "calendar successor must move the canonical day forward"
  );
  assert.equal(
    current.orchestration.checkpointSequence,
    previous.orchestration.checkpointSequence + 1
  );
  assert.equal(
    current.orchestration.previousCheckpointDigest,
    previous.orchestration.checkpointDigest
  );
}

export function assertExactManagementDomainPersistence(expected, actual) {
  assert.deepEqual(actual, expected);
}
