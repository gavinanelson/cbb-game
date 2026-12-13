# Football Coach–Inspired College Basketball Product Blueprint

## Status and purpose

This document defines the target product experience for reshaping CBB Dynasty
into a dense, long-horizon college-basketball management game inspired by the
interaction philosophy of _Football Coach: College Dynasty_.

It is a product and migration blueprint, not a new source of simulation truth.
When this document conflicts with the repository authority, use the order in
[`spec.md`](spec.md): explicit product-owner decisions, the architecture
addendum, locked master-spec decisions, configurable defaults, then the
simplest compatible implementation. The authoritative visual values remain in
[`design-system.md`](design-system.md). Balance constants remain governed by
[`tuning/README.md`](tuning/README.md).

The target is not a reskin of the current UI. It is a management operating
system in which the user repeatedly scans evidence, compares alternatives,
drills into an entity, makes a constrained decision, advances the calendar,
and can revisit the resulting history years later.

## Originality and reference boundary

We are translating an interaction philosophy and implementing an original
college-basketball product. We are not copying source code, proprietary art,
logos, portraits, names, copy, fonts, team identities, screen captures, or
other protected assets from _Football Coach: College Dynasty_.

The reference contributes these abstract patterns:

- a persistent season shell;
- dense ledgers with contextual inspectors;
- calendar phases with explicit advancement;
- one-click traversal among teams, players, games, coaches, and history;
- layered public ratings, scouting uncertainty, and role fit;
- management actions that accumulate into a permanent dynasty record;
- optional automation around a deep manual simulation.

CBB Dynasty supplies its own basketball rules, fictional identity system,
player model, recruiting economics, deterministic simulation, interface
language, visual system, and implementation.

## Experience thesis

### The human

The primary player is managing a dynasty on a phone. Five minutes ago
they compared recruits, repaired a rotation after an injury, or watched a late
game. They are now trying to decide what matters before the next calendar
advance. Five minutes later they expect to have made a defensible choice and to
understand its immediate and long-term consequences. They tolerate density;
they do not tolerate hidden state, dead navigation, or ceremonial friction
between decisions.

### The job

The central verb is **manage**: understand the current world, decide where to
spend scarce attention and resources, coach or simulate the next event, and
build a program whose entire history remains inspectable.

### Intended feel

The product should feel like an arena control room joined to a recruiting
ledger: focused like a precision instrument, alive at competitive moments, and
quiet during ordinary analysis. It should not feel like a generic admin panel,
a collection of equal dashboard cards, a mobile companion app enlarged for
desktop, or a broadcast-themed skin over shallow choices.

### Domain, color world, and signature

- **Domain concepts:** possession, rotation, lineup, scouting board, calendar
  phase, selection committee, rivalry, arena, staff room, booster ledger,
  player promise, record book, bracket, game film.
- **Color world:** arena black, lacquered navy, scoreboard ivory, rim orange,
  hardwood amber, information blue, result green, danger red, ranking gold.
- **Signature:** the **broadcast matchup stage** presents the next opponent,
  live score, bracket path, or major commitment as one program-branded spine.
  The adjacent **decision/possession ribbon** always states who owns the next
  action and whether calendar advancement is safe.
- **Defaults to reject:** interchangeable KPI cards become one dominant
  route-owned work surface; a generic analytics sidebar becomes a persistent
  program-and-season command rail; decorative gradients and sports imagery
  become selective program identity at matchups and milestone moments only.

## Product principles

1. **The current decision is obvious.** Every screen answers what changed,
   what requires attention, what is optional, and what advancing will do.
2. **Comparison precedes action.** Recruiting, rotation, staffing, scheduling,
   and retention start from stable ledgers or boards, not isolated cards.
3. **Drill-down preserves context.** Opening a player or prospect does not lose
   filters, scroll position, selection, or the route that led there.
4. **Every important result is explainable.** A projection exposes causes,
   confidence, sample, and source. Hidden truth never leaks through the UI.
5. **Manual and automated play share one world.** Instant Sim, Watch, and Live
   Coach use the same Rust-authored outcome path and persistence contract.
6. **Color carries meaning.** Program colors identify entities; orange marks
   interaction; semantic colors communicate state. Color is never decoration.
7. **History is a product surface.** Results, awards, decisions, commitments,
   staff moves, and records become stable, linked historical objects.
8. **Fanfare is earned.** Normal management is restrained. Commitments,
   selection, awards, rivalry wins, classics, and championships may become
   paced reveal experiences with a skip action.
