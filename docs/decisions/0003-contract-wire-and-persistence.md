# ADR-0003: Contract wire format and persistence ownership

- Status: Accepted
- Date: 2026-07-29
- Decision owner: Gavin
- Contract baseline: v1
- Affected requirements: M0–M14, AS01–AS25
- Supersedes: Unspecified native-wire and database ownership
- Superseded by: None

## Context

CBB Dynasty crosses four trust and implementation boundaries: React renderer,
typed Electron preload IPC, Electron main/MessagePort routing, and the NAPI-RS
Rust boundary inside a utility process. The product also requires deterministic
simulation, atomic advancement, versioned saves, recoverable migrations, and a
renderer that cannot select arbitrary files.

The first contract needs one canonical application schema source without
creating a second authoritative simulation implementation in TypeScript. It
must expose drift between TypeScript and Rust early, remain inspectable during
Milestone 0, and keep native calls coarse enough that JSON serialization is not
performed for individual possessions or events.

Database ownership must sit with the process that owns authoritative world
mutations. Splitting simulation and persistence across Electron main and Rust
would weaken transaction boundaries and create competing migration paths.

## Decision

### Canonical contract source

The canonical application contract source is the versioned Zod schema set in
`packages/contracts`.

- TypeScript request, response, event, error, and progress types are inferred
  from those schemas.
- Handwritten TypeScript interfaces must not duplicate a Zod-owned wire shape.
- Contract exports are grouped by explicit contract version.
- Zod validates data at the renderer/preload/main boundary before it is routed
  to the utility process.
- Contract schemas describe transport data only. They do not reproduce Rust
  simulation formulas or make TypeScript an authoritative rules engine.

Rust uses explicit `serde` request, response, event, progress, and error structs.
The v1 Rust structs are compatibility-checked against shared, reviewed JSON
fixtures stored with the contract test assets. Each supported operation has:

- A minimal valid request and response.
- A representative full request and response.
- Boundary cases for optional, nullable, enum, numeric, collection, progress,
  and error fields.
- Invalid fixtures that both Zod and Rust must reject.

Tests parse every valid fixture with both the Zod schema and the corresponding
Rust `serde` type, then round-trip and compare the normalized JSON value. A field
rename, enum change, incompatible optionality change, numeric representation
change, or unknown required field therefore fails CI. Drift is a test failure,
not a runtime compatibility strategy.

### v1 envelope

Every request and every returned result, progress message, cancellation
acknowledgement, and error uses an envelope containing at least:

```text
contractVersion
requestId
```

For v1, `contractVersion` is the integer `1`. `requestId` is an opaque,
application-generated unique string. Responses and progress messages echo the
originating `requestId` so main and renderer can correlate concurrent work,
cancel the intended task, suppress stale responses, and attach diagnostics.
`requestId` is correlation data, not authorization.

Operation, payload, status, and error fields are discriminated and validated by
the versioned schemas. Errors are data: they carry a stable code, human-safe
summary, retryability, and optional structured details. Rust panics, raw SQLite
errors, absolute paths, backtraces, and unfiltered native error strings do not
cross to the renderer.

### Wire format and call granularity

The v1 wire format is UTF-8 JSON:

1. React/preload/main use typed Electron IPC and MessagePort messages whose
   payloads conform to `packages/contracts`.
2. Main routes the validated envelope to the dedicated utility process.
3. The utility host serializes one complete coarse request envelope to one JSON
   string for each NAPI call.
4. Rust deserializes and validates that JSON string, performs the complete
   operation, and returns one coarse JSON result string.
5. Long operations send separately correlated progress envelopes through the
   utility-process channel; they do not convert the NAPI boundary into
   possession-by-possession calls.

Examples of valid NAPI granularity are one game, a game batch, a day, a world
advance, a recruiting period, a transfer period, development resolution, or one
live-game decision chunk. A pass, shot, rebound, substitution check, player
movement, or individual AI evaluation is not a NAPI call.

JSON contract values must be portable:

- Persistent IDs, request IDs, seeds, versions, hashes, and database entity keys
  are strings unless a bounded numeric representation is explicitly specified.
- Numbers must be finite and within the agreed safe range. `NaN`, infinities,
  implicit `BigInt` conversion, and precision-dependent money values are
  forbidden.
- Currency uses an explicitly named integer minor unit or another schema-defined
  exact representation.
- Time, date, duration, coordinate, and percentage units are named in the schema.
- Missing and `null` are distinct only when the schema documents that
  distinction.

### Persistence ownership

The `sim-world` Rust crate owns:

- Opening and closing the save's SQLite connection.
- Enabling and verifying SQLite WAL mode.
- Schema metadata and the ordered migration registry.
- Transaction and controlled-batch boundaries.
- Simulation-state reads and writes.
- Integrity validation, rollback behavior, and persistence error mapping.

These operations execute inside the Electron utility process. The authoritative
Rust operation simulates in memory and persists its result in one transaction or
a documented controlled batch. Fast simulation never performs one database
write per possession.

Electron main owns selection of the application-controlled save location. It
supplies the utility process only an app-owned database path derived from the
desktop application's approved data/save directory. The path is delivered
through privileged utility-process bootstrap or a privileged main-owned control
message, not through an ordinary renderer request payload.

The renderer:

- Never supplies, edits, joins, resolves, or forwards a filesystem path to Rust.
- Never opens SQLite or the native addon.
- Identifies an already authorized save through an opaque save ID or handle.
- Receives sanitized save metadata and operation results, not the underlying
  absolute path.

File pickers and import/export flows terminate in Electron main. Main validates
the user's explicit selection, copies or stages content into an application-owned
location when required, and passes only the resulting approved location to the
utility process. A data pack cannot select the active save database path.

