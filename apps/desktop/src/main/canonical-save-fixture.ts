import {
  CONTRACT_VERSION,
  type AdvanceCalendarResult,
  type DynastySummary,
  type EconomyView,
  type InstitutionalPublicAction
} from "@cbb/contracts";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";

import { app } from "electron";

import { DynastyClient } from "./dynasty-client.js";
import { CareersClient } from "./careers-client.js";
import { DevelopmentClient } from "./development-client.js";
import { EconomyClient } from "./economy-client.js";
import { LiveGameClient } from "./live-game-client.js";
import { PlayerStatisticsClient } from "./player-statistics-client.js";
import { ProgramsClient } from "./programs-client.js";
import { RecruitingClient } from "./recruiting-client.js";
import { SaveBackupClient } from "./save-backup-client.js";
import { UtilityProcessManager } from "./utility-process-manager.js";
import {
  DETERMINISTIC_FIXTURE_ARCHIVE_CONTRACT,
  assertDirectoryTreesEqual,
  bufferSha256,
  createDeterministicDirectoryArchive,
  deterministicGunzip,
  deterministicGzip,
  extractDeterministicDirectoryArchive
} from "./deterministic-fixture-archive.js";

const TIMEOUT_MILLISECONDS = 120_000;
const SOURCE_REPORTED_PLAY_SHA256 =
  "8bca1807e5db4b53458c632ef79cd7fa26425a5ce85c3481b5a107174720a71b";
const execFileAsync = promisify(execFile);
const FACILITY_CATEGORIES = [
  "training-strength",
  "sports-medicine",
  "development-analytics",
  "recruiting-hospitality",
  "academic-support",
  "arena-atmosphere",
  "scouting-video",
  "marketing-media"
] as const satisfies readonly Extract<
  InstitutionalPublicAction,
  { action: "start-funded-facility-project" }
>["category"][];

interface FixtureWitness {
  readonly id: string;
  readonly members: readonly MemberWitness[];
  readonly invariants: Readonly<Record<string, unknown>>;
  readonly commands: readonly string[];
}

interface MemberWitness {
  readonly name: string;
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly summary?: DynastySummary;
}

interface RecipeWitness {
  readonly id: string;
  readonly startingMember: string;
  readonly output: MemberWitness;
  readonly sourceSha256Before: string;
  readonly sourceSha256After: string;
  readonly sourceImmutable: boolean;
  readonly before: Readonly<Record<string, unknown>>;
  readonly after: Readonly<Record<string, unknown>>;
  readonly relaunch: Readonly<Record<string, unknown>>;
  readonly commands: readonly string[];
}

interface ActiveScenario {
  readonly fixtureId: string;
  readonly command: string;
  readonly startedAt: string;
}

interface PackagedMemberWitness {
  readonly fixtureId: string;
  readonly memberName: string;
  readonly sourcePath: string;
  readonly sourceBytes: number;
  readonly sourceSha256: string;
  readonly packagedPath: string;
  readonly packagedBytes: number;
  readonly packagedSha256: string;
  readonly format: "gzip" | "ustar+gzip";
  readonly exactDecodeEqual: true;
}

let activeFixtureId = "generator-startup";
let progressRecorder:
  ((activeScenario: ActiveScenario) => Promise<void>) | undefined;

function requiredAbsolutePath(name: string): string {
  const value = process.env[name];
  if (value === undefined || !isAbsolute(value)) {
    throw new Error(`${name} must be an absolute path`);
  }
  return value;
}