9. **Rules are configurable data.** Roster limits, calendar rules, tournament
   formats, financial constraints, transfer rules, and eligibility must not be
   hardcoded to a transient real-world season.

## Target information architecture

### Persistent application frame

On phones, keep the current program and the next decision in view. Use the
frame and dimensions below for the desktop adaptation across management routes.

```text
Command rail     Season bar: back/forward · date/phase · tools · exact advance
program/coach    Page header: title · useful context · tabs · route actions
route groups     Decision/possession ribbon: last event · blocker · next event
                 Route-owned workboard                 Optional inspector
```

The shell has four layers of context:

1. **Program context:** program mark, program name, coach, rank, record.
2. **Season context:** date, week/phase, last resolved event, next event.
3. **Route context:** page title, active route/tab, filters, selected entity.
4. **Action context:** exact advance label, blockers, required and optional
   work, simulation progress, or live-game decision window.

Back and forward navigate local entity history. A user should be able to move
from a box score to a player, to that player's former program, to a historical
season, and back without reconstructing the path.

### Navigation groups and routes

```text
HOME
  /dashboard                         Week / Next Event Dashboard
  /inbox                             Inbox & League News
  /recruiting                        Recruiting Board
  /live                              Current Live Game or latest game

TEAM MANAGEMENT
  /team                              My Team
  /rotation                          Rotations & Lineups
  /game-plan                         Game Plan
  /practice                          Practice & Development
  /schemes                           Schemes & Playbook
  /staff                             Staff
  /retention                         NIL, Agreements & Retention

PROGRAM
  /program                           Program Overview
  /program/facilities                Facilities
  /program/finances                  Finances & Boosters
  /program/schedule                  Schedule

LEAGUE
  /league                            League Overview
  /league/scores                     Scores
  /league/standings                  Standings
  /league/rankings                   Rankings
  /league/statistics                 Statistics
  /league/tournament                 National Tournament
  /league/history                    History
  /league/leaderboards               Leaderboards

SYSTEM
  /settings                          Save, rules, accessibility, packs, editors
```

Entity routes remain addressable even when entered from an inspector:

```text
/programs/:programId/{summary,schedule,roster,staff,school,history}
/players/:playerId/{overview,stats,game-log,attributes,career}
/coaches/:coachId/{overview,skills,contract,career}
/games/:gameId/{live,summary,impact,play-by-play,box-score}
/prospects/:prospectId/{overview,scouting,fit,recruitment,agreement,timeline}
```

Stable IDs, not display names, own navigation and persistence. Program marks
fall back to a validated monogram when an asset is unavailable.

## Core operating loops

### Weekly and next-event loop

Basketball has multiple games in many weeks, so the primary progression unit
is **Next Event**, while weekly attention budgets and summaries remain visible.

1. **Orient.** Dashboard shows the last result, next opponent/event, program
   pulse, inbox, rankings, and exact advancement state.
2. **Resolve required work.** Eligibility, agreements, signing checkpoints,
   roster legality, incomplete rotation, or other authoritative blockers must
   be completed before advance.
3. **Allocate weekly attention.** Scout, contact, visit, practice, development,
   retention, and staff tasks consume their owned budgets.
4. **Prepare for the next game.** Read opponent tendencies; set practice focus,
   rotation, game plan, and situational lineups.
5. **Play, watch, or simulate.** All three modes invoke the same authoritative
   Rust engine. Live Coach advances to meaningful decision windows and returns
   immutable event batches.
6. **Review.** Box score, impact sequence, injuries, morale, chemistry,
   standings, rankings, promises, and recruiting updates explain what changed.
7. **Advance explicitly.** The action names the result: “Simulate Harbor
   State,” “Advance to Jan 25,” or “Resolve signing day.” It never says only
   “Continue.”

The dashboard checklist distinguishes **required**, **recommended**, and
**optional** work. Optional work may warn but cannot silently become a blocker.
Advancing past a playable game requires a confirmation with a clear Play Game
alternative.

### Annual loop

Exact dates and rules come from the active rules pack. The experience groups
them into stable phases:

