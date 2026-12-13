# ADR-0001: Architecture authority and simulation ownership

- Status: Accepted
- Date: 2026-07-29
- Decision owner: Gavin
- Affected requirements: M0–M14, AS01–AS25
- Supersedes: The TypeScript-only simulation architecture in Master
  Specification v0.1
- Superseded by: None

## Context

The Master Game Design and Technical Specification v0.1 defined the product
behavior and originally placed domain and simulation code in TypeScript using
Node worker threads. The Technical Architecture and Simulation Performance
Addendum v0.2 explicitly overrides earlier language, process, persistence, and
performance guidance where it conflicts.

A single ownership boundary is necessary to preserve determinism, prevent rule
drift, isolate native crashes and CPU-heavy work, and meet the addendum's
full-universe performance targets.

## Decision

The repository follows this authority order:

1. Latest explicit product-owner decision.
2. Addendum v0.2 for architecture and performance.
3. Locked master-specification behavior.
4. Configurable master-specification defaults.
5. Expansion-safe implementation judgment recorded in an ADR when material.

Electron, React, TypeScript, HTML/CSS and SVG own application lifecycle,
orchestration, validation, accessibility, interaction, display and playback.
PixiJS is optional and may only animate authoritative event batches.

Rust exclusively owns authoritative game and world outcomes, AI decisions,
random-number generation and deterministic seed derivation. There will be no
parallel TypeScript implementation of an authoritative formula.

The native boundary uses NAPI-RS loaded inside a dedicated Electron utility
process. React accesses it only through validated typed preload/main/utility
process messages. Calls are coarse—for example game, day, recruiting period,
world advance, or live-game chunk—not one call per possession event.

Independent work may run in a Rust thread pool using isolated random streams.
Thread scheduling cannot affect outcomes. Dependent events inside one game
remain ordered unless profiling and a later ADR prove another design safe.

SQLite uses WAL mode. Simulation occurs in memory, then persists in a single
transaction or controlled batch. Fast simulation never writes every possession
individually. Save metadata records relevant schema, rules, pack, simulation,
RNG and generation versions.

Native request/result contracts are versioned and validated from one canonical
schema source where practical. Generated representations are preferred over
handwritten duplicate Rust and TypeScript interfaces.

Python is permitted for development-only calibration, benchmark review and
analysis. It is not part of the shipped runtime.

## Consequences

### Positive

- One authoritative implementation prevents formula drift.
- The renderer and main process remain responsive and isolated from native work.
- Rust supports full-universe simulation and deterministic parallel batches.
- Coarse contracts allow UI and simulation work to progress independently after
  boundary stabilization.
- Versioned payloads and saves make migrations and replay behavior explicit.

### Negative and tradeoffs

- Rust, NAPI-RS and Electron utility-process packaging increase build and CI
  complexity across three desktop operating systems.
- Native contract changes require coordinated generated types, version checks
  and compatibility tests.
- Debugging spans renderer, IPC, utility-process and Rust boundaries.
- Milestone 0 must establish benchmarks and cross-process fixtures before broad
  feature implementation.

## Compatibility and migration

There are no existing application saves or runtime APIs to migrate. All future
saves and boundary payloads must carry versions from their first implementation.
If a simulation change affects authoritative outcomes, increment the appropriate
simulation version and document whether old saves retain or migrate behavior.

## Verification

Milestone 0 must demonstrate:

- A typed Electron-to-Rust round trip through the utility process.
- Identical authoritative output for the same versioned input and seed.
- Progress reporting and safe-checkpoint cancellation without a frozen renderer.
- Atomic SQLite persistence, close/reload and result reproduction.
- Benchmark fixtures for one game, a full national day, a full season and a
  long-horizon run with memory observation.
- Contract drift and malformed-payload rejection tests.

Evidence is recorded in [../progress.md](../progress.md).

## Revisit triggers

This decision may be revisited only by a later product-owner decision or
measurements showing that a specific boundary or process cannot meet a required
correctness, packaging, reliability or performance gate. Implementation
difficulty alone is not sufficient.
