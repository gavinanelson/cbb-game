# Division I rankings and bracketology

A coach can open Menu → League → Rankings or Tournament. Rankings links to
the tournament forecast. Select a school for its program dossier. Expand a
row for team-sheet evidence. The forecast is a snapshot of what the field
would look like today. It never plays the rest of the schedule.

## Four weekly boards

The [AP preseason poll](https://www.ap.org/news-highlights/spotlights/2026/florida-is-no-1-in-preseason-ap-top-25-mens-poll-as-duke-illini-also-receive-first-place-votes/)
is a media vote. The [opening AP and Coaches tables](https://www.espn.com/mens-college-basketball/rankings/_/week/1/year/2027/seasontype/2)
supply the separate published orders and points in the first season.
Later years reuse those historical orders as preseason baselines. The world
has no returning-roster voter survey. The two simulated polls use a smoothed
winning percentage, résumé score and power score, respectively weighted
40/40/20 for Media and 30/20/50 for Coaches. Media responds more to the
last week. Preseason influence fades to zero by game 10 or 14 respectively.
These weights are game design choices. No December roster-derived strength
enters the voting formula.

Analytics estimates power from opponents and scoring margins. Twelve
simultaneous passes shrink early samples by two neutral observations,
adjust by three points for home court, cap adjusted margins at 25, and
carry 80% of the opponent adjustment forward. Teams tied on power sort by
program ID. Résumé ranks eligible teams under the same criteria as selection.
Ties use wins, then fewer losses, then program ID. These boards can disagree
even on the same date. The simulation has no official NCAA NET feed.

### Home and saved data

- Home's `WeekDashboard.pollSchedule` and League use the same
  `weekly_poll_days` calendar. Keep reading the same four 25-entry arrays from
  `loadLeagueSnapshot().league.polls`. The keys are `media`, `coaches`,
  `analytics` and `tournamentResume`. For the Home headline use Media.
  The controlled team's absence means unranked.
- `asOfDay` remains the save day. Division I adds `publishedDay`, zero for
  preseason, then 168 (Nov 9) and every seven days through the regular
  calendar. Use season ID plus published day to detect a new edition.
  Only finals dated strictly before the publication day count. The two
  model arrays are compatibility slots until day 168. Suppress them at zero.
  Other rulesets omit the new fields and keep their own rankings.
- `rank` is one-based. `scoreBasisPoints` carries 2026 opening vote totals,
  later preseason order points, or model scores. Never compare scores
  across boards. Optional `record` and `week` are [wins, losses] through
  Sunday. `previousRank` compares the previous publication even after a
  multi-week skip. Absence means new to the top 25 or no preceding board.
  `sheet` and `priorSheet` explain changes in opponent quality, schedule
  and results. Live standings may include games played since publication.
- League memory records the observed edition once using weekly IDs. Old
  events stay intact. No save migration. An older saved poll remains until
  recalculation. Reconstructed comparisons use the current formula and
  cannot reproduce a discontinued version's votes exactly.

## Selection watch

The NCAA [describes its evaluation tools](https://www.ncaa.org/news/march-basketball/breaking-down-the-ncaa-division-i-mens-and-womens-basketball-committees-selection-criteria/)
and [December start for daily NET releases](https://www.ncaa.com/_flysystem/public-s3/files/2023-24%20Principles%20and%20Procedures_0.pdf#page=5).
The game starts projecting on Dec 1 (day 190) with completed games. This
is a product choice. Real committee members weigh evidence individually.
The weekly model boards begin earlier and are provisional.

The [expanded tournament](https://www.ncaa.org/championships/march-madness/expansion-what-to-know/)
has 32 automatic and 44 at-large berths in 2027. The lowest 12 from each
path play opening games. The [game's selection and bracket engine](../crates/sim-postseason/2026-27.md)
assigns the same seed lines for a projection as it would at reveal. Seed
lines and opening-round placement are distinct from national résumé rank.
Regions, matchups and actual bids wait for the saved bracket.

Before selection, the current Division I `loadPostseasonHistory` response
adds `tournament.projection`. It uses only available finals through the
displayed day, including attached conference finals before the next advance.
Leagues can finish out of calendar order internally. Later-dated results,
eliminations and bids are excluded. Selection replaces the projection.
Historical selections are never recomputed.

Until a conference bid is decided, the eligible leader by league winning
percentage gets the provisional bid, with résumé score then ID breaking
ties. Before league play, résumé order decides. During tournaments, only
surviving participants qualify, subject to the game's succession rule for
an ineligible champion. A surprise qualifier can displace an at-large team.
Bubble groups exclude automatic qualifiers. Movement compares the prior
Sunday's results, including changes when opponents play.

The men's quadrant upper bounds by site are 30/75/160 at home, 50/100/200
on neutral courts and 75/135/240 away. Remaining opponents are Q4.
The power board supplies the opponent order. The selection score weights
quality wins and estimated wins above bubble together at 40%, adjusted
power 20%, opponent strength 15%, loss quality 10%, road and neutral
winning percentage 10%, and league winning percentage 5%. Wins above bubble
subtracts the estimated wins of the 52nd-rated team on the same slate
from actual wins. That benchmark approximates the at-large cut before
lower-ranked automatic qualifiers. The venue-adjusted expectation curve
and the weights are estimates. No injury adjustment, future result,
real-world final score or poll position enters the calculation.

## Control inventory and preflight

| Control | Expected result |
| --- | --- |
| Phone Menu → League → Rankings / Tournament | Open the active dynasty and season |
| Media / Coaches / Analytics / Tournament résumé | Change edition view, arrow keys move focus, first model publication explained |
| Sort by rank / wins / schedule strength | Reorder rows without changing official positions |
| View bracketology / Rankings | Switch between weekly and live evidence |
| Bubble / Seed lines / All teams | Show cut line groups, 16 lines including opening entrants, or all programs |
| Results summary / How bids and movement work | Toggle team evidence or the forecast assumptions |
| Program name / Back | Open the exact school and return to the comparison |

These controls are read-only. Check the preseason, Dec 1, midseason,
conference games before and after a controlled final, and reveal on a
reopened save. Confirm all 76 unique entrants and the eight cut-line
teams. Legacy generated and fixture leagues retain their older boards.

### Season checks

Run the detailed simulation under the shared build queue with
`cargo test --profile native-dev -p sim-bindings --lib simulated_slates_keep -- --ignored --nocapture`.
It generates fresh rosters and schedules for each seed and plays the games
with the detailed engine, including newly determined invitational games.
The following preflight used revision 0dfcfb3. At each checkpoint the sum of
program wins matched the number of finals (1,355, 3,426 and 5,471 per seed).
Each field had 32 automatic and 44 at-large entrants, including 24 in the
opening round. The entries below give the national résumé position and
record of the last at-large team in and first team out.

| Save seed | Day 190, in / out | Day 242, in / out | Day 286, in / out |
| --- | --- | --- | --- |
| 42 | #62 (7–2) / #64 (7–1) | #60 (14–3) / #63 (15–5) | #66 (17–12) / #67 (20–12) |
| 2026 | #59 (8–1) / #61 (6–2) | #58 (14–4) / #60 (14–5) | #63 (19–13) / #64 (24–8) |
| 8675309 | #63 (7–1) / #66 (7–1) | #64 (14–6) / #65 (13–5) | #68 (19–13) / #69 (19–13) |

The cut shifts with the number of automatic bids above it. A better raw
record can miss the field on the rest of the résumé. These runs check
internal consistency. They do not estimate the accuracy of predictions
against human committee decisions. A separate deterministic replay covers
three season years, reverses the schedule and removes future results, and
checks that the weekly résumé order matches the same day's projection.