| Phase                 | Core work                                                                                       | Milestone surface                                   |
| --------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Postseason close      | Year summary, coach evaluation, promise results, records, awards                                | Season ledger and AD/program evaluation             |
| Staff market          | Coach progression, contracts, hiring, departures, career offers                                 | Coach carousel and staff-change table               |
| Departures            | Graduation, eligibility, draft decisions, retention, transfer intentions                        | Player decision queue with reasons and consequences |
| Portal and recruiting | Transfer, JUCO, international, and high-school pursuit; agreements; signing checkpoints         | Recruiting board, class plan, signing ledger        |
| Program planning      | Budget close, boosters, facilities, future compensation capacity, scheduling, rules-pack events | Program investment ledger                           |
| Development           | Progression review, training plans, recovery, role conversations, chemistry reset/continuity    | Development change table                            |
| Preseason             | System install, rotation, staff responsibilities, expectations, exhibitions                     | Readiness board and season preview                  |
| Regular season        | Repeated next-event loop, recruiting, practice, game management                                 | Dashboard, game, news, rankings                     |
| Conference postseason | Conference tournament and automatic qualification                                               | Conference bracket                                  |
| National postseason   | Selection, national tournament, awards, championship                                            | Selection show, bracket, award reveals              |

The end of every phase emits durable facts before entering the next phase. A
phase screen is not complete until the resulting state survives save/load and
historical links resolve.

## Page-by-page basketball translation

| Page                        | Question answered                                                | Dominant work surface                                        | Key actions and secondary context                                                                                 |
| --------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| Week / Next Event Dashboard | What matters now, and is it safe to advance?                     | Program hero, broadcast matchup stage, checklist             | Play/simulate, resolve blocker, recent result, program pulse, news, rankings, top performers                      |
| Inbox & League News         | What changed in my program and the wider world?                  | Prioritized message/news ledger                              | Filter by program/conference/league; open linked entities; generated recap states its factual sources             |
| Recruiting Board            | Who should I pursue and where is my scarce attention best spent? | Filterable prospect table plus fixed inspector               | Scout, allocate attention, schedule visit, set contingency, open class plan, begin agreement workflow             |
| My Team                     | What is the hierarchy and which player needs action?             | Grouped roster ledger plus player inspector                  | Sort/filter, set role, open profile, inspect morale/chemistry/medical/agreement/draft/transfer state              |
| Rotations & Lineups         | Who plays, with whom, when, and for how long?                    | 200-minute allocation ledger                                 | Exact minutes, auto-balance preview, lineup presets, game-flow timeline, constraint and consequence inspector     |
| Game Plan                   | How will this roster attack this opponent?                       | Opponent comparison and tactical plan                        | Pace, shot profile, offensive identity, defensive coverage, pressure, rebounding, transition, matchup assignments |
| Practice & Development      | What should improve before the next event and over the season?   | Focus allocation and development plan                        | Opponent practice focus, individual development, recovery, staff delegation, projected gain with confidence       |
| Schemes & Playbook          | Which reusable actions express the team's identity?              | Searchable half-court diagram library                        | Favorite, filter, assign situations, preview fit; no decorative card gallery detached from decisions              |
| Staff                       | Who owns each responsibility and how well do the staff fit?      | Staff hierarchy and responsibility ledger                    | Hire, contract, delegate, inspect scheme/development/recruiting fit, open career                                  |
| NIL, Agreements & Retention | Which promises and financial commitments are active or at risk?  | Player agreement and promise ledger                          | Institutional guarantee, collective/booster guarantee, endorsement opportunity, retention action, audit history   |
| Program Overview            | What kind of program am I building?                              | Program identity and multi-year trend board                  | Prestige, fanbase, expectations, recent seasons, recruiting, draft outcomes, rival, conference context            |
| Facilities                  | Where should long-term investment go?                            | Upgrade ledger with cost, maintenance, and effect            | Arena, training, medical, academics, campus life, marketing; compare current and next level                       |
| Finances & Boosters         | What money is committed, available, or conditional?              | Auditable economy ledger                                     | Staff costs, guarantees, maintenance, donor objectives, collective capacity, future-year commitments              |
| Schedule                    | What is the competitive path and what can still change?          | Season ledger/calendar                                       | Filter game types, open matchup/game, negotiate configurable nonconference arrangements when rules allow          |
| League Overview             | What is happening across the universe?                           | Conference and national pulse                                | Leaders, major results, storylines, conference links, upcoming ranked games                                       |
| Scores                      | What happened on a date or week?                                 | Compact all-game scoreboard ledger                           | Date/week filter, conference filter, open game, watch eligible unresolved game                                    |
| Standings                   | Who controls conference races?                                   | Conference tables with tiebreak context                      | Division/group selector when configured, tournament qualification explanation                                     |
| Rankings                    | How are teams evaluated and moving?                              | Poll/committee table and résumé inspector                    | Open team, compare résumé, inspect movement and published rationale                                               |
| Statistics                  | Who is performing, and in what context?                          | Player/team data grid                                        | Traditional/advanced splits, filters, column chooser, density, export, profile and game links                     |
| National Tournament         | What is the postseason path?                                     | Bracket                                                      | Selection reveal, bubble/resumé context, open game/team, simulate/play next owned game                            |
| History                     | What happened in every prior season?                             | Season-by-season league ledger                               | Champions, awards, top teams, conference winners, class results, coach changes, durable entity links              |
| Leaderboards                | Which performances are exceptional?                              | Searchable record/classic ledgers                            | Game/season/career/program/coach records, Certified Classic-style excitement ranking, open source event           |
| Live Game                   | What is happening and where can coaching change the future?      | Scoreboard, court gamecast, play-by-play                     | Decision-window tactics, substitutions, timeout, simulate to next window, box score and win context               |
| Game Summary                | Why did this result happen?                                      | Score progression, comparison, win-probability and box score | Impact possessions, player leaders, tactical splits, injuries, records, linked players and teams                  |
| Player Profile              | Who is this person, what changed, and what do they need?         | Identity plus coach read and season arc                      | Stats, game log, attributes/ranges, development, morale, chemistry, agreement, draft/transfer outlook, career     |
| Program / Opponent Profile  | What is this program now and across history?                     | Program header and selected tab                              | Summary, schedule, roster, staff, school, history, matchup history, records                                       |

