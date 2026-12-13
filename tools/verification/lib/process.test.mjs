import assert from "node:assert/strict";
import test from "node:test";

import {
  commandForPlatform,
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

test("commandForPlatform adds the Windows npm command suffix only where needed", () => {
  assert.equal(commandForPlatform("npm", "win32"), "npm.cmd");
  assert.equal(commandForPlatform("cargo", "win32"), "cargo");
  assert.equal(commandForPlatform("npm", "linux"), "npm");
});

test("runCommand captures successful output and exposes failures", () => {
  const successful = runCommand(process.execPath, ["--version"]);
  assert.match(successful.stdout, /^v\d+\.\d+\.\d+/);
  assert.throws(
    () => runCommand(process.execPath, ["-e", "process.exit(7)"]),
    /exited with 7/
  );
});
