import { readFileSync } from "node:fs";
import { posix } from "node:path";
import { fileURLToPath } from "node:url";

// Only emit booleans and validated Cargo package names as Actions outputs.
// The workspace currently uses the crate directory as its package name.
export function pullRequestScope(paths) {
  const some = (pattern) => paths.some((path) => pattern.test(path));
  const crates = new Set();
  let workspace = false;
  for (const path of paths) {
    const match = /^crates\/(sim-[a-z0-9-]+)\//.exec(path);
    if (match) crates.add(match[1]);
    else if (
      /^(crates\/|\.cargo\/|rust-toolchain(?:\.toml)?$)|(^|\/)Cargo\.(lock|toml)$|\.rs$/.test(
        path
      )
    )
      workspace = true;
  }
  return {
    docs: paths.every((path) => /^(docs\/|[^/]+\.md$)/.test(path)),
    ui: some(
      /^(apps\/desktop\/|packages\/|scripts\/agent\/screenshots|scripts\/github\/setup-linux-electron|\.github\/workflows\/ci|package)/
    ),
    npm: some(/(^|\/)package(-lock)?\.json$/),
    rust: some(/(^|\/)Cargo\.(lock|toml)$/),
    cargo: workspace ? "workspace" : [...crates].sort().join(" ")
  };
}

export function cargoSelection(scope, packages, root) {
  const names = new Set(
    packages.map((pkg) =>
      posix.relative(root, pkg.manifest_path) ===
      `crates/${pkg.name}/Cargo.toml`
        ? pkg.name
        : null
    )
  );
  if (scope === "workspace") return ["--workspace"];
  const crates = scope.split(" ");
  if (crates.some((name) => !names.has(name))) return ["--workspace"];
  return crates.flatMap((name) => ["--package", name]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "cargo") {
    const { packages, workspace_root } = JSON.parse(readFileSync(0, "utf8"));
    console.log(
      cargoSelection(process.argv[3], packages, workspace_root).join("\n")
    );
  } else {
    const paths = readFileSync(0, "utf8").split("\0").filter(Boolean);
    for (const [name, value] of Object.entries(pullRequestScope(paths))) {
      console.log(`${name}=${value}`);
    }
  }
}
