import { spawn } from "node:child_process";

import { writeEvidence } from "./lib/evidence.mjs";
import { commandInvocation } from "./lib/process.mjs";

const STEPS = [
  "env:check",
  "lint",
  "format:check",
  "typecheck",
  "build",
  "test:verification",
  "test:ts",
  "test:rust",
  "test:native-boundary",
  "test:utility-process"
];

function runNpmScript(script) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const [executable, args] = commandInvocation("npm", ["run", script]);
    const child = spawn(executable, args, {
      env: process.env,
      shell: false,
      stdio: "inherit"
    });
    child.once("error", (error) => {
      resolve({
        durationMs: Date.now() - startedAt,
        error: error.message,
        status: "failed"
      });
    });
    child.once("exit", (code, signal) => {
      resolve({
        code,
        durationMs: Date.now() - startedAt,
        signal,
        status: code === 0 ? "passed" : "failed"
      });
    });
  });
}

const results = [];
for (const script of STEPS) {
  if (results[0]?.script === "env:check" && results[0].status === "failed") {
    results.push({
      script,
      status: "skipped",
      reason: "environment check failed"
    });
    continue;
  }
  console.log(`\n=== Verification step: ${script} ===`);
  results.push({ script, ...(await runNpmScript(script)) });
}

const failed = results.filter(({ status }) => status === "failed");
const summary = {
  generatedAt: new Date().toISOString(),
  platform: { arch: process.arch, node: process.version, os: process.platform },
  results,
  status: failed.length === 0 ? "passed" : "failed"
};
const evidencePath = await writeEvidence("verification-summary.json", summary);

console.log("\nVerification summary");
for (const result of results) {
  const duration =
    result.durationMs === undefined ? "" : ` (${result.durationMs} ms)`;
  console.log(
    `${result.status.toUpperCase().padEnd(7)} ${result.script}${duration}`
  );
}
if (evidencePath) {
  console.log(`Evidence: ${evidencePath}`);
}
if (failed.length > 0) {
  process.exitCode = 1;
}
