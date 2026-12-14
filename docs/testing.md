# Testing and Evidence Strategy

This document defines the executable quality contract for Project CBB Dynasty.
It applies to TypeScript, React, Electron, Rust, NAPI-RS, SQLite, generated
contracts, packages, and development-only analysis tooling.

The requirement and status ledger is [progress.md](progress.md). Architecture
authority and toolchain pins are defined by
[ADR-0001](decisions/0001-architecture-authority.md) and
[ADR-0002](decisions/0002-toolchain-baseline.md). If this document conflicts
with those decisions or the Technical Architecture and Simulation Performance
Addendum v0.2, the controlling decision or addendum wins.

## Quality principles

- Rust is the only authoritative simulation implementation. TypeScript tests
  may validate, orchestrate, display, or replay Rust results, but must not
  reproduce authoritative formulas.
- A test is repeatable: its toolchain, seed, fixture version, command, and
  expected result are explicit.
- A green renderer test is not proof of native-boundary, persistence, package,
  or deterministic behavior. Each boundary is exercised at its real layer.
- Simulation in a test uses the same public Rust commands and constraints used
  by the application and AI. Test-only shortcuts may construct inputs but may
  not bypass authoritative rules.
- Any milestone that changes simulation behavior adds or updates deterministic
  tests and reruns the applicable benchmark suite.
- Tests never depend on wall-clock time, unordered map iteration, thread
  scheduling, network services, or ambient user data unless the test explicitly
  controls and records that dependency.
- Retries do not turn a failure into evidence. A flaky test is a defect and
  follows the quarantine policy below.

## Canonical command contract

The root package scripts are the stable operator interface. Implementations may
compose workspace-specific commands underneath them, but CI, agents, and
evidence records use these names. Once the corresponding Milestone 0 slice
exists, a missing script is a failure rather than a skipped gate.

All npm commands run under Node `24.18.0` and npm `11.16.0`. Rust commands use
toolchain `1.97.1`. CI prints and asserts these versions before installing
dependencies.

| Layer                   | Canonical command              | Required coverage                                                                                                  |
| ----------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| Environment             | `npm run env:check`            | Exact Node, npm, Electron, Rust, Cargo, rustfmt, Clippy, NAPI-RS, Node-API target, OS, and architecture            |
| Formatting              | `npm run format:check`         | TypeScript, JavaScript, JSON, Markdown, generated files, and `cargo +1.97.1 fmt --all --check`                     |
| Static analysis         | `npm run lint`                 | TypeScript/React/Electron lint plus `cargo +1.97.1 clippy --workspace --all-targets --all-features -- -D warnings` |
| Types and contracts     | `npm run typecheck`            | Strict TypeScript, preload API, IPC messages, generated contract drift, and package declarations                   |
| Fast unit suite         | `npm run test:unit`            | Pure TypeScript and Rust unit tests with no Electron launch                                                        |
| Property suite          | `npm run test:property`        | Generators, state machines, reconciliation, ranges, and invariants with recorded seeds                             |
| Persistence integration | `npm run test:integration`     | SQLite migrations, WAL, transactions, recovery, save/load, and repository behavior                                 |
| Native boundary         | `npm run test:native-boundary` | The compiled NAPI-RS addon loaded and called by the pinned Node runtime                                            |
| Utility process         | `npm run test:utility-process` | Real Electron main-to-utility-process routing, progress, cancellation, crash isolation, and restart                |
| Determinism             | `npm run test:determinism`     | Canonical byte output and digest equality across repeats, parallel schedules, and supported OS jobs                |
| Accessibility           | `npm run test:a11y`            | Automated semantics plus keyboard and focus smoke coverage                                                         |
| Package                 | `npm run package`              | Platform-native Electron package containing the correct native addon                                               |
| Packaged E2E            | `npm run test:e2e:packaged`    | Launch and operate the packaged artifact, not a development server                                                 |
| Benchmark smoke         | `npm run benchmark:smoke`      | Short functional benchmark run that validates fixtures and emits machine-readable metrics                          |
| Reference benchmark     | `npm run benchmark:reference`  | Full agreed benchmark world and addendum performance gates on controlled hardware                                  |
| Soak                    | `npm run test:soak`            | Long-running world advancement, memory observation, persistence integrity, and history validation                  |
| Milestone 0             | `npm run verify:m0`            | The complete Milestone 0 gate defined below                                                                        |

Convenience aggregations must have fixed meaning:

- `npm run check` runs formatting, linting, type checking, unit tests, and the
  short property suite. It is the normal pre-push loop.
- `npm run verify` runs `check`, persistence integration, native-boundary,
  utility-process, determinism, accessibility, build, and benchmark smoke gates.
- `npm run verify:m0` runs `verify`, creates a platform package, executes the
  packaged Milestone 0 journey, and checks that required evidence files were
  produced. It must not silently substitute a development launch.

The Rust portions remain directly runnable for diagnosis:

```text
cargo +1.97.1 fmt --all --check
cargo +1.97.1 clippy --workspace --all-targets --all-features -- -D warnings
cargo +1.97.1 test --workspace
```