## Ratings, scouting, and development philosophy

### Authoritative player model

CBB Dynasty keeps its repository-owned compact model rather than importing the
reference game's 125-point scale or football-specific formulas.

- The authoritative rating range is **25–99**.
- The 15 attributes are finishing, midrange, three-point, free throw, ball
  handling, passing, perimeter defense, interior defense, offensive
  rebounding, defensive rebounding, speed, strength, athleticism, stamina, and
  basketball IQ.
- Tendencies are separate from ability. A high three-point rating does not by
  itself make a player attempt more threes.
- Five personality dimensions, morale, leadership, promises, and pair
  familiarity are separate from basketball ability.
- Overall rating is presentation and sorting data. The possession engine uses
  the underlying attributes and authored context; it does not consume OVR as a
  hidden universal boost.
- If role scores are shown, they are labeled presentation composites with
  visible weighting/source metadata. They cannot become a second simulation
  model in TypeScript.

The useful lesson from the reference is the layering, not its numbers: current
ability, future outlook, public reputation, durability/readiness, role, and
scouting confidence answer different questions and must not collapse into one
badge.

### Public and staff-facing layers

| Layer                      | Purpose                                        | Visibility rule                                                                |
| -------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------ |
| Public composite rank      | Shared market reputation for a recruit         | One public ranking, stable source and date                                     |
| Staff attribute range      | What this staff currently believes             | Always contains current authored belief range; width reflects scouting quality |
| Confidence                 | Reliability of the staff read                  | Shown with source and last update; never a disguised truth meter               |
| Overall / role projection  | Fast roster and board comparison               | Derived presentation value; explainable and not a possession input             |
| Potential range            | Staff belief about development ceiling/outlook | Range plus confidence; true ceiling remains hidden                             |
| Readiness / medical status | Availability and workload risk                 | Text reason plus status; color is secondary                                    |
| Archetype / role           | Interpretable basketball identity              | Derived from known evidence and allowed to change as evidence changes          |

Scouting may narrow ranges and revise a belief. It never changes player truth.
The UI records the prior range, new range, source, and revision direction so a
user can understand why their board changed without seeing hidden values.

### Development

Development is an authored Rust system with deterministic randomness. The UI
should explain the modeled inputs—potential, development plan, staff, minutes,
facilities, age/class, health, personality, and any applicable rules—without
inventing a guaranteed outcome. Projections show a range and confidence.

Focused work has opportunity cost and diminishing returns. Minutes help
development but do not justify playing a prospect regardless of team context.
Facilities and staff matter over multiple seasons. Chemistry remains a narrow
coordination effect and cannot replace talent.

## Recruiting model

### Board and inspector

The recurring recruiting view uses a 58/42 board-to-inspector split at the
locked viewport. The left side owns comparison; the right side owns the
selected prospect and actions.

