# Basketball Balance Baseline

For the current model see [College possession engine v3](possession-engine-v3.md).
The numbers below describe v2. Run these commands at 215c71b to reproduce it.

## Status

This is a deterministic measured baseline for possession engine v2. It is not
an approved realism target, a release gate, or a `Verified` milestone claim.
The master specification requires basketball distribution calibration but does
not lock numeric scoring, shooting, turnover, rebounding, foul, home-edge,
blowout, or overtime bands. The repository's only numeric basketball
distribution target is the reference-world direction of approximately 130–150
total team possessions per game in [testing.md](../testing.md).

No external statistical dataset was used. Proposed bands in the artifact are
placeholders for product-owner review and future empirical calibration, exactly
as required by the tuning governance process.

## Reproduce

Run the short invariant suite during development:

```text
cargo +1.97.1 test -p sim-benchmarks --lib
cargo +1.97.1 run --release -p sim-benchmarks \
  --bin basketball-balance-evidence -- --profile smoke \
  --output /tmp/basketball-balance-smoke.json
```

Regenerate the committed local evidence profile:

```text
cargo +1.97.1 run --release -p sim-benchmarks \
  --bin basketball-balance-evidence -- --profile evidence
```

The `extended` profile raises each scenario from 96 to 384 seeds and is
intended for controlled tuning investigations rather than normal test runs.

## Fixture design

The runner invokes the public
`sim_core::simulate_detailed_game` possession engine. It does not duplicate
shooting or outcome formulas. All scenarios reuse the same ordered game IDs and
save seeds, giving paired deterministic random streams until different
decisions cause the streams to diverge.

The evidence profile executes 4,896 games: 96 seeds across 51 scenarios.

- Equal controlled teams establish the neutral roster baseline.
- Whole-roster attribute gaps of 4, 8 and 12 are mirrored home and away.
- Fast, balanced and deliberate pace are isolated.
- Three-point and rim emphasis are isolated.
- Low and high defensive pressure are isolated.
- A fatigued, shallow rotation is mirrored home and away.
- Every non-baseline offensive identity is tested on both floors against the
  balanced control.
- Every non-baseline defensive identity is tested on both floors against the
  standard-man control.

The controlled rosters deliberately use uniform attributes. This isolates
causal response but does not reproduce the real generated player ecology,
archetype supply, position/measurement effects, coaching, chemistry, injuries
or AI game planning.

## Measured baseline

For 96 equal-team games, the engine produced:

| Metric | Result |
| --- | ---: |
| Team points, mean | 56.818 |
| Team points, p10 / p50 / p90 | 44 / 57 / 68 |
| Total team possessions per game, mean | 143.844 |
| Total team possessions, p10 / p50 / p90 | 138 / 142 / 148 |
| Field-goal percentage | 39.543% |
| Two-point percentage | 44.451% |
| Three-point percentage | 31.484% |
| Free-throw percentage | 72.426% |
| Three-point share of field-goal attempts | 37.849% |
| Turnovers per possession | 15.034% |
| Offensive share of recorded rebounds | 25.995% |
| Assists per made field goal | 46.996% |
| Home margin / win rate | +1.990 / 60.417% |
| Overtime rate | 4.167% |
| 20-point blowout rate | 21.875% |

The possession mean is within the repository's approximate 130–150 directional
band. No other row is evaluated as a release pass.

## Causal and exploit screens

- Pace was ordered correctly: fast 186.604, balanced 143.844, deliberate
  113.469 total team possessions per game.
- Three-point emphasis raised three-point attempt share from 23.831% in the rim
  condition to 52.756%; rim share moved from 27.135% to 55.568%.
- High pressure raised turnover rate from 12.368% to 16.141% and team fouls
  from 5.656 to 6.521.
- The tired/shallow rotation averaged an 11.417-point disadvantage after
  home/away mirroring.
- Stronger-team win response was monotonic: 74.479% at +4 attributes, 86.458%
  at +8 and 93.229% at +12. Overall rating was not an engine input; all 15
  basketball attributes changed together.
- The largest paired automatic scoring effect among offensive identities was
  1.984 points; the defensive maximum was 0.818 points. The diagnostic
  five-point screen found no dominant system candidate.

These screens prove directional response in this controlled batch. They do not
prove that the sensitivity magnitude is realistic or that an AI cannot discover
a lineup-, archetype-, opponent- or late-game-specific exploit.

## Integrity evidence

All 4,896 results passed the public authoritative reconciler and independent
event/box checks for score, possessions/actions, field goals, free throws,
turnovers, fouls, rebounds, assists and player minutes. All authoritative
digests verified. The runner repeated 102 complete games and obtained exact
structural and JSON byte equality.

The artifact is deterministic on the pinned toolchain. Two consecutive evidence
runs produced the same SHA-256 file hash:
`fc2d8693e1b6fb6759857fa8700e2021020f596a3b39a9c2338eb7356a279fec`.
Its internal integrity digest is
`954a5677839ff8b5e0d24bc9de6313f15ba4524a27d118dea8743ad3f14b20cf`.

## Findings and remaining gaps

No statistically clear defect against an approved numeric target was proven, so
no tuning constant changed. Possession engine v2 and its deterministic goldens
changed specifically to implement the correct one-and-one bonus and live-ball
rebounds after missed final free throws.

The controlled equal-team 20-point blowout rate (21.875%), low-end scoring
baseline, strong +4 all-attribute response and large fatigue/depth effect are
calibration risks worth comparing to an approved empirical dataset. They are not
safe tuning justifications by themselves.

Current structured events cannot credit a defender with a steal and have no
blocked-shot outcome, so only steal-type turnovers are measured and blocks are
explicitly unsupported. The current engine also omits several master-spec
realism inputs and outcomes, including measurements, chemistry, injuries,
official tendencies, held balls/resets, putback possessions, intentional
late-game fouling and richer rebound eligibility. This runner does not exercise
AI tactical selection, Live Coach UI behavior, persistence, the NAPI utility
boundary, generated-world matchup distributions or cross-platform execution.
