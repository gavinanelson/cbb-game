# Project CBB Dynasty: Repository Specification Authority

This file is the concise repository index for the product contract. It does not
replace the source documents:

- [Master Game Design and Technical Specification v0.1](../CBB_Dynasty_Master_Game_Design_and_Technical_Spec_v0.1.docx)
- [Technical Architecture and Simulation Performance Addendum v0.2](../CBB_Dynasty_Technical_Architecture_Addendum_v0.2.docx)

Implementation status and test evidence belong in [progress.md](progress.md).
Material technical choices belong in [decisions/](decisions/), starting with
[ADR-0001](decisions/0001-architecture-authority.md). Balance constants follow
the controls in [tuning/README.md](tuning/README.md).

## Authority and conflict resolution

Use this order when requirements conflict:

1. The latest explicit product-owner decision.
2. Addendum v0.2 for languages, ownership boundaries, runtime/process
   architecture, persistence strategy, simulation performance, and build order.
3. A `Locked` decision in the master specification.
4. A `Configurable default` in the master specification.
5. The simplest implementation that preserves the stated behavior and future
   expansion, recorded in an Architecture Decision Record when material.

The addendum expressly overrides the master's TypeScript-only simulation
architecture. Rust exclusively owns authoritative simulation outcomes,
deterministic randomness, and CPU-heavy world processing. Electron, React, and
TypeScript own the product shell, orchestration, validation, interaction, and
presentation. There must never be competing Rust and TypeScript implementations
of an authoritative rule.

## Product contract

Project CBB Dynasty is a mobile-first college basketball coaching and
management simulation. It combines explainable recruiting and roster economics,
modern player compensation, persistent people and relationships, possession-level
basketball, delegation, and multi-decade history.

The first complete release includes:

- A phone experience built around touch, followed by desktop adaptations for
  Windows, macOS, and Linux. Both use the same simulation and save format.
- Program Mode and Coach Career Mode.
- A configurable full Division I-scale universe, approximately 360+ programs in
  the benchmark world, with stable IDs and a fictional location-based default
  identity pack.
- Instant Sim, Watch, and Live Coach modes powered by the same authoritative
  Rust engine.
- High-school, transfer, junior-college, and international recruiting.
- Scouting ranges and confidence, one public composite ranking, soft and firm
  commitments, continued pursuit, reason-based flips, and normal signing lock.
- Distinct institutional guarantees, collective/booster guarantees, and finite
  program-linked independent endorsement opportunity.
- Guaranteed one- to four-year player agreements, configurable transfer buyouts,
  coach-change clauses, retention, portal movement, and draft decisions.
- Compact 15-attribute player ratings, separate tendencies, five personality
  dimensions, changing priorities, morale, leadership, structured promises, and
  shared-possession-driven chemistry.
- Data-driven rules, schedules, conferences, tournaments, awards, statistics,
  records, searchable history, and fact-grounded news.
- AI programs that use the same commands, roster limits, financial constraints,
  and game engine as the user.
- Versioned SQLite saves, migrations, backups, editors, layered data packs, and
  import/export.

## Architecture baseline

- **Desktop app:** Electron + React + TypeScript.
- **Standard visuals:** HTML/CSS and SVG.
- **Optional live playback:** PixiJS may animate event batches already resolved
  by Rust; animation never determines or rerolls outcomes.
- **Authoritative simulation:** Rust crates for games, world systems, AI, rules,
  RNG, and deterministic seed derivation.
- **Boundary:** Coarse, versioned NAPI-RS calls loaded only by a dedicated
  Electron utility process. The renderer never loads the addon, and Electron
  main never performs heavy simulation work.
- **Persistence:** SQLite in WAL mode. Simulate in memory and persist complete
  results in atomic transactions or controlled batches.
- **Contracts:** Maintain a canonical versioned schema source and generate or
  validate compatible Rust and TypeScript representations. Do not maintain
  silently drifting handwritten interfaces.
- **Development analysis:** Python may support calibration and benchmark analysis
  but is not part of the shipped runtime.

Runtime flow:

```text
React renderer
  -> typed preload IPC
  -> Electron main routing
  -> Electron utility process
  -> coarse NAPI-RS call
  -> Rust simulation library
  -> versioned result/event package
  -> transactional SQLite persistence
```

## Non-negotiable behavioral rules

- Same state, simulation version, seed, and ordered user commands produce the
  same authoritative outcome regardless of thread scheduling or playback speed.
- TypeScript may display Rust-provided projections but cannot recalculate
  authoritative probabilities or outcomes.
- Instant simulation crosses the native boundary at game or batch granularity,
  never once per possession.
- Live games advance in Rust to meaningful decision windows and return event
  batches. Past events remain immutable; commands deterministically change only
  the future path.
- Every important result is explainable through stored causes, inputs, events,
  confidence, or audit traces.
- Overall rating is presentation and sorting data, not a direct possession input.
- Chemistry affects narrow coordination behaviors and cannot replace talent.
- Independent endorsement potential is market opportunity, never a spendable cash
  account.
- AI follows the same rules. Optional handicaps must be explicit and disableable.
- Incomplete systems remain visibly incomplete and feature-flagged until their
  acceptance gates pass.

## Build and release control

Build milestones 0 through 14 in the master specification's order. Each
milestone is complete only when required behavior exists end to end, automated
tests pass, a deterministic fixture demonstrates the gate, new data survives
save/load, required information is exposed in the UI, and the existing suite
does not regress.

The addendum refines early implementation order: establish the Rust workspace,
NAPI-RS boundary, utility-process host, typed round trip, deterministic minimal
engine, and benchmark harness before expanding simulation systems or building
substantial management UI. Add PixiJS only after the event protocol and
performance benchmarks are stable.

Every milestone that changes simulation behavior must add deterministic tests
and rerun performance benchmarks. The architecture foundation is not complete
until a desktop application can launch a full-season simulation in the utility
process, receive progress without freezing, persist and reload the result, and
reproduce it from the same seed.

## Deferred and prohibited scope

Deferred: real-time online multiplayer, direct athlete/gamepad control,
Steam Workshop, licensed default identities, a simulated professional league,
legal disputes, standard performance bonuses, and detailed assistant-coach
careers/politics.

Do not introduce hidden shooting boosts, scripted losses, mandatory routine
dialogue, permanently locked verbals, one undifferentiated NIL budget,
hardcoded current rules, display-name-based identity, a second TypeScript
simulation engine, per-possession native calls or database writes, heavy work in
the renderer/main process, or an all-canvas management UI.