Board filters include position, class/source, public rank, archetype, staff
range, potential range, confidence, geography, academic/eligibility state,
recruitment stage, relationship direction, agreement state, target status, and
roster need. Search, filter count, column chooser, density, and keyboard grid
navigation are persistent.

The inspector uses stable tabs:

1. **Overview:** identity, measurements, public ranking, coach read, roster fit.
2. **Scouting:** ranges, confidence, evidence sources, revisions, unknowns.
3. **School Fit:** prospect priorities, program strengths/weaknesses, role and
   path to minutes, geography, academics, relationships.
4. **Recruitment:** current stage, relationship movement, attention history,
   contacts, visits, competing programs, contingencies.
5. **Agreement:** institutional, collective/booster, endorsement, term, clauses,
   affordability, future commitments, authority and blockers.
6. **Timeline:** immutable contacts, changes, visits, commitments, flips,
   signing, enrollment, and later career links.

### Recruitment loop

1. Define class needs from eligibility, agreements, departures, role balance,
   and future depth.
2. Build a target board and contingencies; the interface does not imply that
   every prospect can be pursued equally.
3. Allocate finite weekly attention among scouting, contact, relationship, and
   visit preparation.
4. Compare the prospect's changing priorities with program evidence. Fit is a
   causal explanation, not a magic scheme bonus.
5. Schedule visits around actual home games/events and expose their expected
   advantages and risks.
6. Begin financial/contractual actions only through the authoritative economy
   ledger. A disabled action names the missing authority; a preview does not
   mutate state.
7. Support soft and firm commitments, continued pursuit, reason-based flips,
   and normal signing lock as specified by the product contract.
8. At each checkpoint, show commitments, open needs, future obligations,
   contingencies, and the exact effect of advancing.

High-school, transfer, junior-college, and international prospects use the
same interaction grammar but different evidence and decision weights. Transfer
evaluation emphasizes known production, immediate role, agreement obligations,
buyouts/clauses, and eligibility. High-school evaluation tolerates wider
uncertainty and longer development horizons.

## Roster and rotation model

### Roster

The default My Team surface is a hierarchy ledger grouped by starters,
rotation, reserves, and unavailable players. The minimum comparison columns are
POS, PLAYER, CLASS, OVR, ROLE, MIN, MORALE, CHEM, NIL/AGREEMENT, and STATUS.
Only one context-specific status should dominate a row; deeper details belong
in the inspector.

Selecting a player updates rotation emphasis and a right-side coach-read
inspector without navigating. The full profile remains addressable. A Depth
view reorganizes the same roster into PG/SG/SF/PF/C lanes to reveal succession,
thin positions, and recruiting needs.

### Rotation

The default weekly editor is the **minute allocation ledger** recommended in
[`management-ux-concepts.md`](management-ux-concepts.md). It enforces the
authoritative **200-minute** team constraint and supports exact entry,
increment/decrement, lock, and an atomic auto-balance preview that names minute
donors and recipients.

Two expert views share the same underlying rotation command:

- **Game Flow:** five position tracks across a 40-minute regulation clock show
  substitution timing, shared floor time, rest windows, and the closing unit.
- **Lineup Groups:** named situational lineups—starters, closing, offense,
  defense, press break, small, big—express coaching intent and derive expected
  player minutes.

Every edit previews legality, fatigue, positional coverage, morale/role effect,
chemistry/familiarity, and affected top lineups. No change is authoritative
until the owned command succeeds. Auto-set, drag/resize, and lineup projections
must not imply support before their workflows and accessibility contracts are
complete.

## Game-plan, practice, and playbook model

The game-plan page is an opponent-specific strategy board, not a collection of
generic sliders. It compares the user's roster/identity with opponent evidence
and groups decisions by causal area:

- **Tempo and transition:** desired pace, early offense, press break, floor
  balance, transition defense.
- **Shot profile and creation:** rim/midrange/three emphasis, primary creators,
  post usage, off-ball action, offensive rebounding commitment.
- **Ball security:** handling responsibility, pressure response, risk appetite.
- **Defense:** base coverage, switching, help, ball pressure, denial, post
  treatment, screen treatment, zone/man usage.
- **Possession finish:** defensive rebounding, foul discipline, late-clock and
  end-game rules.
- **Matchups and situations:** assignments, foul-trouble fallback, closing
  lineups, timeout priorities.

