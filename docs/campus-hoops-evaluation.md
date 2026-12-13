# What makes another season worth playing?

The useful design lesson from Campus Hoops is control over time. A coach
might want to skip November, spend ten minutes on one possession in March,
then look back at how the same players grew over four seasons. The game
needs to remember what happened at all three speeds.

This evaluation uses the [developer's feature description and player
reviews](https://apps.apple.com/us/app/campus-hoops-basketball-coach/id6761870135)
and [published update history](https://apps.apple.com/us/app/campus-hoops-basketball-coach/id6761870135?platform=watch).
It is a public-source comparison against CBB Dynasty's renderer, native
game transactions and saved records. I haven't played a private build of
Campus Hoops or inspected its simulation. Comments about recruiting
uncertainty and player development are individual player reports. They
suggest questions to test here, without establishing how either engine works.

## A five-minute phone session

The reference lets coaches change speed and follow the action in detail.
A fixed speed still asks the player to predict which game will matter.
In CBB Dynasty a coach can choose the next loss, a short block of games,
a particular opponent, the postseason or season review. The interesting
part of simming to a rivalry game is arriving *before* it tips off.
Use the exact matchup ID, even if a new invitational opponent appears.
Each intervening final uses the same Instant save path. Pausing after a
completed step gives the next launch a real calendar date to resume from.

Once at tipoff, try Watch at 8×. The close-finish pause gives a coach time
to slow down and step through a one-possession game. The six-point margin
and two-minute window are design choices for this game. Resuming inside
that window must let the clock run through the finish. A coach who wants
to make substitutions should choose Live Coach at tipoff. Watch changes
how quickly the action is revealed.

## A reason to open the box score

A final score answers who won. The next question is how. Open the
headline to see a comeback, lead changes, the leading scorer and a stretch
of baskets from the winner. The shot chart supplies timestamps and names.
A sequence of made shots does not establish an unanswered scoring run
because free throws can intervene. The recap names the field goals it
can substantiate. One useful test is to compare the same game from the
Schedule, the simulation result and History after a cold launch.

## A reason to stop simulating

The reference's updates describe commitment likelihood and automated
recruiting. The choice here is how much attention to spend on a race.
Interest, an offer, a verbal and a signing convey different information.
Show the leading rival and the gap, flag the final week and show what the
coach offered. If a target goes elsewhere, the same-position search makes
the next move immediate. A weekly score cannot support a probability or
explain a recruit's private motives.

Recruiting pauses are optional because some players are deliberately
running many seasons. The most costly failure to test is a coach enabling
protection and unknowingly losing a week of points. An unopened board,
unreadable deadline or long calendar jump should give control back before
the deadline passes. A player looking for speed can leave reminders off.

## A reason to care in March and next year

The reference's season reviews and trophy room make long careers easier
to remember. Here the useful unit of history is a season with links back
to its games. Check the tournament selection result, distinguish committee
order from seed, and find the opening opponent. Later, find that year in
My Program, look for games decided by five or less and compare the record
to the best year in the save. National answers a different question.
Which programs won titles while you were building yours?

The history pages reflect the limits of the save. National regular-season
scores are paged, so filters cover the loaded rows. CPU scores have no
detailed box. Some honors have no team identity. Keep those in National
and avoid guessing from a player's present school. Program milestones
and season highs are derived from saved results without a migration.

## What to measure next

- Give a tester a future matchup and a prospect to protect. Can they reach
  the tipoff with the recruiting decision intact, without looking up a date?
- Ask someone to explain a close loss after one look at the recap. Check
  their answer against the play log before adding a new statistic.
- Follow one signing through playing time, development and graduation.
  Player reviews raise a good question about whether training changes
  production. Compare minutes, opportunities and per-possession results
  before changing player ratings or the engine.
- For a multi-year career, time how long it takes to find a former player's
  best March game. A durable player and coach career archive would need
  stable historical identities, including transfers and coaching changes.
  That is separate work from this season and program history change.
