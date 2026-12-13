import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { promoteCaptureSet } from "./visual-capture-promotion.mjs";
import { waitForChildExit } from "./visual-capture-process.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const desktopRoot = resolve(here, "..");
const repositoryRoot = resolve(desktopRoot, "../..");
const require = createRequire(import.meta.url);
const electronPath = require("electron");
const viteCliPath = join(
  dirname(require.resolve("vite/package.json")),
  "bin/vite.js"
);
const fixturePath = resolve(
  desktopRoot,
  "build/verification/visual-capture-fixture.cjs"
);
const captureDirectory = resolve(
  repositoryRoot,
  process.env.CBB_PR_SCREENSHOTS === "1"
    ? "output/pr-screenshots"
    : "output/playwright"
);
const allCaptureFiles = [
  { file: "premium-dashboard-1680.png", height: 909, width: 1680 },
  { file: "premium-empty-dashboard-1680.png", height: 909, width: 1680 },
  { file: "premium-recruiting-1680.png", height: 909, width: 1680 },
  { file: "premium-live-game-launch-1680.png", height: 909, width: 1680 },
  { file: "premium-live-game-1680.png", height: 909, width: 1680 },
  { file: "premium-live-game-analytics-1680.png", height: 909, width: 1680 },
  { file: "premium-game-plan-1680.png", height: 909, width: 1680 },
  { file: "premium-schemes-1680.png", height: 909, width: 1680 },
  { file: "premium-development-1680.png", height: 909, width: 1680 },
  { file: "premium-my-team-1680.png", height: 909, width: 1680 },
  { file: "premium-my-team-dossier-1680.png", height: 909, width: 1680 },
  { file: "premium-rotations-1680.png", height: 909, width: 1680 },
  { file: "premium-staff-1680.png", height: 909, width: 1680 },
  { file: "premium-coach-hiring-1680.png", height: 909, width: 1680 },
  { file: "premium-coach-separation-1680.png", height: 909, width: 1680 },
  { file: "premium-coaching-carousel-1680.png", height: 909, width: 1680 },
  { file: "premium-facilities-1680.png", height: 909, width: 1680 },
  {
    file: "premium-capital-authorization-1680.png",
    height: 909,
    width: 1680
  },
  { file: "premium-economy-1680.png", height: 909, width: 1680 },
  { file: "premium-booster-operations-1680.png", height: 909, width: 1680 },
  { file: "premium-careers-1680.png", height: 909, width: 1680 },
  {
    file: "premium-offseason-player-decision-1680.png",
    height: 909,
    width: 1680
  },
  {
    file: "premium-offseason-coach-decision-1680.png",
    height: 909,
    width: 1680
  },
  { file: "premium-recovery-1680.png", height: 909, width: 1680 },
  { file: "premium-new-dynasty-1680.png", height: 909, width: 1680 },
  { file: "premium-appointment-1680.png", height: 909, width: 1680 },
  { file: "premium-inbox-1680.png", height: 909, width: 1680 },
  { file: "premium-program-overview-1680.png", height: 909, width: 1680 },
  { file: "premium-schedule-1680.png", height: 909, width: 1680 },
  { file: "premium-league-overview-1680.png", height: 909, width: 1680 },
  { file: "premium-standings-1680.png", height: 909, width: 1680 },
  { file: "premium-rankings-1680.png", height: 909, width: 1680 },
  { file: "premium-national-tournament-1680.png", height: 909, width: 1680 },
  { file: "premium-history-1680.png", height: 909, width: 1680 },
  { file: "premium-archive-honors-1680.png", height: 909, width: 1680 },
  { file: "premium-scores-recaps-1680.png", height: 909, width: 1680 },
  { file: "premium-statistics-1680.png", height: 909, width: 1680 },
  { file: "premium-statistics-players-1680.png", height: 909, width: 1680 },
  {
    file: "premium-statistics-player-dossier-1680.png",
    height: 909,
    width: 1680
  },
  { file: "premium-leaderboards-1680.png", height: 909, width: 1680 },
  { file: "premium-offseason-review-1680.png", height: 909, width: 1680 },
  { file: "premium-dashboard-1280.png", height: 800, width: 1280 },
  { file: "premium-recruiting-1280.png", height: 800, width: 1280 },
  { file: "premium-my-team-1280.png", height: 800, width: 1280 },
  { file: "premium-dashboard-1024.png", height: 768, width: 1024 },
  { file: "premium-empty-dashboard-1024.png", height: 768, width: 1024 },
  { file: "premium-live-game-launch-1024.png", height: 768, width: 1024 },
  { file: "premium-live-game-1024.png", height: 768, width: 1024 },
  { file: "premium-live-game-analytics-1024.png", height: 768, width: 1024 },
  { file: "premium-game-plan-1024.png", height: 768, width: 1024 },
  { file: "premium-schemes-1024.png", height: 768, width: 1024 },
  { file: "premium-recruiting-1024.png", height: 768, width: 1024 },
  { file: "premium-development-1024.png", height: 768, width: 1024 },
  { file: "premium-my-team-1024.png", height: 768, width: 1024 },
  { file: "premium-my-team-dossier-1024.png", height: 768, width: 1024 },
  { file: "premium-rotations-1024.png", height: 768, width: 1024 },
  { file: "premium-staff-1024.png", height: 768, width: 1024 },
  { file: "premium-coach-hiring-1024.png", height: 768, width: 1024 },
  { file: "premium-coach-separation-1024.png", height: 768, width: 1024 },
  { file: "premium-coaching-carousel-1024.png", height: 768, width: 1024 },
  { file: "premium-facilities-1024.png", height: 768, width: 1024 },
  {
    file: "premium-capital-authorization-1024.png",
    height: 768,
    width: 1024
  },
  { file: "premium-economy-1024.png", height: 768, width: 1024 },
  { file: "premium-booster-operations-1024.png", height: 768, width: 1024 },
  { file: "premium-careers-1024.png", height: 768, width: 1024 },
  {
    file: "premium-offseason-player-decision-1024.png",
    height: 768,
    width: 1024
  },
  {
    file: "premium-offseason-coach-decision-1024.png",
    height: 768,
    width: 1024
  },
  { file: "premium-inbox-1024.png", height: 768, width: 1024 },
  { file: "premium-program-overview-1024.png", height: 768, width: 1024 },
  { file: "premium-schedule-1024.png", height: 768, width: 1024 },
  { file: "premium-league-overview-1024.png", height: 768, width: 1024 },
  { file: "premium-standings-1024.png", height: 768, width: 1024 },
  { file: "premium-rankings-1024.png", height: 768, width: 1024 },
  { file: "premium-national-tournament-1024.png", height: 768, width: 1024 },
  { file: "premium-history-1024.png", height: 768, width: 1024 },
  { file: "premium-archive-honors-1024.png", height: 768, width: 1024 },
  { file: "premium-scores-recaps-1024.png", height: 768, width: 1024 },
  { file: "premium-statistics-1024.png", height: 768, width: 1024 },
  { file: "premium-statistics-players-1024.png", height: 768, width: 1024 },
  {
    file: "premium-statistics-player-dossier-1024.png",
    height: 768,
    width: 1024
  },
  { file: "premium-leaderboards-1024.png", height: 768, width: 1024 },
  { file: "premium-offseason-review-1024.png", height: 768, width: 1024 },
  { file: "premium-recovery-1024.png", height: 768, width: 1024 },
  { file: "premium-new-dynasty-1024.png", height: 768, width: 1024 },
  { file: "premium-appointment-1024.png", height: 768, width: 1024 }
];
const requestedCaptureFiles = new Set(
  (process.env.CBB_VISUAL_CAPTURE_FILES ?? "")
    .split(",")
    .map((file) => file.trim())
    .filter(Boolean)
);
const captureFiles =
  requestedCaptureFiles.size === 0
    ? allCaptureFiles
    : allCaptureFiles.filter(({ file }) => requestedCaptureFiles.has(file));
