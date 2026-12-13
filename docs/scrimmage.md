# Five-on-five scrimmage

Open a scheduled matchup, then choose **5-on-5 scrimmage** in Game preview.
The Menu button on a standard Xbox controller opens the court from this screen.
Press A to tip off. Your team wears white. Regulation is two 20-minute halves.
Select **10 min** before tipoff for two shorter halves. Both use the same clock
speed and five-minute overtimes. Play continues until a period after halftime
ends with one team ahead. Rematch keeps the selected length.

The game reads each program’s eligible players, planned minutes, jersey numbers,
physical attributes and school colors. The five eligible players with the most
minutes start, ordered by position and height for icon selection. A school with
fewer than five available players gets a lineup explanation. The scrimmage owns
its score in memory. It never opens a season session or writes an official result.

## Timing and possession

The [2026–27 NCAA men’s rules book](https://ncaaorg.s3.amazonaws.com/championships/sports/basketball/rules/men/PRMBB_RulesBook.pdf)
is the reference for these parts of the exhibition.

- **Periods and scoring** — Rules 1, 5 and 6. The opening tip determines initial
  control. The other team starts the second half on the possession arrow. The
  teams change baskets at halftime and keep those ends for overtime. Each
  overtime starts with a new tip. A field goal counts for two or three. A shot
  already in the air when the horn sounds can still count. A gather cannot.
  With at most 0.3 seconds left on either clock at a restart, only a tap
  could score. The automatic inbound uses a catch and cannot score there.
- **Clocks** — Rules 2-11, 5-10, 5-11 and 9. The white game clock runs through
  ordinary makes. At 59.9 seconds or less in the second half and each overtime
  it stops on a make until the inbound catch. There is no automatic break at
  2:00. Advance across midcourt in ten seconds and keep the ball in frontcourt.
  The amber shot clock starts at 30 on new possession and resets to 20 after
  a frontcourt inbound following a violation or an offensive rebound off the
  rim. It goes dark when a reset exceeds the
  time left. A block alone earns no reset.
- **Timeouts** — Rules 5-11 and 5-14. With the ball, the player can request
  time throughout the game. A coach can request it in live play in the final
  two minutes of the second half or any overtime. The non-media allotment uses
  two 30-second timeouts first, then four 75-second timeouts. Each overtime
  adds one 75-second timeout. Both clocks stop. Resume skips the wait. A
  timeout restarts the backcourt count. Pause leaves the allotment alone.

The exhibition resolves tips and inbounds automatically. Period breaks wait
for the player. There are no broadcast breaks, replay reviews, personal foul
counts, bonus free throws or opponent timeout decisions.

## Interaction inventory

The [NBA 2K26 Xbox controls guide](https://www.nba2klab.com/nba-2k26/nba2k-controls)
informed the button assignments. The prototype implements the following subset.
Connect a standard-mapped controller and press a button to wake it.

| Action | Xbox | Keyboard |
| --- | --- | --- |
| Open from Game preview | Menu | Activate 5-on-5 scrimmage |
| Choose 20 or 10 minutes per half | D-pad left or right | Select the half length button |
| Tip off, resume, start next period, rematch | A | Activate the named button |
| Move or aim a pass | Left stick | WASD or arrows |
| Sprint | RT | Shift |
| Pass, switch to a nearby defender | A | J |
| Bounce pass, hold to take a charge | B | K |
| Lob, block or rebound | Y | I |
| Select a receiver or defender | Tap RB, then A, B, X, Y or LT | Tap R, then 1–5 |
| Cancel icon selection | Tap RB again | Tap R again |
| Directional stick pass | Hold RB and move the right stick | Use movement and J |
| Shoot | Hold X or right stick down and release in green | Hold Space and release |
| Pump fake, steal | Tap X | Tap Space |
| Crossover | Right stick left or right | Q or E |
| Behind the back, step back | Flick diagonally down, or flick down | Controller only |
| Finish at the rim | Drive with RT and X or right stick up | Drive with Shift and Space |
| Hands up on defense | Right stick up | Use I to jump instead |
| Post up, guard, box out | Hold LT | F |
| Set a screen, double-team | Hold LB | H |
| Roll to the rim | Release LB after a pick | Release H |
| Player timeout during play | View | T |
| Coach timeout during play | D-pad down | V |
| Pause | Menu | Esc, P or pause button |
| Change camera in pregame or pause | D-pad up | C or Camera |
| Toggle sound in pregame or pause | View | Sound button |
| Leave from pregame, a break, pause or final | B | Back to matchup |

The narrow ring shows the intended receiver. The bright ring and jersey number
identify the controlled player. In baseline view, movement is relative to the
attacking basket. Broadcast keeps the controlled school attacking to the right.
A controller disconnect or focus loss pauses play.

## Building and reviewing the prototype

Use the repository's pinned toolchain and a staged native binding. From the
repository root run the following commands for the local macOS build.

```sh
mise exec -- npm run build
mac-queue build -- mise exec -- npm run builder:dir -w @cbb/desktop -- --config.directories.output=release/court-regulation
```

The home school supplies the venue. A compact gym seats fewer than 7,500,
a fieldhouse seats 7,500–12,499 and a bowl has an upper deck at 12,500 or more.
Program and arena IDs seed the wood finish and student section. Neutral-site
scrimmages currently use the controlled school’s building. There are no
substitutions, full officiating rules or official box scores in this mode.
Test hardware timing, vibration and reconnection independently. Simulated
button samples cover mapping logic only.