Each control shows its tradeoff and which authoritative inputs it changes.
There are no hidden shooting boosts, scripted losses, or decorative “system
fit” multipliers.

Practice has two horizons:

- **Next-event focus:** opponent preparation with a bounded, explainable game
  effect where the simulation model supports it.
- **Development plan:** individual or group focus, recovery, workload, and
  delegation with projected ranges and opportunity cost.

The playbook is a searchable library of original half-court SVG diagrams and
metadata. Filters include action family, alignment, personnel, situation,
clock, and favorite. It covers half-court offense, transition, baseline and
sideline out-of-bounds, press breaks, end-game actions, and defensive calls.
Diagrams support decisions; they are not a substitute for the game-plan model.

## Live game and result model

The live screen uses one full-width scoreboard banner and three route-owned
columns:

1. play-by-play and meaningful decision history;
2. court gamecast, score flow, and team/player statistics;
3. on-floor players, fouls, fatigue, tactics, substitutions, and win context.

Bottom controls select Live Coach actions or advance to the next decision
window. React may animate Rust-provided event batches; it cannot resolve,
reroll, or persist individual possessions. Past events are immutable. A user
command deterministically changes only the future path.

The game summary reconciles final score, period scoring, possession count,
traditional box score, advanced team context, impact possessions, win
probability, tactical splits, injuries, records, and historical links. A
“classic” score may rank game excitement and importance, but its formula and
inputs must be original, data-driven, explainable, and versioned.

## Statistics, news, and history model

### Statistics

Statistics are a linked league database, not a detached report. Player and
team grids support season/career, game logs, splits, conference, class,
position, minimum sample, traditional/advanced columns, column chooser,
density, export, and direct entity navigation. Units and samples remain
visible. Operational numbers use tabular numerals.

Record books cover game, season, career, program, conference, tournament, and
league scopes. A record links to the player/team/game/season that produced it.

### News

Inbox items are actionable program facts. League news provides national and
conference views, ranked-game previews, result recaps, recruiting and staff
movement, awards, and records. Generated stories must be fact-grounded and
expose their source events; they cannot invent quotes or causal claims.

### History

Every completed season retains:

- champion and tournament bracket;
- conference champions and standings;
- final rankings and résumés where applicable;
- player and coach awards;
- statistical leaders and records;
- recruiting class and transfer outcomes;
- coach/staff changes and career timelines;
- program prestige/facility/financial milestones;
- complete user and AI program seasons;
- retained game summaries/logs according to configured policy.

Team history includes year-by-year results, charts, ring/hall honors, school
attributes, matchup history, record book, roster, staff, and schedule. Player
history includes teams, games, stats, awards, agreements where appropriate,
draft/transfer decisions, and career. Historical screens always resolve the
rules/version context under which a result occurred.

## UI tokens and layout measurements

The following values summarize the authoritative Arena Night system in
[`design-system.md`](design-system.md). That document remains the source of
truth if values change.

### Color tokens

| Token                 | Value     | Role                                         |
| --------------------- | --------- | -------------------------------------------- |
| `--surface-app`       | `#030912` | App canvas                                   |
| `--surface-shell`     | `#06101A` | Command rail and persistent shell            |
| `--surface-main`      | `#081522` | Main workboard                               |
| `--surface-elevated`  | `#0D1E2C` | Cards, inspectors, drawers                   |
| `--surface-secondary` | `#112636` | Nested controls and panels                   |
| `--surface-hover`     | `#172F41` | Hover/emphasized secondary surface           |
| `--text-primary`      | `#F5F7F9` | Primary text                                 |
| `--text-secondary`    | `#A8B5C2` | Supporting text                              |
| `--text-tertiary`     | `#728497` | Metadata and disabled context                |
| `--interactive`       | `#F36A1F` | Active route, primary action, selection edge |
| success               | `#45BF83` | Completed/positive state                     |
| danger                | `#E26964` | Error, risk, blocking failure                |
| information           | `#5CA6D1` | Progress and information                     |
| warning/ranking       | `#DFB857` | Warning, rank, milestone                     |

Ordinary surfaces use color shifts and 1px rules. Selective low-contrast
gradients are limited to program heroes, matchup spines, and the
decision/possession ribbon. Deep shadow is limited to modals and overlay
inspectors.

### Typography

- Barlow Condensed 600/700: route headings, scores, clocks, records, major
  ranks only.
- Archivo Variable 400–750: navigation, controls, prose, tables, and ordinary
  numeric data.