## Security rules

- Preload exposes an allowlisted API, not raw `ipcRenderer`, MessagePort,
  filesystem, database, or NAPI access.
- Main validates channel, operation, envelope version, payload size, and sender
  context before routing.
- Rust deserializes into the expected operation type and rejects malformed or
  unsupported envelopes before mutation.
- Utility operations use a main-authorized save handle/path and cannot accept a
  renderer-authored path hidden inside a payload.
- Contract and database errors are mapped to stable safe codes before reaching
  the renderer. Sensitive local paths and SQL are retained only in appropriately
  scrubbed development diagnostics.
- Requests have operation-specific size and collection limits. Imports and
  history exports use controlled file/stream workflows rather than unbounded JSON
  submitted by the renderer.
- Cancellation occurs only at declared safe checkpoints. A canceled or crashed
  operation commits a complete valid boundary or rolls back; it never exposes a
  partially advanced world as successful.
- SQL parameters are bound. Identifiers, table names, migration SQL, and
  pragmas are not constructed from renderer strings.
- WAL, temporary, backup, and migration files remain inside approved
  application-owned locations with platform-appropriate permissions.

## Version and migration rules

Contract version, SQLite schema version, simulation version, ruleset version,
RNG version, pack schema version, and generated-universe version are separate
values. Changing one does not silently change the others.

### Contract changes

- A backward-compatible additive field may remain within v1 only when it is
  optional for old consumers, has defined absence semantics, passes both Zod and
  Rust fixtures, and does not change an existing field's meaning.
- Removing or renaming a field, changing its type or units, tightening accepted
  values, changing enum meaning, changing requiredness incompatibly, or changing
  envelope semantics requires a new contract version.
- Main and utility reject unsupported contract versions with a structured error.
- If more than one version is supported, conversion occurs in an explicit,
  tested boundary adapter. Business services do not branch informally on
  payload shape.
- Shared fixtures are versioned and retained for every supported contract
  version. Updating a fixture to make a failure disappear requires review of the
  corresponding schema change.

### Database migrations

- `sim-world` is the only migration runner.
- Every migration has a unique ordered ID and a declared source/target schema
  version.
- A pre-migration backup is created according to the save policy.
- A migration runs inside a transaction when SQLite permits; otherwise its
  staged and recovery behavior is explicitly tested.
- Migrations are idempotent or guarded against replay and record their outcome.
- Load validates schema and integrity before world mutation.
- A newer unsupported schema is rejected without destructive downgrade or
  silent field loss.
- Contract adapters and SQLite migrations are tested independently. A database
  migration does not justify an unversioned wire change.

Simulation-version changes are also independent of schema migrations. A save
may preserve its original simulation version for replay compatibility even
after its database schema is migrated.

## Consequences

### Positive

- Zod gives the TypeScript application one executable schema and inferred types.
- Shared JSON fixtures make TypeScript/Rust drift visible without introducing a
  second simulation implementation.
- JSON is inspectable in development, straightforward to fixture, and supported
  naturally by Electron and `serde`.
- Coarse calls keep serialization and native-boundary overhead away from the
  possession loop.
- Rust-owned SQLite transactions align authoritative mutation with persistence.
- Renderer isolation prevents arbitrary-path, raw-SQL, and native-addon access.

### Negative and tradeoffs

- Zod is canonical for transport shape while Rust types remain manually
  maintained; fixtures catch drift but do not eliminate maintenance.
- JSON is larger and slower than a binary protocol and cannot natively represent
  every numeric type.
- One coarse JSON result can require substantial memory for large histories or
  game batches, so payload limits and export paths must be designed deliberately.
- Rust persistence ownership couples `sim-world` to SQLite and makes some
  database debugging cross the utility-process boundary.
- Contract and database versions require disciplined compatibility fixtures,
  adapters, migrations, and support-window decisions.

## Verification

Milestone 0 must include:

- Zod-to-Rust valid, boundary, invalid, and round-trip fixture tests.
- A typed renderer/preload/main/utility/NAPI request that echoes
  `contractVersion` and `requestId`.
- Rejection tests for unsupported versions, malformed payloads, unsafe numbers,
  oversized requests, unknown operations, stale responses, and renderer-authored
  path fields.
- A utility-process SQLite fixture that enables WAL, migrates, writes atomically,
  closes, reloads, and reproduces the same authoritative result.
- Rollback tests for failure and safe-checkpoint cancellation.
- Tests proving that renderer APIs cannot open arbitrary paths, SQLite, or the
  native addon.
- Representative game, day, and season payload benchmarks to establish JSON
  serialization time and peak memory.

## Revisit triggers

Revisit this decision only when measured evidence shows one of the following:

- JSON serialization or peak memory is a material blocker against an accepted
  game, day, season, live-session, or long-history performance gate.
- A required operation cannot fit within safe coarse payload limits and a
  controlled streaming or file-backed result is necessary.
- Maintaining `serde` compatibility through fixtures repeatedly permits drift
  that stronger schema generation would prevent.
- Multi-process or remote save access becomes an approved product requirement
  that cannot preserve one SQLite writer and current transaction ownership.
- A security review identifies an unacceptable IPC, path, deserialization, or
  SQLite ownership risk.
- Node-API, Electron MessagePort, or NAPI-RS behavior makes the v1 envelope or
  one-string-per-call boundary unreliable on a supported platform.

Any replacement—generated Rust schemas, a binary protocol, streaming,
shared-memory transport, or different persistence boundary—requires a
superseding ADR. It must define compatibility, migration, rollback, security,
determinism, fixture updates, and performance evidence before implementation.
The existence of a theoretically faster protocol is not by itself a reason to
change.