### Program-mark integrity

Program identity has a dedicated cross-layer check:

```sh
node --test tools/verification/program-mark-runtime.test.mjs
npm run verify:program-marks --workspace @cbb/desktop
npm run build:renderer --workspace @cbb/desktop
npm run verify:package-inputs --workspace @cbb/desktop
npm run package:dir
```

The checks require the exact 364-asset pack inventory, declared per-file
SHA-256 digests, the aggregate asset hash, safe accessible SVG structure,
minimum mark and interactive-control contrast, a deterministic
content-addressed renderer catalog, and exact packaged renderer contents.
Renderer tests additionally cover accessible image semantics, safe monogram
fallback, seeded ID/name mismatch recovery, and refusal to construct URLs from
malformed identities.

This evidence does not establish stable runtime asset-ID binding: the current
`ProgramView` omits `logoAssetId`, so seeded worlds may resolve by unique exact
generated display name. An unpacked Linux package is local packaging evidence,
not Windows/macOS runtime or independent art/trademark review.

## Test layers

### Unit tests

Rust unit tests cover authoritative value objects, seed derivation, isolated
state transitions, command validation, reconciliation, version handling, and
error cases. TypeScript unit tests cover presentation formatting, UI reducers,
schema adapters, request orchestration, and other non-authoritative behavior.

Unit tests:

- do not open Electron, start a utility process, or load a production save;
- use injected clocks, IDs, and random streams;
- assert domain meaning rather than private implementation details;
- include boundary values, invalid values, and arithmetic overflow behavior;
- remain fast enough to run on every local `check`.

### Property and state-machine tests

Property tests generate valid and invalid worlds, rosters, schedules, commands,
contracts, event streams, and save transitions. Every failure prints the
framework seed, minimized input, simulation version, and fixture version so it
can become a permanent regression case.

Critical properties include:

- no orphaned or duplicate stable IDs;
- totals, box scores, standings, ledgers, and historical aggregates reconcile;
- state machines permit only documented transitions;
- schedule, roster, eligibility, lineup, and financial invariants hold;
- cancellation leaves either the last committed checkpoint or the fully
  committed result, never a partial mutation;
- serialization followed by deserialization preserves the specified state;
- parallel evaluation produces the same ordered resolution as the deterministic
  reference ordering.

Large distribution and balance assertions do not use single-seed snapshots.
They use a documented seed set, sample size, confidence rule, and accepted
range stored with the tuning evidence.

### Authoritative financial soak

AS20 uses a separate full-universe economy runner rather than inferring
financial safety from the general season/history soak:

```text
cargo test -p sim-soak --test financial_soak
cargo run -p sim-soak --bin sim-financial-soak
```

The default run executes 364 programs for 12 seasons twice with the same seed.
Validated `sim-ai` recommendations are translated into `sim-economy` actions,
then checked again by authoritative affordability, ledger, cap, liability,
transfer, and cash rules. Each program-owned ledger and agreement projection
has a separately keyed digest even though transfer authority is partitioned
into two-program states. Reported event counts are reconciled to final journal
facts, and the replay compares the complete canonical witness bytes as well as
their digest. The compact report is written to
`artifacts/verification/as20-financial-soak.json`; timings are observational,
while the deterministic simulation digest excludes timing fields. Artifact
format v2 includes an integrity digest and a strict reader that rejects
truncation, unsupported versions, count drift, and content tampering.

The default fixture is deliberately cash-rich: every AI financial proposal is
accepted. Its funding check is therefore an always-solvent survivor path, not
evidence of insolvency/crisis behavior. The economy has no authoritative
crisis state, and its AI quote boundary does not yet carry a general annual
future-guarantee schedule. The report lists these and other unsupported
lifecycle dynamics explicitly and must not be interpreted as persistence,
packaged UI, cross-platform, crisis, or release verification.

### Economy authority and recruiting-offer transaction

The production economy boundary is verified separately from the aggregate soak:

```text
cargo test -p sim-world -p sim-orchestrator -p sim-bindings --no-fail-fast
npm run test:native-boundary:staged
npm run test:utility-process:staged
```

These tests create deterministic financial authority for every program in a
loaded generated world, persist schema-9 economy current state and an
append-only journal, and reopen the exact state after N-API and Electron utility
process completion. Commands are guarded by state revision/digest,
orchestration checkpoint digest, and request-ID/request-payload identity.
Cancellation, unaffordable actions, changed idempotent payloads, stale CAS,
payload tampering, and utility-process restart are required rollback cases.

