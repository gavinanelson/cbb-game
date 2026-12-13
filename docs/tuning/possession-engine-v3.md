# College possession engine v3

The same engine resolves Instant, Watch, Live Coach, national slates and
postseason games. A possession can include several actions. Offensive rebounds
reset the shot clock to 20 seconds. A non-shooting defensive foul before the
bonus leaves at least 20 seconds. A missed final free throw can also start
another action. The game clock runs down on every action. One possession
still contributes one trip to each lineup, one duration to minutes and one
decision point to the coach. Overtime retains the second-half bonus.

## What the coach can change

- Tempo affects time to the first action. Transition offenses and presses
  speed up play. A pack line or 2–3 zone tends to slow it. In the final minute
  of a close game a trailing team hurries and the leader uses more clock.
- Usage, creation, fatigue and the offensive system weight who finishes a
  play. A post offense favors post players. Switching spreads defensive
  assignments across positions. Other coverages favor matching positions.
- Spacing, help, passing and perimeter defense come from the other eight
  players. Five-out benefits from shooters around the ball handler. Motion
  depends on passing against the opposing perimeter defense. A pack line
  protects the rim and concedes more open threes. Rebounds depend on both
  units' size-related skills, effort and remaining energy.
- Every trip costs energy for all ten players. Running and pressing carry
  additional costs. Stamina changes the rate, time on the bench and breaks
  restore energy, and heavy legs affect shooting, turnovers, defense and
  substitution decisions. Only players who enter the game affect play.

[EvanMiya's methodology](https://evanmiya.com/how-it-works) motivates
evaluating the players sharing each possession against the five opponents.
These are original simulation weights. No proprietary ratings, fitted BPR
model or real player data are imported.

## Calibration

The Division I averages in [Kent State's February 2025 KenPom scouting
report](https://s3.us-east-2.amazonaws.com/sidearm.nextgen.sites/kentstatesports.com/documents/2025/2/13/KSUMBB_24-25_Game_25_vs._Ohio_Notes.pdf#page=10)
provide a midseason reference. The table compares them with 256 deterministic
games using ten 75-rated players per side, 28 starter minutes and 12 reserve
minutes at each position, balanced tempo and motion offense. Simulation pace
is trips per team per 40 minutes including overtime in the denominator.
Efficiency is raw points per 100 trips. The published tempo and efficiency
are adjusted, so these comparisons are approximate.

| Measure | D-I reference | v3 sample |
| --- | ---: | ---: |
| Pace | 67.1 | 67.78 |
| Offensive efficiency | 107.1 | 106.91 |
| Effective FG% | 50.8 | 51.02 |
| Turnovers per 100 trips | 17.5 | 17.87 |
| Offensive rebound % | 30.0 | 29.41 |
| Free throws attempted per 100 field goal attempts | 33.2 | 32.46 |
| Three-point attempt share % | 39.2 | 39.28 |
| Two-point % | 51.0 | 51.71 |
| Three-point % | 33.7 | 33.30 |
| Free throw % | 71.9 | 72.25 |

A separate sample of 332 scheduled games used generated players, coaching
schemes and rotation plans. It produced 72.54 points per team per game,
67.94 possessions per team per 40 minutes and 106.57 points per 100 trips.

The pace experiment compares 25 and 37 target minutes per starter with all
ratings held equal. Each pace runs seeds 0–127 twice with home court reversed.
The deeper rotation averaged a 1.87-point edge at deliberate tempo and 10.29
at fast tempo. These are deliberately extreme minutes. They measure sensitivity
to rest in this fixture. They do not predict a real team's margin.

### Wider balance checks

The 51-scenario runner used seeds 74000–74095. All 4,896 games reconciled
and all 102 exact repeats matched. The equal-team fixture averaged 71.30
points per team, with the 10th and 90th percentiles at 58 and 85. It uses
uniform starters rated 75 and reserves rated 72, without minute plans. Its
[previous baseline](basketball-balance-baseline.md) averaged 56.82 points.
Including overtime, teams averaged 60.94 trips at deliberate pace, 67.85
at balanced pace and 77.00 at fast pace.

With every attribute raised on every player, the stronger roster won 75%
at +4, 95.8% at +8 and all 192 games at +12. This extreme fixture includes
stamina and bench strength. Measure real roster gaps and upset rates before
drawing conclusions about tournament predictability.

Run the following from the project root.

```sh
mac-queue build -- cargo test -p sim-core calibration -- --nocapture
mac-queue build -- cargo test -p sim-benchmarks --lib generated_rotations -- --nocapture
mac-queue build -- cargo run --release -p sim-benchmarks --bin basketball-balance-evidence -- --profile evidence --output output/sim/balance.json
```

The regression tests use fixed seed sets and deterministic limits. The
four-factor test pools counts across seeds 0–255 and checks each rounded
rate against the ranges in the test. The depth test requires the fast edge
to exceed zero and the deliberate edge by more than one point per game.
The generated test samples every 17th game from the seed 42026 schedule.
These are development checks. They do not establish population confidence
intervals or approved release thresholds.

## Compatibility and limits

New games use possession-engine-v3 and live-game-session-v2. Old finals keep
their event streams, scores and digests. Old live checkpoints use their
original session identity, seed and v2 behavior through completion. There is
no database migration. A save with new games requires a build that reads v3.

Substitutions occur at possession boundaries. After a fifth foul the player
cannot rebound or defend another action. The lineup and minutes change at
the boundary. The five-player engine cannot model finishing with four, so
a player on four fouls with no substitutes concedes the contest. Offensive
fouls and tactical late fouling do not have separate models yet. The next
calibration should check substitutions, scoring tails and matchup effects
against real stint data.
