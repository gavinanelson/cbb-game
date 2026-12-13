# 2026–27 Division I regular season

The game loads this offline snapshot only for the Division I ruleset.
The source was the [ESPN schedule feed for each program](https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/teams/2/schedule?season=2027)
on December 12, 2026. Replace the team number in the example URL to inspect
another school. The snapshot contains game dates, participants, venues by
type and event names. It contains no final scores.

## Coverage

The 365 team feeds contained 6,075 distinct events after deduplication by
event ID. Of those, 601 involved a team outside the 365-school universe
(385 distinct opponents), two were canceled and three postponed. That leaves
5,469 games. The [Sun Bowl organizers](https://www.weststarbank.com/weststar-don-haskins-sun-bowl-invitational)
also confirmed two games for December 21, the consolation game and final.
With those additions the game has 5,409 known pairings and 62 conditional
games, for a total of 5,471.
Conference games range from 14 to 22 per member. Auburn and Alabama play
January 30 in Tuscaloosa and March 6 in Auburn.

The source omits some future pairings. Games against lower divisions,
postponements without a confirmed replacement and unannounced matchups
are absent. Later seasons reuse the 2026–27 dates and opponents and reverse
conference host duties every other year. A neutral game uses the nominal
home team's arena ID for storage and the neutral venue flag for simulation.

## File format

Each TSV row holds the day of the season (November 1 is 160), event number,
home entrant, away entrant, competition code, and optionally an event label.
Dates use the Eastern game day with late-night western games on their venue
date. The codes are H for a nonconference home game, N for a neutral game,
C for a conference home game and CN for a neutral conference game. A team
number after N identifies a campus host with home advantage if it qualifies
for that slot.

A numeric entrant is a team ID. W and L identify the winner or loser of an
earlier event. For example, the winners of 401920512 and 401909787 meet in
the Players Era 8 semifinal. Their losers meet in the consolation semifinal.
The save gains each pairing only when both results exist. This also applies
to the two Players Era 16 bracket winners who play for the event title.

The conditional games cover Players Era 8 and 16, Maui, Paradise Jam,
the 410 Invitational, Cancun, Baha Mar, the four-team Acrisure brackets,
the [Battle 4 Atlantis championship bracket](https://godeacs.com/news/2026/8/31/mens-basketball-to-face-mississippi-state-in-2026-battle-4-atlantis-opener),
the Rady Children's Invitational, and the Sun Bowl. Two local slot
IDs, `sunbowl01` and `sunbowl02`, represent the two extra games.

The [Big 5 Classic](https://drexeldragons.com/news/2026/8/25/mens-basketball-2026-27-mens-basketball-big-5-schedule-announced)
uses two pods of three teams each. P1, P2 and P3 select a pod's first,
second and third finishers from the three listed campus games by wins, then
point differential. Equal margins after a three-way tie use program ID for
a deterministic draw. Other events retain published pairings, including the
[Atlantis Signature Series](https://virginiasports.com/news/2026/09/07/mens-basketball-releases-2026-27-non-conference-schedule),
[Fort Myers](https://purduesports.com/news/2026/05/21/purdue-to-face-depaul-oklahoma-in-2026-fort-myers-tip-off)
and the [ESPN Events Invitational](https://espnpressroom.com/press-release/espn-events-announces-2026-27-college-basketball-schedule/).

## Reconciliation

- The [Prairie View A&M](https://pvpanthers.com/sports/mens-basketball/schedule/2026-27?grid=true),
  [Texas Southern](https://tsusports.com/sports/mens-basketball/schedule/2026-27?grid=true)
  and [Jackson State](https://gojsutigers.com/sports/mens-basketball/schedule/2026-27?grid=true)
  schedules resolve overlapping SWAC games. Arkansas–Pine Bluff visits
  Texas Southern on February 18 and Prairie View on February 20. Texas
  Southern visits Alcorn on February 25 and Prairie View visits Alcorn on
  February 27. The redundant Jackson State at Mississippi Valley State slot
  on March 6 supplies the missing February 18 slot.
- Invitational rounds, the [Tobacco Road Classic](https://goheels.com/news/2026/8/19/tar-heels-wolfpack-to-play-non-conference-mens-basketball-game-in-greensboro) and [Pepperdine at
  LMU](https://pepperdinewaves.com/news/2026/10/1/mens-basketball-announces-2026-27-non-conference-schedule)
  on December 29 are nonconference games even when both teams belong
  to the same league. The two Sunflower Showdown games count in the Big 12.