A funded Recruiting offer uses one SQLite transaction for Recruiting state and
journal, economy reservations and journal, and one orchestration checkpoint. Check
that competing offers stay pending until a decision, withdrawal returns
available funds, only the winning terms become an active agreement and
other reservations are released. Check both manual offseason advances and
normal calendar advances across multiple weeks, including after relaunch. Tests prove either both domain revisions advance exactly once or
neither state/checkpoint changes. When economy authority is absent, the
`economy-ledger-required` response remains a digest-equivalent read-only
fallback. Economy authority is now persisted and cross-process tested; a
shared `NIL & Retention` / `Finances & Boosters` renderer surface reads those
authoritative balances, budgets, liabilities, agreements, and ledger
checkpoints. Opening either route is read-only: a missing ledger presents an
explicit initialization action, and only that action may create the Recruiting
checkpoint prerequisite and economy state. Renderer tests cover stale-response
invalidation, one-mutation-at-a-time locking, and safe error copy; the Electron
utility journey covers the persisted initialization and market mutation
boundary. A full finance management dashboard, packaged renderer E2E,
insolvency/crisis policy, endorsement expiry, and cross-platform packaged
evidence remain open.

### Persistence integration tests

SQLite tests use temporary, test-owned save paths. They exercise the actual
migration runner and repository implementation with WAL enabled.

Required cases include:

- blank database creation with complete version metadata;
- forward migration from every supported fixture version;
- rejection or read-only handling of unsupported future versions;
- atomic successful writes and rollback after injected failure;
- close, reopen, and exact authoritative-state comparison;
- checkpoint and recovery behavior after utility-process failure;
- concurrent reader behavior during a controlled write;
- no per-possession write loop during fast simulation;
- retention behavior for full play-by-play, shot events, summaries, and
  aggregates.

Tests assert `PRAGMA journal_mode` and transaction boundaries; naming a file
SQLite or WAL is not sufficient evidence.

### Native-boundary tests

These tests build the real `napi8` addon and load it with the pinned Node
runtime on the host operating system. Mock addons may support isolated
TypeScript unit tests but cannot satisfy this gate.

The suite verifies:

- a versioned typed request reaches Rust and a versioned result returns;
- malformed, oversized, truncated, unsupported-version, and semantically invalid
  payloads are rejected with stable error envelopes;
- generated Rust and TypeScript contracts have no drift;
- panics and native errors are contained and never become undefined behavior;
- large result packages have correct ownership and remain valid after garbage
  collection;
- repeated load/call/dispose cycles do not leak sessions or native handles;
- calls remain coarse: game, batch, day, period, world advance, or live chunk,
  never one call per possession event;
- debug and release native builds agree on authoritative output.

Node-API ABI compatibility does not replace this test on Windows, macOS, and
Linux. Each supported operating-system and architecture artifact loads and runs
natively before it is advertised.

### Electron utility-process tests

This layer launches Electron and the production utility-process host. Requests
travel through the same validated main/MessagePort routing used by the desktop
application. The renderer never loads the addon directly.

Required cases include:

- successful typed round trip and correlation of concurrent request IDs;
- progress delivery for a long operation while a renderer heartbeat, navigation
  action, and harmless IPC request continue to complete;
- cancellation at a declared safe checkpoint with a well-formed terminal
  status and no partial database write;
- utility-process crash, main-process survival, user-visible error, cleanup, and
  successful restart;
- timeout, duplicate completion, late progress, and closed-port handling;
- orderly application shutdown with active and completed sessions;
- backpressure for progress and event batches;
- watched-session commands changing only future authoritative state;
- Recruiting initialization producing byte-equivalent 96-prospect boards for
  the same save seed across all four pools;
- Recruiting revision/digest/checkpoint compare-and-swap, idempotent replay,
  cancellation and invalid-command rollback;
- Recruiting reopen after a utility-process crash, plus proof that the
  economy-blocked offer path changes neither Recruiting nor orchestration.

The responsiveness test records renderer heartbeat gaps, main-process event-loop
delay, progress cadence, cancellation latency, and request duration. Until an
ADR sets numeric responsiveness thresholds, any lost heartbeat, unavailable
navigation/cancellation control, or frozen renderer is a hard failure and the
recorded measurements establish the baseline.

### Accessibility tests

`npm run test:a11y` is the canonical local accessibility gate. It combines
renderer semantic contracts with the real development Electron shell:

- server-rendered contracts assert one primary heading, a skip link and focusable
  main target, named navigation landmarks, notification counts in control names,
  tablist/tab/tabpanel relationships, table captions and scoped headers,
  sortable-column state, labeled game-mode choices, and non-modal drawer
  instructions;
- the Electron smoke sends real keyboard input for skip navigation, grouped
  sidebar Arrow/Home/End navigation, manual tab activation, and Escape where an
  authoritative player drawer is available;
- Chromium's accessibility tree is inspected for the required main, navigation,
  heading, link, button, tab, and tabpanel roles and fails on unnamed interactive
  controls;
- visible direct text runs on the recruiting route are checked against the
  applicable WCAG AA 4.5:1 or large-text 3:1 contrast threshold, excluding
  disabled controls and surfaces with image backgrounds that require visual
  review;
- the window is exercised at 2x zoom. Document-level horizontal overflow fails
  the gate while wide data tables must remain contained by their own scroll
  regions;
- source contracts keep visible focus, reduced-motion, forced-color, and narrow
  reflow rules from being removed accidentally.

