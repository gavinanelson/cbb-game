import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { randomBytes } from "node:crypto";
import { mkdtemp, mkdir, readFile, realpath, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { writeEvidence } from "../../../tools/verification/lib/evidence.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const DESKTOP_ROOT = resolve(HERE, "..");
const REPOSITORY_ROOT = resolve(DESKTOP_ROOT, "../..");
const require = createRequire(import.meta.url);
const electronPath = require("electron");
const vitePackagePath = require.resolve("vite/package.json");
const viteCliPath = join(dirname(vitePackagePath), "bin/vite.js");
const mainPath = resolve(DESKTOP_ROOT, "dist-electron/main.cjs");
const MAX_CAPTURED_OUTPUT_CHARACTERS = 64 * 1024;
const OUTER_TIMEOUT_MILLISECONDS = 60_000;
const NONCE_PATTERN = /^[A-Za-z0-9_-]{32}$/;

function appendOutput(existing, chunk) {
  return `${existing}${String(chunk)}`.slice(-MAX_CAPTURED_OUTPUT_CHARACTERS);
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
    stdout = appendOutput(stdout, chunk);
  });
  child.stderr.on("data", (chunk) => {
    stderr = appendOutput(stderr, chunk);
  });
  return {
    child,
    output: () => ({ stderr, stdout })
  };
}

function waitForExit(child, timeoutMilliseconds) {
  return new Promise((resolveExit, rejectExit) => {
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 2_000).unref();
    }, timeoutMilliseconds);
    child.once("error", (error) => {
      clearTimeout(timeout);
      rejectExit(error);
    });
    child.once("exit", (code, signal) => {
      clearTimeout(timeout);
      resolveExit({ code, signal, timedOut });
    });
  });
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

async function reservePort() {
  const server = createServer();
  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const port = address.port;
  await new Promise((resolveClose, rejectClose) => {
    server.close((error) =>
      error === undefined ? resolveClose() : rejectClose(error)
    );
  });
  return port;
}

