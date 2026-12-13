# Quality orchestration data

This directory contains the machine-readable validation system introduced by
`FND-005`. Until that task receives independent review and the root marks it
`PASS`, the Markdown worklist and status ledger remain the operational sources
described in `AGENTS.md`; the machine files must agree with them and may not
weaken their dependencies or acceptance criteria.

These tasks create and validate the tracked paths:

```text
quality/work-items.json
quality/interaction-inventory.json
quality/orchestration-state.json
quality/evidence-ledger.json
quality/scenarios/
quality/fixtures/
quality/samples/adversarial/
quality/samples/evidence/
quality/schemas/work-items.schema.json
quality/schemas/interaction-inventory.schema.json
quality/schemas/orchestration-state.schema.json
quality/schemas/evidence-ledger.schema.json
quality/schemas/evidence-manifest.schema.json
```

Responsibilities:

- FND-002 creates the initial `interaction-inventory.json` content.
- FND-003 creates fixture recipes and metadata under `fixtures/`.
- FND-004 creates visible-control scenario and harness metadata under
  `scenarios/`.
- FND-005 creates `work-items.json`, `orchestration-state.json`,
  `evidence-ledger.json`, every schema, the validators/status-resume commands,
  and retroactively validates the accepted FND-001 through FND-004 evidence
  plus the FND-002 inventory, FND-003 fixture pointers, and FND-004 scenario.
- `work-items.json` contains stable task IDs, titles, priorities, dependencies,
  owned/dependent scopes, acceptance scenarios, and required evidence codes.
- `interaction-inventory.json` contains every visible control and its state,
  prerequisite, expected result, persistence rule, and scenario coverage.
- `orchestration-state.json` contains mutable status, owner/reviewer, latest
  immutable evidence run, evidence currency, handoff, and exact next action.
- `evidence-ledger.json` hash-pins the accepted immutable producer and
  independent-review manifests. Pre-schema-v2 runs use an explicit legacy
  adapter; their original artifacts are never rewritten.
- `scenarios/` contains visible-control journey definitions. Direct mutation or
  API shortcuts cannot satisfy an acceptance step.
- `fixtures/` contains recipes and metadata, not mutable user saves. Generated
  save copies live in isolated run artifacts.
- `schemas/` makes the registry, state, inventory, and evidence manifests
  mechanically reject missing or contradictory fields.

The human-readable `docs/orchestrator-worklist.md` and `docs/work-status.md`
should be generated from these files after FND-005. No session may hand-edit a
generated document to weaken a machine-readable gate.

## Operator commands

Run these from the repository root with the pinned Node/npm toolchain:

```text
npm run quality:fingerprint
npm run quality:validate
npm run quality:samples
npm run quality:retrovalidate
npm run quality:status
npm run quality:resume
npm run test:fnd005:quality
npm run evidence:fnd005
```

`quality:fingerprint` emits three domain-separated identities:

1. source: sorted Git tracked/untracked paths and bytes, excluding builds,
   caches, acceptance artifacts, captures, logs, and local saves;
2. build: source identity plus toolchain and every named built output digest;
3. evidence: build identity plus fixture, scenario, viewport/input environment,
   and evidence-schema version.

`quality:validate` compiles and applies all five draft-2020-12 schemas, then
validates the exact 87-task acyclic graph, all 87 state entries, immutable
ledger hashes and package trees, exact dependency currency, reserved
FND-002–004 machine inputs, one accepted schema-v2 sample, twenty deliberately
rejected samples (including ten independent-review attacks),
and the accepted FND-001–004 migrations. Each rejection returns stable `QEV_*`
reason codes instead of throwing.

The fingerprint environment and `uiActionTrace` input modes must resolve to the
same execution class. Aliases within one row are compatible; values across rows
are not:

| Execution class            | Accepted aliases                                                                                                                                                                                       |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `non-ui-command`           | `non-ui-command`                                                                                                                                                                                       |
| `packaged-visible-control` | `packaged-visible-control`, `CDP physical pointer events at visible element coordinates`, `cdp-physical-pointer-to-visible-electron-controls`, `playwright-visible-control-over-packaged-electron-cdp` |
| `browser-dev-diagnostic`   | `browser-dev-diagnostic`, `visible-controls`, `keyboard-visible-controls`, `t3-visible-controls`, `playwright-visible-control-over-electron-cdp`                                                       |

Unknown/direct modes, cross-class claims, and any nonzero or contradictory
direct-mutation, state-injection, native-command, or shortcut count reject with
`QEV_DIRECT_MUTATION_SHORTCUT`. Canonical evidence-fingerprint recomputation
does not make a contradictory execution claim acceptable.

`quality:status` reports every canonical state without inventing another state.
`quality:resume` first audits `IN_PROGRESS`/`INTERRUPTED`, then queues
`IN_REVIEW`, `REVERIFY`, dependency-ready `TODO`, or genuine `BLOCKED` work in
that order. It never treats an unfinished internal dependency as `BLOCKED`.
`evidence:fnd005` reruns the focused gates and writes a new immutable producer
run; it never overwrites a prior attempt and never promotes its implementer-owned
run to task `PASS`.

## PASS validation rules

A schema-v2 `PASS` manifest is rejected unless it has all task-required plus
universal `F`/`M` evidence, current dependency ledger entries, internally
recomputed source/build/evidence inputs that match current repository bytes, a
canonical repository-contained package path with an exact file/tree digest,
a fixture/save source plus before/after/relaunch digests, passing acceptance
results, zero direct mutation/state-injection shortcuts, and a different
independent reviewer. Screenshots are evidence only when that different
reviewer explicitly approves them. Stale or scope-invalidated evidence cannot
certify current state. Evidence, package, and supporting-manifest paths are
resolved through real paths and cannot traverse or escape their immutable
repository/run roots through aliases or symlinks.

Acceptance runs remain outside this directory under:

```text
artifacts/acceptance/<task-id>/<build-fingerprint>/<run-id>/
```

Retries create new run IDs. Failed and interrupted runs are immutable.