This automated gate is evidence for implementation and regression coverage, not
a WCAG conformance claim. It does not replace manual testing with supported
screen readers, browser/OS high-contrast combinations, text-only 200% scaling,
voice control, or the packaged application on Windows and macOS. The isolated
Electron smoke begins with no dynasty; player-drawer focus entry and restoration
therefore remain conditional until the packaged journey creates a save.

### Packaged end-to-end tests

Development-server and unpackaged Electron tests provide feedback but do not
prove the package gate. Packaged E2E launches the artifact produced on the same
operating system and architecture.

For the reported saved-game regression, set `APP` to the absolute path of
the packaged Mac app and `HASH` to its SHA-256 tree digest. Run from the
repository root.

```sh
mac-queue game -- node tools/verification/loop002-reported-save-preflight.mjs --mode=preflight \
  --executable="$APP/Contents/MacOS/cbb-dynasty" \
  --package-root="$APP" --package-sha256="$HASH"
```

The script prints its temporary directory. Each mode starts with a separate
verified copy of the day 160 Silver Harbor save. It checks the disabled
day 165 Stone Falls preview, returns Home, advances through the calendar
and starts the same game. Watch and Live Coach also open a previous box
score and resume with the same plays and scoreboard. After completion the
script closes Electron, relaunches,
counts the two Schedule finals and compares the exact box score and record.
Count Schedule rows by game ID to detect duplicates. This development run
leaves the immutable launch-only acceptance cases unchanged.

To check the continuous season in a development package, use the same app
and digest. Finish native builds and packaging before starting a game slot.
On Gavin’s Mac, wrap builds in `mac-queue build --` with at most two jobs.

```sh
mac-queue game -- node tools/verification/season-simulation-preflight.mjs --mode=preflight \
  --executable="$APP/Contents/MacOS/cbb-dynasty" \
  --package-root="$APP" --package-sha256="$HASH"
```

By default the temporary profile starts from the reported Silver Harbor save.
Add `--division-one` to create a fresh Auburn dynasty with seed 8675309 and
exercise the imported schedule, conditional games and tournament dates. The
runner pauses after a result, closes the process, continues from Schedule,
waits for tournament review and reopens it after another restart. It counts
distinct finals, opens a tournament box, starts 2027, plays the opener in
Instant and checks the saved box after relaunch. Add `--second-season` to
simulate the rest of 2027, start 2028 and reopen both years' results after a
full restart. It compares the 2027 opener and the last 2026 tournament box
against the original score and player lines. The scratch report contains
the app hash, fixture identity, screenshots alongside the report and per-process
diagnostics. This is a development check. Independent acceptance still requires
the worklist evidence and frozen package.

The Milestone 0 journey:

1. Launch the packaged desktop application with an isolated user-data directory.
2. Create a blank save containing schema, ruleset, pack, simulation, RNG, and
   generation versions.
3. Start a deterministic full-season request through the utility process.
4. Observe progress and prove the renderer remains usable.
5. Exercise cancellation at a safe checkpoint, then restart the request.
6. Persist the completed result atomically, close the application, and relaunch.
7. Reload the save and compare the authoritative result and digest.
8. Repeat from the same initial save and seed and obtain the same specified
   bytes.
9. Trigger the controlled utility-process failure fixture and verify recovery
   without save corruption.

Future milestone E2E tests add user-visible acceptance scenarios from
[progress.md](progress.md). Headless domain tests remain the primary coverage
for combinatorial rules; E2E is reserved for real process, package, persistence,
accessibility, and user-journey risk.

### Determinism and replay tests

The determinism identity is the complete versioned input:

```text
save state + rules/data snapshot + simulation version + seed + ordered commands
```

The seed derivation follows the addendum:

```text
game_seed = hash(save_seed, season_id, game_id, simulation_version)
```

Tests compare a documented canonical serialization, not incidental debug text.
Where the contract specifies byte equivalence, both the bytes and a SHA-256
digest are checked. Canonical output defines ordering, number encoding, optional
fields, and normalization so map iteration or platform formatting cannot alter
the result.

Each deterministic fixture runs:

- repeatedly in one process;
- after process restart;
- with one Rust worker and the configured parallel worker count;
- with deliberately perturbed task scheduling;
- through Instant Sim and uninterrupted Watch when both modes exist;
- on each supported CI operating system;
- after persistence close/reload.

Thread scheduling must not change results. A deliberate authoritative-output
change updates the simulation version, migration/replay policy, expected fixture
bytes, and evidence together. Updating a golden file merely to make CI green is
prohibited.

## Performance, benchmarks, and soak

### Reference benchmark world

The committed benchmark fixture or deterministic generator parameters represent
the addendum workload:

- approximately 360 or more programs;
- complete schedules, standings, rotations, and coaching strategies;
- approximately 130 to 150 possessions per game;
- shot coordinates, fouls, free throws, fatigue, substitutions, injuries, and
  overtime;
- thousands of recruit and transfer evaluations during world advancement.

Reduced fixtures are permitted for unit and benchmark-smoke feedback but cannot
satisfy the reference gate.

### Measurement protocol

