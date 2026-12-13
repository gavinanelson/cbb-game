# Multiyear strategy observation baseline

Status: local observation evidence for M12. This does not mark M12 `Verified`.

## Scope

The runner executes the 364-program production world for 12 seasons, completes
the regular season and postseason, adapts each real generated roster into the
`sim-ai` boundary, produces 4,368 plans, and immediately repeats the complete
witness with the same seed. The artifact hard-fails on:

- invalid or insolvent plans;
- count, histogram, season, champion, or distribution reconciliation failure;
- non-identical same-seed replay;
- digest or artifact-integrity failure;
- an unbounded configuration (anything other than 364 programs and 10–20
  seasons), arithmetic overflow, or an absent serialized live-state memory
  witness.

Champion diversity, strategy mix, action counts, and financial quantiles are
observations. They are not balance thresholds and cannot make the gate pass.
The configured workload bounds memory growth structurally; process RSS and
timings below are measurements, not accepted-machine pass criteria.

## Red-team finding: homogeneous scenario inputs

The first release run used real production rosters and games but retained too
many identical synthetic market inputs:

```text
4,368 valid plans; 4,368 solvent plans; 8 unique champions
strategies: sustainable-growth 876, develop-and-retain 1,020,
            roster-rebuild 2,472
recruiting offers/plan: {2: 4,368}
portal offers/plan: {1: 4,368}
rotation depth/plan: {8: 4,368}
planned commitment: min/median/p90/max $8.75M
planned reserve: min/median/p90/max $1.50M
digest: 4f340b30813d5cf0b300f6ead3926edd923ef39130b09d1fe4b9a3a84589b009
internal primary/replay: 5,354/5,520 ms
wall time: 10.88 s; maximum RSS: 30,492 KiB
memory proxy: 12,181,249 bytes
```

That run was deterministic and legal, but the identical recruiting, portal,
and finance outputs were evidence of a weak observation boundary, not evidence
of plausible strategy balance.

The correction did not add entropy to force variety. It replaced program-index
variation with causal production inputs:

- season wins and point differential drive momentum;
- returning talent, leadership, and wins drive outlook and contention goals;
- real eligibility vacancies and roster retention risks drive recruiting,
  development, and retention goals;
- coach recruiting and risk tendencies drive priorities and offer capacity;
- arena capacity is an explicit resource-envelope proxy;
- returning talent and coach recruiting strength drive quoted market costs;
- portal availability requires a projected roster slot;
- unsupported facility and job scenarios are excluded from this roster-focused
  observation.

The production model does not yet expose authoritative cross-domain recruiting,
portal, and finance snapshots, so these remain documented adapters rather than
simulated commitments or ledger transitions.

## Causal-input run

Command:

```text
cargo +1.97.1 build --release -p sim-soak --bin sim-strategy-soak
TIMEFMT='elapsed=%E user=%U system=%S max_rss_kib=%M'
time target/release/sim-strategy-soak --seasons 12 \
  --output artifacts/verification/m12-production-strategy-soak.json
```

Observed on local Linux x86_64:

```text
plans: 4,368 observed / 4,368 valid / 4,368 solvent
unique champions: 8 (leader 3/12)
strategies:
  contend-now 397
  develop-and-retain 204
  roster-rebuild 2,494
  market-opportunist 1,273
recruiting offers/plan: {1: 57, 2: 4,311}
retention priorities/plan: {1: 1,524, 2: 2,844}
portal offers/plan: {0: 4,166, 1: 202}
rotation depth/plan: {8: 4,368}
planned commitment:
  min $2.21056M; median $3.09042M; p90 $3.18541M; max $4.77750M
planned reserve:
  min $0.76660M; median $1.19715M; p90 $1.51225M; max $1.64995M
same-seed digest:
  a4d23844e39724003a27e0625dcc49dfc7c410e41817f94db81b4ea92ecf6592
internal primary/replay: 5,561/5,721 ms
wall time: 11.29 s; maximum RSS: 34,956 KiB
memory proxy: 12,180,572 bytes
```

The exact numbers above are a reproducible baseline for this seed, not proposed
goldens. The runner records the full histograms so future changes can be
reviewed without silently converting observations into acceptance bands.

## Defects fixed during the review

1. Roster capacity could drift from the player list, projected departures
   could exceed occupancy, and IDs could cross roster/recruit/portal channels.
2. Already-committed recruits could receive duplicate attention/offers and did
   not consume projected roster capacity.
3. Acquisition actions could omit their roster-slot flag, and malformed rank,
   order, explanation, or duplicate-action metadata was not rejected.
4. Rotations could concentrate all minutes in five players and ignored fatigue
   feasibility; recruiting always ran before the portal instead of objectively
   comparing the best final-slot options. Large turnover also masked legitimate
   championship and positive recruiting strategies.

Focused invariant tests cover each case in `sim-ai`.

## Residual risks and exploit candidates

- The production world is regenerated for each season year. Recommended
  recruiting, retention, portal, and rotation actions do not alter the next
  season's roster.
- Recruiting and portal candidates and finance quotes are deterministic
  adapters because authoritative production snapshots do not yet exist for
  those domains.
- The financial values are validated quoted commitments and reserves, not
  executed economy journals. AS20 remains the authoritative financial soak and
  currently represents a cash-rich survivor path.
- Every observed rotation used eight players. This is reported as a homogeneity
  review candidate, not a failure or proof of optimal depth.
- Roster rebuild was the most common strategy (2,494/4,368), and the most
  frequent champion won 3/12 seasons. Both remain tuning observations.
- The memory proxy is serialized live state plus the largest plan, not allocator
  telemetry. The measured RSS is machine-specific.
- No approved empirical recruiting, portal, strategy, or champion distribution
  bands exist. M12 therefore remains `In progress`.
