# Program and Coach Authority: Persistence and UI Integration Contract

Status: future integration boundary; M10 remains **In progress**.

## Current Rust authority

`sim-programs` owns deterministic institutional and head-coach rules:

- Program Mode versus Coach Career authorization.
- Eight category-specific facilities, capital-project stage gates, and
  diminishing facility impact.
- Booster requests, funded-result expectations, and one-time explained
  consequences.
- Historical prestige, current momentum, donor confidence, institutional
  reputation, and job security.
- Coach employment, active contracts, firing, accepted jobs, career history,
  and program history.
- Canonical `(program_id, season)` evaluation records and deterministic action
  replay.

`initialize_production_programs` validates generated World and Basketball
snapshots and creates one program, coach, active contract, and security record
for every generated program. Program and Coach Career modes use identical
institutional and coach outcomes; only `UserControl` and
`ProgramsProductionContext` differ.

Display names and branding remain in the generated World. `sim-programs` stores
stable IDs only.

The production context binds the source save, both source revisions and
digests, season, mode, controlled program, and controlled coach in one
canonical payload hash. Crate-local validation detects a changed field with a
stale hash and also requires populated control IDs to resolve. Coach Career
keeps the last valid program anchor while its controlled coach is unemployed;
once employed, the anchor must follow that coach.

## External quote boundary

`ResourceAuthorizationQuote` is immutable input, not money owned by
`sim-programs`. Its source ID, source revision, source-state digest, amount,
purpose, validity day, and payload hash are bound together. Crate-local
validation detects accidental or malicious payload mutation. Quote identity is
global across facility projects, booster results, offers, contracts, and
program-held external copies. Only the exact contract/program copies created by
one accepted offer may repeat its source quote ID.

Those fields are necessary but are not sufficient proof that money remains
available. A future orchestration transaction must:

1. Load the current Economy authority.
2. Match the quote's source revision and state digest.
3. Recompute and match the payload hash and typed purpose.
4. Reject expired, superseded, already consumed, or wrong-program quotes.
5. Book the capital expense, booster inflow, coach salary, buyout, or liability
   exactly once in Economy.
6. Apply the Program-domain mutation in the same SQLite transaction.
7. Write one orchestration checkpoint that references both resulting digests.

Facility starts, booster resolutions, coach firing, and job acceptance must
roll back completely if any cross-domain booking fails. Contract salary and
buyout cents in the current production initializer are deterministic quoted
terms, not evidence of a funded Economy ledger.

## Persistence shape

Use the next schema version available when the active shared-schema work has
landed. Do not assign a version in this crate.

The durable boundary should contain:

- A current Program authority snapshot or sharded per-program rows.
- A compact mutation journal with request ID, canonical action JSON, action
  digest, result JSON, prior revision/digest, and resulting revision/digest.
- A unique canonical season-evaluation key on `(program_id, season)`.
- Source World/Basketball save IDs, revisions, and digests from
  `ProgramsProductionContext`.
- An orchestration checkpoint that also references World, Basketball,
  Recruiting, Careers, Development, and Economy when a command affects them.

Mutations require compare-and-swap on revision and digest. Same request ID plus
the exact action replays the exact stored result. Same request ID plus changed
input fails. A second command for an already evaluated program-season replays
only when its complete input matches; changed outcomes or plan inputs fail
without compounding reputation, donor, or job-security effects.

Action receipts are currently complete and self-validating, but unbounded. A
durable implementation needs a tested compaction/archive policy that preserves
the active replay window and an immutable audit digest.

Crate-local receipt validation binds `Applied` actions to their resulting
entity or history record and recomputes deterministic booster, carousel, offer,
promise, execution, and season-evaluation fields. This prevents a caller from
retargeting a receipt or changing a derived result merely by recomputing its
local action or quote hash.

Backup preview, restore, migration, and reopen validation must cover Program
state, its journal, source provenance, and orchestration checkpoint together.

## Cross-domain consequences

The following transitions need atomic adapters rather than duplicate rules:

- Facility project start/completion: Economy capital booking plus downstream
  Development, Recruiting, health, analytics, attendance, or marketing inputs.
- Booster resolution: Economy authorization/inflow plus Program expectation.
- Coach firing: contract/buyout liability plus Recruiting commitment security,
  Careers transfer interest, coach-change clauses, scheme familiarity, donor
  momentum, and history.
- Job acceptance: old and new contracts, Economy resources, Program history,
  coach history, Recruiting relationships, and Careers consequences.
- Season evaluation: authoritative season results and finance efficiency as
  inputs; Program owns the explained evaluation and reputation result.

The other domains must consume the stored Program result. They must not
recalculate prestige, momentum, job security, project stages, or authority in
TypeScript or orchestration code.

## UI contract

Normal route entry is read-only and must not initialize authority. An explicit
new-save or migration command creates Program authority.

Program Mode exposes hiring, firing, capital projects, fundraising strategy,
expectations, and long-term program control. Coach Career exposes contract,
job-security explanations, requests, reputation, offers, and career history.
Coach Career cannot directly start capital projects or auto-resolve the user's
job offers. A fired coach remains able to accept a valid offer.

Every mutation uses a unique request ID, expected revision/digest, pending-lock
state, safe error mapping, focus restoration, and an accessible live-region
result. Facility, booster, security, and carousel surfaces render Rust-provided
factors and quote provenance; they do not infer outcomes.

## Required integration evidence

- SQLite initialize/read/mutate/replay/conflict/reopen tests.
- Failed cross-domain transaction rollback at every write phase.
- Backup/restore and migration tamper tests.
- Two concurrent callers using the same and changed request payloads.
- Packaged Electron journeys for AS21, AS22, and AS23.
- Both-mode full-season parity with permission differences.
- Coach firing followed by a valid job change.
- Facility and booster actions reconciled against Economy ledgers.
- Windows, macOS, and Linux package evidence.

## Explicit remaining gaps

- No Program persistence, N-API, utility-process, Electron, AI, or packaged UI
  integration exists yet.
- No authoritative season rollover advances contract terms, completes/renews
  contracts, applies facility condition decay/operating cost, retires coaches,
  or opens and closes carousel windows.
- A canonical payload hash is integrity metadata, not a signature. A caller
  with authority to rewrite the complete snapshot can rewrite and re-hash a
  Program Mode control selection or source provenance. Durable persistence
  must compare the context and state digest with the trusted save row and
  source snapshots; the crate cannot self-authenticate data supplied wholly by
  an attacker.
- Production carousel candidate generation is not implemented; current offer
  fit inputs are validated domain inputs, not a complete AI candidate model.
- Historical prestige and momentum formulas have deterministic provisional
  behavior but no approved calibration baseline.
- Economy funding, buyout settlement, and liability reconciliation remain
  external and unproven.
- Program consequences are not yet propagated to Recruiting, Careers,
  Development, or Basketball.

These gaps keep M10 **In progress**, regardless of crate-local tests.
