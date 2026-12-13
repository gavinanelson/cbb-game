import assert from "node:assert/strict";
import test from "node:test";
import { cargoSelection, pullRequestScope } from "./pr-scope.mjs";

test("UI changes get previews without compiling the simulator", () => {
  assert.deepEqual(
    pullRequestScope(["docs/testing.md", "apps/desktop/src/renderer/App.tsx"]),
    {
      docs: false,
      ui: true,
      npm: false,
      rust: false,
      cargo: ""
    }
  );
  assert.equal(pullRequestScope(["docs/testing.md", "README.md"]).docs, true);
  assert.equal(pullRequestScope(["package-lock.json"]).npm, true);
  assert.equal(pullRequestScope(["tools/verification/verify.mjs"]).ui, false);
});

test("Rust tests cover distinct changed packages and fall back to the workspace", () => {
  const scope = pullRequestScope([
    "crates/sim-ai/src/lib.rs",
    "crates/sim-core/Cargo.toml",
    "crates/sim-ai/tests/a.rs"
  ]);
  assert.equal(scope.cargo, "sim-ai sim-core");
  assert.equal(scope.rust, true);
  const packages = ["sim-ai", "sim-core"].map((name) => ({
    name,
    manifest_path: `/repo/crates/${name}/Cargo.toml`
  }));
  assert.deepEqual(cargoSelection(scope.cargo, packages, "/repo"), [
    "--package",
    "sim-ai",
    "--package",
    "sim-core"
  ]);
  assert.deepEqual(cargoSelection("sim-deleted", packages, "/repo"), [
    "--workspace"
  ]);
  for (const file of [
    "Cargo.toml",
    "Cargo.lock",
    ".cargo/config.toml",
    "rust-toolchain.toml",
    "crates/new/src/lib.rs",
    "tools/helper.rs"
  ]) {
    assert.equal(
      pullRequestScope([file, "crates/sim-ai/src/lib.rs"]).cargo,
      "workspace"
    );
  }
});
