# Recruiting class calibration

## Ranking depth

[On3's final 2025 ranking](https://www.on3.com/news/unveiling-the-final-2025-on3-150-rankings/)
gave five stars to 14 prospects and four stars to ranks 15–110. Its stated
goal is long-term draft potential. [CBS Sports on the 247Sports 2024 class](https://www.cbssports.com/college-basketball/news/rj-luis-miscalculates-market-transfers-attract-attention-and-more-takeaways-after-2025-nba-draft/)
counted 20 five-stars. The [ESPN 100](https://espnpressroom.com/press-release/high-school-basketball-espn-reveals-final-rankings-for-espn-100/)
is a selective national list. The [2025 cross-service table](https://www.on3.com/rivals/rankings/industry-five-stars/basketball/2025/)
shows why we separate reputation and readiness. For example, Mikel Brown Jr.
ranked 14th at On3, sixth at 247Sports and eighth at ESPN.

The [2025 comparison for the first 50](https://www.on3.com/rivals/rankings/industry-comparison/basketball/2025/)
and [the next 50](https://www.on3.com/rivals/rankings/industry-comparison/basketball/2025/?page=2)
also show substantial disagreement farther down the list. The cells show
national rank followed by the service's grade.

| Industry rank | On3 | 247Sports | ESPN |
| --- | --- | --- | --- |
| 1 | 1 / 99 | 2 / 100 | 1 / 98 |
| 20 | 31 / 96 | 18 / 97 | 19 / 89 |
| 40 | 44 / 95 | 41 / 94 | 36 / 87 |
| 60 | 60 / 94 | 47 / 94 | 17 / 89 |
| 80 | 96 / 91 | 106 / 90 | 68 / 83 |

Those grading scales differ. We use rank bands for depth and give
prospects within a band a range of possible first-year skills. A raw
average of the three services' grades would hide that difference.

These examples inform a fictional class. They come from different cycles.
The ranges below are game design choices. We do not simulate a proprietary
ranking formula or import real prospects.

- In a Division I class the high school pool has 14–21 five-stars, with
  four-stars extending through prep rank 100–125. The remaining players
  include three-star rotation candidates and longer-term projects.
- The game replaces outgoing seniors and keeps extra recruiting options.
  About 60% of available prospects come from high school, 24% from the
  transfer portal and 8% each from junior college and international pools.
  These shares describe available choices. Actual signings depend on the
  competition, open roster spots and funding.
- All pools use the existing public grade and NIL scale. Each has its own
  depth curve. National, regional and positional ranks follow the combined
  board. A grade of 90 earns five stars in the game.
- Scouting narrows the player's current ability estimate. Transfers
  generally enter more prepared than freshmen at the same grade. The
  spread around the projection permits surprises. The enrolled player's
  position and archetype influence his strengths. The promised role
  affects shot selection and usage.

## Scoring and minutes

The [opening ESPN-based snapshot](../crates/sim-world/data/division1-2026.md)
contains 1,406 freshmen across 365 teams. In that early-season snapshot, 320
averaged at least 15 minutes, 96 averaged at least 25 and 29 averaged at
least 30. At the 5, 10 and 15 point thresholds the counts were 348, 91 and
24. These are counts of listed per-game averages with missing rows set to
zero. For context, [Statnite's 2024–25 analysis](https://statnite.com/2025/04/17/freshman-impact-on-college-rosters-in-nil-era/)
found 250, 84 and 34 freshmen at those minutes thresholds among players
appearing in at least three quarters of team games.

Run the simulation check from the checkout with
`mac-queue build -- cargo test --release -p sim-bindings freshman_production -- --ignored --nocapture`.
It resolves recruiting, enrolls the incoming class and plays each fixed
matchup on the next Division I schedule with the detailed engine. It uses
box scores and counts players with at least ten appearances. The minutes
share includes every player. Development, injuries, dynamic tournament
pairings and manual coaching changes are outside this isolated test.

### Development run on the 2027 schedule

Each seed resolved 5,409 games. Counts use the thresholds above. The
opening snapshot reflects a different point in the season and includes
players without ten appearances, so comparisons are approximate.

| Seed | Freshmen | Minutes share | 15+ MPG | 25+ MPG | 30+ MPG | 5+ PPG | 10+ PPG | 15+ PPG |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 42 | 1,287 | 17.2% | 374 | 78 | 33 | 278 | 90 | 32 |
| 905 | 1,287 | 17.5% | 371 | 86 | 42 | 303 | 114 | 48 |
| 8675309 | 1,293 | 16.7% | 351 | 81 | 28 | 271 | 101 | 46 |

Three-star freshmen scored 4.5–4.8 points per appearance, four-stars
8.5–10.3 and five-stars 14.7–16.8. These are pooled points divided by
appearances within each seed. The game still has fewer 5+ PPG contributors
and more 15+ PPG scorers than the snapshot. Recheck that gap over a full
season with development and injuries before tightening those bands.

After roster turnover the automatic plan considers stamina, experience
and ability across all eligible positions. It distributes an extra stint
among backups before filling remaining gaps. First-year usage leaves room
for the engine's separate shot creation effect. Returning freshmen receive
more responsibility as sophomores. No box score has a scoring quota.

## Funding

Collectives fund 37.5% more while the dollar reserves stay fixed. This yields
about 45–46% more uncommitted recruiting capacity across program tiers.
Established dynasties keep their current budget until the next rollover,
when a one-time contribution funds the higher future allocations.
Reservations, guaranteed terms and the 50% minimum remain in force.