assert.equal(
  captureFiles.length,
  requestedCaptureFiles.size === 0
    ? allCaptureFiles.length
    : requestedCaptureFiles.size,
  "Visual capture filter includes an unknown file"
);
const stagingCaptureDirectory = join(
  captureDirectory,
  `.premium-capture-staging-${process.pid}`
);
const backupCaptureDirectory = join(
  captureDirectory,
  `.premium-capture-backup-${process.pid}`
);

function spawnChild(command, args, options) {
  const child = spawn(command, args, {
    ...options,
    shell: false,
    stdio: ["ignore", "pipe", "pipe"]
  });
  let output = "";
  child.stdout.on("data", (chunk) => {
    output += String(chunk);
    if (options.mirrorOutput === true) {
      process.stdout.write(chunk);
    }
  });
  child.stderr.on("data", (chunk) => {
    output += String(chunk);
    if (options.mirrorOutput === true) {
      process.stderr.write(chunk);
    }
  });
  return { child, output: () => output };
}

async function reservePort() {
  const server = createServer();
  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  await new Promise((resolveClose) => server.close(resolveClose));
  return address.port;
}

async function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  child.kill("SIGTERM");
  await Promise.race([
    new Promise((resolveExit) => child.once("exit", resolveExit)),
    new Promise((resolveWait) => setTimeout(resolveWait, 2_000))
  ]);
  if (child.exitCode === null && child.signalCode === null) {
    child.kill("SIGKILL");
  }
}