async function withTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${label} exceeded ${TIMEOUT_MILLISECONDS}ms`)),
      TIMEOUT_MILLISECONDS
    );
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function boundary<T>(
  command: string,
  operation: () => Promise<T>
): Promise<T> {
  await progressRecorder?.({
    fixtureId: activeFixtureId,
    command,
    startedAt: new Date().toISOString()
  });
  return withTimeout(operation(), command);
}

async function sha256(path: string): Promise<string> {
  return createHash("sha256")
    .update(await readFile(path))
    .digest("hex");
}

function sqlString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

async function snapshotDatabase(
  source: string,
  destination: string
): Promise<void> {
  await mkdir(dirname(destination), { recursive: true });
  const database = new DatabaseSync(source);
  try {
    database.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    database.exec(`VACUUM INTO ${sqlString(destination)}`);
  } finally {
    database.close();
  }
}

function databaseCounts(path: string): Record<string, number> {
  const database = new DatabaseSync(path, { readOnly: true });
  try {
    const count = (table: string): number => {
      const row = database
        .prepare(`SELECT COUNT(*) AS count FROM ${table}`)
        .get() as { count: number | bigint };
      return Number(row.count);
    };
    const seasonRow = database
      .prepare(
        "SELECT payload_json AS payloadJson FROM season_state WHERE singleton = 1"
      )
      .get() as { payloadJson: string } | undefined;
    const season =
      seasonRow === undefined
        ? undefined
        : (JSON.parse(seasonRow.payloadJson) as {
            schedule: { games: readonly { status: string }[] };
          });
    return {
      detailedGameResults: count("detailed_game_results"),
      gameResults: count("game_results"),
      finalizedScheduleGames:
        season?.schedule.games.filter((game) => game.status === "final")
          .length ?? 0,
      recruitingJournal: count("recruiting_journal"),
      economyJournal: count("economy_journal")
    };
  } finally {
    database.close();
  }
}

function basketballHeadCoachId(path: string, programId: string): string {
  const database = new DatabaseSync(path, { readOnly: true });
  try {
    const row = database
      .prepare(
        "SELECT payload_json AS payloadJson FROM basketball_state WHERE singleton = 1"
      )
      .get() as { payloadJson: string };
    const basketball = JSON.parse(row.payloadJson) as {
      rosters: readonly { programId: string; headCoachId: string }[];
    };
    const roster = basketball.rosters.find(
      (candidate) => candidate.programId === programId
    );
    assert.ok(roster);
    return roster.headCoachId;
  } finally {
    database.close();
  }
}

function orchestrationDomainRefs(path: string): Record<string, boolean> {
  const database = new DatabaseSync(path, { readOnly: true });
  try {
    const row = database
      .prepare(
        "SELECT payload_json AS payloadJson FROM orchestration_state WHERE singleton = 1"
      )
      .get() as { payloadJson: string } | undefined;
    assert.ok(row);
    const boundary = JSON.parse(row.payloadJson) as {
      domainBoundaries: readonly {
        domain: string;
        stateReference?: unknown;
        blocker?: string;
      }[];
    };
    return Object.fromEntries(
      boundary.domainBoundaries.map((domain) => [
        domain.domain,
        domain.stateReference !== undefined && domain.stateReference !== null
      ])
    );
  } finally {
    database.close();
  }
}

async function memberWitness(
  name: string,
  path: string,
  utilityManager: UtilityProcessManager,
  loadSummary = true
): Promise<MemberWitness> {
  let summary: DynastySummary | undefined;
  if (loadSummary) {
    const client = new DynastyClient(path, { utilityManager });
    try {
      summary = (
        await boundary(`load ${name}`, () =>
          client.loadSummary({
            contractVersion: CONTRACT_VERSION,
            requestId: `fnd003-load-${name.replaceAll(/[^a-z0-9]/g, "-")}`
          })
        )
      ).summary;
    } finally {
      client.dispose();
    }
  }
  return {
    name,
    path,
    bytes: (await stat(path)).size,
    sha256: await sha256(path),
    ...(summary === undefined ? {} : { summary })
  };
}

async function packageFixtureMembers(
  fixtures: readonly FixtureWitness[]
): Promise<{
  fixtures: FixtureWitness[];
  members: PackagedMemberWitness[];
  withinRunModeCopiesByteIdentical: true;
}> {
  const members: PackagedMemberWitness[] = [];
  const packagedFixtures: FixtureWitness[] = [];
  for (const fixture of fixtures) {
    const packagedMembers: MemberWitness[] = [];
    for (const member of fixture.members) {
      const source = await readFile(member.path);
      assert.equal(source.length, member.bytes);
      assert.equal(bufferSha256(source), member.sha256);
      if (member.path.endsWith(".tar.gz")) {
        assert.ok(deterministicGunzip(source).length >= 1_024);
        packagedMembers.push(member);
        members.push({
          fixtureId: fixture.id,
          memberName: member.name,
          sourcePath: member.path,
          sourceBytes: member.bytes,
          sourceSha256: member.sha256,
          packagedPath: member.path,
          packagedBytes: member.bytes,
          packagedSha256: member.sha256,
          format: "ustar+gzip",
          exactDecodeEqual: true
        });
        continue;
      }
      const compressed = deterministicGzip(source);
      assert.deepEqual(deterministicGunzip(compressed), source);
      const packagedPath = `${member.path}.gz`;
      await writeFile(packagedPath, compressed, { flag: "wx" });
      const packaged: MemberWitness = {
        ...member,
        path: packagedPath,
        bytes: compressed.length,
        sha256: bufferSha256(compressed)
      };
      packagedMembers.push(packaged);
      members.push({
        fixtureId: fixture.id,
        memberName: member.name,
        sourcePath: member.path,
        sourceBytes: member.bytes,
        sourceSha256: member.sha256,
        packagedPath,
        packagedBytes: packaged.bytes,
        packagedSha256: packaged.sha256,
        format: "gzip",
        exactDecodeEqual: true
      });
    }
    packagedFixtures.push({ ...fixture, members: packagedMembers });
  }
  const dueMembers = members.filter(
    (member) => member.fixtureId === "regular-season-due-game"
  );
  assert.equal(dueMembers.length, 4);
  assert.equal(
    new Set(dueMembers.map((member) => member.sourceSha256)).size,
    1
  );
  assert.equal(
    new Set(dueMembers.map((member) => member.packagedSha256)).size,
    1
  );
  return {
    fixtures: packagedFixtures,
    members,
    withinRunModeCopiesByteIdentical: true
  };
}

async function createDynasty(
  path: string,
  seed: string,
  mode: "program" | "coach",
  utilityManager: UtilityProcessManager,
  requestPrefix: string
): Promise<DynastySummary> {
  const client = new DynastyClient(path, { utilityManager });
  try {
    const created = (
      await boundary(`${requestPrefix} create dynasty`, () =>
        client.createDynasty({
          contractVersion: CONTRACT_VERSION,
          requestId: `${requestPrefix}-create`,
          mode,
          seed,
          rules: { preset: "coastline-v1", startSeason: 2026 }
        })
      )
    ).summary;
    if (mode === "coach") return created;
    return (
      await boundary(`${requestPrefix} configure control`, () =>
        client.configureControl({
          contractVersion: CONTRACT_VERSION,
          requestId: `${requestPrefix}-configure-control`,
          mode,
          programId: created.defaultProgramId
        })
      )
    ).summary;
  } finally {
    client.dispose();
  }
}

async function advanceToDueGame(
  path: string,
  programId: string,
  utilityManager: UtilityProcessManager,
  prefix: string
): Promise<{ result: AdvanceCalendarResult; calls: number }> {
  const client = new DynastyClient(path, { utilityManager });
  try {
    for (let calls = 1; calls <= 80; calls += 1) {
      const result = await boundary(`${prefix} advance ${calls}`, () =>
        client.advanceCalendar({
          contractVersion: CONTRACT_VERSION,
          requestId: `${prefix}-advance-${String(calls).padStart(3, "0")}`,
          programId
        })
      );
      if (
        result.stoppedFor === "scheduled-game" &&
        result.blockedByGameId !== undefined
      ) {
        assert.equal(
          result.dashboard.advanceBlockedByGameId,
          result.blockedByGameId
        );
        assert.equal(result.dashboard.nextGame?.gameId, result.blockedByGameId);
        return { result, calls };
      }
      if (result.stoppedFor !== "phase-boundary") {
        throw new Error(
          `${prefix} reached ${result.stoppedFor} before a regular due game`
        );
      }
    }
    throw new Error(`${prefix} did not reach a due game within 80 advances`);
  } finally {
    client.dispose();
  }
}

async function initializeManagementAuthorities(
  path: string,
  programId: string,
  utilityManager: UtilityProcessManager,
  prefix: string,
  authorityMode: "program" | "coach-career" = "program"
): Promise<{
  recruitingRevision: number;
  economyRevision: number;
  developmentRevision: number;
  careersRevision: number;
  careersCheckpointSequence: number;
}> {
  const recruiting = new RecruitingClient(path, { utilityManager });
  const economy = new EconomyClient(path, { utilityManager });
  const development = new DevelopmentClient(path, { utilityManager });
  const careers = new CareersClient(path, { utilityManager });
  try {
    const recruitingResult = await boundary(
      `${prefix} recruiting initialization`,
      () =>
        recruiting.initialize({
          contractVersion: CONTRACT_VERSION,
          requestId: `${prefix}-recruiting`,
          programId,
          checkpointAction: "continue"
        })
    );
    const recruitingBoard = recruitingResult.board;
    assert.ok(recruitingBoard);
    const economyResult = await boundary(
      `${prefix} economy initialization`,
      () =>
        economy.initialize({
          contractVersion: CONTRACT_VERSION,
          requestId: `${prefix}-economy`,
          programId,
          expectedCheckpointDigest: recruitingBoard.checkpointDigest,
          checkpointAction: "continue"
        })
    );
    const economyAuthority = economyResult.economy;
    assert.ok(economyAuthority);
    const developmentResult = await boundary(
      `${prefix} development initialization`,
      () =>
        development.initialize({
          contractVersion: CONTRACT_VERSION,
          requestId: `${prefix}-development`,
          programId,
          expectedCheckpointDigest: economyAuthority.checkpointDigest,
          checkpointAction: "continue"
        })
    );
    const developmentAuthority = developmentResult.development;
    assert.ok(developmentAuthority);
    const careersResult = await boundary(
      `${prefix} careers initialization`,
      () =>
        careers.initialize({
          contractVersion: CONTRACT_VERSION,
          requestId: `${prefix}-careers`,
          programId,
          authorityMode,
          expectedCheckpointDigest: developmentAuthority.checkpointDigest,
          checkpointAction: "continue"
        })
    );
    assert.ok(careersResult.careers);
    return {
      recruitingRevision: recruitingBoard.revision,
      economyRevision: economyAuthority.revision,
      developmentRevision: developmentAuthority.revision,
      careersRevision: careersResult.careers.index.revision,
      careersCheckpointSequence: careersResult.careers.checkpointSequence
    };
  } finally {
    recruiting.dispose();
    economy.dispose();
    development.dispose();
    careers.dispose();
  }
}

async function finishDueGame(
  path: string,
  programId: string,
  gameId: string,
  utilityManager: UtilityProcessManager,
  prefix: string
): Promise<{
  gameId: string;
  sessionId: string;
  homeScore: number;
  awayScore: number;
  gameDigest: string;
}> {
  const client = new LiveGameClient(path, { utilityManager });
  try {
    const started = await boundary(`${prefix} start instant`, () =>
      client.startSession({
        contractVersion: CONTRACT_VERSION,
        requestId: `${prefix}-start`,
        programId,
        gameId,
        mode: "instant"
      })
    );
    assert.equal(started.session.status, "complete");
    assert.equal(started.session.persisted, false);
    const finished = await boundary(`${prefix} finish instant`, () =>
      client.finishSession({
        contractVersion: CONTRACT_VERSION,
        requestId: `${prefix}-finish`,
        sessionId: started.session.sessionId,
        expectedSnapshotDigest: started.session.snapshotDigest
      })
    );
    assert.equal(finished.session.persisted, true);
    await boundary(`${prefix} close instant`, () =>
      client.closeSession({
        contractVersion: CONTRACT_VERSION,
        requestId: `${prefix}-close`,
        sessionId: finished.session.sessionId,
        expectedSnapshotDigest: finished.session.snapshotDigest,
        disposition: "close"
      })
    );
    return {
      gameId: finished.analytics.game.gameId,
      sessionId: finished.session.sessionId,
      homeScore: finished.analytics.recap.homeScore,
      awayScore: finished.analytics.recap.awayScore,
      gameDigest: finished.analytics.gameDigest
    };
  } finally {
    client.dispose();
  }
}

async function generateNewDynasty(
  workRoot: string,
  outputRoot: string,
  utilityManager: UtilityProcessManager
): Promise<FixtureWitness> {
  const workPath = join(workRoot, "new-dynasty.sqlite");
  const created = await createDynasty(
    workPath,
    "3003001",
    "coach",
    utilityManager,
    "fnd003-new"
  );
  assert.equal(created.control.configured, false);
  assert.equal(created.day, 0);
  assert.equal(created.programCount, 364);
  const outputPath = join(outputRoot, "new-dynasty", "primary.sqlite");
  await snapshotDatabase(workPath, outputPath);
  return {
    id: "new-dynasty",
    members: [
      await memberWitness("new-dynasty-primary", outputPath, utilityManager)
    ],
    invariants: {
      controlConfigured: false,
      day: created.day,
      programCount: created.programCount
    },
    commands: [
      "DynastyClient.createDynasty(mode=coach)",
      "DynastyClient.loadSummary"
    ]
  };
}

async function generateReportedPlayFailure(
  sourcePath: string,
  workRoot: string,
  outputRoot: string,
  utilityManager: UtilityProcessManager
): Promise<FixtureWitness> {
  const sourceDigest = await sha256(sourcePath);
  assert.equal(sourceDigest, SOURCE_REPORTED_PLAY_SHA256);
  const outputPath = join(
    outputRoot,
    "reported-play-failure",
    "primary.sqlite"
  );
  await mkdir(join(outputRoot, "reported-play-failure"), { recursive: true });
  await copyFile(sourcePath, outputPath);
  const member = await memberWitness(
    "reported-play-failure-primary",
    outputPath,
    utilityManager,
    false
  );
  assert.equal(member.sha256, SOURCE_REPORTED_PLAY_SHA256);
  const sourceDatabase = new DatabaseSync(outputPath, { readOnly: true });
  try {
    const row = sourceDatabase
      .prepare(
        "SELECT payload_json AS payloadJson FROM season_state WHERE singleton = 1"
      )
      .get() as { payloadJson: string };
    const season = JSON.parse(row.payloadJson) as { currentDay: number };
    assert.equal(season.currentDay, 160);
  } finally {
    sourceDatabase.close();
  }
  const validationPath = join(workRoot, "reported-play-validation.sqlite");
  await copyFile(sourcePath, validationPath);
  const validationDigestBefore = await sha256(validationPath);
  const validationBefore = new DatabaseSync(validationPath, { readOnly: true });
  const schemaBefore = Number(
    (
      validationBefore.prepare("PRAGMA user_version").get() as {
        user_version: number;
      }
    ).user_version
  );
  validationBefore.close();
  const validationMember = await memberWitness(
    "reported-play-validation-copy",
    validationPath,
    utilityManager
  );
  const validationAfter = new DatabaseSync(validationPath, { readOnly: true });
  const schemaAfter = Number(
    (
      validationAfter.prepare("PRAGMA user_version").get() as {
        user_version: number;
      }
    ).user_version
  );
  validationAfter.close();
  assert.equal(validationDigestBefore, SOURCE_REPORTED_PLAY_SHA256);
  assert.equal(schemaBefore, 20);
  assert.equal(schemaAfter, 21);
  assert.equal(validationMember.summary?.day, 160);
  assert.equal(validationMember.summary?.control.configured, true);
  assert.equal(await sha256(sourcePath), SOURCE_REPORTED_PLAY_SHA256);
  assert.equal(await sha256(outputPath), SOURCE_REPORTED_PLAY_SHA256);
  return {
    id: "reported-play-failure",
    members: [member],
    invariants: {
      copiedNotReconstructed: true,
      sourceArtifactPath: sourcePath,
      sourceSha256: sourceDigest,
      validationCopySha256Before: validationDigestBefore,
      validationCopySha256After: validationMember.sha256,
      validationSchemaBefore: schemaBefore,
      validationSchemaAfter: schemaAfter,
      validationDay: validationMember.summary?.day,
      validationControlConfigured: validationMember.summary?.control.configured,
      immutableSourceSha256After: await sha256(sourcePath),
      immutableOutputSha256After: await sha256(outputPath),
      userOriginalBytes: false,
      provenanceStatement:
        "This is the exact FND-001 acceptance copy, not the user's original save bytes."
    },
    commands: [
      "fs.copyFile(test-owned FND-001 acceptance copy)",
      "DynastyClient.loadSummary"
    ]
  };
}

async function generateDueCompletedAndModeCopies(
  workRoot: string,
  outputRoot: string,
  utilityManager: UtilityProcessManager
): Promise<readonly FixtureWitness[]> {
  const dueWorkPath = join(workRoot, "due.sqlite");
  const created = await createDynasty(
    dueWorkPath,
    "3003003",
    "program",
    utilityManager,
    "fnd003-due"
  );
  assert.equal(created.control.configured, true);
  const programId = created.defaultProgramId;
  const due = await advanceToDueGame(
    dueWorkPath,
    programId,
    utilityManager,
    "fnd003-due"
  );
  const dueGameId = due.result.blockedByGameId;
  assert.ok(dueGameId);
  const dueDir = join(outputRoot, "regular-season-due-game");
  await mkdir(dueDir, { recursive: true });
  const primaryPath = join(dueDir, "primary.sqlite");
  await snapshotDatabase(dueWorkPath, primaryPath);
  const modePaths = [
    join(dueDir, "mode-instant.sqlite"),
    join(dueDir, "mode-watch.sqlite"),
    join(dueDir, "mode-live-coach.sqlite")
  ];
  for (const modePath of modePaths) await copyFile(primaryPath, modePath);
  const dueMembers = await Promise.all(
    [primaryPath, ...modePaths].map((path, index) =>
      memberWitness(
        ["primary", "mode-instant", "mode-watch", "mode-live-coach"][index]!,
        path,
        utilityManager
      )
    )
  );
  assert.equal(new Set(dueMembers.map((member) => member.sha256)).size, 1);

  const activeWorkPath = join(workRoot, "active.sqlite");
  await copyFile(primaryPath, activeWorkPath);
  const activeClient = new LiveGameClient(activeWorkPath, { utilityManager });
  const activeStarted = await boundary("start canonical active session", () =>
    activeClient.startSession({
      contractVersion: CONTRACT_VERSION,
      requestId: "fnd003-active-start",
      programId,
      gameId: dueGameId,
      mode: "liveCoach"
    })
  );
  const activeAdvanced = await boundary(
    "advance canonical active session",
    () =>
      activeClient.advanceSession({
        contractVersion: CONTRACT_VERSION,
        requestId: "fnd003-active-advance",
        sessionId: activeStarted.session.sessionId,
        expectedSnapshotDigest: activeStarted.session.snapshotDigest,
        checkpointBatches: 1
      })
  );
  assert.notEqual(activeAdvanced.session.status, "complete");
  const firstUtilityProcessId =
    activeClient.utilityProcessIdForIntegrationTest();
  assert.equal(typeof firstUtilityProcessId, "number");
  activeClient.terminateUtilityForIntegrationTest();
  const activeResumed = await boundary(
    "resume canonical active session in fresh utility process",
    () =>
      activeClient.resumeSession({
        contractVersion: CONTRACT_VERSION,
        requestId: "fnd003-active-resume-fresh-process",
        sessionId: activeAdvanced.session.sessionId,
        expectedSnapshotDigest: activeAdvanced.session.snapshotDigest
      })
  );
  const secondUtilityProcessId =
    activeClient.utilityProcessIdForIntegrationTest();
  assert.equal(typeof secondUtilityProcessId, "number");
  assert.notEqual(secondUtilityProcessId, firstUtilityProcessId);
  assert.deepEqual(activeResumed.session, activeAdvanced.session);
  const activePath = join(outputRoot, "active-game", "primary.sqlite");
  await snapshotDatabase(activeWorkPath, activePath);
  activeClient.terminateUtilityForIntegrationTest();
  activeClient.dispose();

  const activeProofClient = new LiveGameClient(activePath, { utilityManager });
  const activeProof = await boundary(
    "resume canonical active output in another fresh utility process",
    () =>
      activeProofClient.resumeSession({
        contractVersion: CONTRACT_VERSION,
        requestId: "fnd003-active-output-resume",
        sessionId: activeAdvanced.session.sessionId,
        expectedSnapshotDigest: activeAdvanced.session.snapshotDigest
      })
  );
  assert.deepEqual(activeProof.session, activeAdvanced.session);
  activeProofClient.terminateUtilityForIntegrationTest();
  activeProofClient.dispose();
  const activeWitness: FixtureWitness = {
    id: "active-game",
    members: [
      await memberWitness("active-game-primary", activePath, utilityManager)
    ],
    invariants: {
      programId,
      gameId: activeProof.session.game.gameId,
      sessionId: activeProof.session.sessionId,
      snapshotDigest: activeProof.session.snapshotDigest,
      mode: activeProof.session.mode,
      status: activeProof.session.status,
      commandCount: activeProof.session.commandCount,
      persisted: activeProof.session.persisted,
      firstUtilityProcessId,
      secondUtilityProcessId,
      relaunchResumable: true,
      outputRelaunchResumable: true
    },
    commands: [
      "copy immutable regular-season-due-game source",
      "LiveGameClient.startSession(mode=liveCoach)",
      "LiveGameClient.advanceSession",
      "terminate utility child process",
      "LiveGameClient.resumeSession from SQLite checkpoint",
      "snapshot output and repeat resume in another fresh utility child process"
    ]
  };

  const completedWorkPath = join(workRoot, "completed.sqlite");
  await copyFile(primaryPath, completedWorkPath);
  const recordBefore = due.result.dashboard.wins + due.result.dashboard.losses;
  const final = await finishDueGame(
    completedWorkPath,
    programId,
    dueGameId,
    utilityManager,
    "fnd003-completed"
  );
  assert.equal(final.gameId, dueGameId);
  const completedDynasty = new DynastyClient(completedWorkPath, {
    utilityManager
  });
  let completedSummary: DynastySummary;
  let recordAfter: number;
  try {
    completedSummary = (
      await completedDynasty.loadSummary({
        contractVersion: CONTRACT_VERSION,
        requestId: "fnd003-completed-summary"
      })
    ).summary;
    const dashboard = (
      await completedDynasty.loadWeekDashboard({
        contractVersion: CONTRACT_VERSION,
        requestId: "fnd003-completed-dashboard",
        programId
      })
    ).dashboard;
    recordAfter = dashboard.wins + dashboard.losses;
    assert.equal(recordAfter, recordBefore + 1);
    assert.equal(
      dashboard.recentGames.some(
        (game) => game.gameId === dueGameId && game.status === "final"
      ),
      true
    );
  } finally {
    completedDynasty.dispose();
  }
  const completedPath = join(outputRoot, "completed-game", "primary.sqlite");
  await snapshotDatabase(completedWorkPath, completedPath);
  const countsBefore = databaseCounts(primaryPath);
  const counts = databaseCounts(completedPath);
  assert.equal(counts.detailedGameResults, 1);
  assert.equal(counts.gameResults, 0);
  assert.equal(
    counts.finalizedScheduleGames,
    (countsBefore.finalizedScheduleGames ?? 0) + 1
  );
  const restartControl = new LiveGameClient(completedPath, { utilityManager });
  restartControl.terminateUtilityForIntegrationTest();
  restartControl.dispose();
  const freshDynasty = new DynastyClient(completedPath, { utilityManager });
  const freshLive = new LiveGameClient(completedPath, { utilityManager });
  const freshStatistics = new PlayerStatisticsClient(completedPath, {
    utilityManager
  });
  let freshUtilityProcessId: number | undefined;
  let freshAnalyticsDigest: string | undefined;
  let freshPlayerRows: number | undefined;
  let freshHistoryGameStatus: string | undefined;
  try {
    const analytics = await freshLive.getAnalytics({
      contractVersion: CONTRACT_VERSION,
      requestId: "fnd003-completed-fresh-analytics",
      gameId: dueGameId,
      playByPlayOffset: 0,
      playByPlayLimit: 100
    });
    freshUtilityProcessId = freshLive.utilityProcessIdForIntegrationTest();
    assert.equal(typeof freshUtilityProcessId, "number");
    assert.equal(analytics.analytics.gameDigest, final.gameDigest);
    assert.equal(analytics.analytics.recap.homeScore, final.homeScore);
    assert.equal(analytics.analytics.recap.awayScore, final.awayScore);
    assert.equal(
      analytics.analytics.home.players.reduce(
        (total, player) => total + player.points,
        0
      ),
      final.homeScore
    );
    assert.equal(
      analytics.analytics.away.players.reduce(
        (total, player) => total + player.points,
        0
      ),
      final.awayScore
    );
    freshAnalyticsDigest = analytics.analytics.packageDigest;

    const [summary, dashboard, league, history, statistics] = await Promise.all(
      [
        freshDynasty.loadSummary({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-completed-fresh-summary"
        }),
        freshDynasty.loadWeekDashboard({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-completed-fresh-dashboard",
          programId
        }),
        freshDynasty.loadLeagueSnapshot({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-completed-fresh-league"
        }),
        freshDynasty.loadPostseasonHistory({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-completed-fresh-history",
          seasonId: completedSummary.seasonId
        }),
        freshStatistics.load({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-completed-fresh-statistics",
          season: completedSummary.seasonYear,
          scope: "current",
          minimumGames: 1,
          programId
        })
      ]
    );
    assert.equal(
      summary.summary.authoritativeDigest,
      completedSummary.authoritativeDigest
    );
    const recent = dashboard.dashboard.recentGames.find(
      (game) => game.gameId === dueGameId
    );
    assert.equal(recent?.status, "final");
    assert.deepEqual(
      [recent?.teamScore, recent?.opponentScore].sort(),
      [final.homeScore, final.awayScore].sort()
    );
    assert.equal(
      dashboard.dashboard.wins + dashboard.dashboard.losses,
      recordAfter
    );
    const standing = league.league.conferences
      .flatMap((conference) => conference.entries)
      .find((entry) => entry.programId === programId);
    assert.ok(standing);
    assert.equal(standing.wins + standing.losses, recordAfter);
    assert.ok(statistics.statistics.players.length >= 5);
    assert.equal(
      statistics.statistics.players.every((player) => player.games >= 1),
      true
    );
    freshPlayerRows = statistics.statistics.players.length;
    const historyGame = history.selectedSeason?.games.find(
      (game) => game.id === dueGameId
    );
    assert.equal(historyGame?.status, "final");
    assert.equal(historyGame?.teamScore !== undefined, true);
    assert.equal(historyGame?.opponentScore !== undefined, true);
    freshHistoryGameStatus = historyGame?.status;
  } finally {
    freshDynasty.dispose();
    freshLive.dispose();
    freshStatistics.dispose();
  }
  return [
    {
      id: "regular-season-due-game",
      members: dueMembers,
      invariants: {
        seasonId: due.result.dashboard.summary.seasonId,
        day: due.result.toDay,
        programId,
        gameId: dueGameId,
        advanceCalls: due.calls,
        allModeCopyDigestsEqual: true,
        immutableSourceDigest: dueMembers[0]!.sha256
      },
      commands: [
        "DynastyClient.createDynasty(mode=program)",
        "DynastyClient.advanceCalendar until scheduled-game",
        "SQLite WAL checkpoint + VACUUM INTO isolated snapshot"
      ]
    },
    activeWitness,
    {
      id: "completed-game",
      members: [
        await memberWitness(
          "completed-game-primary",
          completedPath,
          utilityManager
        )
      ],
      invariants: {
        seasonId: completedSummary.seasonId,
        programId,
        gameId: final.gameId,
        sessionId: final.sessionId,
        homeScore: final.homeScore,
        awayScore: final.awayScore,
        gameDigest: final.gameDigest,
        recordBefore,
        recordAfter,
        finalizedScheduleGamesBefore: countsBefore.finalizedScheduleGames,
        freshUtilityProcessId,
        freshAnalyticsDigest,
        freshPlayerRows,
        freshHistoryGameStatus,
        freshProcessAcceptance: {
          analyticsAndBoxScore: true,
          teamAndPlayerStatistics: true,
          record: true,
          standings: true,
          scheduleFinal: true,
          historyExactCurrentGame: true
        },
        ...counts
      },
      commands: [
        "copy immutable regular-season-due-game source",
        "LiveGameClient.startSession(mode=instant)",
        "LiveGameClient.finishSession",
        "LiveGameClient.closeSession",
        "DynastyClient.loadWeekDashboard after utility boundary"
      ]
    }
  ];
}

async function generateRecruitingWeek(
  workRoot: string,
  outputRoot: string,
  utilityManager: UtilityProcessManager
): Promise<FixtureWitness> {
  const workPath = join(workRoot, "recruiting.sqlite");
  const created = await createDynasty(
    workPath,
    "3003006",
    "coach",
    utilityManager,
    "fnd003-recruiting"
  );
  assert.equal(created.control.configured, false);
  const programId = created.defaultProgramId;
  const dynasty = new DynastyClient(workPath, { utilityManager });
  const recruiting = new RecruitingClient(workPath, { utilityManager });
  const economy = new EconomyClient(workPath, { utilityManager });
  const development = new DevelopmentClient(workPath, { utilityManager });
  const careers = new CareersClient(workPath, { utilityManager });
  try {
    const initialized = await boundary(
      "recruiting-week RecruitingClient.initialize",
      () =>
        recruiting.initialize({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-recruiting-initialize",
          programId,
          checkpointAction: "continue"
        })
    );
    const initializedBoard = initialized.board;
    assert.ok(initializedBoard);
    assert.ok(initializedBoard.totalProspectCount >= 96);
    const prospect = initializedBoard.prospects.find(
      (candidate) => candidate.onBoard
    );
    assert.ok(prospect);
    const scouted = await boundary(
      "recruiting-week RecruitingClient.scout",
      () =>
        recruiting.scout({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-recruiting-scout",
          expectedRevision: initializedBoard.revision,
          expectedDigest: initializedBoard.digest,
          expectedCheckpointDigest: initializedBoard.checkpointDigest,
          checkpointAction: "continue",
          playerId: prospect.playerId
        })
    );
    const scoutedBoard = scouted.board;
    assert.ok(scoutedBoard);
    const initializedEconomy = await boundary(
      "recruiting-week EconomyClient.initialize",
      () =>
        economy.initialize({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-economy-initialize",
          programId,
          expectedCheckpointDigest: scoutedBoard.checkpointDigest,
          checkpointAction: "continue"
        })
    );
    const initializedEconomyAuthority = initializedEconomy.economy;
    assert.ok(initializedEconomyAuthority);
    const economyBoard = await boundary(
      "recruiting-week RecruitingClient.loadBoard after Economy",
      () =>
        recruiting.loadBoard({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-recruiting-load-after-economy"
        })
    );
    const economyRecruitingBoard = economyBoard.board;
    assert.ok(economyRecruitingBoard);
    const offered = await boundary(
      "recruiting-week RecruitingClient.requestOffer",
      () =>
        recruiting.requestOffer({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-recruiting-offer",
          expectedRevision: economyRecruitingBoard.revision,
          expectedDigest: economyRecruitingBoard.digest,
          expectedCheckpointDigest: economyRecruitingBoard.checkpointDigest,
          checkpointAction: "continue",
          playerId: prospect.playerId,
          expectedEconomyRevision: initializedEconomyAuthority.revision,
          expectedEconomyDigest: initializedEconomyAuthority.digest,
          offer: {
            agreementId: "agr_fnd003_recruiting",
            institutionalAnnual: [170_000_000, 170_000_000],
            collectiveAnnual: [85_000_000, 85_000_000],
            estimatedIndependentEndorsement: 2_500_000,
            expectedRole: "starter",
            playingTimeLow: 24,
            playingTimeHigh: 32,
            purpose: "acquisition",
            guaranteed: true,
            buyout: { kind: "remaining-percent", basisPoints: 2_500 },
            coachChangeClause: { kind: "none" }
          }
        })
    );
    const offeredBoard = offered.board;
    assert.ok(offeredBoard);
    const visited = await boundary(
      "recruiting-week RecruitingClient.scheduleVisit",
      () =>
        recruiting.scheduleVisit({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-recruiting-visit",
          expectedRevision: offeredBoard.revision,
          expectedDigest: offeredBoard.digest,
          expectedCheckpointDigest: offeredBoard.checkpointDigest,
          checkpointAction: "continue",
          playerId: prospect.playerId,
          visitId: "vst_fnd003_recruiting",
          scheduledWeek: Math.max(1, offeredBoard.week + 1),
          themes: ["development", "playing-time"]
        })
    );
    const visitedBoard = visited.board;
    assert.ok(visitedBoard);
    const selected = visitedBoard.prospects.find(
      (candidate) => candidate.playerId === prospect.playerId
    );
    assert.ok(selected);
    assert.equal(selected.scheduledVisits.length, 1);
    const economyAfter = await boundary(
      "recruiting-week EconomyClient.load after recruiting",
      () =>
        economy.load({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-economy-after-recruiting"
        })
    );
    assert.ok(economyAfter.economy);
    assert.equal(
      economyAfter.economy.agreements.some(
        (agreement) => agreement.id === "agr_fnd003_recruiting"
      ),
      true
    );
    const initializedDevelopment = await boundary(
      "recruiting-week DevelopmentClient.initialize",
      () =>
        development.initialize({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-development-initialize",
          programId,
          expectedCheckpointDigest: visitedBoard.checkpointDigest,
          checkpointAction: "continue"
        })
    );
    const initializedDevelopmentAuthority = initializedDevelopment.development;
    assert.ok(initializedDevelopmentAuthority);
    const initializedCareers = await boundary(
      "recruiting-week CareersClient.initialize",
      () =>
        careers.initialize({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-careers-initialize",
          programId,
          authorityMode: "program",
          expectedCheckpointDigest:
            initializedDevelopmentAuthority.checkpointDigest,
          checkpointAction: "continue"
        })
    );
    assert.ok(initializedCareers.careers);
    const configured = await boundary(
      "recruiting-week configure control last",
      () =>
        dynasty.configureControl({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-recruiting-configure-control",
          mode: "program",
          programId
        })
    );
    assert.equal(configured.summary.control.configured, true);
    assert.equal(configured.summary.control.programId, programId);
    const outputPath = join(outputRoot, "recruiting-week", "primary.sqlite");
    await snapshotDatabase(workPath, outputPath);
    return {
      id: "recruiting-week",
      members: [
        await memberWitness(
          "recruiting-week-primary",
          outputPath,
          utilityManager
        )
      ],
      invariants: {
        programId,
        playerId: prospect.playerId,
        prospectCount: visitedBoard.totalProspectCount,
        revision: visitedBoard.revision,
        digest: visitedBoard.digest,
        checkpointDigest: visitedBoard.checkpointDigest,
        attentionRemaining: visitedBoard.attentionRemaining,
        scheduledVisitId: selected.scheduledVisits[0]?.visitId,
        agreementId: "agr_fnd003_recruiting",
        developmentPlayers: initializedDevelopmentAuthority.players.length,
        developmentRevision: initializedDevelopmentAuthority.revision,
        careersRevision: initializedCareers.careers.index.revision,
        careersPlayers: initializedCareers.careers.index.playerCount,
        ...databaseCounts(outputPath)
      },
      commands: [
        "RecruitingClient.initialize",
        "RecruitingClient.scout",
        "EconomyClient.initialize",
        "RecruitingClient.requestOffer (atomic Economy + Recruiting)",
        "RecruitingClient.scheduleVisit",
        "EconomyClient.load after mutation",
        "DevelopmentClient.initialize",
        "CareersClient.initialize",
        "DynastyClient.configureControl last to seal Programs refs"
      ]
    };
  } finally {
    recruiting.dispose();
    economy.dispose();
    development.dispose();
    careers.dispose();
    dynasty.dispose();
  }
}

async function generateCoachCareerOfferWindow(
  workRoot: string,
  outputRoot: string,
  utilityManager: UtilityProcessManager,
  shaperPath: string
): Promise<{
  member: MemberWitness;
  invariants: Readonly<Record<string, unknown>>;
}> {
  const workPath = join(workRoot, "coach-career-offer-window.sqlite");
  const created = await createDynasty(
    workPath,
    "3003010",
    "coach",
    utilityManager,
    "fnd003-coach-career-offer-window"
  );
  assert.equal(created.control.configured, false);
  const programId = created.defaultProgramId;
  const dynasty = new DynastyClient(workPath, { utilityManager });
  try {
    const root = await boundary(
      "coach-career offer initialize root checkpoint",
      () =>
        dynasty.initializeOrchestration({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-coach-offer-initialize-root"
        })
    );
    let checkpointDigest = root.boundary.checkpointDigest;
    for (let index = 1; index <= 2; index += 1) {
      const advanced = await boundary(
        `coach-career offer advance ${index}`,
        () =>
          dynasty.advanceOrchestrationWindow({
            contractVersion: CONTRACT_VERSION,
            requestId: `fnd003-coach-offer-advance-${index}`,
            expectedCheckpointDigest: checkpointDigest,
            checkpointAction: "continue",
            days: 5
          })
      );
      assert.equal(advanced.status, "applied");
      assert.equal(advanced.boundary.day, index * 5);
      checkpointDigest = advanced.boundary.checkpointDigest;
    }
    const management = await initializeManagementAuthorities(
      workPath,
      programId,
      utilityManager,
      "fnd003-coach-offer-authority",
      "coach-career"
    );
    const shaped = await boundary("shape coach-career vacancy and offer", () =>
      execFileAsync(shaperPath, [workPath], {
        encoding: "utf8",
        maxBuffer: 1024 * 1024
      })
    );
    const shapeResult = JSON.parse(shaped.stdout.trim()) as {
      anchorProgramId: string;
      controlledCoachId: string;
      destinationProgramId: string;
      displacedCoachId: string;
      offerId: string;
      contractId: string;
      programsRevision: number;
      programsDigest: string;
      orchestrationRefsHash: string;
      checkpointDigest: string;
    };
    assert.equal(shapeResult.anchorProgramId, programId);
    const configured = await boundary(
      "coach-career configure control last",
      () =>
        dynasty.configureControl({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-coach-offer-configure-control",
          mode: "coach",
          programId
        })
    );
    assert.equal(configured.summary.control.configured, true);
    assert.equal(configured.summary.control.programId, programId);

    const programs = new ProgramsClient(workPath, { utilityManager });
    const economy = new EconomyClient(workPath, { utilityManager });
    const careers = new CareersClient(workPath, { utilityManager });
    try {
      const programsLoaded = await boundary(
        "coach-career offer Programs reopen",
        () =>
          programs.load({
            contractVersion: CONTRACT_VERSION,
            requestId: "fnd003-coach-offer-programs-reopen"
          })
      );
      const economyLoaded = await boundary(
        "coach-career offer Economy reopen",
        () =>
          economy.load({
            contractVersion: CONTRACT_VERSION,
            requestId: "fnd003-coach-offer-economy-reopen"
          })
      );
      const careersLoaded = await boundary(
        "coach-career offer Careers reopen",
        () =>
          careers.load({
            contractVersion: CONTRACT_VERSION,
            requestId: "fnd003-coach-offer-careers-reopen"
          })
      );
      const programsAuthority = programsLoaded.programs;
      const economyAuthority = economyLoaded.economy;
      const careersAuthority = careersLoaded.careers;
      assert.ok(programsAuthority);
      assert.ok(economyAuthority);
      assert.ok(careersAuthority);
      const offer = programsAuthority.relevantJobOffers.find(
        (candidate) => candidate.id === shapeResult.offerId
      );
      assert.ok(offer);
      assert.equal(offer.status, "open");
      assert.equal(offer.program_id, shapeResult.destinationProgramId);
      assert.equal(offer.coach_id, shapeResult.controlledCoachId);
      assert.equal(offer.contract.id, shapeResult.contractId);
      assert.equal(careersAuthority.index.authorityMode, "coach-career");
      assert.equal(careersAuthority.index.day, 10);
      assert.equal(economyAuthority.programId, programId);

      const outputPath = join(
        outputRoot,
        "postseason-offseason",
        "coach-career-offer-window.sqlite"
      );
      await snapshotDatabase(workPath, outputPath);
      const refs = orchestrationDomainRefs(outputPath);
      for (const domain of [
        "recruiting",
        "economy",
        "development",
        "careers",
        "programs"
      ]) {
        assert.equal(refs[domain], true);
      }
      return {
        member: await memberWitness(
          "coach-career-offer-window",
          outputPath,
          utilityManager
        ),
        invariants: {
          day: careersAuthority.index.day,
          phase: "offseason",
          authorityMode: careersAuthority.index.authorityMode,
          programId,
          controlledCoachId: shapeResult.controlledCoachId,
          destinationProgramId: shapeResult.destinationProgramId,
          displacedCoachId: shapeResult.displacedCoachId,
          offerId: shapeResult.offerId,
          offerStatus: offer.status,
          contractId: shapeResult.contractId,
          destinationVacant: true,
          testOwnedDomainShaping: true,
          productionSchedulerCertified: false,
          management,
          programsRevision: programsAuthority.revision,
          programsDigest: programsAuthority.digest,
          orchestrationRefsHash: programsAuthority.orchestrationRefsHash,
          persistedDomainRefs: refs
        }
      };
    } finally {
      programs.dispose();
      economy.dispose();
      careers.dispose();
    }
  } finally {
    dynasty.dispose();
  }
}

async function generatePostseasonOffseason(
  workRoot: string,
  outputRoot: string,
  utilityManager: UtilityProcessManager,
  coachOfferShaperPath: string
): Promise<FixtureWitness> {
  const workPath = join(workRoot, "postseason-offseason.sqlite");
  const created = await createDynasty(
    workPath,
    "3003007",
    "program",
    utilityManager,
    "fnd003-postseason"
  );
  const programId = created.defaultProgramId;
  const dynasty = new DynastyClient(workPath, { utilityManager });
  let postseasonPath: string | undefined;
  let postseasonGameId: string | undefined;
  let postseasonStop: AdvanceCalendarResult | undefined;
  let offseasonPath: string | undefined;
  let offseasonStop: AdvanceCalendarResult | undefined;
  let management:
    Awaited<ReturnType<typeof initializeManagementAuthorities>> | undefined;
  let completedControlledGames = 0;
  try {
    for (let call = 1; call <= 320; call += 1) {
      const advanced = await boundary(`postseason advance ${call}`, () =>
        dynasty.advanceCalendar({
          contractVersion: CONTRACT_VERSION,
          requestId: `fnd003-postseason-advance-${String(call).padStart(3, "0")}`,
          programId
        })
      );
      if (
        advanced.stoppedFor === "scheduled-game" ||
        advanced.stoppedFor === "postseason-game"
      ) {
        const dueGameId =
          advanced.blockedByGameId ?? advanced.pendingPostseasonGame?.gameId;
        assert.ok(dueGameId);
        if (
          advanced.stoppedFor === "postseason-game" &&
          postseasonPath === undefined
        ) {
          postseasonPath = join(
            outputRoot,
            "postseason-offseason",
            "postseason-game.sqlite"
          );
          postseasonGameId = dueGameId;
          postseasonStop = advanced;
          await snapshotDatabase(workPath, postseasonPath);
        }
        const final = await finishDueGame(
          workPath,
          programId,
          dueGameId,
          utilityManager,
          `fnd003-postseason-game-${String(completedControlledGames).padStart(3, "0")}`
        );
        assert.equal(final.gameId, dueGameId);
        completedControlledGames += 1;
        continue;
      }
      if (advanced.stoppedFor === "offseason-review") {
        assert.ok(advanced.offseasonReview);
        assert.equal(advanced.offseasonReview.readyToCommit, true);
        management = await initializeManagementAuthorities(
          workPath,
          programId,
          utilityManager,
          "fnd003-offseason-authority"
        );
        const recruiting = new RecruitingClient(workPath, { utilityManager });
        const economy = new EconomyClient(workPath, { utilityManager });
        const development = new DevelopmentClient(workPath, { utilityManager });
        const careers = new CareersClient(workPath, { utilityManager });
        try {
          const recruitingLoaded = await boundary(
            "offseason load Recruiting authority",
            () =>
              recruiting.loadBoard({
                contractVersion: CONTRACT_VERSION,
                requestId: "fnd003-offseason-load-recruiting"
              })
          );
          const economyLoaded = await boundary(
            "offseason load Economy authority",
            () =>
              economy.load({
                contractVersion: CONTRACT_VERSION,
                requestId: "fnd003-offseason-load-economy"
              })
          );
          const developmentLoaded = await boundary(
            "offseason load Development authority",
            () =>
              development.load({
                contractVersion: CONTRACT_VERSION,
                requestId: "fnd003-offseason-load-development"
              })
          );
          const careersLoaded = await boundary(
            "offseason load Careers authority",
            () =>
              careers.load({
                contractVersion: CONTRACT_VERSION,
                requestId: "fnd003-offseason-load-careers"
              })
          );
          assert.ok(recruitingLoaded.board);
          assert.ok(economyLoaded.economy);
          assert.ok(developmentLoaded.development);
          assert.ok(careersLoaded.careers);
        } finally {
          recruiting.dispose();
          economy.dispose();
          development.dispose();
          careers.dispose();
        }
        const refreshed = await boundary(
          "offseason reload review after authority initialization",
          () =>
            dynasty.advanceCalendar({
              contractVersion: CONTRACT_VERSION,
              requestId: "fnd003-offseason-reload-review",
              programId
            })
        );
        assert.equal(refreshed.stoppedFor, "offseason-review");
        assert.ok(refreshed.offseasonReview);
        offseasonPath = join(
          outputRoot,
          "postseason-offseason",
          "offseason-review.sqlite"
        );
        offseasonStop = refreshed;
        await snapshotDatabase(workPath, offseasonPath);
        break;
      }
      if (
        advanced.stoppedFor === "phase-boundary" ||
        advanced.stoppedFor === "season-end"
      ) {
        continue;
      }
      throw new Error(
        `postseason generator reached ${advanced.stoppedFor} before offseason review`
      );
    }
  } finally {
    dynasty.dispose();
  }
  assert.ok(postseasonPath);
  assert.ok(postseasonGameId);
  assert.ok(postseasonStop?.pendingPostseasonGame);
  assert.ok(offseasonPath);
  assert.ok(offseasonStop?.offseasonReview);
  assert.ok(management);
  const careersWindowWorkPath = join(workRoot, "careers-window.sqlite");
  const careersWindowCreated = await createDynasty(
    careersWindowWorkPath,
    "3003007",
    "coach",
    utilityManager,
    "fnd003-careers-window"
  );
  assert.equal(careersWindowCreated.control.configured, false);
  const careersWindowDynasty = new DynastyClient(careersWindowWorkPath, {
    utilityManager
  });
  let careersWindowProgramId = careersWindowCreated.defaultProgramId;
  let careersWindowManagement:
    Awaited<ReturnType<typeof initializeManagementAuthorities>> | undefined;
  try {
    const rootOrchestration = await boundary(
      "careers-window initialize root checkpoint",
      () =>
        careersWindowDynasty.initializeOrchestration({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-careers-window-initialize-root"
        })
    );
    let checkpointDigest = rootOrchestration.boundary.checkpointDigest;
    let careersWindowDay = rootOrchestration.boundary.day;
    for (let index = 1; index <= 2; index += 1) {
      const advanced = await boundary(`careers-window advance ${index}`, () =>
        careersWindowDynasty.advanceOrchestrationWindow({
          contractVersion: CONTRACT_VERSION,
          requestId: `fnd003-careers-window-advance-${index}`,
          expectedCheckpointDigest: checkpointDigest,
          checkpointAction: "continue",
          days: 5
        })
      );
      assert.equal(advanced.status, "applied");
      checkpointDigest = advanced.boundary.checkpointDigest;
      careersWindowDay = advanced.boundary.day;
    }
    assert.equal(careersWindowDay, 10);
    careersWindowManagement = await initializeManagementAuthorities(
      careersWindowWorkPath,
      careersWindowProgramId,
      utilityManager,
      "fnd003-careers-window-authority"
    );
    const configured = await boundary("careers-window configure control", () =>
      careersWindowDynasty.configureControl({
        contractVersion: CONTRACT_VERSION,
        requestId: "fnd003-careers-window-configure-control",
        mode: "program",
        programId: careersWindowProgramId
      })
    );
    assert.equal(configured.summary.control.configured, true);
    careersWindowProgramId = configured.summary.defaultProgramId;
  } finally {
    careersWindowDynasty.dispose();
  }
  assert.ok(careersWindowManagement);
  const careersWindowPath = join(
    outputRoot,
    "postseason-offseason",
    "careers-window.sqlite"
  );
  await snapshotDatabase(careersWindowWorkPath, careersWindowPath);
  const careersWindowRefs = orchestrationDomainRefs(careersWindowPath);
  for (const domain of [
    "recruiting",
    "economy",
    "development",
    "careers",
    "programs"
  ]) {
    assert.equal(careersWindowRefs[domain], true);
  }
  const coachCareerOfferWindow = await generateCoachCareerOfferWindow(
    workRoot,
    outputRoot,
    utilityManager,
    coachOfferShaperPath
  );
  const review = offseasonStop.offseasonReview;
  const persistedDomainRefs = orchestrationDomainRefs(offseasonPath);
  for (const domain of [
    "recruiting",
    "economy",
    "development",
    "careers",
    "programs"
  ]) {
    assert.equal(persistedDomainRefs[domain], true);
  }
  return {
    id: "postseason-offseason",
    members: [
      await memberWitness("postseason-game", postseasonPath, utilityManager),
      await memberWitness("offseason-review", offseasonPath, utilityManager),
      await memberWitness("careers-window", careersWindowPath, utilityManager),
      coachCareerOfferWindow.member
    ],
    invariants: {
      programId,
      postseasonGameId,
      postseasonStoppedFor: postseasonStop.stoppedFor,
      postseasonTournamentKind:
        postseasonStop.pendingPostseasonGame.tournamentKind,
      controlledPostseasonParticipant:
        postseasonStop.pendingPostseasonGame.homeProgramId === programId ||
        postseasonStop.pendingPostseasonGame.awayProgramId === programId,
      offseasonStoppedFor: offseasonStop.stoppedFor,
      offseasonReadyToCommit: review.readyToCommit,
      persistedDomainRefs: {
        recruiting: persistedDomainRefs.recruiting,
        economy: persistedDomainRefs.economy,
        development: persistedDomainRefs.development,
        careers: persistedDomainRefs.careers,
        programs: persistedDomainRefs.programs
      },
      rolloverReviewDomainRefs: {
        recruiting: review.domainRefs.recruiting !== null,
        economy: review.domainRefs.economy !== null,
        development: review.domainRefs.development !== null,
        careers: review.domainRefs.careers !== null,
        programs: review.domainRefs.programs !== null
      },
      completedControlledGames,
      management,
      careersWindow: {
        day: 10,
        phase: "offseason",
        programId: careersWindowProgramId,
        management: careersWindowManagement,
        persistedDomainRefs: careersWindowRefs
      },
      coachCareerOfferWindow: coachCareerOfferWindow.invariants
    },
    commands: [
      "DynastyClient.advanceCalendar through phase boundaries",
      "LiveGameClient.start/finish/close every controlled regular-season game",
      "snapshot exact controlled postseason-game stop",
      "LiveGameClient.start/finish/close controlled postseason games",
      "snapshot exact offseason-review stop",
      "create a separate native day-10 offseason authority window and configure Program control last for current refs",
      "shape a separate Coach Career vacancy/open offer through sim-programs domain actions and authoritative Programs persistence",
      "configure Coach control last and reopen Programs/Economy/Careers through public clients"
    ]
  };
}

async function generateCorruptedRecovery(
  workRoot: string,
  outputRoot: string,
  utilityManager: UtilityProcessManager
): Promise<FixtureWitness> {
  const applicationRoot = join(workRoot, "recovery-application");
  const databasePath = join(applicationRoot, "save-data", "cbb-dynasty.sqlite");
  await mkdir(dirname(databasePath), { recursive: true });
  const created = await createDynasty(
    databasePath,
    "3003008",
    "program",
    utilityManager,
    "fnd003-recovery"
  );
  const backupClient = new SaveBackupClient(applicationRoot, databasePath, {
    utilityManager
  });
  const backup = await boundary(
    "corrupted-recovery SaveBackupClient.create",
    () =>
      backupClient.create({
        contractVersion: CONTRACT_VERSION,
        requestId: "fnd003-recovery-backup-create"
      })
  );
  const verified = await boundary(
    "corrupted-recovery SaveBackupClient.verify",
    () =>
      backupClient.verify({
        contractVersion: CONTRACT_VERSION,
        requestId: "fnd003-recovery-backup-verify",
        backupId: backup.backup.backupId
      })
  );
  assert.equal(verified.backup.fileDigest, backup.backup.fileDigest);
  backupClient.dispose();

  await writeFile(
    databasePath,
    Buffer.from(
      "FND-003 intentionally damaged primary; restore from verified backup.\n"
    ),
    { flag: "w" }
  );
  const outputDirectory = join(outputRoot, "corrupted-recovery");
  await mkdir(outputDirectory, { recursive: true });
  const damagedPath = join(outputDirectory, "damaged-primary.bin");
  await copyFile(databasePath, damagedPath);
  const archivePath = join(outputDirectory, "recovery-root.v1.tar.gz");
  const archive = await createDeterministicDirectoryArchive(applicationRoot);
  await writeFile(archivePath, archive.archive, { flag: "wx" });
  const archiveSha256 = bufferSha256(archive.archive);
  const decodedApplicationRoot = join(workRoot, "recovery-archive-decoded");
  await extractDeterministicDirectoryArchive(
    archive.archive,
    decodedApplicationRoot
  );
  await assertDirectoryTreesEqual(applicationRoot, decodedApplicationRoot);
  const decodedDatabasePath = join(
    decodedApplicationRoot,
    "save-data",
    "cbb-dynasty.sqlite"
  );

  const recoveryClient = new SaveBackupClient(
    decodedApplicationRoot,
    decodedDatabasePath,
    { utilityManager }
  );
  const scan = await boundary(
    "corrupted-recovery SaveBackupClient.scanRecovery",
    () =>
      recoveryClient.scanRecovery({
        contractVersion: CONTRACT_VERSION,
        requestId: "fnd003-recovery-scan"
      })
  );
  assert.equal(scan.primaryStatus, "invalid");
  assert.equal(scan.restoreRequired, true);
  assert.equal(scan.fallbackBackup?.backupId, backup.backup.backupId);
  const preview = await boundary(
    "corrupted-recovery SaveBackupClient.previewRestore",
    () =>
      recoveryClient.previewRestore({
        contractVersion: CONTRACT_VERSION,
        requestId: "fnd003-recovery-preview",
        backupId: backup.backup.backupId
      })
  );
  assert.equal(
    preview.backup.authoritativeDigest,
    backup.backup.authoritativeDigest
  );
  const restored = await boundary(
    "corrupted-recovery SaveBackupClient.restoreLatest",
    () =>
      recoveryClient.restoreLatest({
        contractVersion: CONTRACT_VERSION,
        requestId: "fnd003-recovery-restore"
      })
  );
  assert.equal(restored.authoritativeDigest, backup.backup.authoritativeDigest);
  recoveryClient.dispose();
  const restoredSummary = await memberWitness(
    "restored-recovery-validation",
    decodedDatabasePath,
    utilityManager
  );
  assert.equal(
    restoredSummary.summary?.authoritativeDigest,
    created.authoritativeDigest
  );
  assert.equal(await sha256(archivePath), archiveSha256);
  return {
    id: "corrupted-recovery",
    members: [
      await memberWitness(
        "damaged-primary",
        damagedPath,
        utilityManager,
        false
      ),
      await memberWitness(
        "recovery-root-v1-archive",
        archivePath,
        utilityManager,
        false
      )
    ],
    invariants: {
      primaryStatus: scan.primaryStatus,
      restoreRequired: scan.restoreRequired,
      cleanupRequired: scan.cleanupRequired,
      fallbackBackupId: scan.fallbackBackup?.backupId,
      fallbackVerified: true,
      backupAuthoritativeDigest: backup.backup.authoritativeDigest,
      previewAuthoritativeDigest: preview.backup.authoritativeDigest,
      restoredAuthoritativeDigest: restored.authoritativeDigest,
      restoredSummaryDigest: restoredSummary.summary?.authoritativeDigest,
      restoredMatchesBackup:
        restored.authoritativeDigest === backup.backup.authoritativeDigest,
      archive: {
        schemaVersion: DETERMINISTIC_FIXTURE_ARCHIVE_CONTRACT.schemaVersion,
        archiveFormat: archive.archiveFormat,
        archiveVersion: archive.archiveVersion,
        compressionLevel: archive.compressionLevel,
        gzipMtime: DETERMINISTIC_FIXTURE_ARCHIVE_CONTRACT.gzipMtime,
        gzipOs: DETERMINISTIC_FIXTURE_ARCHIVE_CONTRACT.gzipOs,
        entryOrder: DETERMINISTIC_FIXTURE_ARCHIVE_CONTRACT.entryOrder,
        normalizedFileMode: DETERMINISTIC_FIXTURE_ARCHIVE_CONTRACT.fileMode,
        normalizedDirectoryMode:
          DETERMINISTIC_FIXTURE_ARCHIVE_CONTRACT.directoryMode,
        entryCount: archive.entryCount,
        fileCount: archive.fileCount,
        directoryCount: archive.directoryCount,
        uncompressedBytes: archive.uncompressedBytes,
        bytes: archive.archive.length,
        sha256: archiveSha256,
        decodedTreeExactEqual: true,
        decodedRecoveryWorkflowPassed: true
      }
    },
    commands: [
      "SaveBackupClient.create and verify",
      "write an intentionally invalid primary in an isolated recovery root",
      "encode deterministic versioned USTAR+gzip recovery archive",
      "decode archive into a fresh root and compare exact path/type/file bytes",
      "SaveBackupClient.scan decoded root reports invalid primary and verified fallback",
      "SaveBackupClient.previewRestore decoded root",
      "SaveBackupClient.restoreLatest decoded root",
      "DynastyClient.loadSummary after decoded-root restore"
    ]
  };
}

async function generateLongNameMaxData(
  workRoot: string,
  outputRoot: string,
  utilityManager: UtilityProcessManager,
  shaperPath: string
): Promise<FixtureWitness> {
  const nativeSourcePath = join(workRoot, "long-name-max-data-source.sqlite");
  const created = await createDynasty(
    nativeSourcePath,
    "3003009",
    "coach",
    utilityManager,
    "fnd003-long-name-source"
  );
  assert.equal(created.control.configured, false);
  const recruiting = new RecruitingClient(nativeSourcePath, { utilityManager });
  let prospectCount = 0;
  try {
    const initialized = await boundary(
      "long-name source RecruitingClient.initialize",
      () =>
        recruiting.initialize({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-long-name-recruiting-initialize",
          programId: created.defaultProgramId,
          checkpointAction: "continue"
        })
    );
    assert.ok(initialized.board);
    prospectCount = initialized.board.totalProspectCount;
    assert.ok(prospectCount >= 1_000);
  } finally {
    recruiting.dispose();
  }

  const shapedPath = join(workRoot, "long-name-max-data-shaped.sqlite");
  await snapshotDatabase(nativeSourcePath, shapedPath);
  const sourceDigestBeforeShape = await sha256(nativeSourcePath);
  const shapedDigestBeforeShape = await sha256(shapedPath);
  const copiedSource = new DynastyClient(shapedPath, { utilityManager });
  try {
    const copiedSummary = await boundary(
      "long-name copied source semantic validation",
      () =>
        copiedSource.loadSummary({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-long-name-copied-source-summary"
        })
    );
    assert.equal(
      copiedSummary.summary.authoritativeDigest,
      created.authoritativeDigest
    );
  } finally {
    copiedSource.dispose();
  }
  const shaped = await boundary("shape copied long-name/max-data save", () =>
    execFileAsync(shaperPath, [shapedPath], {
      encoding: "utf8",
      maxBuffer: 1024 * 1024
    })
  );
  const shapeResult = JSON.parse(shaped.stdout.trim()) as {
    programId: string;
    programName: string;
    playerId: string;
    playerName: string;
    coachId: string;
    coachName: string;
    basketballRevision: number;
    basketballDigest: string;
    unavailablePlayers: number;
    editorRevision: number;
    editorStateDigest: string;
    editorDiagnosticCount: number;
  };
  assert.equal(await sha256(nativeSourcePath), sourceDigestBeforeShape);

  const dynasty = new DynastyClient(shapedPath, { utilityManager });
  const shapedRecruiting = new RecruitingClient(shapedPath, { utilityManager });
  try {
    const summary = await boundary("long-name native summary reopen", () =>
      dynasty.loadSummary({
        contractVersion: CONTRACT_VERSION,
        requestId: "fnd003-long-name-load-summary"
      })
    );
    const programs = await boundary("long-name native program reopen", () =>
      dynasty.listPrograms({
        contractVersion: CONTRACT_VERSION,
        requestId: "fnd003-long-name-list-programs"
      })
    );
    const roster = await boundary("long-name native roster reopen", () =>
      dynasty.getProgramRoster({
        contractVersion: CONTRACT_VERSION,
        requestId: "fnd003-long-name-load-roster",
        programId: shapeResult.programId
      })
    );
    const recruitingReloaded = await boundary(
      "long-name native Recruiting reopen",
      () =>
        shapedRecruiting.loadBoard({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-long-name-load-recruiting"
        })
    );
    assert.ok(recruitingReloaded.board);
    assert.equal(recruitingReloaded.board.totalProspectCount, prospectCount);
    const longProgram = programs.programs.find(
      (program) => program.id === shapeResult.programId
    );
    assert.ok(longProgram);
    assert.equal(longProgram.displayName, shapeResult.programName);
    const longPlayer = roster.roster.players.find(
      (player) => player.id === shapeResult.playerId
    );
    assert.ok(longPlayer);
    assert.equal(
      `${longPlayer.firstName} ${longPlayer.lastName}`,
      shapeResult.playerName
    );
    assert.equal(longPlayer.availability, "out");
    assert.equal(longPlayer.canCompete, false);
    assert.equal(summary.summary.programCount, 364);

    const outputPath = join(outputRoot, "long-name-max-data", "primary.sqlite");
    await snapshotDatabase(shapedPath, outputPath);
    const witness = await memberWitness(
      "long-name-max-data-primary",
      outputPath,
      utilityManager
    );
    const database = new DatabaseSync(outputPath, { readOnly: true });
    let playerCount: number;
    let coachName: string;
    try {
      const basketball = JSON.parse(
        (
          database
            .prepare(
              "SELECT payload_json AS payloadJson FROM basketball_state WHERE singleton = 1"
            )
            .get() as { payloadJson: string }
        ).payloadJson
      ) as {
        players: readonly unknown[];
        coaches: readonly { id: string; firstName: string; lastName: string }[];
      };
      playerCount = basketball.players.length;
      const coach = basketball.coaches.find(
        (candidate) => candidate.id === shapeResult.coachId
      );
      assert.ok(coach);
      coachName = `${coach.firstName} ${coach.lastName}`;
    } finally {
      database.close();
    }
    assert.equal(coachName, shapeResult.coachName);
    assert.ok(shapeResult.programName.length >= 40);
    assert.ok(shapeResult.playerName.length >= 30);
    assert.ok(shapeResult.coachName.length >= 30);
    assert.ok(playerCount >= 4_732);
    assert.ok(shapeResult.unavailablePlayers >= 1);
    return {
      id: "long-name-max-data",
      members: [witness],
      invariants: {
        seed: "3003009",
        nativeSourceSha256: sourceDigestBeforeShape,
        copiedSourceSha256BeforeShape: shapedDigestBeforeShape,
        copiedSourceAuthoritativeDigestBeforeShape: created.authoritativeDigest,
        sourceImmutableAfterShape: true,
        programId: shapeResult.programId,
        programName: shapeResult.programName,
        programNameLength: shapeResult.programName.length,
        playerId: shapeResult.playerId,
        playerName: shapeResult.playerName,
        playerNameLength: shapeResult.playerName.length,
        coachId: shapeResult.coachId,
        coachName: shapeResult.coachName,
        coachNameLength: shapeResult.coachName.length,
        programCount: programs.programs.length,
        activePlayers: playerCount,
        prospects: prospectCount,
        warnings: shapeResult.unavailablePlayers,
        unavailablePlayers: shapeResult.unavailablePlayers,
        basketballRevision: shapeResult.basketballRevision,
        basketballDigest: shapeResult.basketballDigest,
        editorRevision: shapeResult.editorRevision,
        editorStateDigest: shapeResult.editorStateDigest,
        editorDiagnosticCount: shapeResult.editorDiagnosticCount,
        nativeReopen: true
      },
      commands: [
        "DynastyClient.createDynasty on an immutable native source",
        "RecruitingClient.initialize for a real maximum prospect pool",
        "VACUUM INTO a fresh copied save",
        "sim-world shape_canonical_stress_fixture reseals Basketball and applies an Editor identity pack",
        "DynastyClient.loadSummary/listPrograms/getProgramRoster after shaping",
        "RecruitingClient.loadBoard after shaping"
      ]
    };
  } finally {
    dynasty.dispose();
    shapedRecruiting.dispose();
  }
}

async function prepareRecipeCopy(
  outputRoot: string,
  recipeId: string,
  sourcePath: string
): Promise<{
  path: string;
  sourceSha256Before: string;
}> {
  activeFixtureId = `recipe:${recipeId}`;
  const path = join(outputRoot, "recipes", recipeId, "result.sqlite");
  await mkdir(dirname(path), { recursive: true });
  const sourceSha256Before = await sha256(sourcePath);
  await copyFile(sourcePath, path);
  assert.equal(await sha256(path), sourceSha256Before);
  return { path, sourceSha256Before };
}

async function finishRecipeWitness(
  recipeId: string,
  startingMember: string,
  sourcePath: string,
  copy: { path: string; sourceSha256Before: string },
  before: Readonly<Record<string, unknown>>,
  after: Readonly<Record<string, unknown>>,
  relaunch: Readonly<Record<string, unknown>>,
  commands: readonly string[],
  utilityHostPath: string
): Promise<RecipeWitness> {
  const sourceSha256After = await sha256(sourcePath);
  assert.equal(sourceSha256After, copy.sourceSha256Before);
  const manager = new UtilityProcessManager({ utilityHostPath });
  try {
    return {
      id: recipeId,
      startingMember,
      output: await memberWitness(
        `${recipeId}-recipe-output`,
        copy.path,
        manager
      ),
      sourceSha256Before: copy.sourceSha256Before,
      sourceSha256After,
      sourceImmutable: true,
      before,
      after,
      relaunch,
      commands
    };
  } finally {
    manager.dispose();
  }
}

async function executeStrategyRecipe(
  outputRoot: string,
  utilityHostPath: string
): Promise<RecipeWitness> {
  const sourcePath = join(
    outputRoot,
    "regular-season-due-game",
    "primary.sqlite"
  );
  const copy = await prepareRecipeCopy(outputRoot, "strategy", sourcePath);
  const manager = new UtilityProcessManager({ utilityHostPath });
  let before: Record<string, unknown>;
  let after: Record<string, unknown>;
  let expectedPlan: unknown;
  let programId: string;
  let gameId: string;
  try {
    const dynasty = new DynastyClient(copy.path, { utilityManager: manager });
    const live = new LiveGameClient(copy.path, { utilityManager: manager });
    try {
      const dashboard = await boundary("strategy load due game", () =>
        dynasty.loadWeekDashboard({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-recipe-strategy-dashboard"
        })
      );
      programId = dashboard.dashboard.program.id;
      gameId = dashboard.dashboard.nextGame?.gameId ?? "";
      assert.ok(gameId);
      const loaded = await boundary("strategy load game plan", () =>
        live.loadGamePlan({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-recipe-strategy-load",
          programId,
          gameId
        })
      );
      const previousPace = loaded.gamePlan.strategy.pace;
      const nextPace = previousPace === "fast" ? "deliberate" : "fast";
      before = {
        programId,
        gameId,
        revision: loaded.gamePlan.revision,
        pace: previousPace,
        dueGameStable: true
      };
      const saved = await boundary("strategy save changed game plan", () =>
        live.saveGamePlan({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-recipe-strategy-save",
          programId,
          seasonId: loaded.gamePlan.seasonId,
          gameId,
          expectedRevision: loaded.gamePlan.revision,
          strategy: { ...loaded.gamePlan.strategy, pace: nextPace }
        })
      );
      assert.equal(saved.gamePlan.revision, loaded.gamePlan.revision + 1);
      assert.equal(saved.gamePlan.strategy.pace, nextPace);
      expectedPlan = saved.gamePlan;
      after = {
        revision: saved.gamePlan.revision,
        pace: saved.gamePlan.strategy.pace,
        revisionDelta: 1
      };
    } finally {
      dynasty.dispose();
      live.dispose();
    }
  } finally {
    manager.dispose();
  }
  const relaunchManager = new UtilityProcessManager({ utilityHostPath });
  let relaunch: Record<string, unknown>;
  try {
    const live = new LiveGameClient(copy.path, {
      utilityManager: relaunchManager
    });
    try {
      const loaded = await boundary("strategy fresh-process reload", () =>
        live.loadGamePlan({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-recipe-strategy-relaunch",
          programId,
          gameId
        })
      );
      assert.deepEqual(loaded.gamePlan, expectedPlan);
      relaunch = { exactPlanEqual: true, gamePlan: loaded.gamePlan };
    } finally {
      live.dispose();
    }
  } finally {
    relaunchManager.dispose();
  }
  return finishRecipeWitness(
    "strategy",
    "regular-season-due-game/primary.sqlite",
    sourcePath,
    copy,
    before!,
    after!,
    relaunch!,
    ["load due game", "load/save guarded game plan", "fresh-process reload"],
    utilityHostPath
  );
}

async function executePracticeRecipe(
  outputRoot: string,
  utilityHostPath: string
): Promise<RecipeWitness> {
  const sourcePath = join(outputRoot, "recruiting-week", "primary.sqlite");
  const copy = await prepareRecipeCopy(outputRoot, "practice", sourcePath);
  const manager = new UtilityProcessManager({ utilityHostPath });
  let before: Record<string, unknown>;
  let after: Record<string, unknown>;
  let playerId: string;
  let expectedPlayer: unknown;
  try {
    const client = new DevelopmentClient(copy.path, {
      utilityManager: manager
    });
    try {
      const loaded = await boundary("practice load Development", () =>
        client.load({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-recipe-practice-load"
        })
      );
      const development = loaded.development;
      assert.ok(development);
      const player = development.players.find(
        (candidate) =>
          candidate.availability.available && candidate.academics.eligible
      );
      assert.ok(player);
      playerId = player.playerId;
      before = {
        revision: development.revision,
        digest: development.digest,
        checkpointDigest: development.checkpointDigest,
        checkpointSequence: development.checkpointSequence,
        playerId,
        eligible: player.academics.eligible && player.availability.available,
        trainingPlan: player.trainingPlan
      };
      const saved = await boundary("practice save training plan", () =>
        client.setTrainingPlan({
          base: {
            contractVersion: CONTRACT_VERSION,
            requestId: "fnd003-recipe-practice-save",
            expectedRevision: development.revision,
            expectedDigest: development.digest,
            expectedCheckpointDigest: development.checkpointDigest,
            checkpointAction: "continue"
          },
          playerId,
          plan: {
            skillFocus: "passing",
            tendencyFocus: "morePassing",
            intensity: 700,
            conditioningEmphasis: 450,
            recoveryEmphasis: 650
          }
        })
      );
      assert.ok(saved.development);
      assert.equal(saved.development.revision, development.revision + 1);
      const savedPlayer = saved.development.players.find(
        (candidate) => candidate.playerId === playerId
      );
      assert.ok(savedPlayer);
      expectedPlayer = savedPlayer;
      after = {
        revision: saved.development.revision,
        digest: saved.development.digest,
        checkpointDigest: saved.development.checkpointDigest,
        revisionDelta: 1,
        playerId,
        trainingPlan: savedPlayer.trainingPlan
      };
    } finally {
      client.dispose();
    }
  } finally {
    manager.dispose();
  }
  const relaunchManager = new UtilityProcessManager({ utilityHostPath });
  let relaunch: Record<string, unknown>;
  try {
    const client = new DevelopmentClient(copy.path, {
      utilityManager: relaunchManager
    });
    try {
      const loaded = await boundary("practice fresh-process reload", () =>
        client.load({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-recipe-practice-relaunch"
        })
      );
      const player = loaded.development?.players.find(
        (candidate) => candidate.playerId === playerId
      );
      assert.deepEqual(player, expectedPlayer);
      relaunch = {
        playerId,
        playerExactEqual: true,
        digest: loaded.development?.digest
      };
    } finally {
      client.dispose();
    }
  } finally {
    relaunchManager.dispose();
  }
  return finishRecipeWitness(
    "practice",
    "recruiting-week/primary.sqlite",
    sourcePath,
    copy,
    before!,
    after!,
    relaunch!,
    ["load Development", "set guarded training plan", "fresh-process reload"],
    utilityHostPath
  );
}

async function executeDevelopmentRecipe(
  outputRoot: string,
  utilityHostPath: string
): Promise<RecipeWitness> {
  const sourcePath = join(outputRoot, "recruiting-week", "primary.sqlite");
  const copy = await prepareRecipeCopy(outputRoot, "development", sourcePath);
  const manager = new UtilityProcessManager({ utilityHostPath });
  let before: Record<string, unknown>;
  let after: Record<string, unknown>;
  let playerId: string;
  let expectedPlayer: unknown;
  try {
    const client = new DevelopmentClient(copy.path, {
      utilityManager: manager
    });
    try {
      const loaded = await boundary("development recipe load", () =>
        client.load({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-recipe-development-load"
        })
      );
      const development = loaded.development;
      assert.ok(development);
      const player = development.players.find(
        (candidate) =>
          candidate.availability.available && candidate.academics.eligible
      );
      assert.ok(player);
      playerId = player.playerId;
      before = {
        revision: development.revision,
        digest: development.digest,
        checkpointDigest: development.checkpointDigest,
        checkpointSequence: development.checkpointSequence,
        playerId,
        available: player.availability.available,
        academicallyEligible: player.academics.eligible,
        latestDevelopment: player.latestDevelopment
      };
      const resolved = await boundary(
        "development run guarded checkpoint",
        () =>
          client.runCheckpoint({
            base: {
              contractVersion: CONTRACT_VERSION,
              requestId: "fnd003-recipe-development-checkpoint",
              expectedRevision: development.revision,
              expectedDigest: development.digest,
              expectedCheckpointDigest: development.checkpointDigest,
              checkpointAction: "continue"
            },
            playerId,
            checkpointId: "chk_fnd003_recipe_development",
            days: 7,
            coachDevelopment: 75,
            practiceQuality: 800,
            facilityQuality: 700,
            gameExperience: 500
          })
      );
      assert.ok(resolved.development);
      assert.equal(resolved.development.revision, development.revision + 1);
      assert.equal(
        resolved.development.checkpointSequence,
        development.checkpointSequence + 1
      );
      assert.notEqual(resolved.development.digest, development.digest);
      assert.notEqual(
        resolved.development.checkpointDigest,
        development.checkpointDigest
      );
      const resolvedPlayer = resolved.development.players.find(
        (candidate) => candidate.playerId === playerId
      );
      assert.ok(resolvedPlayer?.latestDevelopment);
      expectedPlayer = resolvedPlayer;
      after = {
        revision: resolved.development.revision,
        digest: resolved.development.digest,
        checkpointDigest: resolved.development.checkpointDigest,
        revisionDelta: 1,
        checkpointSequence: resolved.development.checkpointSequence,
        checkpointSequenceDelta: 1,
        digestChanged: true,
        checkpointDigestChanged: true,
        playerId,
        latestDevelopment: resolvedPlayer.latestDevelopment
      };
    } finally {
      client.dispose();
    }
  } finally {
    manager.dispose();
  }
  const relaunchManager = new UtilityProcessManager({ utilityHostPath });
  let relaunch: Record<string, unknown>;
  try {
    const client = new DevelopmentClient(copy.path, {
      utilityManager: relaunchManager
    });
    try {
      const loaded = await boundary("development fresh-process reload", () =>
        client.load({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-recipe-development-relaunch"
        })
      );
      const player = loaded.development?.players.find(
        (candidate) => candidate.playerId === playerId
      );
      assert.deepEqual(player, expectedPlayer);
      relaunch = { playerId, playerExactEqual: true };
    } finally {
      client.dispose();
    }
  } finally {
    relaunchManager.dispose();
  }
  return finishRecipeWitness(
    "development",
    "recruiting-week/primary.sqlite",
    sourcePath,
    copy,
    before!,
    after!,
    relaunch!,
    [
      "load independent recruiting-week Development authority",
      "run guarded checkpoint",
      "fresh-process reload"
    ],
    utilityHostPath
  );
}

async function executeFinanceRecipe(
  outputRoot: string,
  utilityHostPath: string
): Promise<RecipeWitness> {
  const sourcePath = join(outputRoot, "recruiting-week", "primary.sqlite");
  const copy = await prepareRecipeCopy(
    outputRoot,
    "finance-transaction",
    sourcePath
  );
  const manager = new UtilityProcessManager({ utilityHostPath });
  const agreementId = "agr_fnd003_recipe_finance";
  let before: Record<string, unknown>;
  let after: Record<string, unknown>;
  let expectedAgreement: unknown;
  let expectedLedgerEntries!: EconomyView["recentLedgerEntries"];
  try {
    const economy = new EconomyClient(copy.path, { utilityManager: manager });
    const development = new DevelopmentClient(copy.path, {
      utilityManager: manager
    });
    try {
      const loaded = await boundary("finance load Economy", () =>
        economy.load({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-recipe-finance-load"
        })
      );
      const authority = loaded.economy;
      assert.ok(authority);
      const developmentLoaded = await boundary(
        "finance load controlled player",
        () =>
          development.load({
            contractVersion: CONTRACT_VERSION,
            requestId: "fnd003-recipe-finance-player"
          })
      );
      const playerId = developmentLoaded.development?.players[0]?.playerId;
      assert.ok(playerId);
      assert.equal(
        authority.agreements.some((agreement) => agreement.id === agreementId),
        false
      );
      const existingLedgerEntryIds = new Set(
        authority.recentLedgerEntries.map((entry) => entry.id)
      );
      before = {
        revision: authority.revision,
        digest: authority.digest,
        checkpointDigest: authority.checkpointDigest,
        agreementId,
        agreementAbsent: true,
        ledgerEntries: authority.recentLedgerEntries.length
      };
      const signed = await boundary("finance sign guarded agreement", () =>
        economy.signAgreement({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-recipe-finance-sign",
          expectedRevision: authority.revision,
          expectedDigest: authority.digest,
          expectedCheckpointDigest: authority.checkpointDigest,
          checkpointAction: "continue",
          purpose: "existing-obligation",
          agreement: {
            agreementId,
            playerId,
            programId: authority.programId,
            startSeason: authority.currentSeason,
            institutionalAnnual: [25_000],
            collectiveAnnual: [10_000],
            guaranteed: true,
            buyout: { kind: "none" },
            coachChangeClause: { kind: "none" }
          }
        })
      );
      assert.ok(signed.economy);
      assert.equal(signed.economy.revision, authority.revision + 1);
      expectedAgreement = signed.economy.agreements.find(
        (agreement) => agreement.id === agreementId
      );
      assert.ok(expectedAgreement);
      const newLedgerEntries = signed.economy.recentLedgerEntries.filter(
        (entry) => !existingLedgerEntryIds.has(entry.id)
      );
      assert.ok(newLedgerEntries.length > 0);
      for (const entry of newLedgerEntries) {
        const debit = entry.postings
          .filter((posting) => posting.side === "debit")
          .reduce((total, posting) => total + posting.amount, 0);
        const credit = entry.postings
          .filter((posting) => posting.side === "credit")
          .reduce((total, posting) => total + posting.amount, 0);
        assert.equal(debit, credit);
      }
      expectedLedgerEntries = newLedgerEntries;
      after = {
        revision: signed.economy.revision,
        digest: signed.economy.digest,
        checkpointDigest: signed.economy.checkpointDigest,
        revisionDelta: 1,
        agreementId,
        agreementPresent: true,
        ledgerEntries: signed.economy.recentLedgerEntries.length,
        ledgerEntryDelta:
          signed.economy.recentLedgerEntries.length -
          authority.recentLedgerEntries.length,
        newLedgerEntries,
        ledgerReconciles: true
      };
    } finally {
      economy.dispose();
      development.dispose();
    }
  } finally {
    manager.dispose();
  }
  const relaunchManager = new UtilityProcessManager({ utilityHostPath });
  let relaunch: Record<string, unknown>;
  try {
    const economy = new EconomyClient(copy.path, {
      utilityManager: relaunchManager
    });
    try {
      const loaded = await boundary("finance fresh-process reload", () =>
        economy.load({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-recipe-finance-relaunch"
        })
      );
      const agreement = loaded.economy?.agreements.find(
        (candidate) => candidate.id === agreementId
      );
      assert.deepEqual(agreement, expectedAgreement);
      const expectedLedgerEntryIds = new Set(
        expectedLedgerEntries.map((entry) => entry.id)
      );
      const ledgerEntries = loaded.economy?.recentLedgerEntries.filter(
        (entry) => expectedLedgerEntryIds.has(entry.id)
      );
      assert.deepEqual(ledgerEntries, expectedLedgerEntries);
      relaunch = {
        agreementId,
        agreementExactEqual: true,
        ledgerEntriesExactEqual: true,
        digest: loaded.economy?.digest
      };
    } finally {
      economy.dispose();
    }
  } finally {
    relaunchManager.dispose();
  }
  return finishRecipeWitness(
    "finance-transaction",
    "recruiting-week/primary.sqlite",
    sourcePath,
    copy,
    before!,
    after!,
    relaunch!,
    ["load Economy/player", "sign guarded agreement", "fresh-process reload"],
    utilityHostPath
  );
}

async function executeFacilityRecipe(
  outputRoot: string,
  utilityHostPath: string
): Promise<RecipeWitness> {
  const sourcePath = join(outputRoot, "recruiting-week", "primary.sqlite");
  const copy = await prepareRecipeCopy(
    outputRoot,
    "facility-project",
    sourcePath
  );
  const manager = new UtilityProcessManager({ utilityHostPath });
  const projectId = "fnd003-facility-project";
  let before: Record<string, unknown>;
  let after: Record<string, unknown>;
  let expectedProject: unknown;
  try {
    const programs = new ProgramsClient(copy.path, { utilityManager: manager });
    const economy = new EconomyClient(copy.path, { utilityManager: manager });
    try {
      const programsLoaded = await boundary("facility load Programs", () =>
        programs.load({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-recipe-facility-programs"
        })
      );
      const authority = programsLoaded.programs;
      assert.ok(authority);
      const economyLoaded = await boundary("facility load Economy", () =>
        economy.load({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-recipe-facility-economy"
        })
      );
      const economyAuthority = economyLoaded.economy;
      assert.ok(economyAuthority);
      const activeProjectCategories = new Set(
        Object.values(authority.controlledProgram.projects).flatMap(
          (project) => {
            if (
              typeof project !== "object" ||
              project === null ||
              !("category" in project) ||
              typeof project.category !== "string" ||
              !("stage" in project) ||
              project.stage === "completed" ||
              project.stage === "cancelled"
            ) {
              return [];
            }
            return [project.category];
          }
        )
      );
      const category = FACILITY_CATEGORIES.find((candidate) => {
        const candidateFacility =
          authority.controlledProgram.facilities[candidate];
        return (
          candidateFacility !== undefined &&
          candidateFacility.level < 10 &&
          !activeProjectCategories.has(candidate)
        );
      });
      assert.ok(category);
      const facility = authority.controlledProgram.facilities[category];
      assert.ok(facility);
      assert.equal(authority.controlledProgram.projects[projectId], undefined);
      const amount = 100_000;
      assert.ok(economyAuthority.cash.institutional >= amount);
      before = {
        programsRevision: authority.revision,
        economyRevision: economyAuthority.revision,
        checkpointDigest: authority.checkpointDigest,
        checkpointSequence: authority.checkpointSequence,
        programId: authority.controlledProgram.id,
        category,
        facilityLevel: facility.level,
        projectAbsent: true,
        institutionalCash: economyAuthority.cash.institutional,
        requestedAmount: amount,
        affordable: true
      };
      const funded = await boundary("facility start funded project", () =>
        programs.applyInstitutionalAction({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-recipe-facility-start",
          expectedProgramsRevision: authority.revision,
          expectedProgramsDigest: authority.digest,
          expectedProgramsOrchestrationRefsHash:
            authority.orchestrationRefsHash,
          expectedEconomyRevision: economyAuthority.revision,
          expectedEconomyDigest: economyAuthority.digest,
          expectedCheckpointDigest: authority.checkpointDigest,
          checkpointAction: "continue",
          action: {
            action: "start-funded-facility-project",
            authorizationId: "fnd003-facility-auth",
            projectId,
            programId: authority.controlledProgram.id,
            resourceSource: "institutional",
            amount,
            validThroughDay: authority.day + 10,
            category,
            targetLevel: facility.level + 1,
            minimumStageDays: 3
          }
        })
      );
      assert.ok(funded.programs);
      assert.ok(funded.economy);
      assert.equal(funded.programs.revision, authority.revision + 1);
      assert.equal(funded.economy.revision, economyAuthority.revision + 1);
      assert.equal(funded.institutionalResult?.result, "facility-project");
      expectedProject =
        funded.institutionalResult?.result === "facility-project"
          ? funded.institutionalResult.project
          : undefined;
      assert.ok(expectedProject);
      after = {
        programsRevision: funded.programs.revision,
        economyRevision: funded.economy.revision,
        programsRevisionDelta: 1,
        economyRevisionDelta: 1,
        project: expectedProject
      };
    } finally {
      programs.dispose();
      economy.dispose();
    }
  } finally {
    manager.dispose();
  }
  const relaunchManager = new UtilityProcessManager({ utilityHostPath });
  let relaunch: Record<string, unknown>;
  try {
    const programs = new ProgramsClient(copy.path, {
      utilityManager: relaunchManager
    });
    try {
      const loaded = await boundary("facility fresh-process reload", () =>
        programs.load({
          contractVersion: CONTRACT_VERSION,
          requestId: "fnd003-recipe-facility-relaunch"
        })
      );
      const project = loaded.programs?.controlledProgram.projects[projectId];
      assert.deepEqual(project, expectedProject);
      relaunch = { projectId, projectExactEqual: true };
    } finally {
      programs.dispose();
    }
  } finally {
    relaunchManager.dispose();
  }
  return finishRecipeWitness(
    "facility-project",
    "recruiting-week/primary.sqlite",
    sourcePath,
    copy,
    before!,
    after!,
    relaunch!,
    ["load Programs/Economy", "start funded project", "fresh-process reload"],
    utilityHostPath
  );
}

async function executeCareersRecipe(
  recipeId: "retention" | "portal" | "draft",
  outputRoot: string,
  utilityHostPath: string
): Promise<RecipeWitness> {
  const sourcePath = join(
    outputRoot,
    "postseason-offseason",
    "careers-window.sqlite"
  );
  const copy = await prepareRecipeCopy(outputRoot, recipeId, sourcePath);
  const manager = new UtilityProcessManager({ utilityHostPath });
  let before: Record<string, unknown>;
  let after: Record<string, unknown>;
  let playerId: string;
  let expectedPlayer: unknown;
  try {
    const careers = new CareersClient(copy.path, { utilityManager: manager });
    const dynasty = new DynastyClient(copy.path, { utilityManager: manager });
    try {
      const indexLoaded = await boundary(`${recipeId} load Careers index`, () =>
        careers.load({
          contractVersion: CONTRACT_VERSION,
          requestId: `fnd003-recipe-${recipeId}-index`
        })
      );
      const index = indexLoaded.careers?.index;
      assert.ok(index);
      assert.equal(index.day, 10);
      const roster = await boundary(`${recipeId} load exact roster`, () =>
        dynasty.getProgramRoster({
          contractVersion: CONTRACT_VERSION,
          requestId: `fnd003-recipe-${recipeId}-roster`,
          programId: index.controlledProgramId
        })
      );
      const assigned = new Set(
        roster.roster.assignments.map((assignment) => assignment.playerId)
      );
      playerId =
        roster.roster.players.find(
          (player) => !assigned.has(player.id) && player.canCompete
        )?.id ?? roster.roster.players[0]!.id;
      const playerLoaded = await boundary(
        `${recipeId} load exact Careers player`,
        () =>
          careers.load({
            contractVersion: CONTRACT_VERSION,
            requestId: `fnd003-recipe-${recipeId}-player`,
            playerId
          })
      );
      const player = playerLoaded.careers?.player;
      assert.ok(player);
      assert.equal(player.current_program_id, index.controlledProgramId);
      let risk: unknown;
      if (recipeId === "retention") {
        const evaluated = await boundary("retention evaluate exact risk", () =>
          careers.evaluateRisk({
            contractVersion: CONTRACT_VERSION,
            requestId: "fnd003-recipe-retention-risk",
            playerId
          })
        );
        risk = evaluated.risk;
        assert.ok(risk);
      }
      if (recipeId === "portal") {
        assert.ok(index.day >= index.calendar.portal_open_day);
        assert.ok(index.day <= index.calendar.portal_close_day);
        assert.equal(player.portal_state.state, "not-in-portal");
        assert.equal(player.eligibility.transfer_eligible, true);
      }
      if (recipeId === "draft") {
        assert.ok(index.day <= index.calendar.draft_declaration_deadline);
        assert.equal(player.draft_state.state, "college-eligible");
        assert.equal(player.eligibility.draft_test_return_available, true);
      }
      before = {
        day: index.day,
        calendar: index.calendar,
        careersRevision: index.revision,
        playerRevision: player.player_revision,
        playerId,
        portalState: player.portal_state,
        draftState: player.draft_state,
        retentionCredit: player.retention_credit,
        risk,
        exactControlledPlayer: true
      };
      const actionId = `fnd003-recipe-${recipeId}-apply`;
      const action =
        recipeId === "retention"
          ? {
              action: "apply-retention" as const,
              action_id: actionId,
              player_id: playerId,
              kind: "discuss-role-path" as const,
              quality: 800,
              attention_cost: 25
            }
          : recipeId === "portal"
            ? {
                action: "enter-portal" as const,
                action_id: actionId,
                player_id: playerId,
                intent: "explore-with-return-possible" as const
              }
            : {
                action: "declare-for-draft" as const,
                action_id: actionId,
                player_id: playerId,
                preserve_eligibility: true
              };
      const applied = await boundary(
        `${recipeId} apply guarded Careers action`,
        () =>
          careers.applyAction({
            contractVersion: CONTRACT_VERSION,
            requestId: actionId,
            expectedRevision: index.revision,
            expectedPlayerRevision: player.player_revision,
            checkpointAction: "continue",
            action
          })
      );
      const nextIndex = applied.careers?.index;
      const nextPlayer = applied.careers?.player;
      assert.ok(nextIndex);
      assert.ok(nextPlayer);
      assert.equal(nextIndex.revision, index.revision + 1);
      assert.equal(nextPlayer.player_revision, player.player_revision + 1);
      if (recipeId === "retention") {
        assert.ok(nextPlayer.retention_credit > player.retention_credit);
      } else if (recipeId === "portal") {
        assert.equal(nextPlayer.portal_state.state, "entered");
      } else {
        assert.equal(nextPlayer.draft_state.state, "testing");
        assert.equal(nextPlayer.current_program_id, index.controlledProgramId);
      }
      let rosterPlayerPresentAfter: boolean | undefined;
      if (recipeId === "draft") {
        const rosterAfter = await boundary(
          "draft reload roster after testing",
          () =>
            dynasty.getProgramRoster({
              contractVersion: CONTRACT_VERSION,
              requestId: "fnd003-recipe-draft-roster-after",
              programId: index.controlledProgramId
            })
        );
        rosterPlayerPresentAfter = rosterAfter.roster.players.some(
          (candidate) => candidate.id === playerId
        );
        assert.equal(rosterPlayerPresentAfter, true);
      }
      expectedPlayer = nextPlayer;
      after = {
        careersRevision: nextIndex.revision,
        careersRevisionDelta: 1,
        playerRevision: nextPlayer.player_revision,
        playerRevisionDelta: 1,
        playerId,
        portalState: nextPlayer.portal_state,
        draftState: nextPlayer.draft_state,
        retentionCredit: nextPlayer.retention_credit,
        historyCount: nextPlayer.history.length,
        rosterPlayerPresentAfter
      };
    } finally {
      careers.dispose();
      dynasty.dispose();
    }
  } finally {
    manager.dispose();
  }
  const relaunchManager = new UtilityProcessManager({ utilityHostPath });
  let relaunch: Record<string, unknown>;
  try {
    const careers = new CareersClient(copy.path, {
      utilityManager: relaunchManager
    });
    const dynasty = new DynastyClient(copy.path, {
      utilityManager: relaunchManager
    });
    try {
      const loaded = await boundary(`${recipeId} fresh-process reload`, () =>
        careers.load({
          contractVersion: CONTRACT_VERSION,
          requestId: `fnd003-recipe-${recipeId}-relaunch`,
          playerId
        })
      );
      assert.deepEqual(loaded.careers?.player, expectedPlayer);
      let rosterPlayerPresent: boolean | undefined;
      if (recipeId === "draft") {
        const index = loaded.careers?.index;
        assert.ok(index);
        const roster = await boundary("draft fresh-process roster reload", () =>
          dynasty.getProgramRoster({
            contractVersion: CONTRACT_VERSION,
            requestId: "fnd003-recipe-draft-roster-relaunch",
            programId: index.controlledProgramId
          })
        );
        rosterPlayerPresent = roster.roster.players.some(
          (candidate) => candidate.id === playerId
        );
        assert.equal(rosterPlayerPresent, true);
      }
      relaunch = { playerId, playerExactEqual: true, rosterPlayerPresent };
    } finally {
      careers.dispose();
      dynasty.dispose();
    }
  } finally {
    relaunchManager.dispose();
  }
  return finishRecipeWitness(
    recipeId,
    "postseason-offseason/careers-window.sqlite",
    sourcePath,
    copy,
    before!,
    after!,
    relaunch!,
    [
      "load exact day-10 Careers/roster prerequisite",
      `apply guarded ${recipeId} action`,
      "fresh-process exact player reload"
    ],
    utilityHostPath
  );
}

async function executeStaffRecipe(
  outputRoot: string,
  utilityHostPath: string
): Promise<RecipeWitness> {
  const sourcePath = join(
    outputRoot,
    "postseason-offseason",
    "coach-career-offer-window.sqlite"
  );
  const copy = await prepareRecipeCopy(
    outputRoot,
    "staff-vacancy-offer",
    sourcePath
  );
  const manager = new UtilityProcessManager({ utilityHostPath });
  let before: Record<string, unknown>;
  let after: Record<string, unknown>;
  let expectedPrograms: unknown;
  let expectedContract: unknown;
  let offerId: string;
  let controlledCoachId: string;
  let destinationProgramId: string;
  let sourceProgramId: string;
  let sourceBasketballCoachId: string;
  let destinationBasketballCoachId: string;
  try {
    const programs = new ProgramsClient(copy.path, { utilityManager: manager });
    const economy = new EconomyClient(copy.path, { utilityManager: manager });
    const careers = new CareersClient(copy.path, { utilityManager: manager });
    const dynasty = new DynastyClient(copy.path, { utilityManager: manager });
    try {
      const programsLoaded = await boundary(
        "staff load Programs prerequisite",
        () =>
          programs.load({
            contractVersion: CONTRACT_VERSION,
            requestId: "fnd003-recipe-staff-programs"
          })
      );
      const authority = programsLoaded.programs;
      assert.ok(authority);
      const economyLoaded = await boundary(
        "staff load Economy prerequisite",
        () =>
          economy.load({
            contractVersion: CONTRACT_VERSION,
            requestId: "fnd003-recipe-staff-economy"
          })
      );
      const economyAuthority = economyLoaded.economy;
      assert.ok(economyAuthority);
      const careersLoaded = await boundary(
        "staff load Careers prerequisite",
        () =>
          careers.load({
            contractVersion: CONTRACT_VERSION,
            requestId: "fnd003-recipe-staff-careers"
          })
      );
      const careersAuthority = careersLoaded.careers;
      assert.ok(careersAuthority);
      assert.equal(authority.mode, "coach-career");
      assert.equal(careersAuthority.index.authorityMode, "coach-career");
      assert.equal(authority.day, 10);
      const incumbent = authority.controlledCoach;
      const incumbentContract = authority.controlledContract;
      assert.ok(incumbent);
      assert.ok(incumbentContract);
      const offer = authority.relevantJobOffers.find(
        (candidate) =>
          candidate.status === "open" && candidate.coach_id === incumbent.id
      );
      assert.ok(offer);
      offerId = offer.id;
      controlledCoachId = incumbent.id;
      destinationProgramId = offer.program_id;
      sourceProgramId = authority.controlledProgram.id;
      assert.notEqual(destinationProgramId, sourceProgramId);
      assert.equal(careersAuthority.index.controlledProgramId, sourceProgramId);
      sourceBasketballCoachId = basketballHeadCoachId(
        copy.path,
        sourceProgramId
      );
      destinationBasketballCoachId = basketballHeadCoachId(
        copy.path,
        destinationProgramId
      );
      before = {
        programsRevision: authority.revision,
        economyRevision: economyAuthority.revision,
        checkpointDigest: authority.checkpointDigest,
        sourceProgramId,
        controlledCoachId,
        incumbentContractId: incumbentContract.id,
        offerId,
        destinationProgramId,
        destinationVacant: true,
        offerStatus: offer.status,
        careersAuthorityMode: careersAuthority.index.authorityMode,
        careersControlledProgramId: careersAuthority.index.controlledProgramId,
        sourceBasketballCoachId,
        destinationBasketballCoachId,
        exactOffer: offer
      };
      const acceptRequest = {
        contractVersion: CONTRACT_VERSION,
        requestId: "fnd003-recipe-staff-accept-offer",
        expectedProgramsRevision: authority.revision,
        expectedProgramsDigest: authority.digest,
        expectedProgramsOrchestrationRefsHash: authority.orchestrationRefsHash,
        expectedEconomyRevision: economyAuthority.revision,
        expectedEconomyDigest: economyAuthority.digest,
        expectedCheckpointDigest: authority.checkpointDigest,
        checkpointAction: "continue",
        action: {
          action: "accept-funded-job-offer",
          authorizationId: "fnd003-staff-destination-auth",
          departureAuthorizationId: "fnd003-staff-departure-auth",
          offerId,
          destinationProgramId
        }
      } as const;
      const accepted = await boundary("staff accept funded job offer", () =>
        programs.applyInstitutionalAction(acceptRequest)
      );
      assert.ok(accepted.programs);
      assert.ok(accepted.economy);
      assert.equal(accepted.programs.revision, authority.revision + 1);
      assert.equal(accepted.economy.revision, economyAuthority.revision + 1);
      assert.equal(
        accepted.programs.checkpointSequence,
        authority.checkpointSequence + 1
      );
      assert.equal(
        accepted.economy.checkpointSequence,
        economyAuthority.checkpointSequence + 1
      );
      assert.notEqual(accepted.programs.digest, authority.digest);
      assert.notEqual(accepted.economy.digest, economyAuthority.digest);
      assert.notEqual(
        accepted.programs.orchestrationRefsHash,
        authority.orchestrationRefsHash
      );
      assert.equal(
        accepted.programs.controlledProgram.id,
        destinationProgramId
      );
      assert.equal(accepted.programs.controlledCoach?.id, controlledCoachId);
      assert.equal(accepted.institutionalResult?.result, "coach-career-move");
      assert.equal(
        accepted.institutionalResult?.result === "coach-career-move"
          ? accepted.institutionalResult.offer_id
          : undefined,
        offerId
      );
      expectedContract =
        accepted.institutionalResult?.result === "coach-career-move"
          ? accepted.institutionalResult.contract
          : undefined;
      assert.ok(expectedContract);
      assert.deepEqual(accepted.programs.controlledContract, expectedContract);
      const acceptedOffer = accepted.programs.relevantJobOffers.find(
        (candidate) => candidate.id === offerId
      );
      assert.equal(acceptedOffer?.status, "accepted");
      const replayed = await boundary(
        "staff replay exact funded job offer acceptance",
        () => programs.applyInstitutionalAction(acceptRequest)
      );
      assert.equal(replayed.idempotentReplay, true);
      assert.deepEqual(replayed.programs, accepted.programs);
      assert.deepEqual(replayed.economy, accepted.economy);
      assert.deepEqual(
        replayed.institutionalResult,
        accepted.institutionalResult
      );
      const economyAfter = await boundary(
        "staff load destination Economy",
        () =>
          economy.load({
            contractVersion: CONTRACT_VERSION,
            requestId: "fnd003-recipe-staff-economy-after"
          })
      );
      assert.equal(economyAfter.economy?.programId, destinationProgramId);
      const careersAfter = await boundary(
        "staff load Coach Career after move",
        () =>
          careers.load({
            contractVersion: CONTRACT_VERSION,
            requestId: "fnd003-recipe-staff-careers-after"
          })
      );
      assert.equal(careersAfter.careers?.index.authorityMode, "coach-career");
      assert.equal(
        careersAfter.careers?.index.controlledProgramId,
        sourceProgramId
      );
      assert.equal(
        basketballHeadCoachId(copy.path, sourceProgramId),
        sourceBasketballCoachId
      );
      assert.equal(
        basketballHeadCoachId(copy.path, destinationProgramId),
        destinationBasketballCoachId
      );
      const summaryAfter = await boundary(
        "staff load moved dynasty control",
        () =>
          dynasty.loadSummary({
            contractVersion: CONTRACT_VERSION,
            requestId: "fnd003-recipe-staff-summary-after"
          })
      );
      assert.equal(summaryAfter.summary.control.configured, true);
      const summaryControlProgramId = summaryAfter.summary.control.configured
        ? summaryAfter.summary.control.programId
        : undefined;
      assert.equal(summaryControlProgramId, destinationProgramId);
      expectedPrograms = accepted.programs;
      after = {
        programsRevision: accepted.programs.revision,
        economyRevision: accepted.economy.revision,
        programsRevisionDelta: 1,
        economyRevisionDelta: 1,
        checkpointSequenceDelta: 1,
        programsDigestChanged: true,
        economyDigestChanged: true,
        orchestrationRefsHashChanged: true,
        offerId,
        offerStatus: acceptedOffer?.status,
        controlledCoachId,
        destinationProgramId,
        controlledProgramMoved: true,
        contract: expectedContract,
        economyProgramId: economyAfter.economy?.programId,
        careersAuthorityMode: careersAfter.careers?.index.authorityMode,
        careersControlledProgramId:
          careersAfter.careers?.index.controlledProgramId,
        sourceBasketballCoachIdAfter: basketballHeadCoachId(
          copy.path,
          sourceProgramId
        ),
        destinationBasketballCoachIdAfter: basketballHeadCoachId(
          copy.path,
          destinationProgramId
        ),
        dynastyControlProgramId: summaryControlProgramId,
        idempotentReplayExactEqual: true,
        knownProductGap: {
          careersRemainsSourceBound: true,
          basketballCoachAssignmentsRemainSourceBound: true,
          ownedBy: ["STAFF-004", "POST-004"],
          diagnosticOutputOnly: true
        }
      };
    } finally {
      programs.dispose();
      economy.dispose();
      careers.dispose();
      dynasty.dispose();
    }
  } finally {
    manager.dispose();
  }
  const relaunchManager = new UtilityProcessManager({ utilityHostPath });
  let relaunch: Record<string, unknown>;
  try {
    const programs = new ProgramsClient(copy.path, {
      utilityManager: relaunchManager
    });
    const economy = new EconomyClient(copy.path, {
      utilityManager: relaunchManager
    });
    const careers = new CareersClient(copy.path, {
      utilityManager: relaunchManager
    });
    const dynasty = new DynastyClient(copy.path, {
      utilityManager: relaunchManager
    });
    try {
      const loadedPrograms = await boundary(
        "staff fresh-process Programs reload",
        () =>
          programs.load({
            contractVersion: CONTRACT_VERSION,
            requestId: "fnd003-recipe-staff-relaunch"
          })
      );
      assert.deepEqual(loadedPrograms.programs, expectedPrograms);
      assert.equal(
        loadedPrograms.programs?.controlledCoach?.id,
        controlledCoachId
      );
      assert.equal(
        loadedPrograms.programs?.controlledProgram.id,
        destinationProgramId
      );
      assert.deepEqual(
        loadedPrograms.programs?.controlledContract,
        expectedContract
      );
      const loadedEconomy = await boundary(
        "staff fresh-process Economy reload",
        () =>
          economy.load({
            contractVersion: CONTRACT_VERSION,
            requestId: "fnd003-recipe-staff-economy-relaunch"
          })
      );
      assert.equal(loadedEconomy.economy?.programId, destinationProgramId);
      const loadedCareers = await boundary(
        "staff fresh-process Careers reload",
        () =>
          careers.load({
            contractVersion: CONTRACT_VERSION,
            requestId: "fnd003-recipe-staff-careers-relaunch"
          })
      );
      assert.equal(loadedCareers.careers?.index.authorityMode, "coach-career");
      assert.equal(
        loadedCareers.careers?.index.controlledProgramId,
        sourceProgramId
      );
      assert.equal(
        basketballHeadCoachId(copy.path, sourceProgramId),
        sourceBasketballCoachId
      );
      assert.equal(
        basketballHeadCoachId(copy.path, destinationProgramId),
        destinationBasketballCoachId
      );
      const loadedSummary = await boundary(
        "staff fresh-process control reload",
        () =>
          dynasty.loadSummary({
            contractVersion: CONTRACT_VERSION,
            requestId: "fnd003-recipe-staff-summary-relaunch"
          })
      );
      assert.equal(loadedSummary.summary.control.configured, true);
      const loadedControlProgramId = loadedSummary.summary.control.configured
        ? loadedSummary.summary.control.programId
        : undefined;
      assert.equal(loadedControlProgramId, destinationProgramId);
      relaunch = {
        offerId,
        controlledCoachId,
        destinationProgramId,
        programsExactEqual: true,
        contractExactEqual: true,
        economyProgramExactEqual: true,
        careersAuthorityMode: loadedCareers.careers?.index.authorityMode,
        careersControlledProgramId:
          loadedCareers.careers?.index.controlledProgramId,
        sourceBasketballCoachId,
        destinationBasketballCoachId,
        dynastyControlExactEqual: true,
        knownProductGapPersistsAfterRelaunch: true
      };
    } finally {
      programs.dispose();
      economy.dispose();
      careers.dispose();
      dynasty.dispose();
    }
  } finally {
    relaunchManager.dispose();
  }
  return finishRecipeWitness(
    "staff-vacancy-offer",
    "postseason-offseason/coach-career-offer-window.sqlite",
    sourcePath,
    copy,
    before!,
    after!,
    relaunch!,
    [
      "load exact Coach Career vacancy/open offer prerequisite",
      "accept funded job offer with Programs/Economy/checkpoint guards",
      "replay exact acceptance request and guards idempotently",
      "prove exact coach/program/control move",
      "witness source-bound Careers/Basketball product gap",
      "fresh-process Programs/Economy/Careers/control reload"
    ],
    utilityHostPath
  );
}

async function executeAllRecipes(
  outputRoot: string,
  utilityHostPath: string,
  recordRecipe: (recipe: RecipeWitness) => Promise<void>
): Promise<void> {
  const operations: readonly [string, () => Promise<RecipeWitness>][] = [
    ["strategy", () => executeStrategyRecipe(outputRoot, utilityHostPath)],
    ["practice", () => executePracticeRecipe(outputRoot, utilityHostPath)],
    [
      "development",
      () => executeDevelopmentRecipe(outputRoot, utilityHostPath)
    ],
    [
      "staff-vacancy-offer",
      () => executeStaffRecipe(outputRoot, utilityHostPath)
    ],
    [
      "facility-project",
      () => executeFacilityRecipe(outputRoot, utilityHostPath)
    ],
    [
      "finance-transaction",
      () => executeFinanceRecipe(outputRoot, utilityHostPath)
    ],
    [
      "retention",
      () => executeCareersRecipe("retention", outputRoot, utilityHostPath)
    ],
    [
      "portal",
      () => executeCareersRecipe("portal", outputRoot, utilityHostPath)
    ],
    ["draft", () => executeCareersRecipe("draft", outputRoot, utilityHostPath)]
  ];
  for (const [recipeId, execute] of operations) {
    activeFixtureId = `recipe:${recipeId}`;
    await progressRecorder?.({
      fixtureId: activeFixtureId,
      command: "begin recipe",
      startedAt: new Date().toISOString()
    });
    await recordRecipe(await execute());
  }
}

async function main(): Promise<void> {
  const outputRoot = requiredAbsolutePath("CBB_CANONICAL_OUTPUT_ROOT");
  const workRoot = requiredAbsolutePath("CBB_CANONICAL_WORK_ROOT");
  const resultPath = requiredAbsolutePath("CBB_CANONICAL_RESULT_PATH");
  const reportedSource = requiredAbsolutePath("CBB_REPORTED_PLAY_SOURCE");
  const utilityHostPath = requiredAbsolutePath("CBB_UTILITY_TEST_HOST");
  const userDataPath = requiredAbsolutePath("CBB_UTILITY_TEST_USER_DATA");
  const stressShaperPath = requiredAbsolutePath("CBB_CANONICAL_STRESS_SHAPER");
  const coachOfferShaperPath = requiredAbsolutePath(
    "CBB_CANONICAL_COACH_OFFER_SHAPER"
  );
  app.setPath("userData", userDataPath);
  await app.whenReady();
  await mkdir(outputRoot, { recursive: true });
  await mkdir(workRoot, { recursive: true });
  const utilityManager = new UtilityProcessManager({ utilityHostPath });
  const fixtures: FixtureWitness[] = [];
  const recipes: RecipeWitness[] = [];
  let packaging:
    | {
        readonly contract: typeof DETERMINISTIC_FIXTURE_ARCHIVE_CONTRACT;
        readonly members: readonly PackagedMemberWitness[];
        readonly determinism: {
          readonly withinRunModeCopiesByteIdentical: true;
          readonly crossRunAuthorityContract: "semantic";
          readonly rawSqliteOrArchiveCrossRunEqualityRequired: false;
        };
      }
    | undefined;
  let status: "passed" | "failed" = "failed";
  let failure: unknown;
  let activeScenario: ActiveScenario | undefined;
  const writeResult = async (): Promise<void> => {
    await writeFile(
      resultPath,
      `${JSON.stringify(
        {
          schemaVersion: 1,
          generatorVersion: "fnd003-native-utility-v1",
          status,
          fixtures,
          recipes,
          packaging,
          activeScenario,
          failure
        },
        null,
        2
      )}\n`,
      "utf8"
    );
  };
  progressRecorder = async (nextActiveScenario) => {
    activeScenario = nextActiveScenario;
    await writeResult();
  };
  const runFixture = async (
    fixtureId: string,
    operation: () => Promise<FixtureWitness | readonly FixtureWitness[]>
  ): Promise<void> => {
    activeFixtureId = fixtureId;
    activeScenario = {
      fixtureId,
      command: "begin fixture",
      startedAt: new Date().toISOString()
    };
    await writeResult();
    const produced = await operation();
    fixtures.push(...(Array.isArray(produced) ? produced : [produced]));
    activeScenario = {
      fixtureId,
      command: "fixture complete",
      startedAt: new Date().toISOString()
    };
    await writeResult();
  };
  try {
    await runFixture("new-dynasty", () =>
      generateNewDynasty(workRoot, outputRoot, utilityManager)
    );
    await runFixture("reported-play-failure", () =>
      generateReportedPlayFailure(
        reportedSource,
        workRoot,
        outputRoot,
        utilityManager
      )
    );
    await runFixture("due-active-completed-modes", () =>
      generateDueCompletedAndModeCopies(workRoot, outputRoot, utilityManager)
    );
    await runFixture("recruiting-week", () =>
      generateRecruitingWeek(workRoot, outputRoot, utilityManager)
    );
    await runFixture("postseason-offseason", () =>
      generatePostseasonOffseason(
        workRoot,
        outputRoot,
        utilityManager,
        coachOfferShaperPath
      )
    );
    await runFixture("corrupted-recovery", () =>
      generateCorruptedRecovery(workRoot, outputRoot, utilityManager)
    );
    await runFixture("long-name-max-data", () =>
      generateLongNameMaxData(
        workRoot,
        outputRoot,
        utilityManager,
        stressShaperPath
      )
    );
    activeFixtureId = "recipes";
    activeScenario = {
      fixtureId: "recipes",
      command: "begin nine isolated persistence recipes",
      startedAt: new Date().toISOString()
    };
    await writeResult();
    await executeAllRecipes(outputRoot, utilityHostPath, async (recipe) => {
      recipes.push(recipe);
      activeScenario = {
        fixtureId: `recipe:${recipe.id}`,
        command: "recipe complete",
        startedAt: new Date().toISOString()
      };
      await writeResult();
    });
    const developmentRecipe = recipes.find(
      (recipe) => recipe.id === "development"
    );
    const recruitingPrimary = fixtures
      .find((fixture) => fixture.id === "recruiting-week")
      ?.members.find((member) => member.name === "recruiting-week-primary");
    assert.ok(developmentRecipe);
    assert.ok(recruitingPrimary);
    assert.equal(
      developmentRecipe.startingMember,
      "recruiting-week/primary.sqlite"
    );
    assert.equal(
      developmentRecipe.sourceSha256Before,
      recruitingPrimary.sha256
    );
    assert.equal(developmentRecipe.sourceSha256After, recruitingPrimary.sha256);
    assert.equal(developmentRecipe.sourceImmutable, true);
    activeFixtureId = "fixture-packaging";
    activeScenario = {
      fixtureId: activeFixtureId,
      command:
        "deterministically package fixture members and verify exact decode",
      startedAt: new Date().toISOString()
    };
    await writeResult();
    const packaged = await packageFixtureMembers(fixtures);
    fixtures.splice(0, fixtures.length, ...packaged.fixtures);
    packaging = {
      contract: DETERMINISTIC_FIXTURE_ARCHIVE_CONTRACT,
      members: packaged.members,
      determinism: {
        withinRunModeCopiesByteIdentical:
          packaged.withinRunModeCopiesByteIdentical,
        crossRunAuthorityContract: "semantic",
        rawSqliteOrArchiveCrossRunEqualityRequired: false
      }
    };
    status = "passed";
    activeScenario = undefined;
  } catch (error) {
    failure =
      error instanceof Error
        ? { message: error.message, stack: error.stack }
        : String(error);
    throw error;
  } finally {
    progressRecorder = undefined;
    utilityManager.dispose();
    await writeResult();
    app.quit();
  }
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
  app.quit();
});