async function fetchDocument(url) {
  const deadline = Date.now() + 20_000;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, {
        headers: { Accept: "text/html" }
      });
      if (response.ok) {
        return {
          html: await response.text(),
          nonce: response.headers.get("x-cbb-csp-nonce")
        };
      }
      lastError = new Error(`Vite returned HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  throw lastError ?? new Error("Vite did not serve its renderer document");
}

function validateDocument(document) {
  assert.match(document.nonce ?? "", NONCE_PATTERN);
  assert.ok(
    document.html.includes(`nonce="${document.nonce}"`),
    "Vite HTML did not stamp the response nonce onto scripts"
  );
  const scriptTags = document.html.match(/<script\b[^>]*>/g) ?? [];
  assert.ok(scriptTags.length > 0, "Vite HTML contained no script tags");
  assert.ok(
    scriptTags.every((tag) => tag.includes(`nonce="${document.nonce}"`)),
    "At least one Vite HTML script was missing the response nonce"
  );
  assert.ok(
    document.html.includes('property="csp-nonce"'),
    "Vite HTML did not include its CSP nonce meta tag"
  );
  assert.ok(
    !document.html.includes("__CBB_DEVELOPMENT_CSP_NONCE_PLACEHOLDER__"),
    "Vite leaked the nonce placeholder"
  );
}

function assertPinnedRuntime() {
  const expectedNode = readFile(
    resolve(REPOSITORY_ROOT, ".node-version"),
    "utf8"
  );
  return expectedNode.then((value) => {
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
    assert.equal(embedded.stdout.trim(), `v${value.trim()}`);

    const electron = spawnSync(electronPath, ["--version"], {
      cwd: DESKTOP_ROOT,
      encoding: "utf8",
      env: Object.fromEntries(
        Object.entries(process.env).filter(
          ([name]) => name !== "ELECTRON_RUN_AS_NODE"
        )
      ),
      shell: false
    });
    assert.equal(electron.status, 0, electron.stderr);
    return {
      electron: electron.stdout.trim(),
      node: embedded.stdout.trim()
    };
  });
}

async function main() {
  const temporaryDirectory = await mkdtemp(join(tmpdir(), "cbb-dev-shell-"));
  const userDataPath = join(temporaryDirectory, "user-data");
  const resultPath = join(temporaryDirectory, "result.json");
  const runtime = await assertPinnedRuntime();
  const port = await reservePort();
  const developmentUrl = `http://127.0.0.1:${port}`;
  const hmrToken = randomBytes(24).toString("base64url");
  const toolEnvironment = {
    ...process.env,
    CBB_DEV_SHELL_HMR_TOKEN: hmrToken,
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
    { cwd: DESKTOP_ROOT, env: toolEnvironment }
  );
  let electron;
  let evidence;

  try {
    await mkdir(userDataPath, { recursive: true });
    const firstDocument = await fetchDocument(developmentUrl);
    const secondDocument = await fetchDocument(developmentUrl);
    validateDocument(firstDocument);
    validateDocument(secondDocument);
    assert.notEqual(
      firstDocument.nonce,
      secondDocument.nonce,
      "Vite reused a CSP nonce across document responses"
    );

    const electronEnvironment = { ...process.env };
    delete electronEnvironment.ELECTRON_RUN_AS_NODE;
    Object.assign(electronEnvironment, {
      CBB_DEV_SHELL_SMOKE_RESULT: resultPath,
      CBB_DEV_SHELL_HMR_TOKEN: hmrToken,
      NODE_ENV: "development",
      VITE_DEV_SERVER_URL: developmentUrl
    });
    electron = captureChild(
      electronPath,
      [mainPath, `--user-data-dir=${userDataPath}`],
      { cwd: DESKTOP_ROOT, env: electronEnvironment }
    );
    const execution = await waitForExit(
      electron.child,
      OUTER_TIMEOUT_MILLISECONDS
    );
    const output = electron.output();
    let fixtureResult;
    try {
      fixtureResult = JSON.parse(await readFile(resultPath, "utf8"));
    } catch {
      fixtureResult = undefined;
    }
    if (execution.timedOut) {
      throw new Error(
        `Electron dev shell exceeded ${OUTER_TIMEOUT_MILLISECONDS}ms\n${output.stderr}`
      );
    }
    if (execution.code !== 0 || fixtureResult?.status !== "passed") {
      throw new Error(
        `Electron dev shell failed (${execution.code ?? execution.signal})\n${
          fixtureResult?.error?.stack ?? output.stderr
        }`
      );
    }
    assert.equal(fixtureResult.process.node, runtime.node);
    assert.equal(`v${fixtureResult.process.electron}`, runtime.electron);
    assert.equal(
      await realpath(resolve(fixtureResult.process.userDataPath)),
      await realpath(resolve(userDataPath)),
      "Electron did not use the isolated smoke user-data directory"
    );

    evidence = {
      developmentDocuments: {
        firstNonce: firstDocument.nonce,
        noncesAreUnique: firstDocument.nonce !== secondDocument.nonce,
        secondNonce: secondDocument.nonce
      },
      execution,
      fixtureResult,
      launch: {
        developmentUrl,
        electronRunAsNodeInheritedByHost:
          process.env.ELECTRON_RUN_AS_NODE ?? null,
        isolatedUserData: true,
        mainPath
      },
      output,
      runtime,
      status: "passed",
      viteOutput: vite.output()
    };
    console.log(
      `PASS dev Electron shell: ${runtime.electron}, Node ${runtime.node}`
    );
    console.log(
      `PASS visible renderer: ${fixtureResult.screenshots.dashboard.sampledColors} sampled colors`
    );
    console.log(
      `PASS Live Game + resize + React HMR: ${fixtureResult.renderer.liveGame.heading}`
    );
    console.log(
      `PASS keyboard + accessibility tree + 2x zoom: ${fixtureResult.accessibility.tree.exposedNodeCount} exposed nodes`
    );
    console.log(
      `PASS secure preload/CSP: ${fixtureResult.renderer.dashboard.preloadMethods.length} methods, unique document nonces`
    );
    console.log(
      `PASS clean lifecycle: ${fixtureResult.lifecycle.map((entry) => entry.event).join(" -> ")}`
    );
  } catch (error) {
    let fixtureResult;
    try {
      fixtureResult = JSON.parse(await readFile(resultPath, "utf8"));
    } catch {
      fixtureResult = undefined;
    }
    evidence = {
      error:
        error instanceof Error
          ? { message: error.message, stack: error.stack }
          : String(error),
      fixtureResult,
      launch: {
        developmentUrl,
        electronRunAsNodeInheritedByHost:
          process.env.ELECTRON_RUN_AS_NODE ?? null,
        isolatedUserData: true,
        mainPath
      },
      output: electron?.output(),
      runtime,
      status: "failed",
      viteOutput: vite.output()
    };
    throw error;
  } finally {
    if (electron !== undefined) {
      await stopChild(electron.child);
    }
    await stopChild(vite.child);
    if (evidence !== undefined) {
      const evidencePath = await writeEvidence("dev-shell.json", evidence);
      if (evidencePath !== null) {
        console.log(`Evidence: ${evidencePath}`);
      }
    }
    await rm(temporaryDirectory, { force: true, recursive: true });
  }
}

await main();
