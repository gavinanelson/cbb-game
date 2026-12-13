import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  writeFile
} from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DESKTOP_ROOT = resolve(HERE, "..");
const REPOSITORY_ROOT = resolve(DESKTOP_ROOT, "../..");
const require = createRequire(import.meta.url);
const timeoutMilliseconds = 15 * 60_000;

async function sha256File(path) {
  return createHash("sha256")
    .update(await readFile(path))
    .digest("hex");
}

function requiredSourcePath() {
  return resolve(
    REPOSITORY_ROOT,
    "artifacts/acceptance/FND-001/0de90cc778c3b18cf1606464905ef9bafd66f97fb8b9570b3d78cdf4eb81d0a2/packaged-baseline-retry-20260803T205425Z/mode-instant/user-data/save-data/cbb-dynasty.sqlite"
  );
}

function runElectron(command, args, env) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(command, args, {
      cwd: DESKTOP_ROOT,
      env,
      shell: false,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout = `${stdout}${String(chunk)}`.slice(-64 * 1024);
    });
    child.stderr.on("data", (chunk) => {
      stderr = `${stderr}${String(chunk)}`.slice(-64 * 1024);
    });
    child.once("error", rejectRun);
    const timer = setTimeout(() => child.kill("SIGTERM"), timeoutMilliseconds);
    child.once("exit", (code, signal) => {
      clearTimeout(timer);
      resolveRun({ code, signal, stdout, stderr });
    });
  });
}