- IBM Plex Mono 400/500/600: stable IDs, seeds, logs, and true diagnostic data
  only.
- Operational text never drops below 13px to manufacture density.
- Core scale: 13px metadata, 15px body, 18px card title, 34–42px route title,
  28–44px major score/rank.
- Columnar numbers use `font-variant-numeric: tabular-nums`.

### Geometry

| Token / measure                     |                                              Value |
| ----------------------------------- | -------------------------------------------------: |
| Locked reference viewport           |                                       1680 × 909px |
| Command rail                        | 204px; collapses to 64px at compact desktop widths |
| Season strip                        |                                               58px |
| Decision/possession ribbon          |                                               40px |
| Standard inspector                  |                                              330px |
| Workboard gutter                    |                                               16px |
| Spacing scale                       |                         4, 8, 12, 16, 24, 32, 48px |
| Control / panel / hero radius       |                                       6 / 9 / 12px |
| Compact / default / comfortable row |                                     38 / 42 / 48px |
| Standard / large control height     |                                          32 / 40px |
| Fast / state motion                 |                                        100 / 160ms |

The original reference often uses a wider rail at 1920×1080; CBB Dynasty does
not import that geometry. The repository's 204px rail and full-bleed workboard
are the target.

### Interaction and state contract

- Every control has default, hover, active, focus, disabled, loading, error,
  and completion behavior as applicable.
- Focus uses a visible 2px orange outline/halo and never relies on selected
  state.
- Tables support keyboard grid navigation; inspectors restore focus to the
  originating row/control.
- `/` focuses the route search/filter. `Ctrl/Cmd+K` opens global search. `A`
  opens the phase-aware advance menu but never skips a blocker or confirmation.
- Reduced motion removes chart drawing, tweening, and animated scrolling while
  preserving state order and text progress.
- Known page titles, filters, and column geometry remain during loading.
- Empty and error states name the object, cause, unchanged state, and next
  useful action.
- Normal pages do not use a bottom navigation bar, all-canvas UI, dead links,
  oversized pill cards, floating glass panels, or decorative sports imagery.

## Migration plan

Migration changes the product shell and workflows incrementally without
creating a second simulation engine, breaking save compatibility, or implying
unsupported authority.

| Phase                                 | Scope                                                                                                                                                                     | Acceptance gate                                                                                                                  |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 0. Contract inventory                 | Map current routes, view models, commands, blockers, persistence ownership, and feature flags to this blueprint                                                           | Every displayed action names its authoritative owner; gaps are explicit previews, not mock mutations                             |
| 1. Application frame                  | Install the 204px rail, 58px season bar, page header, decision ribbon, local back/forward history, exact advance action                                                   | All primary routes navigate; route focus and blockers are accessible; no dead destinations                                       |
| 2. Dashboard and entity traversal     | Replace the current opening with the next-event dashboard; establish stable team/player/game/program headers and linked inspectors                                        | First viewport answers opponent, required attention, recent change, program state, and advance safety                            |
| 3. Core ledgers                       | Standardize DataGrid, filters, density, selection, inspector, year/team selectors, loading/empty/error states across roster, schedule, scores, standings, rankings, stats | Selection and filters persist through drill-down/back; stable-ID links survive save/load                                         |
| 4. Team management                    | Ship My Team hierarchy ledger, 200-minute Rotation A, player inspector, opponent-specific game plan, practice/development, original SVG playbook                          | Rotation commands validate atomically; UI projections come from authoritative contracts; no TypeScript outcome logic             |
| 5. Recruiting and retention           | Ship weekly board/class plan, scouting ranges/confidence/revisions, visits, commitments, agreements, retention, transfer/JUCO/international variants                      | Hidden truth never leaks; economy mutations are ledger-owned; soft/firm commitment and checkpoint state persist                  |
| 6. Live game and results              | Recompose scoreboard, court gamecast, event history, coaching controls, substitutions, box score, impact and postgame explanation                                         | Instant/Watch/Live reconcile to the same Rust result; past events are immutable; decision-window commands are deterministic      |
| 7. Program, career, and annual phases | Staff, coach evaluation/carousel, facilities, finances/boosters, scheduling, departures, portal, signing, selection, awards                                               | Each phase has explicit blockers, exact advancement, transactional persistence, and historical output                            |
| 8. History and world memory           | League/program/player/coach/game histories, records, leaderboards, brackets, recruiting classes, fact-grounded news                                                       | Multi-season links resolve by stable ID; rules/version context is retained; configured log retention is honored                  |
| 9. Removal and polish                 | Remove superseded screens/components/preview data, complete accessibility, performance, packaging, and visual verification                                                | No duplicate route or second visual system remains; 1680×909 reference captures pass; all targeted workflows complete end to end |

