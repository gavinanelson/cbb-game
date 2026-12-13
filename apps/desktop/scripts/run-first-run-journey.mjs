import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import {
  mkdtemp,
  mkdir,
  readFile,
  realpath,
  rm,
  stat,
  writeFile
} from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DESKTOP_ROOT = resolve(HERE, "..");
const require = createRequire(import.meta.url);
const electronPath = require("electron");
const viteCliPath = join(
  dirname(require.resolve("vite/package.json")),
  "bin/vite.js"
);
const mainPath = resolve(DESKTOP_ROOT, "dist-electron/main.cjs");
const nativeRoot = resolve(DESKTOP_ROOT, "build/native");
const nativeLoaderPath = join(nativeRoot, "index.cjs");
const nativeProfilePath = join(nativeRoot, "native-build-profile.json");
const OUTER_TIMEOUT_MILLISECONDS = 120_000;

async function validateNativeLoader() {
  const profile = JSON.parse(await readFile(nativeProfilePath, "utf8"));
  assert.deepEqual(
    {
      architecture: profile.architecture,
      platform: profile.platform,
      profile: profile.profile,
      schemaVersion: profile.schemaVersion
    },
    {
      architecture: process.arch,
      platform: process.platform,
      profile: "release",
      schemaVersion: 1
    }
  );
  assert.equal(typeof profile.binding, "string");
  const [loader, binding] = await Promise.all([
    stat(nativeLoaderPath),
    stat(join(nativeRoot, profile.binding))
  ]);
  assert.ok(loader.size > 0);
  assert.ok(binding.size > 0);
  return {
    binding: profile.binding,
    bindingBytes: binding.size,
    loaderBytes: loader.size,
    profile: profile.profile
  };
}

function captureChild(command, args, options) {
  let stderr = "";
  let stdout = "";
  const child = spawn(command, args, {
    ...options,
    shell: false,
    stdio: ["ignore", "pipe", "pipe"]
  });
  child.stdout.on("data", (chunk) => {
    stdout = `${stdout}${String(chunk)}`.slice(-64 * 1024);
  });
  child.stderr.on("data", (chunk) => {
    stderr = `${stderr}${String(chunk)}`.slice(-64 * 1024);
  });
  return { child, output: () => ({ stderr, stdout }) };
}

async function stopChild(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.kill("SIGTERM");
  await Promise.race([
    new Promise((resolveExit) => child.once("exit", resolveExit)),
    new Promise((resolveTimeout) => setTimeout(resolveTimeout, 2_000))
  ]);
  if (child.exitCode === null && child.signalCode === null) {
    child.kill("SIGKILL");
  }
}

function waitForExit(child) {
  return new Promise((resolveExit, rejectExit) => {
    const timeout = setTimeout(() => {
      child.kill("SIGTERM");
      rejectExit(new Error("First-run Electron phase timed out"));
    }, OUTER_TIMEOUT_MILLISECONDS);
    child.once("error", (error) => {
      clearTimeout(timeout);
      rejectExit(error);
    });
    child.once("exit", (code, signal) => {
      clearTimeout(timeout);
      resolveExit({ code, signal });
    });
  });
}

async function reservePort() {
  const server = createServer();
  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  await new Promise((resolveClose, rejectClose) =>
    server.close((error) =>
      error === undefined ? resolveClose() : rejectClose(error)
    )
  );
  return address.port;
}

async function waitForVite(url) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // Vite is still starting.
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  throw new Error("First-run journey Vite server did not become ready");
}

