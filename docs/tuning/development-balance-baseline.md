# Player Development and Chemistry Balance Baseline

## Status

This is a deterministic, crate-local measured baseline for
`people-development-v1`. It is not an approved balance target, a release gate,
or a `Verified` Milestone 9 claim.

The master specification locks directional behavior: shared floor time must be
the primary pair-familiarity signal with diminishing returns; balanced
leadership must stabilize a roster; incompatible alpha leaders must create
conditional tension; chemistry must remain narrower than talent; elite
freshmen above 90 and rare historic freshmen above 95 must be possible;
scouting quality must narrow information without changing truth; and ability
must remain distinct from tendency. It does not lock numeric progression,
elite-frequency, discipline-frequency, morale, scouting-width, or chemistry
bands.

The machine-readable report therefore evaluates only those locked directions
and domain invariants as pass/fail. Numeric bands in the report are
`proposed-unapproved` observations for product review. No production tuning
constant was changed from this run.

## Reproduce

The normal focused suite includes a deterministic smoke profile:

```text
cargo +1.97.1 test -p sim-development
```

Regenerate the committed local evidence profile:

```text
cargo +1.97.1 run --release -p sim-development \
  --bin development_balance_evidence -- --profile evidence
```

The opt-in `extended` profile increases the career, freshman, scouting,
interaction, and recovery batches:

```text
cargo +1.97.1 run --release -p sim-development \
  --bin development_balance_evidence -- --profile extended \
  --output /tmp/development-balance-extended.json
```

## Fixture design

The runner calls public `sim-development` actions. It does not reproduce
development, familiarity, leadership, chemistry, people, recovery, generation,
or scouting formulas.

The evidence profile executes:

- 1,152 paired career trajectories across freshman-to-senior starting ages,
  three starting-talent bands, high/low development environments, and four
  personality archetype labels;
- four modeled seasons and four checkpoints per season, for 18,432
  authoritative development actions;
- 20,000 generated freshmen across 40 deterministic classes;
- 128 paired weak/early and strong/later scouting reports;
- a shared-possession/practice exposure grid;
- no-leader, complementary-leader, and conditional alpha-conflict rosters;
- low/high lineup-chemistry contexts;
- 256 stable or endangered people checkpoints; and
- 1,003 recovery, academic-support, discipline, and injury-return checkpoints.

High/low environments and archetype labels reuse the same player identity,
seed, season, and checkpoint IDs. This supplies a paired random stream so the
comparison is not confounded by unrelated RNG identities. The full measurement
is run twice and its canonical measurement bytes must match exactly.

## Measured baseline

The evidence run passed 59,601 invariant checks, including 19,856
authoritative-digest checks and 20 locked-direction checks. The full replay
digest was
`6de13a139dc6a70d03cf0cff2ec9e62d36d2e872deae98852eb218fe21c47865`.

Development observations:

| Metric                                       |     Result |
| -------------------------------------------- | ---------: |
| Focused ability-point gain, p10 / p50 / p90  | 5 / 8 / 12 |
| Focused ability-point gain, mean             |      8.226 |
| High environment mean                        |      9.764 |
| Low environment mean                         |      6.688 |
| Paired high-minus-low mean                   |     +3.076 |
| Regressing checkpoints                       |          0 |
| Potential/rating bound violations            |          0 |
| Trajectories with a visible overall increase | 4 of 1,152 |
| Tendency step in the isolated 30-day focus   |          3 |

Only four trajectories changed the integer-average overall presentation even
though the cohort gained focused ability points. This is a material calibration
observation, not a proven invariant violation: the specification does not
approve a numeric progression curve or require overall to move at a particular
cadence. It should be reviewed with an approved player-development target
before changing constants or the presentation formula.

Generation and scouting observations:

| Metric                                  |                 Result |
| --------------------------------------- | ---------------------: |
| Freshmen above 90                       | 199 of 20,000 (0.995%) |
| Freshmen above 95                       |  13 of 20,000 (0.065%) |
| Maximum freshman overall                |                     98 |
| Weak/early mean attribute-range width   |                 36.635 |
| Strong/later mean attribute-range width |                  9.970 |
| Weak/early mean midpoint error          |                  5.827 |
| Strong/later mean midpoint error        |                  1.954 |
| Reports that narrowed                   |             128 of 128 |
| Truth mutations                         |                      0 |

Human-system observations:

| Metric                                                     |             Result |
| ---------------------------------------------------------- | -----------------: |
| Familiarity, 800 possessions / 0 practices                 |                566 |
| Familiarity, 0 possessions / 20 practices                  |                128 |
| Possession gains, 0–800 / 800–1,600 / 1,600–3,200          |      466 / 94 / 62 |
| No-leader conflict recovery / late composure               |          183 / 386 |
| Complementary conflict recovery / late composure           |          649 / 792 |
| Alpha tension, low-success conflict / high-success context |          892 / 512 |
| Low/high lineup chemistry                                  |          207 / 830 |
| Largest observed coordination effect                       |   110 basis points |
| Explicit domain cap                                        |   250 basis points |
| Stable mandatory inbox decisions                           |           0 of 128 |
| Endangered-promise decisions                               |         128 of 128 |
| Discipline incidents                                       | 22 of 1,000 (2.2%) |

## Integrity fixes

The adversarial public-boundary cases proved three state-integrity defects. The
domain now:

- rejects a people checkpoint whose nested morale state uses an unsupported
  schema;
- rejects duplicate player IDs in a leadership roster; and
- rejects caller-forged pair familiarity instead of using it as chemistry
  authority.

These are validation fixes, not tuning changes. Valid Milestone 9 fixture
digests remain unchanged.

## Unsupported dynamics and integration gaps

The calibration runner deliberately records, rather than hides, the current
gaps:

- no authoritative aging, class progression, regression, eligibility
  exhaustion, redshirt lifecycle, or departure;
- no direct late-bloomer or archetype-label effect after personality dimensions
  are held fixed;
- no free-throw or speed development focus and no broad multi-attribute plan;
- injury rehabilitation but no new injury or recurrence generation;
- isolated academic and discipline checkpoints without calendar lifecycle;
- pair familiarity without decay, schedule allocation, relationship history,
  or persistence;
- scouting ranges that always contain truth, so uncertainty exists but a true
  range miss is unsupported;
- routine interaction summaries without chosen-action resolution; and
- chemistry projections not consumed by the possession engine, preventing an
  end-to-end chemistry-versus-talent outcome comparison.

The run does not exercise world advancement, SQLite, NAPI, Electron, renderer
screens, AI, recruiting, portal, economy, packaging, cross-platform execution,
or committed CI. Milestone 9 remains `In progress`.

The canonical report is
[`artifacts/verification/development-balance.json`](../../artifacts/verification/development-balance.json).