Reference measurements run in a release build on an agreed, dedicated desktop
profile with fixed power settings and no concurrent CI workload. Each evidence
record includes CPU, core count, memory, OS, architecture, compiler and package
versions, commit, fixture hash, simulation version, worker count, build mode,
warmups, samples, and raw result path.

Criterion owns Rust microbenchmarks and subsystem regressions. End-to-end
wall-clock benchmarks own game-day, season, utility-process, persistence, and
package timings. Microbenchmarks never substitute for the full-world gate.

Unless a benchmark defines a more appropriate protocol:

1. Validate the fixture and deterministic digest.
2. Warm up once without recording the sample.
3. Record at least five samples.
4. Report median, p95 where meaningful, min/max, memory peak, and worker count.
5. Compare with both the absolute addendum target and the accepted baseline.

### Canonical machine-readable runner

`npm run benchmark:smoke` builds the Rust runner in release mode and writes
`artifacts/verification/performance-smoke.json`. It performs one warmup and five
timed samples for a detailed game, a 180-game national day, the live-game
chunk/command path, a 364-program day and week, a deliberately reduced
180-game season slice, and full-universe SQLite create/reopen proxies. The
artifact embeds raw nanosecond samples, min/median/p95/max, Linux process
high-water RSS when available, fixture and output digests, input digests before
and after sampling, machine/toolchain metadata, and the current coarse NAPI
export audit. The four 30/100-year records are explicitly `notRun` in this short
profile.

`npm run benchmark:reference` is opt-in. It runs all 5,642 detailed
regular-season games and the current full-universe 30/100-year optimized-history
proxy, writing `artifacts/verification/performance-reference.json`. The history
runner replays annual delta inputs to prove an exact final history digest and
discards temporary bulk artifacts. The one expensive unattended history-build
observation is a documented zero-warmup/one-sample protocol exception; history
query latency still uses one warmup and five samples.

Both commands validate their JSON envelope and SHA-256 integrity digest after
writing. They intentionally report `measuredBaseline` on an uncontrolled local
host. Neither command may set `releasePerformanceVerified` until an ADR or other
accepted record designates the reference desktop and its fixed measurement
profile. The Rust-only runner also cannot satisfy utility-process or renderer
responsiveness gates.

### Deterministic basketball calibration runner

`cargo +1.97.1 run --release -p sim-benchmarks --bin
basketball-balance-evidence -- --profile evidence` writes
`artifacts/verification/basketball-balance.json`. The evidence profile uses the
real detailed possession engine for 4,896 games across 51 mirrored scenarios.
It records distribution quantiles, causal strategy comparisons, public
reconciliation, independent event/box invariants, exact repeats and explicit
unsupported statistics.

The normal Rust test suite uses the two-seed `smoke` profile. A 384-seed
`extended` profile is opt-in for tuning investigations. The runner labels its
result `measured-baseline`; proposed bands cannot become release gates until the
tuning governance process records their source, approval and accepted
tolerance. See
[tuning/basketball-balance-baseline.md](tuning/basketball-balance-baseline.md).

### Deterministic player-development calibration runner

`cargo +1.97.1 run --release -p sim-development --bin
development_balance_evidence -- --profile evidence` writes
`artifacts/verification/development-balance.json`. The evidence profile invokes
the public development, freshman generation, scouting, pair familiarity,
leadership, lineup chemistry, people, and recovery actions. It runs 1,152
paired four-season career trajectories, 18,432 development checkpoints, 20,000
generated freshmen, 128 scouting pairs, 256 people checkpoints, and 1,003
recovery/academic/discipline/injury-return checkpoints.

The normal `cargo test -p sim-development` suite runs the smoke profile, while
the ignored `extended` profile is opt-in. The complete measurement runs twice
and requires byte-exact replay. Only locked qualitative directions and public
domain invariants are pass/fail gates. Numeric progression, generation,
scouting, interaction, and incident bands are labeled unapproved proposals;
the runner cannot tune production constants. See
[tuning/development-balance-baseline.md](tuning/development-balance-baseline.md).

### Deterministic Careers calibration runner

`cargo +1.97.1 run --release -p sim-soak --bin sim-careers-soak` writes
`artifacts/verification/careers-balance.json`. The evidence profile constructs
the generated 364-program, 4,732-player cohort for three seasons and both
Program and Coach Career authority modes. It exercises the public retention,
portal, immutable financial-quote, return/enrollment, mock-draft,
declare/withdraw/finalize, and draft-outcome actions.

The Careers reader test embeds a frozen copy of the documented v2 baseline
from [the test fixtures](../crates/sim-soak/tests/fixtures/careers-balance-v2.json).
It runs in a clean checkout without generating a report. For a deliberate
format change, generate and review a new versioned fixture with the runner's
`--output` option. Use a fresh calibration run for current measurements.

