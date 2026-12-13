import assert from "node:assert/strict";
import test from "node:test";

import { parseArguments } from "./package-evidence.mjs";

test("package evidence accepts an explicit native target identity", () => {
  assert.deepEqual(
    parseArguments([
      "--release",
      "apps/desktop/release",
      "--expected-os",
      "mac",
      "--expected-arch",
      "arm64",
      "--targets",
      "dmg,zip"
    ]),
    {
      expectedArch: "arm64",
      expectedOs: "mac",
      release: "apps/desktop/release",
      targets: ["dmg", "zip"]
    }
  );
});

test("package evidence rejects unsupported or incomplete targets", () => {
  assert.throws(
    () =>
      parseArguments([
        "--release",
        "release",
        "--expected-os",
        "linux",
        "--expected-arch",
        "universal",
        "--targets",
        "AppImage"
      ]),
    /incomplete or unsupported/
  );
  assert.throws(
    () => parseArguments(["--release", "release"]),
    /incomplete or unsupported/
  );
});
