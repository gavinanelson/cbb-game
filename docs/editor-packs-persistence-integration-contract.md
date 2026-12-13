# Editor and Layered Packs: Persistence and UI Integration Contract

Status: future integration boundary; M13 remains **In progress**.

## Current Rust authority

`sim-packs` owns strict import of the production fictional starter bundle:

- version-one base and identity-override schemas;
- immutable program, conference, arena, rivalry, and asset IDs;
- ordered base-then-identity layer resolution;
- canonical SHA-256 layer and resolved-snapshot digests;
- exact parent-chain, duplicate-ID, reference, asset-path, symlink, payload,
  asset-hash, and starter-manifest validation;
- a 364-program projection into `sim-models`; and
- a presentation boundary whose authoritative topology digest is unchanged by
  identity overrides.

`sim-editor` owns generic editor/pack planning:

- engine-baseline, default-universe, identity/history, roster/coach, and
  user-override precedence;
- field-sparse identity and structural overlay models;
- canonical BLAKE3 pack, resolved-state, history, preview, plan, application,
  and export digests;
- non-mutating compatibility preview;
- explicit reject/apply/apply-with-migration plans;
- identity-only canonical export; and
- validation of stable program/conference/arena/rivalry references.

The crates do not own SQLite installation, save selection, asset storage,
player/coach ratings, contracts, roster mutations, history facts, or UI state.

## Stable identity and history rules

An identity pack may update display names, short names, nicknames, colors,
conference display names, and content-addressed logo references. It cannot
change a program ID, conference assignment, arena assignment, rivalry
topology, or historical result digest.

Historical references are stable-ID facts. A compatibility plan cannot remove
a program or conference still referenced by history. A future schema may
represent an inactive/tombstoned entity, but until that exists the entity must
remain in the resolved state.

Application re-derives the proposed state and change set from the sealed pack.
It does not trust a re-hashed `expected_state` supplied by a caller.
Migration plans bind both the migration ID and the complete sealed declaration.
Preview and application require that declaration to preserve historical IDs,
match the source-state and target-pack digests, and cover every structural
change kind. This is declaration integrity only; the future persistence
adapter must still obtain the declaration from its trusted application
registry.

`RosterCoachReferenceSet` is a reference-only sidecar for manifests declaring
`Coaches` or `Rosters`. It proves:

- each coach ID occurs once and references an existing program;
- each player ID occurs once, preventing duplicate roster assignment;
- each player references an existing program; and
- an optional player-to-coach reference resolves to a coach at that program.

It grants no editor authority over ratings, contracts, eligibility, roles,
lineups, or roster transactions.

## Untrusted import boundary

Call `preview_pack_json` before decoding current-schema JSON. The preview:

- performs no state mutation;
- caps the payload at 8 MiB;
- caps JSON nesting at 48 levels, nodes at 250,000, and an individual
  string/key at 1 MiB;
- reports supported, future, legacy, invalid, or oversized status;
- inspects only the envelope of a future schema so future unknown fields are
  not misreported as malformed current fields; and
- rejects unknown or invalid fields in the current schema.

`import_pack_json` is the current-schema decode and validation gate.

The starter directory importer separately caps each JSON artifact at 16 MiB,
asset count at 10,000, directory depth at 16, aggregate assets at 128 MiB, and
each supported SVG at 256 KiB. Paths must remain normalized and relative,
symlinks are rejected, hashes are verified, and program logo references must
bind assets declared as `Logo`. Direct model validation applies the same
collection, source-layer, supported-kind, and logical path-depth bounds rather
than relying on the directory reader to enforce them.

These are format and resource-safety limits, not authenticity. Canonical hashes
detect accidental or partial tampering; they are not signatures.

## Layer graph and precedence

Before application, every layer graph must have:

- one base node;
- globally unique pack IDs;
- a parent that exists in the proposed graph or installed base;
- no self-parent or parent cycle;
- nondecreasing precedence in the supplied application order; and
- no same-precedence collision on the same entity field.

Higher-precedence layers replace only fields they supply. Collection ordering
does not affect canonical pack or resolved-state digests.

## Future persistence transaction

