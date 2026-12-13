# ADR-0002: Toolchain baseline and reproducible native builds

- Status: Accepted
- Date: 2026-07-29
- Decision owner: Gavin
- Affected requirements: M0–M14
- Supersedes: Unpinned or ambient toolchain selection
- Superseded by: None

## Context

Project CBB Dynasty ships an Electron application with a Rust simulation engine
connected through NAPI-RS. Reproducibility therefore depends on both JavaScript
and Rust toolchains, the Node-API contract, platform-native compilation, and the
package lockfile.

The current local shell may report Node 26. That ambient version is not the
accepted project runtime and must not silently select dependencies, generate the
lockfile, run native builds, or determine CI behavior. A successful build under
an unpinned local toolchain is not evidence that the supported baseline works.

## Decision

The accepted baseline is:

| Component | Accepted version or contract |
|---|---|
| Node.js | `24.18.0` LTS |
| npm | `11.16.0` |
| Workspace model | npm workspaces |
| Electron | `43.9.2` |
| NAPI-RS CLI | `@napi-rs/cli@3.8.0` |
| Rust | `1.97.1` |
| Rust components | `rustfmt` and `clippy` for Rust `1.97.1` |
| NAPI-RS runtime crate | `napi = 3.12.0` |
| NAPI-RS derive crate | `napi-derive = 3.6.1` |
| NAPI-RS build crate | `napi-build = 2.4.0` |
| Node-API target | `napi8` |

All JavaScript dependency declarations use exact versions: no caret, tilde,
`latest`, wildcard, floating Git reference, or unbounded range. The npm lockfile
is committed. Clean and CI installs use `npm ci`; agents do not regenerate the
lockfile with another npm version.

Project scripts resolve Electron, `@napi-rs/cli`, test runners, bundlers, and
other JavaScript tools from the workspace's pinned `node_modules/.bin` through
npm scripts or `npm exec -- <tool>`. They do not rely on globally installed
copies or unversioned `npx <tool>` downloads.

Rust commands select the accepted compiler explicitly:

```text
rustup toolchain install 1.97.1 --component rustfmt --component clippy
cargo +1.97.1 fmt --check
cargo +1.97.1 clippy --workspace --all-targets --all-features -- -D warnings
cargo +1.97.1 test --workspace
```

The repository will encode these decisions in its Node package metadata,
tool-version files, Rust toolchain file, Cargo manifests, NAPI-RS configuration,
CI workflows, and committed lockfiles as the corresponding Milestone 0 slices
are implemented.

## Ambient Node 26 and pinned invocation

An installed Node 26 may remain on the workstation for unrelated projects, but
it is a host tool only. Project commands must explicitly enter the Node
`24.18.0` and npm `11.16.0` environment before installation, lockfile work,
tests, native compilation, packaging, or benchmarks.

For example, a version manager may invoke the baseline directly:

```text
volta run --node 24.18.0 --npm 11.16.0 npm ci
volta run --node 24.18.0 --npm 11.16.0 npm test
volta run --node 24.18.0 --npm 11.16.0 npm run build
```

An equivalent version-manager or container invocation is acceptable only when
it resolves the same exact Node and npm versions. CI must print and assert
`node --version`, `npm --version`, `rustc --version`, and `cargo --version`
before building. A version mismatch fails early rather than producing a
best-effort artifact.

## Native boundary and compatibility

The native addon targets Node-API `napi8`. TypeScript/Node code must not depend
on APIs from a later Node-API level for the Rust boundary. The boundary remains
coarse, versioned, and validated as required by
[ADR-0001](0001-architecture-authority.md).

Node-API compatibility does not make a native binary portable across operating
systems or CPU architectures. Native artifacts are built, tested, and packaged
on their target platform. A Linux-produced addon is never treated as the
Windows or macOS release artifact.

## Cross-platform CI requirement

Milestone 0 CI must include native jobs for every supported desktop family:

- Windows.
- macOS.
- Linux.

Each platform job must:

1. Install and assert Node `24.18.0`, npm `11.16.0`, Rust `1.97.1`, `rustfmt`,
   and `clippy`.
2. Run `npm ci` from the committed lockfile.
3. Build the NAPI-RS addon for `napi8` using the pinned local CLI.
4. Execute Rust tests and formatting/lint checks.
5. Execute TypeScript tests and the typed Electron-to-Rust round-trip smoke test.
6. Package or exercise the platform-specific Electron/native integration at the
   level required by the current milestone.
7. Retain native artifacts with explicit operating-system, architecture,
   toolchain, and commit metadata.

Cross-compilation may supplement the matrix but cannot replace native execution
of the addon and smoke test on each supported operating-system family.
Architecture-specific release targets require corresponding build/test coverage
before they are advertised.

## Consequences

### Positive

- Lockfile and native output changes are attributable to reviewed inputs.
- Developers and CI exercise the same supported JavaScript and Rust baselines.
- Native boundary failures appear before application features depend on them.
- `napi8` provides a deliberately stable Node-API contract while retaining
  platform-specific build validation.

### Negative and tradeoffs

- Developers with Node 26 must use an explicit project environment.
- Three-platform native CI is slower and more expensive than JavaScript-only CI.
- Security or packaging fixes may require coordinated Node, Electron, NAPI-RS,
  Rust, lockfile, and native-artifact updates.
- Exact pins require intentional maintenance rather than automatic semver drift.

## Upgrade and review triggers

Review this baseline:

- Before the Milestone 0 gate and before each release-candidate platform pass.
- When a critical or high-severity security advisory affects a pinned component
  or Electron's bundled runtime.
- When Node `24.18.0` leaves the project's acceptable support window.
- When Electron packaging, code signing, notarization, or supported operating
  systems require a newer toolchain.
- When a NAPI-RS or Rust defect blocks correctness, determinism, supported native
  targets, or required performance.
- When `napi8` cannot express a required boundary capability.
- When CI reveals a reproducible platform-specific compiler or ABI failure.

An upgrade requires a new or superseding ADR. The proposal must record the full
version set, compatibility and migration impact, lockfile diff, native contract
impact, and rollback plan. It must pass the complete Windows/macOS/Linux native
matrix, deterministic fixtures, persistence/reload tests, packaging smoke tests,
and applicable performance benchmarks before acceptance.

Routine availability of a newer Node, npm, Electron, Rust, or NAPI-RS release is
not by itself a reason to upgrade.