The runner repeats the authoritative evidence pass and requires byte-exact
replay, mode-normalized state/history digests, ordered Program/Coach source
revision pairs, valid terminal eligibility and enrollment state, exact
portal/draft/action-receipt/history count reconciliation, reason-vector
coverage, and the exact AS10 money presentation. Artifact format v2 uses a
strict reader that rejects truncation, unknown fields, reordered runs, missing
invariants, aggregate/run drift and digest tampering. Numeric portal-choice and
draft-selection distributions are an unapproved baseline; downstream
contact/commit/return/declaration rates are deliberate coverage policy rather
than organic AI behavior. The stable cohort is not integrated roster turnover,
and the runner cannot satisfy persistence, N-API, AI, UI, packaging, or
cross-platform gates.
See [tuning/careers-balance-baseline.md](tuning/careers-balance-baseline.md).

### Addendum gates

| Benchmark                | Acceptance                                                                                                                                                                                                |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One fast-sim game        | Effectively instant to the user and includes substitutions, fatigue, fouls, box score, shot locations, and overtime support; record latency and prevent statistically significant regressions             |
| Full national game day   | Reference median under 1 second; simulation may parallelize independent games and the UI must remain responsive                                                                                           |
| Complete season of games | Reference median target under 5 seconds; a result at or above 5 seconds blocks target acceptance, and any result above 10 seconds requires an explicit investigation record even during early development |
| Advance 100 seasons      | Completes unattended with valid history, records, and save state and no unbounded memory growth                                                                                                           |
| Determinism              | 100% exact for outputs declared byte-equivalent                                                                                                                                                           |
| UI responsiveness        | No frozen renderer; progress, navigation, and cancellation checkpoints remain functional                                                                                                                  |

Absolute timing is enforced only on the accepted reference profile. Hosted CI
uses functional limits, trends, and regression ratios because virtualized
hardware is noisy. Changing a target, fixture scale, sample protocol, or
reference machine requires an ADR; deleting slow behavior from the fixture does
not count as optimization.

### Soak and memory tests

Nightly soak runs advance at least 10 full-universe seasons for broad invariants
and 100 seasons for the addendum memory/history gate. Milestone-specific soaks,
including the 30-year save in AS25, are added when their systems exist.

The soak samples resident memory, Rust allocator metrics where available, native
handle/session counts, SQLite file/WAL size, save/load time, entity counts,
aggregate reconciliation, and per-season duration. It records a time series,
not only start and finish values.

The run fails on:

- panic, crash, deadlock, timeout, or corrupt/unloadable save;
- orphaned entities, unreconciled ledgers/box scores/history, or invalid state;
- leaked live sessions, handles, utility processes, or temporary saves;
- continually increasing retained memory after warm-up with no corresponding
  retained-world explanation;
- performance degradation that crosses an accepted target or regression budget.

The first stable 100-season run establishes numeric memory ceilings through an
ADR. Until then, reviewers inspect the recorded slope and heap/allocator
evidence; absence of an agreed ceiling is not permission to ignore growth.

## Accessibility gates

Accessibility is tested at component, page, and packaged-application layers.
Automated checks are necessary but do not replace keyboard review.

Every pull request that changes a rendered surface runs:

- automated semantic checks with zero critical or serious violations;
- accessible-name, role, description, heading, label, and landmark assertions;
- focus-entry, focus-order, focus-restoration, and visible-focus tests;
- keyboard operation for menus, dialogs, tables, filters, charts, and primary
  workflows touched by the change;
- contrast and non-color-only-state checks;
- reduced-motion behavior for live playback and progress UI.

Virtualized tables preserve screen-reader context and keyboard access to rows.
SVG charts expose a useful name, summary, and equivalent data access. PixiJS
presentation has an HTML-accessible control and information path; canvas
content is never the only way to obtain an authoritative result.

Milestone 0 requires an automated packaged-shell scan and keyboard operation of
save creation, simulation start/cancel, completion, close, and reload. Milestone
14 expands this to the complete Windows/macOS/Linux journey and manual assistive
technology evidence.

## Test fixtures

Shared fixtures live under `packages/test-fixtures` and are consumed by Rust and
TypeScript through documented adapters. Crate-local fixtures are acceptable for
private unit tests; any cross-boundary, acceptance, benchmark, or evidence
fixture belongs in the shared package.

Recommended layout:

```text
packages/test-fixtures/
  contracts/       # valid and invalid versioned boundary payloads
  worlds/          # small deterministic worlds and full benchmark generator inputs
  saves/           # supported migration/recovery inputs
  scenarios/       # AS01-AS25 and milestone-specific commands
  golden/          # canonical authoritative bytes and digests
  performance/     # reference workload definitions, never benchmark output
```

Every shared fixture includes or is accompanied by:

- a stable fixture ID and human purpose;
- schema, simulation, RNG, ruleset, generation, and data-pack versions;
- explicit seed and ordered commands;
- generator version or source provenance;
- expected invariants and, when required, canonical digest;
- scale classification: `tiny`, `integration`, `full-world`, or `soak`;
- the requirement IDs it supports.

Fixtures contain fictional data only. They do not read developer home
directories, production saves, current dates, or network resources. Tests write
only to unique temporary directories and clean them after success or preserve
their paths after failure for diagnosis.

