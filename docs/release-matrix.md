# Desktop Release Matrix

This is the executable packaging policy for the first desktop release. It
narrows the specification's Windows, macOS, and Linux requirement to explicit
native runner architectures. An architecture is supported only after its own
runner builds the NAPI addon, loads it, packages Electron, and emits matching
evidence. Cross-built addons do not count.

## Advertised release candidates

| Target | GitHub runner | Electron Builder output | Native boundary | Current evidence |
| --- | --- | --- | --- | --- |
| Linux x64 | `sengi-basic-2-ubuntu-2404` | AppImage | `linux-x64` NAPI addon built and loaded on Linux x64 | Local native smoke passed. Hosted confirmation pending |
| Windows x64 | `windows-2022` | NSIS and ZIP | `win32-x64` NAPI addon built and loaded on Windows x64 | Hosted confirmation pending |
| macOS arm64 | `macos-15` | DMG and ZIP | `darwin-arm64` NAPI addon built and loaded on macOS arm64 | Hosted confirmation pending |

The matrix intentionally does not advertise Linux arm64, Windows arm64, macOS
Intel, or a macOS universal binary. Adding one requires a native runner entry,
package target, native-load smoke, artifact evidence, and a documented support
decision.

## Workflow boundaries

[`ci.yml`](../.github/workflows/ci.yml) is the pull-request feedback lane. It
runs the desktop build, TypeScript and verification tests on code changes.
Rust changes select crate checks in parallel. UI changes select Electron
screenshots. See [the test matrix](testing.md#ci-operating-system-matrix).
The full Linux repository verification runs on main and manual dispatch.

[`package.yml`](../.github/workflows/package.yml) builds unsigned packages on
pushes to `main` and manual dispatch. Each matrix entry follows these steps.

1. installs Node `24.18.0`, npm `11.16.0`, and Rust `1.97.1`;
2. runs `npm ci` and the workflow-policy audit;
3. runs TypeScript and Rust suites;
4. builds the NAPI addon on the target runner;
5. exercises the real native boundary and Electron utility process;
6. builds the desktop application and target-native unsigned package;
7. loads the addon from the package's `resources/native` directory and persists
   a smoke result;
8. records SHA-256 hashes, sizes, toolchains, runner identity, native checksum,
   unsigned status, and commit; and
9. uploads commit-addressed artifacts without publishing a release.

Third-party actions use reviewed immutable commits. Builds use `contents: read`.
Only the separate PR labeling job has `pull-requests: write`. It checks out the
base revision. Checkout does not persist credentials, superseded runs are
cancelled, and cache identities include OS/architecture, Node/npm/Rust pins,
and lockfile-derived state. Cargo's cache action additionally derives state
from the Cargo locks and compiler inputs.

## Signing and publication policy

The desktop packages are deliberately unsigned. The separate
[Android internal test](../apps/android/PLAY.md) has its own signing and access policy.

- Electron Builder disables code signing, macOS identity discovery and
  notarization. Windows resource editing embeds the application icon and
  version metadata with `signExecutable: false`.
- CI sets `CSC_IDENTITY_AUTO_DISCOVERY=false`.
- No desktop workflow reads signing secrets, grants contents write permission,
  publishes an Electron artifact, or creates a GitHub release.
- `npm run ci:check` rejects mutable/unreviewed actions, privileged pull-request
  triggers, contents write permissions, shell secret interpolation, and publication.

A future desktop signing lane must be a separate protected workflow with an explicit
approval environment, least-privilege release permission, platform-scoped
credentials, credential-presence preflight, and no secret values in commands or
evidence. It must produce a distinct signed artifact inventory. Merely adding
credentials to the current unsigned workflow is intentionally insufficient.

## Gates not yet satisfied

The matrix does not by itself prove a releasable game. These remain open:

- successful hosted packages on all three platforms remain unconfirmed;
- no signed Windows binary, Authenticode verification, or SmartScreen
  reputation/distribution evidence exists;
- no Apple Developer ID signing, Gatekeeper assessment, notarization, stapling,
  or signed DMG verification exists;
- no macOS Intel or universal2 package is planned;
- installers are created but install, launch, upgrade, rollback, and uninstall
  journeys are not automated;
- packaged GUI, save/reload, recovery, accessibility, and complete game journeys
  are not run from the installers;
- no updater, release-channel, rollback, checksum-distribution, or release
  publication workflow exists;
- Windows and Linux launcher checks for the [Campus Dome icon](application-brand.md)
  remain open. The macOS package contains the expected icon.
- Local Linux evidence is uncommitted and cannot support a `Verified` status.
