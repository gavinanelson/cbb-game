# Tuning Data Governance

Game balance belongs in versioned, schema-validated tuning data—not scattered
literals, React components, database queries, or undocumented native defaults.
Rust consumes authoritative tuning values; TypeScript may validate, edit and
display them but does not independently implement their formulas.

## Required tuning domains

- Talent generation, measurements, attribute distributions and archetype supply.
- Development curves, potential, tendency change, fatigue, recovery and injury.
- Recruiting action impact, scouting uncertainty, priorities, commitment and
  flip thresholds.
- Institutional resources, collective pools, endorsement-market growth and
  saturation, player market values, guarantees, buyout preferences and
  fundraising.
- Transfer, retention and draft behavior.
- Possession action weights and shooting, turnover, foul, free-throw, rebound,
  substitution, home-environment and late-game calibration.
- Chemistry, shared-possession familiarity, leadership and morale effects.
- Scheduling, rankings, selection and postseason parameters.
- AI evaluation noise, planning/risk preferences, negotiation and adaptation.
- History-retention and compression policy where it affects performance rather
  than product truth.

## File contract

Each tuning set must include or reference:

- A stable tuning-set ID and semantic version.
- Compatible ruleset, simulation and data schema versions.
- Units, valid ranges and defaults for every field.
- Source or rationale for initial values.
- A changelog describing behavioral intent.
- Calibration targets and accepted tolerance bands.
- The deterministic fixtures and benchmark reports used for approval.

Prefer focused domain files with a small manifest over one unstructured global
file. Validate the entire resolved tuning set before creating or advancing a
save. Snapshot or identify the resolved version in save metadata so an installed
update cannot silently alter historical behavior.

## Change process

1. State the observed balance or performance issue with reproducible evidence.
2. Change tuning data before changing architecture when the formula is sound.
3. Run schema validation, affected unit/property tests, deterministic fixtures,
   large-batch calibration and performance benchmarks.
4. Compare distributions by program tier, player archetype, era/ruleset and
   relevant game situation.
5. Update the tuning version and changelog.
6. Update [../progress.md](../progress.md) with evidence.
7. If the change alters an authoritative formula, RNG consumption/order,
   architecture, save compatibility or a locked product rule, create an ADR and
   increment the appropriate simulation or schema version.

Golden event fixtures protect compatibility, but intentional tuning updates may
replace distribution expectations after review. Invariants—ledger
reconciliation, valid clocks/scores, legal rosters, deterministic replay and
event/stat agreement—must never be waived as “balance changes.”

## Calibration gates

Track at minimum:

- Basketball distributions: pace, scoring, shot mix/accuracy, turnovers,
  rebounds, fouls, home advantage, upsets, usage, minutes, blowouts and overtime.
- Economy: allocations, pools, endorsement potential, player values, future
  liabilities, buyouts, portal movement, retention, fundraising and solvency.
- Recruiting: timing, soft/firm flip rates and reasons, ranking misses, visits,
  attention concentration and outcomes by program tier.
- Human systems: shared-floor effects, returning-lineup stability, leadership
  absence/conflict, morale/transfer effects and avoidance of chemistry snowball.
- Performance: one game, national day, season, 30-year save and 100-season
  unattended world advancement, including memory growth and UI responsiveness.

Reference-machine details and raw benchmark/calibration outputs should be
retained as test artifacts, not hand-copied into production tuning files.

The current possession-engine measurement protocol and its intentionally
non-release baseline are documented in
[basketball-balance-baseline.md](basketball-balance-baseline.md). The canonical
machine-readable output is
[`artifacts/verification/basketball-balance.json`](../../artifacts/verification/basketball-balance.json).

The player-development, chemistry, leadership, morale, recovery, generation,
and scouting measurement protocol is documented in
[development-balance-baseline.md](development-balance-baseline.md). Its
canonical machine-readable output is
[`artifacts/verification/development-balance.json`](../../artifacts/verification/development-balance.json).

The transfer-risk, retention, portal, and professional-draft measurement
protocol is documented in
[careers-balance-baseline.md](careers-balance-baseline.md). Its canonical
machine-readable output is
[`artifacts/verification/careers-balance.json`](../../artifacts/verification/careers-balance.json).
