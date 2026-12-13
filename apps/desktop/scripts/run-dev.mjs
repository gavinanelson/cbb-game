import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DESKTOP_ROOT = resolve(HERE, "..");
const REPOSITORY_ROOT = resolve(DESKTOP_ROOT, "../..");
const require = createRequire(import.meta.url);
const electronPath = require("electron");
const viteCliPath = join(
  dirname(require.resolve("vite/package.json")),
  "bin/vite.js"
);
const esbuildPath = require.resolve("esbuild/bin/esbuild");
const developmentUrl = "http://127.0.0.1:5173";
const children = new Set();
let shuttingDown = false;

function launch(command, args, env) {
  const child = spawn(command, args, {
    cwd: DESKTOP_ROOT,
    env,
    shell: false,
    stdio: "inherit"
  });
  children.add(child);
  child.once("exit", (code, signal) => {
    children.delete(child);
    if (!shuttingDown) {
      void shutdown(code ?? (signal === "SIGINT" ? 0 : 1));
    }
  });
  child.once("error", (error) => {
    console.error(error);
    if (!shuttingDown) {
      void shutdown(1);
    }
  });
  return child;
}

async function stopChild(child) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  child.kill("SIGTERM");
  await Promise.race([
    new Promise((resolveExit) => child.once("exit", resolveExit)),
    new Promise((resolveTimeout) => setTimeout(resolveTimeout, 2_000))
  ]);
  if (child.exitCode === null && child.signalCode === null) {
    child.kill("SIGKILL");
  }
}

async function shutdown(exitCode) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  await Promise.all([...children].map((child) => stopChild(child)));
  process.exitCode = exitCode;
}

async function waitForDevelopmentInputs(startedAt) {
  const outputs = [
    resolve(DESKTOP_ROOT, "dist-electron/main.cjs"),
    resolve(DESKTOP_ROOT, "dist-electron/preload.cjs"),
    resolve(DESKTOP_ROOT, "dist-electron/utility-host.cjs")
  ];
  const deadline = Date.now() + 30_000;
  let serverReady = false;
  let outputReady = false;

  while (Date.now() < deadline) {
    try {
      const response = await fetch(developmentUrl, {
        headers: { Accept: "text/html" }
      });
      serverReady = response.ok;
    } catch {
      serverReady = false;
    }

    try {
      const stats = await Promise.all(outputs.map((output) => stat(output)));
      outputReady = stats.every(
        (output) => output.mtimeMs >= startedAt - 1_000
      );
    } catch {
      outputReady = false;
    }

    if (serverReady && outputReady) {
      return;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  throw new Error(
    `Development inputs did not become ready (Vite=${serverReady}, Electron bundles=${outputReady})`
  );
}

async function assertPinnedNode() {
  const expectedNode = (
    await readFile(resolve(REPOSITORY_ROOT, ".node-version"), "utf8")
  ).trim();
  const embedded = spawnSync(
    electronPath,
    ["-e", "process.stdout.write(process.version)"],
    {
      cwd: DESKTOP_ROOT,
      encoding: "utf8",
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      shell: false
    }
  );
  assert.equal(embedded.status, 0, embedded.stderr);
  assert.equal(embedded.stdout.trim(), `v${expectedNode}`);
  const electronEnvironment = { ...process.env };
  delete electronEnvironment.ELECTRON_RUN_AS_NODE;
  const electron = spawnSync(electronPath, ["--version"], {
    cwd: DESKTOP_ROOT,
    encoding: "utf8",
    env: electronEnvironment,
    shell: false
  });
  assert.equal(electron.status, 0, electron.stderr);
  console.log(
    `Starting CBB Dynasty with Electron ${electron.stdout.trim()} tooling on pinned Node v${expectedNode}`
  );
}

async function main() {
  await assertPinnedNode();
  const startedAt = Date.now();
  const toolEnvironment = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: "1",
    NODE_ENV: "development"
  };

  launch(
    electronPath,
    [viteCliPath, "--host", "0.0.0.0", "--port", "5173", "--strictPort"],
    toolEnvironment
  );
  for (const [entry, output] of [
    ["src/main/index.ts", "dist-electron/main.cjs"],
    ["src/main/utility-host.ts", "dist-electron/utility-host.cjs"],
    ["src/preload/index.ts", "dist-electron/preload.cjs"]
  ]) {
    launch(
      esbuildPath,
      [
        entry,
        "--bundle",
        "--platform=node",
        "--format=cjs",
        "--external:electron",
        `--outfile=${output}`,
        "--watch"
      ],
      toolEnvironment
    );
  }

  await waitForDevelopmentInputs(startedAt);
  const electronEnvironment = {
    ...process.env,
    NODE_ENV: "development",
    VITE_DEV_SERVER_URL: developmentUrl
  };
  delete electronEnvironment.ELECTRON_RUN_AS_NODE;
  launch(electronPath, ["dist-electron/main.cjs"], electronEnvironment);
}

process.once("SIGINT", () => void shutdown(0));
process.once("SIGTERM", () => void shutdown(0));

try {
  await main();
} catch (error) {
  console.error(error);
  await shutdown(1);
}