async function main() {
  const outputArgument = process.argv[2];
  if (outputArgument === undefined) {
    throw new TypeError(
      "Usage: run-canonical-save-fixtures.mjs <fresh-output-dir>"
    );
  }
  const outputRoot = resolve(outputArgument);
  try {
    await access(outputRoot);
    throw new Error(
      `Refusing to overwrite existing output directory: ${outputRoot}`
    );
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Refusing"))
      throw error;
  }
  await mkdir(outputRoot, { recursive: false });
  const temporaryRoot = await realpath(
    await mkdtemp(join(tmpdir(), "cbb-fnd003-canonical-"))
  );
  const workRoot = join(temporaryRoot, "work");
  const userDataRoot = join(temporaryRoot, "user-data");
  const resultPath = join(outputRoot, "generation-result.json");
  const startedAt = new Date().toISOString();
  const runnerSourcePath = fileURLToPath(import.meta.url);
  const fixtureSourcePath = resolve(
    DESKTOP_ROOT,
    "src/main/canonical-save-fixture.ts"
  );
  const fixturePath = resolve(
    DESKTOP_ROOT,
    "build/verification/canonical-save-fixture.cjs"
  );
  const catalogPath = resolve(
    REPOSITORY_ROOT,
    "packages/test-fixtures/scenarios/v1/catalog.json"
  );
  const archiveSourcePath = resolve(
    DESKTOP_ROOT,
    "src/main/deterministic-fixture-archive.ts"
  );
  const utilityHostPath = resolve(
    DESKTOP_ROOT,
    "dist-electron/utility-host.cjs"
  );
  const nativeLoaderPath = resolve(DESKTOP_ROOT, "build/native/index.cjs");
  const nativeDirectory = resolve(DESKTOP_ROOT, "build/native");
  const nativeBindingNames = (await readdir(nativeDirectory))
    .filter((name) => name.endsWith(".node"))
    .sort();
  assert.equal(
    nativeBindingNames.length,
    1,
    "expected one staged native binding"
  );
  const nativeBindingPath = resolve(nativeDirectory, nativeBindingNames[0]);
  const stressShaperPath = resolve(
    REPOSITORY_ROOT,
    "target/debug/examples/shape_canonical_stress_fixture"
  );
  const coachOfferShaperPath = resolve(
    REPOSITORY_ROOT,
    "target/debug/examples/shape_canonical_coach_offer_fixture"
  );
  await mkdir(workRoot, { recursive: true });
  await mkdir(userDataRoot, { recursive: true });
  await writeFile(
    join(outputRoot, "runner-context.json"),
    `${JSON.stringify(
      {
        schemaVersion: 1,
        status: "running",
        temporaryRoot,
        workRoot,
        userDataRoot,
        startedAt,
        fingerprints: {
          runnerSourceSha256: await sha256File(runnerSourcePath),
          fixtureSourceSha256: await sha256File(fixtureSourcePath),
          fixtureBundleSha256: await sha256File(fixturePath),
          catalogSha256: await sha256File(catalogPath),
          archiveSourceSha256: await sha256File(archiveSourcePath),
          utilityHostBundleSha256: await sha256File(utilityHostPath),
          nativeLoaderSha256: await sha256File(nativeLoaderPath),
          nativeBindingSha256: await sha256File(nativeBindingPath),
          stressShaperSha256: await sha256File(stressShaperPath),
          coachOfferShaperSha256: await sha256File(coachOfferShaperPath)
        }
      },
      null,
      2
    )}\n`,
    "utf8"
  );
  const reportedSource = requiredSourcePath();
  await access(reportedSource);
  await access(stressShaperPath);
  await access(coachOfferShaperPath);
  const electronPath = require("electron");
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VITE_DEV_SERVER_URL;
  Object.assign(env, {
    CBB_CANONICAL_OUTPUT_ROOT: outputRoot,
    CBB_CANONICAL_RESULT_PATH: resultPath,
    CBB_CANONICAL_WORK_ROOT: workRoot,
    CBB_CANONICAL_STRESS_SHAPER: stressShaperPath,
    CBB_CANONICAL_COACH_OFFER_SHAPER: coachOfferShaperPath,
    CBB_REPORTED_PLAY_SOURCE: reportedSource,
    CBB_SIM_BINDINGS_PATH: nativeLoaderPath,
    CBB_UTILITY_PROCESS_INTEGRATION: "1",
    CBB_UTILITY_TEST_HOST: utilityHostPath,
    CBB_UTILITY_TEST_USER_DATA: userDataRoot,
    NODE_ENV: "test"
  });
  const args = [
    fixturePath,
    `--user-data-dir=${userDataRoot}`,
    "--disable-gpu"
  ];
  const invocation =
    process.platform === "linux" &&
    process.env.DISPLAY === undefined &&
    process.env.WAYLAND_DISPLAY === undefined
      ? {
          command: "xvfb-run",
          args: ["--auto-servernum", electronPath, ...args]
        }
      : { command: electronPath, args };
  if (
    invocation.command === "xvfb-run" &&
    spawnSync("sh", ["-c", "command -v xvfb-run"], { stdio: "ignore" })
      .status !== 0
  ) {
    throw new Error("xvfb-run is required for headless Linux generation");
  }
  const execution = await runElectron(invocation.command, invocation.args, env);
  const result = JSON.parse(await readFile(resultPath, "utf8"));
  const catalog = JSON.parse(await readFile(catalogPath, "utf8"));
  assert.equal(execution.code, 0, execution.stderr || execution.stdout);
  assert.equal(result.status, "passed");
  assert.deepEqual(
    result.fixtures.map((fixture) => fixture.id),
    catalog.fixtures.map((fixture) => fixture.id)
  );
  for (const fixtureContract of catalog.fixtures) {
    const fixture = result.fixtures.find(
      (candidate) => candidate.id === fixtureContract.id
    );
    assert.ok(fixture, `missing generated fixture ${fixtureContract.id}`);
    assert.deepEqual(
      fixture.members.map((member) => basename(member.path)),
      fixtureContract.outputMembers,
      `generated member drift for fixture ${fixtureContract.id}`
    );
  }
  assert.deepEqual(
    result.recipes.map((recipe) => recipe.id),
    catalog.recipes.map((recipe) => recipe.id)
  );
  for (const recipeContract of catalog.recipes) {
    const recipe = result.recipes.find(
      (candidate) => candidate.id === recipeContract.id
    );
    assert.ok(recipe, `missing generated recipe ${recipeContract.id}`);
    assert.equal(
      recipe.startingMember,
      `${recipeContract.startingFixture}/${recipeContract.startingMember}`,
      `starting member drift for recipe ${recipeContract.id}`
    );
    const sourceMember = result.packaging.members.find(
      (member) =>
        member.fixtureId === recipeContract.startingFixture &&
        basename(member.sourcePath) === recipeContract.startingMember
    );
    assert.ok(
      sourceMember,
      `missing source member for recipe ${recipeContract.id}`
    );
    assert.equal(recipe.sourceSha256Before, sourceMember.sourceSha256);
    assert.equal(recipe.sourceSha256After, sourceMember.sourceSha256);
    assert.equal(recipe.sourceImmutable, true);
  }
  await writeFile(
    join(outputRoot, "runner-result.json"),
    `${JSON.stringify(
      {
        schemaVersion: 1,
        status: "passed",
        command: invocation.command,
        arguments: invocation.args,
        exitCode: execution.code,
        signal: execution.signal,
        stdout: execution.stdout,
        stderr: execution.stderr,
        temporaryRoot,
        note: "Temporary generator work is preserved for this run; canonical promotion is a separate no-overwrite step."
      },
      null,
      2
    )}\n`,
    "utf8"
  );
  console.log(`Canonical fixture generation slice: ${resultPath}`);
}

await main();
