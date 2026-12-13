# Careers, Portal, and Draft Measured Baseline

Status: unapproved deterministic development baseline. This record does not set
release balance targets and does not mark M8 Verified.

## Protocol

Run:

```text
cargo +1.97.1 run --release -p sim-soak --bin sim-careers-soak
```

The evidence profile builds the real generated 364-program, 4,732-player
universe. For three stable-cohort seasons it initializes both Program and Coach
Career authority, then uses only public `CareersAction` batches to exercise:

- explained transfer-risk evaluation and non-guaranteed retention;
- stay, explore, intended entry, contact, immutable offer, commitment, return,
  and new enrollment paths;
- two consensus mock-draft updates per sampled player;
- final and test declarations, withdrawal to college, test finalization,
  selected, and undrafted outcomes;
- player and bilateral program history;
- exact AS10 acquisition-cost separation.

The complete run is repeated. Authoritative evidence bytes and digests must be
identical. Program and Coach Career runs use the same randomness and actions;
their mode-normalized state digest, player/program history digests, action
receipt count, and domain measurements must match even though their production
contexts identify different caller authority. Each run also records its exact
save/season/program/coach identity and source world/basketball revisions.

## Pass/fail scope

Pass/fail invariants are qualitative product rules:

- every generated player appears exactly once per authority run;
- required risk and offer reason factors are present;
- every portal and draft branch has coverage;
- terminal draft players leave college authority while withdrawals retain it;
- player/program histories exist and state validates;
- aggregate counts equal the six run summaries, and every portal, draft,
  action-receipt, player-history and program-history count reconciles to the
  public transition paths;
- AS10 preserves $750,000 buyout, $1.4 million guarantee, $200,000 estimated
  endorsement, $2.15 million guaranteed commitment, and $2.35 million expected
  presentation value;
- exact byte replay and artifact integrity validation pass.

Portal rates, selection rates, and all other numeric distributions are
observations only. There are no approved empirical target bands, so this run
does not authorize tuning changes.

Artifact format v2 has a strict reader. It rejects truncated or unknown JSON,
unsupported versions, reordered Program/Coach pairs, source-revision drift,
missing or extra invariant keys, reason-factor/count drift, aggregate/run
disagreement, malformed witness digests and integrity-digest tampering.

## Interpretation limits

The cohort is held stable across measured seasons to isolate the Careers
domain. This is not integrated roster turnover. Draft production/efficiency are
conservative projections until season statistics are connected. The harness
submits deterministic actions rather than claiming AI roster planning. In
particular, it contacts/offers/commits every Explore/Enter player, returns half
of Explore players and declares a fixed sampled draft cohort. Those downstream
rates are coverage policy. Only the portal-choice and terminal draft-selection
rolls are domain outcomes.

Careers consumes immutable finance quotes and never mutates an Economy ledger.
It rejects one quote ID carrying different stored terms, but quote freshness is
not proved until the future transaction binds the ID and payload hash to an
exact Economy revision and digest. Retention attention cost is not yet consumed
by a resource authority, and draft declaration choices are caller-submitted;
`professional_ambition` does not yet drive a player declaration decision.
Persistence, N-API, utility process, renderer/UI, accessibility, packaged
journeys, and Windows/macOS execution remain explicit gaps. Local runtime and
peak RSS are uncontrolled development measurements, not release targets.

The canonical machine-readable artifact is
[`artifacts/verification/careers-balance.json`](../../artifacts/verification/careers-balance.json).
The next persistence handoff is documented in
[`docs/careers-persistence-integration-contract.md`](../careers-persistence-integration-contract.md).

## Current local evidence

The three-season artifact contains six primary authority runs and 28,392
initialized player states. It records 5,682 retention actions, 13,668 stay,
4,440 explore, and 10,284 intended-entry decisions; 2,222 returns and 12,502
new enrollments complete both portal terminal paths.

The draft cohort contains 8,112 mock updates, 2,700 test declarations, 1,356
direct final declarations, 1,350 withdrawals, 1,350 test finalizations, 1,558
selected players, and 1,148 undrafted players. It produced 84,186 player
history and 100,116 program-history records.

Primary/replay digest:
`4836657c122fd7c3939308e9ba87649f1b145e3f3de32527cf1c7c68100583bf`.
The local release-build run reported 44,570 ms total for the primary and exact
replay passes (22,900 ms primary and 21,669 ms replay), with 189,568 KiB process
peak RSS on uncontrolled Linux x86_64. Those machine figures are informational
only.
