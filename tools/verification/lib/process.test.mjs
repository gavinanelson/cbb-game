import assert from "node:assert/strict";
import test from "node:test";

import {
  commandInvocation,
  exactVersion,
  extractSemanticVersion,
  runCommand
} from "./process.mjs";

test("extractSemanticVersion handles common tool output", () => {
  assert.equal(extractSemanticVersion("v24.18.0"), "24.18.0");
  assert.equal(
    extractSemanticVersion("rustc 1.97.1 (abc 2026-01-01)"),
    "1.97.1"
  );
  assert.equal(extractSemanticVersion("cargo 1.97.1-nightly"), "1.97.1");
  assert.equal(exactVersion("npm 11.16.0", "11.16.0"), true);
  assert.equal(exactVersion("npm 11.16.1", "11.16.0"), false);
});

test("extractSemanticVersion rejects output without an exact three-part version", () => {
  assert.throws(
    () => extractSemanticVersion("rustc unknown"),
    /Could not find/
  );
  assert.throws(() => extractSemanticVersion("24.18"), /Could not find/);
});

test("npm runs via Node with the exact CLI path and no shell", () => {
  const cli = String.raw`C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js`;
  const env = { npm_execpath: cli };
  assert.deepEqual(commandInvocation("npm", ["run", "test:ts"], env), [
    process.execPath,
    [cli, "run", "test:ts"]
  ]);
  assert.deepEqual(commandInvocation("cargo", ["test"], env), [
    "cargo",
    ["test"]
  ]);
  assert.deepEqual(commandInvocation("npm", ["--version"], {}), [
    "npm",
    ["--version"]
  ]);
});

test("runCommand captures successful output and exposes failures", () => {
  const successful = runCommand(process.execPath, ["--version"]);
  assert.match(successful.stdout, /^v\d+\.\d+\.\d+/);
  assert.throws(
    () => runCommand(process.execPath, ["-e", "process.exit(7)"]),
    /exited with 7/
  );
});