Golden fixtures are immutable for a simulation version. A reviewed output
change creates a new versioned expectation and records why. Migration fixtures
are never rewritten in place because doing so destroys compatibility coverage.

## Artifacts and evidence

Generated test output is written beneath:

```text
artifacts/testing/<commit>/<job>/<attempt>/
```

The directory is not application input and is not committed wholesale. Each job
emits a machine-readable `manifest.json` containing:

- commit and dirty-state marker;
- command and exit status;
- UTC start/end times and duration;
- exact toolchain, dependency-lock hash, OS, architecture, and hardware;
- fixture IDs and hashes;
- seeds and simulation versions;
- test counts, skipped/quarantined tests, and retry count;
- determinism digests;
- benchmark samples and memory observations where applicable;
- paths and SHA-256 hashes for logs, reports, screenshots, packages, native
  addons, database fixtures, traces, and crash dumps.

CI retains raw manifests, JUnit, coverage, accessibility reports, benchmark
JSON, memory series, packaged-app logs, screenshots/video on failure, and native
artifacts for the repository retention period. Secrets, user home paths, and
private data are scrubbed before upload.

`progress.md` may mark a requirement `Verified` only after a compact, committed
evidence record reproduces the gate. Evidence records live under
`docs/evidence/<milestone>/` and contain the command, toolchain, fixture/version,
expected gate, observed result, committed test/fixture paths, and CI run URL or
raw artifact hashes. The evidence record is the referenced committed artifact;
ephemeral CI logs are supplemental. Aspirational commands and a manually typed
“passed” statement are not evidence.

### Deterministic traceability audit

`npm run verify:traceability` parses all 15 milestone rows, AS01 through AS25,
and the dated evidence log in `progress.md`. It emits deterministic
`requirements-evidence.json` and `requirements-evidence.md` manifests beneath
`CBB_TRACEABILITY_OUTPUT_DIR`, or `artifacts/traceability/` when that environment
variable is unset. The manifest includes:

- requirement status and supporting evidence-row counts;
- claim-integrity findings separately from release readiness;
- expected and observed toolchain metadata;
- package-lock, Cargo-lock, source, test, and referenced-artifact SHA-256 hashes;
- artifact existence and Git-commit state;
- known placeholder, skeleton, TODO, unverified, and incomplete markers;
- remaining platform, integration, performance, accessibility, recovery, and
  long-horizon release gates.

The command exits unsuccessfully when claim integrity is red: malformed or
missing rows, unsupported statuses, undocumented `Implemented`/`Verified`
claims, missing artifacts, or invalid `Verified` claims. Honest incomplete
status is not a command failure. Release readiness remains independently red
until every milestone and acceptance scenario is `Verified`.

An `Implemented` acceptance scenario may cite a deterministic isolated fixture,
provided the evidence row includes an ISO date, executable command, existing
artifact link, fixture scope, and explicit integration gaps. `Implemented` does
not mean persisted, presented, or release-verified. A `Verified` scenario
requires committed artifacts plus integrated evidence. Verified milestone
claims additionally require the applicable declared gates:

- `integration` for every milestone;
- `performance` for simulation, balance, and release milestones;
- `accessibility` for live-product and release milestones;
- `platform:linux`, `platform:windows`, and `platform:macos` for M0 and M14.

Known incomplete markers are reported as warnings while work is in progress and
become a hard contradiction if M14 is marked `Verified`. Local-only outputs in the
original checkout cannot support any `Verified` claim.

## CI operating-system matrix

The executable target and release policy is
[release-matrix.md](release-matrix.md). Jobs that install workspace
dependencies use `npm ci`. Full verification and package jobs assert the pinned
environment before accepting evidence. Caches may speed
downloads and compilation but never replace the lockfile, generated-contract
drift check, or native rebuild.

Linux jobs run on Sengi Basic 2 (Ubuntu 24.04 x64, 2 vCPUs, 8 GB RAM).
Connect this repository to the Sengi project and GitHub App before rollout.
Pull requests from forks use GitHub-hosted Ubuntu 24.04. The Linux Electron
setup accepts only these two environment and label combinations. Windows
and macOS continue to use GitHub-hosted runners.

### Pull-request jobs

Documentation-only PRs get path, secret and whitespace checks. For code
changes, Linux runs workflow policy, TypeScript formatting, lint, type checks,
the desktop build, TypeScript and staging tests, verification tool tests and
traceability. UI paths select Electron fixture previews. Changes to dependency
manifests or lockfiles select the relevant audits.

Rust changes also run formatting, Clippy and tests for changed crates in
parallel with the TypeScript checks. Workspace, toolchain or unrecognized
Rust changes select the whole workspace. A deleted or renamed package that
cannot be matched against Cargo metadata also selects the workspace.
The Linux job shows the selected packages, formatting, Clippy, test compilation
and execution separately. Storage and workspace changes also run the storage
recovery suite on Windows to exercise native file handles and restore paths.

### Main and manual jobs