async function runPhase({
  developmentUrl,
  expectedMode,
  expectedProgramId,
  phase,
  resultPath,
  userDataPath
}) {
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  Object.assign(environment, {
    CBB_SIM_BINDINGS_PATH: nativeLoaderPath,
    CBB_FIRST_RUN_EXPECTED_MODE: expectedMode,
    CBB_FIRST_RUN_EXPECTED_PROGRAM_ID: expectedProgramId,
    CBB_FIRST_RUN_JOURNEY_PHASE: phase,
    CBB_FIRST_RUN_JOURNEY_RESULT: resultPath,
    CBB_FIRST_RUN_JOURNEY_SCREENSHOT: resolve(
      DESKTOP_ROOT,
      "artifacts",
      "verification",
      `first-run-${phase}.png`
    ),
    NODE_ENV: "development",
    VITE_DEV_SERVER_URL: developmentUrl
  });
  const electron = captureChild(
    electronPath,
    [mainPath, `--user-data-dir=${userDataPath}`],
    { cwd: DESKTOP_ROOT, env: environment }
  );
  const startedAt = performance.now();
  try {
    const execution = await waitForExit(electron.child);
    const durationMilliseconds = Math.round(performance.now() - startedAt);
    const result = JSON.parse(await readFile(resultPath, "utf8"));
    if (execution.code !== 0 || result.status !== "passed") {
      throw new Error(
        `${
          result.error?.stack ??
          `First-run ${phase} phase failed (${execution.code ?? execution.signal})`
        }\nElectron stderr:\n${electron.output().stderr}\nElectron stdout:\n${
          electron.output().stdout
        }`
      );
    }
    return {
      durationMilliseconds,
      execution,
      output: electron.output(),
      result
    };
  } finally {
    await stopChild(electron.child);
  }
}

async function main() {
  const native = await validateNativeLoader();
  const temporaryDirectory = await realpath(
    await mkdtemp(join(tmpdir(), "cbb-first-run-journey-"))
  );
  const userDataPath = join(temporaryDirectory, "user-data");
  const createResultPath = join(temporaryDirectory, "create.json");
  const resumeResultPath = join(temporaryDirectory, "resume.json");
  const port = await reservePort();
  const developmentUrl = `http://127.0.0.1:${port}`;
  const viteEnvironment = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: "1",
    NODE_ENV: "development"
  };
  const vite = captureChild(
    electronPath,
    [
      viteCliPath,
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--strictPort"
    ],
    { cwd: DESKTOP_ROOT, env: viteEnvironment }
  );

  try {
    await mkdir(userDataPath, { recursive: true });
    await mkdir(resolve(DESKTOP_ROOT, "artifacts", "verification"), {
      recursive: true
    });
    await waitForVite(developmentUrl);
    const create = await runPhase({
      developmentUrl,
      expectedMode: "",
      expectedProgramId: "",
      phase: "create",
      resultPath: createResultPath,
      userDataPath
    });
    const selected = create.result.journey;
    assert.equal(selected.mode, "coach");
    assert.notEqual(selected.programId, selected.firstProgramId);
    assert.equal(selected.programCount, 365);

    const resume = await runPhase({
      developmentUrl,
      expectedMode: selected.mode,
      expectedProgramId: selected.programId,
      phase: "resume",
      resultPath: resumeResultPath,
      userDataPath
    });
    const databasePath = join(userDataPath, "save-data", "cbb-dynasty.sqlite");
    const database = await stat(databasePath);
    assert.ok(database.size > 0);

    const evidence = {
      status: "passed",
      developmentUrl,
      databaseBytes: database.size,
      native,
      phaseTimingsMilliseconds: {
        create: create.durationMilliseconds,
        resume: resume.durationMilliseconds
      },
      create: create.result,
      resume: resume.result,
      screenshots: {
        create: resolve(
          DESKTOP_ROOT,
          "artifacts",
          "verification",
          "first-run-create.png"
        ),
        programPicker: resolve(
          DESKTOP_ROOT,
          "artifacts",
          "verification",
          "first-run-program-picker.png"
        ),
        resume: resolve(
          DESKTOP_ROOT,
          "artifacts",
          "verification",
          "first-run-resume.png"
        )
      }
    };
    const evidenceDirectory = resolve(
      DESKTOP_ROOT,
      "artifacts",
      "verification"
    );
    await mkdir(evidenceDirectory, { recursive: true });
    const evidencePath = join(evidenceDirectory, "first-run-journey.json");
    await writeFile(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`);
    console.log(
      `PASS first-run Electron journey: ${selected.mode} ${selected.programId} restored after relaunch`
    );
    console.log(`Evidence: ${evidencePath}`);
  } finally {
    await stopChild(vite.child);
    await rm(temporaryDirectory, { force: true, recursive: true });
  }
}

await main();