Use the next schema version available after active shared-schema work lands.
Do not assign a version in these crates.

The persistence adapter must stage and validate before changing installed
content or the active save:

1. Read bounded bytes into an isolated staging directory.
2. Run JSON compatibility preview and surface all diagnostics.
3. Decode and validate the pack, reference sidecar, asset inventory, hashes,
   and parent graph.
4. Load the current save's resolved-pack snapshot, revision, history digest,
   and installed content-addressed asset catalog.
5. Build the compatibility preview with the trusted migration registry.
6. Present the exact changes and required/optional warnings to the user.
7. On explicit acceptance, create a pre-change backup.
8. In one transaction, compare revision/digests, install immutable assets,
   apply the expected resolved state, record source layers and migration ID,
   and append an audit receipt.
9. Reopen and revalidate the save and installed assets before committing the
   staging-directory rename.
10. On any failure, roll back database and asset-catalog changes together.

The durable receipt should bind request ID, source save/revision/digest, pack
ID/version/content hash, asset-set digest, preview/plan digest, trusted
migration declaration/implementation ID, prior and resulting resolved-state
digests, unchanged history digest, timestamp, and outcome.

Same request ID plus identical input replays the stored result. Same request ID
plus changed input fails. Concurrent acceptance uses compare-and-swap on save
revision, resolved-state digest, history digest, and installed-pack catalog.

## Asset and bundle installation

Asset observations used by preview must refer to staged bytes. Application may
trust manifest hashes only after persistence has atomically promoted those
exact content-addressed files. A file changed between preview and promotion
must fail.

Installed paths are application-owned. A pack-supplied path never selects a
save path, database path, staging root, export destination, or arbitrary
filesystem location. Export uses an application-selected destination and a
temporary sibling file followed by atomic rename.

Pack removal cannot delete a content-addressed asset while an installed pack
or save snapshot still references it.

## UI contract

Route entry is read-only and never imports or applies a pack.

The editor UI should use the Rust compatibility preview as its authority and
show:

- pack identity, author, attribution, schema, categories, and parent;
- supported/future/legacy status and actionable diagnostics;
- changed entity/field rows with before and after display values;
- stable-ID and history-preservation status;
- asset additions/removals and verified hashes;
- warnings separately from blocking errors;
- migration requirement and trusted implementation identity; and
- an explicit Apply or Reject decision.

Apply remains disabled for blocked, stale, future-schema, unverified-asset, or
unknown-migration previews. Keyboard focus returns to the initiating control,
pending operations lock duplicate submission, and results use an accessible
live region. The UI does not recompute compatibility or historical safety.

## Required integration evidence

- SQLite initialize/read/preview/apply/reject/replay/conflict/reopen tests.
- Crash injection before and after each database, asset, and rename phase.
- Backup/restore with exact pack, asset, history, and resolved-state digests.
- Concurrent apply and stale-preview rejection.
- Trusted migration-registry allowlist and implementation-digest checks.
- Future/legacy/unknown/oversized/deep/duplicate/cycle/traversal/symlink and
  asset race fixtures through the actual utility process.
- Identity export/import round trip through a user-selected destination.
- Packaged AS24 journey proving names, logos, and conference display names
  change while IDs and historical results remain exact.
- Windows, macOS, and Linux packaged evidence.

## Explicit remaining gaps

- No editor/pack SQLite tables, migration, N-API command, utility-process
  operation, renderer route, asset staging transaction, or packaged journey is
  implemented in this slice.
- The migration declaration is integrity metadata. Persistence must supply it
  from a trusted application registry; pack bytes cannot authorize migration
  code.
- Generic coach/roster content is represented only by the typed reference
  sidecar. Player and coach domain payload schemas remain owned by their
  authoritative domains.
- The starter importer supports the current SVG production asset contract; a
  broader signed/archive pack format and additional binary asset kinds remain
  future work.
- Canonical digests are not publisher signatures or malware scanning.
- Full editor operations for adding/deleting programs, conference/division
  editing, schedule feasibility, rulesets, commissioner logging, and
  achievement consequences remain incomplete.

These gaps keep M13 **In progress**, regardless of crate-local tests.