### Migration rules

- Reuse authoritative commands and view models where behavior is correct;
  replace their presentation and route composition rather than cloning logic.
- Add coarse versioned contracts when a page lacks needed evidence. Do not
  calculate authoritative probabilities, recruiting outcomes, or game results
  in React.
- Place unfinished surfaces behind honest feature flags or structured previews.
  Disabled controls state the missing dependency.
- Keep each phase vertically complete: command, deterministic test, persisted
  result, UI explanation, loading/error states, keyboard behavior, and visual
  verification.
- Delete superseded UI only after its replacement passes the same end-to-end
  workflow and save/load gate.
- Measure renderer responsiveness with the full benchmark world and dense
  tables; virtualization must preserve accessibility and selection context.

## Definition of the target experience

The migration is successful when a player can start from the dashboard, identify
the next meaningful decision, compare evidence in a ledger, inspect the people
and programs involved, commit an authoritative action, play/watch/simulate the
next event, understand the result, advance safely, and revisit the entire chain
years later—without leaving the persistent program-and-season context.

A successful screen should still be identifiable as a college-basketball
dynasty tool if all product names are removed. Its structure should be shaped
by rotations, possessions, recruiting classes, agreements, arenas, rankings,
brackets, records, and calendar phases rather than generic dashboard patterns.

## Reference sources

### Primary and developer-authored

- [Official Steam product page](https://store.steampowered.com/app/2151290/Football_Coach_College_Dynasty/): official feature scope and positioning.
- [Developer AMA](https://www.reddit.com/r/CFB/comments/15ssp9p/hi_rcfb_im_the_developer_of_football_coach/): management-first audience, text-based play, recruiting, development, season and offseason philosophy.
- [Developer roadmap and mechanics FAQ](https://www.reddit.com/r/FootballCoach/comments/znzdqz/football_coach_college_dynasty_roadmap_and_faq/): ratings, development factors, practice, school level, records, depth control, Recruiting 2.0, and customization.
- [Coordinator-mode release](https://steamcommunity.com/gid/103582791472480038/announcements/detail/525345718526804888): role-scoped control, expectations, recruiting responsibility, and coach-carousel flow.
- [Official screenshot gallery](https://steamdb.info/app/2151290/screenshots/): current application shell, dashboard, recruiting, game, history, program, bracket, and ceremony references.

Selected official screenshots:

- [Weekly dashboard](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2151290/ss_170730a5dd0c36e09e3da962920babc70be5539e.1920x1080.jpg)
- [Live game and play calling](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2151290/ss_9e14276b865d65470a4a37f46d90db899c7bb41e.1920x1080.jpg)
- [Recruit scouting inspector](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2151290/ss_d3c157e8cd29925bf0e20542c1cf0368db147b3b.1920x1080.jpg)
- [Recruit-priority comparison](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2151290/ss_98efedf39f826c9c457392d51447fedd718236e2.1920x1080.jpg)
- [Program attributes and investment](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2151290/ss_29f75fc8ff3ef15bb43571330c3d0e593df3e518.1920x1080.jpg)
- [Team history](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2151290/ss_ea3a1b0cefc3c145ee39e1682ba50d53b03dbfc3.1920x1080.jpg)
- [National bracket](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2151290/ss_9875f86cad8f166ed8a1d57f1f3a0be5cf8e5f69.1920x1080.jpg)
- [League history](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2151290/ss_967a5f763db0ce889a095984163cc30519305535.1920x1080.jpg)

### Community-authored workflow references

These sources are useful descriptions of player workflow and strategy, not
authoritative statements of implementation:

- [FC:CD Full Guide](https://steamcommunity.com/sharedfiles/filedetails/?id=3431824694): phase-by-phase preseason, season, postseason, recruiting, staff, school, and schedule loop.
- [A Guide to Recruiting](https://steamcommunity.com/sharedfiles/filedetails/?id=2908081699): target-board filtering, scouting, resource allocation, visits, and contingency management.
- [FC:CD Player's Guide](https://steamcommunity.com/sharedfiles/filedetails/?id=3386721954): coach attributes/archetypes, scheme fit, player archetypes, and management vocabulary.