On pushes to main and manual runs, Linux runs the full `npm run verify`
sequence including the workspace suite, native boundary and Electron utility
process. The package matrix runs on pushes to main or manual dispatch.
Git checks out detected text with LF endings even when a Windows runner
enables automatic CRLF conversion.

The heavier workflow builds independently on Linux x64, Windows x64, and macOS
arm64. Each native runner runs TypeScript/Rust tests, builds and loads its own
NAPI addon, exercises the Electron utility process, creates its configured
unsigned package, smoke-loads the addon from packaged resources, and uploads an
artifact/evidence inventory named with target and commit.

CI uses Cargo test optimization level 1 with assertions and overflow checks
enabled. The package jobs compile the locked workspace tests with `--no-run`
before executing the same suite. Linux PR checks reuse the main verification
dependency cache. The Windows storage job uses the Windows package cache.
A new cache becomes available to other PRs after a successful run on main.
Changes to workspace sources still require Cargo to build the affected crates.

The local policy gate is:

```text
npm run ci:check
```

It checks workflow formatting, immutable action pins, least permissions,
concurrency cancellation, exact toolchains, cache identity inputs, native
matrix entries, unsigned boundaries, package smoke/evidence steps, and
commit-addressed artifact names.

If a different architecture is advertised, it becomes a native matrix entry
before release. Cross-compilation may add coverage but cannot replace loading
and executing the native addon on the target OS/architecture.

### Android internal delivery

The [internal Play workflow](../apps/android/PLAY.md) runs only on request
for the specified main revision after successful push verification. Play
Store auto-updates apply after a release. Test the restrictions and mocked
API receipts with
`node --test --test-concurrency=2 tools/verification/{workflow-policy,play-internal}.test.mjs`.
For a release candidate, check the signed bundle and generated device
splits. Update a real saved dynasty in place, check the installed build
and reopen the save offline. Repeat through Play on a physical device.
A local split install cannot establish Play delivery.

### Scheduled and desktop release jobs

Nightly soak/fuzz, controlled reference benchmarks, protected signing,
notarization, installer journeys, update/rollback, and publication workflows do
not exist yet. They remain required release work. The package matrix is
deliberately unsigned and cannot access credentials or publish a release.

## Flake, skip, and failure policy

- A required gate has no “allowed failure” mode.
- A retry may gather diagnostics but the original failure remains visible and
  the job is not accepted as evidence.
- Quarantine requires an issue, owner, failure signature, requirement impact,
  expiration date, and a deterministic replacement gate if the quarantined test
  protects a release-critical behavior.
- Tests skipped because a feature is not implemented are named in the evidence
  manifest and cannot support `Implemented` or `Verified` status.
- Platform-specific skips cite why the behavior is impossible on that platform;
  convenience is not a reason.
- Performance regressions are investigated with profiles before architecture or
  fixture changes, as required by the addendum.

## Milestone 0 minimum pass criteria

Milestone 0 is `Verified` only when all of the following are true and linked
from the M0 row in [progress.md](progress.md):

1. `npm run env:check` proves the accepted Node, npm, Electron, Rust, Cargo,
   NAPI-RS, and `napi8` baseline on every native CI operating system.
2. Formatting, lint, strict type checking, generated-contract drift, Rust unit,
   TypeScript unit, initial property, and persistence suites pass from a clean
   `npm ci`.
3. A release NAPI-RS addon builds and performs a typed, versioned round trip on
   Linux, Windows, and macOS. Invalid payload and contract-version tests pass.
4. Electron loads the addon only in the utility process. Progress is observable,
   a renderer heartbeat and navigation remain functional, cancellation stops at
   a safe checkpoint, and an injected utility-process crash does not terminate
   the main or renderer process.
5. A blank versioned SQLite save is created in WAL mode. Completed simulation
   state persists in one transaction or controlled batch, survives close/reload,
   and injected failure leaves no partial authoritative result.
6. The packaged application completes the Milestone 0 journey on each supported
   desktop operating-system family using an isolated user-data directory.
7. Same seed, versioned input, and ordered decisions reproduce the same
   specified authoritative bytes after repeat, restart, parallel scheduling,
   persistence reload, and cross-OS execution.
8. The benchmark harness includes one game, full national day, complete season,
   and long-horizon workloads built from the required full-world fixture. It
   emits the documented machine-readable timing and memory evidence.
9. On the agreed reference profile, the national day is under 1 second and the
   complete-season target is under 5 seconds. Any temporary exception requires
   an explicit blocking status or ADR; it cannot be hidden by a reduced fixture.
10. A 100-season unattended soak completes with valid save/history output and
    no evidence of unbounded memory growth.
11. The packaged shell passes the Milestone 0 automated accessibility and
    keyboard journey.
12. Compact committed evidence records identify every command, fixture,
    toolchain, determinism digest, package/native artifact hash, benchmark
    result, and CI operating-system job used to support verification.

Until all criteria pass, the M0 row remains `Not started`, `In progress`, or
`Blocked` according to actual state. A local development launch, mocked native
call, reduced benchmark world, or uncommitted CI log cannot satisfy the gate.
