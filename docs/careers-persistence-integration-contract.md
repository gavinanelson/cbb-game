# Careers Persistence Integration Contract

Status: implemented persistence/native/desktop slice; M8 remains **In progress**.
This document describes the current boundary and the cross-domain operations
that are deliberately blocked. It does not claim complete M8, packaged E2E,
AI, accessibility, balance approval, or cross-platform verification.

## Authoritative source and identity

`initialize_production_careers` accepts the loaded `WorldSnapshot`,
`BasketballSnapshot`, a typed controlled `ProgramId`, and
`CareersAuthorityMode`. It validates both generated snapshots before creating
one `PlayerCareer` for every rostered `PlayerId`.

The production context records:

- save and season IDs plus source world/basketball revisions and digests;
- controlled typed program and generated head-coach IDs;
- Program or Coach Career control mode.

Careers stores stable IDs, not copied player/program display identity. Schema 11
initialization validates the source snapshots and typed registry before writing
the aggregate. Program and Coach Career modes use the same Rust rules and
randomness; mode changes authorization, not domain outcomes.

## Persisted layout

Save migration 11 introduced a sharded Careers projection:

- `careers_state`: compact aggregate index, source references, authoritative
  digest, player/program Merkle roots, counts, revision, and production context;
- `careers_player_state`: one revisioned, digested payload per player;
- `careers_program_state`: one revisioned program-history summary per program;
- `careers_program_history`: normalized bilateral history rows;
- `careers_merkle_bucket`: 256 player and 256 program bucket roots;
- `careers_journal`: append-only initialization/mutation journal with request
  identity, request hash, pre/post digests, orchestration checkpoint, compressed
  replay envelope, and compact projection.

Normal route entry reads only the compact index and an explicitly selected
player shard. It does not deserialize World, Season, Basketball, the complete
Careers aggregate, or every player.

Initialization and the currently admitted mutation use:

- expected authority and player revision/digest compare-and-swap;
- expected current orchestration checkpoint digest;
- request ID/hash replay detection;
- transaction-bound checkpoint replacement;
- cancellation before commit;
- exact replay after close/reopen.

Replay payloads use a bounded zstd envelope. Request identity remains durable in
the validated journal rather than relying on the crate-local receipt map as a
second persistence authority.

## Current command boundary

Rust/N-API/Electron exposes strict, versioned commands for:

- initialize Careers from the persisted World/Basketball source;
- load the compact Careers index or one selected player shard;
- evaluate a player transfer-risk projection without mutation;
- apply a mock-draft mutation when authoritative inputs are supplied.

The utility-process protocol keeps the main-owned database path outside native
JSON, validates correlation and payload size, and returns structured
clone-safe boundary errors through preload.

The renderer currently:

- mounts Careers only at `NIL & Retention`;
- leaves `Finances & Boosters` on Economy;
- performs a read-only Careers load on route entry;
- obtains initialization CAS from one authoritative `loadOrchestration` read;
- displays only risk tier, staff estimate/range, confidence, retention credit,
  and explanations;
- rejects `exactInternalRisk`/`exact_internal_risk` at the strict contract;
- never fabricates draft-evaluation inputs in TypeScript;
- can refresh a mock-draft board through a revision-checked native action whose
  complete evaluation vector is derived in Rust from the persisted Basketball
  player and draft class;
- leaves cross-domain retention, portal, declaration, and departure controls
  visibly unavailable.

The renderer sends only action/player/evaluation identity and the visible
Careers/player revisions for a mock-draft refresh. It never receives or authors
the internal evaluation vector, Careers digests, player digests, or orchestration
digest. The native boundary reloads those authorities, derives the input vector,
and the persistence transaction performs the final revision/digest/checkpoint
comparisons before committing.

## Cross-domain transaction ownership

Careers never books cash, reserves, cap room, guarantees, endorsements, buyouts,
or settlements. `FinancialTermsQuote` is an immutable presentation and
authorization input, not money movement.

The following operations require one SQLite transaction:

| Operation | Atomic authorities |
| --- | --- |
| Calendar advance | Careers + canonical world/season clocks + orchestration |
| Non-financial retention | Careers + attention/credibility/role-promise resources + orchestration |
| Retention renegotiation | Careers + attention resources + Economy agreement/ledger + orchestration |
| Portal availability/contact | Careers + authoritative Basketball roster status + orchestration |
| Portal offer | Careers + exact current Economy quote envelope + orchestration |
| Portal commitment | Careers + reserved Economy authorization + orchestration |
| New enrollment | Careers + Economy buyout/new agreement/ledger + roster move + orchestration |
| Return to original | Careers + Economy release/agreement resolution + roster-place confirmation + orchestration |
| Draft declaration/withdrawal | Careers + authoritative player-decision policy + Basketball eligibility + orchestration |
| Final professional departure | Careers + roster/rotation removal + Economy professional-exit transition + orchestration |

The persistence classifier admits only the native-planned `UpdateMockDraft`.
All other Careers actions return `CareersAtomicAuthorityUnavailable` before
opening a partial domain mutation. N-API maps that to:

```text
code: atomic-authority-unavailable
message: This decision is unavailable until its Basketball and Economy authorities can commit atomically.
retryable: false
```

This blocker is intentional safety behavior, not completion of those actions.

## Implemented local evidence

The current local slice covers:

- schema 11 migration and future-schema rejection;
- generated initialization and compact index/player load;
- CAS conflict, request conflict, cancellation, tamper rejection, backup
  validation, close/reopen, and exact replay;
- Merkle-root validation for sharded player/program state;
- native command parsing/result validation and stable error mapping;
- utility-process routing/correlation without database-path leakage;
- strict renderer/preload contracts and a production NIL & Retention surface;
- source tests forbidding route-entry authority initialization and
  renderer-authored draft inputs;
- renderer keyboard-row behavior and no-hidden-risk-truth contracts.

The release-only 100-mutation persistence probe is a local engineering
measurement, not an acceptance benchmark. It observed:

- p50 1.162 ms, p95 1.995 ms, max 2.220 ms;
- 833,866 logical bytes added;
- maximum replay payload 3,326 bytes and projection 794 bytes;
- exactly 100 player shards, 82 bucket rows, and 101 journal rows touched,
  with zero program-state/history rows for mock-draft updates.

## Open gates keeping M8 In progress

The following work is not complete:

- atomic attention/credibility/role-promise consumption for retention;
- atomic Economy-backed retention renegotiation and quote freshness;
- atomic portal contact, offer, commitment, enrollment, and return;
- atomic Basketball roster/rotation movement for transfer and professional
  departure;
- authoritative draft-declaration automation and complete draft lifecycle;
- Program and Coach Career authorization journeys at the desktop boundary;
- a real utility-process restart journey that includes renderer interaction;
- accessible end-to-end portal/retention/declaration/departure decisions;
- AI use of the same legal atomic actions;
- packaged Windows, macOS, and Linux M8 journeys;
- approved balance targets and complete multi-season roster-turnover evidence.

Until those transaction owners and journeys exist, M8 must remain
`In progress` and must not be described as Verified.
