import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const desktopRoot = resolve(here, "..");
const require = createRequire(import.meta.url);
const electronPath = require("electron");
const temporaryDirectory = await mkdtemp(
  join(tmpdir(), "cbb-context-bridge-contract-")
);
const resultPath = join(temporaryDirectory, "result.json");
const mainPath = resolve(
  desktopRoot,
  "build/verification/context-bridge-contract-fixture.cjs"
);
const preloadPath = resolve(
  desktopRoot,
  "build/verification/context-bridge-contract-preload.cjs"
);

try {
  const environment = {
    ...process.env,
    CBB_CONTEXT_BRIDGE_PRELOAD: preloadPath,
    CBB_CONTEXT_BRIDGE_RESULT: resultPath
  };
  delete environment.ELECTRON_RUN_AS_NODE;
  const child = spawn(electronPath, [mainPath], {
    cwd: desktopRoot,
    env: environment,
    shell: false,
    stdio: ["ignore", "pipe", "pipe"]
  });
  let output = "";
  child.stdout.on("data", (chunk) => {
    output += String(chunk);
  });
  child.stderr.on("data", (chunk) => {
    output += String(chunk);
  });
  const exit = await Promise.race([
    new Promise((resolveExit) => {
      child.once("exit", (code, signal) => {
        resolveExit({ code, signal, timedOut: false });
      });
    }),
    new Promise((resolveTimeout) => {
      setTimeout(() => {
        child.kill("SIGTERM");
        resolveTimeout({ code: null, signal: "SIGTERM", timedOut: true });
      }, 15_000);
    })
  ]);
  assert.equal(exit.timedOut, false, `Electron contract timed out\n${output}`);
  assert.equal(exit.code, 0, output);
  const result = JSON.parse(await readFile(resultPath, "utf8"));

  assert.deepEqual(
    {
      code: result.error.code,
      envelopeCode: result.error.envelopeCode
    },
    { code: null, envelopeCode: null },
    "custom Error fields unexpectedly crossed the isolated context"
  );
  assert.deepEqual(result.dto, {
    code: "not-found",
    envelopeCode: "not-found",
    hasStack: false,
    isError: false,
    message: "No dynasty save exists yet.",
    name: "SimulationBoundaryError",
    resolved: false
  });
  console.log(
    "PASS context bridge boundary contract: Error metadata stripped; frozen DTO preserved without stack"
  );
} finally {
  await rm(temporaryDirectory, { force: true, recursive: true });
}