const temporaryDirectory = await mkdtemp(join(tmpdir(), "cbb-visual-capture-"));
const resultPath = join(temporaryDirectory, "result.json");
const port = await reservePort();
const developmentUrl = `http://127.0.0.1:${port}`;
const viteEnvironment = {
  ...process.env,
  ELECTRON_RUN_AS_NODE: "1",
  NODE_ENV: "development"
};
const vite = spawnChild(
  electronPath,
  [viteCliPath, "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
  { cwd: desktopRoot, env: viteEnvironment }
);
let electron;

try {
  await mkdir(captureDirectory, { recursive: true });
  await rm(stagingCaptureDirectory, { force: true, recursive: true });
  await rm(backupCaptureDirectory, { force: true, recursive: true });
  await mkdir(stagingCaptureDirectory, { recursive: true });
  const deadline = Date.now() + 20_000;
  let ready = false;
  while (!ready && Date.now() < deadline) {
    try {
      ready = (await fetch(developmentUrl)).ok;
    } catch {
      await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    }
  }
  assert.equal(ready, true, `Vite did not start\n${vite.output()}`);

  const electronEnvironment = { ...process.env };
  delete electronEnvironment.ELECTRON_RUN_AS_NODE;
  Object.assign(electronEnvironment, {
    CBB_VISUAL_CAPTURE_DIR: stagingCaptureDirectory,
    CBB_VISUAL_CAPTURE_RESULT: resultPath,
    NODE_ENV: "development",
    VITE_DEV_SERVER_URL: developmentUrl
  });
  electron = spawnChild(electronPath, [fixturePath], {
    cwd: desktopRoot,
    env: electronEnvironment,
    mirrorOutput: true
  });
  const exit = await waitForChildExit(
    electron.child,
    captureFiles.length === 1 ? 30_000 : 120_000
  );
  let result;
  try {
    result = JSON.parse(await readFile(resultPath, "utf8"));
  } catch (error) {
    throw new Error(
      `Visual capture did not produce evidence (exit ${JSON.stringify(exit)})\n${electron.output()}\n${
        error instanceof Error ? error.message : String(error)
      }`,
      { cause: error }
    );
  }
  assert.equal(exit.timedOut, false, "Visual capture timed out");
  assert.equal(exit.code, 0, `${electron.output()}\n${result.error ?? ""}`);
  assert.equal(result.status, "passed", result.error);
  assert.equal(result.captures.length, captureFiles.length);
  for (const expected of captureFiles) {
    const actual = result.captures.find(
      (capture) => capture.file === expected.file
    );
    assert.ok(actual, `Missing visual capture ${expected.file}`);
    assert.equal(actual.width, expected.width);
    assert.equal(actual.height, expected.height);
  }
  await promoteCaptureSet({
    backupDirectory: backupCaptureDirectory,
    captureDirectory,
    files: captureFiles.map(({ file }) => file),
    stagingDirectory: stagingCaptureDirectory
  });
  console.log(
    `PASS visual capture: ${result.captures
      .map((capture) => `${capture.file} (${capture.width}x${capture.height})`)
      .join(", ")}`
  );
} finally {
  if (electron !== undefined) {
    await stop(electron.child);
  }
  await stop(vite.child);
  await rm(stagingCaptureDirectory, { force: true, recursive: true });
  await rm(backupCaptureDirectory, { force: true, recursive: true });
  await rm(temporaryDirectory, { force: true, recursive: true });
}
