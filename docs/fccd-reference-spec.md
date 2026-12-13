# Football Coach: College Dynasty reference specification

## Status

Use [the current phone design decisions](../DESIGN.md) for the interface
on both platforms. The colors, button treatments and panel examples below
describe the historical reference. The workflow and data requirements remain.

This is the evidence-backed visual and product reference for turning CBB
Dynasty into a basketball management game that follows the layout, density,
navigation model, and interaction philosophy of _Football Coach: College
Dynasty_ (FC:CD). It is intentionally more literal than a general inspiration
document. It defines what the implementation should resemble and where the
basketball adaptation must deliberately improve on the reference.

The observations were refreshed on **2026-08-03**. They primarily reflect the
public v1.6-era FC:CD presentation, not its 2022 Early Access UI.

The labels used throughout are:

- **Observed** — directly visible in an official/public screenshot or video,
  or stated by the developer.
- **Reported** — described by a player/reviewer, but not independently proven
  by the screenshot set.
- **Inferred** — a conclusion drawn from repeated observed patterns.
- **Basketball adaptation** — the required CBB Dynasty implementation, not a
  claim about FC:CD itself.

This document does not authorize copying FC:CD source code, proprietary art,
logos, portraits, written copy, or team identities. It translates the product
grammar into an original basketball game.

## Evidence base

| Source | What it establishes | Reliability and limitation |
| --- | --- | --- |
| [Official Steam store page and current screenshot gallery](https://store.steampowered.com/app/2151290/Football_Coach_College_Dynasty/) | The current shell, dashboard, team/player dossiers, live game, box score, league news, history, postseason, coaching, playbook, and ratings presentation. The official description also promises one-click access to team, player, game, coach, and historical data. | Highest-confidence public visual source. Screenshots are curated marketing examples, not an exhaustive route inventory. |
| [Official Steam announcements](https://steamcommunity.com/app/2151290/announcements/) | Current v1.6 feature behavior; coordinator responsibilities; direct play-game protection in the advance dialog; transfers in recruiting history; position-assignment UI; and saved filter/sort state added to offseason pages. | Highest-confidence behavioral source, but individual screenshots are cropped. |
| [Full Season Guide, January 2025](https://www.youtube.com/watch?v=XQnS-GrtoCs) | A continuous public walkthrough of game setup, dashboard, roster construction, game-plan install, recruiting overview, recommended targets, target priority, visits, offseason decisions, and season advancement. | Strong workflow evidence. Third-party video at 360p, so it is unsuitable for exact color measurement. |
| [Operation Sports review, February 2025](https://www.operationsports.com/football-coach-college-dynasty-review-a-sports-sim-with-training-wheels-for-better-and-worse/) | The dashboard/checklist makes weekly actions easy to learn; recruiting centers on a 40-player target list and visible top-five battle; navigation can require too many steps; recruiting filters historically reset on return. | Independent product assessment. Subjective judgments are treated as reported evidence. |
| [Steam Deck UI update coverage, January 2024](https://steamdeckhq.com/news/football-coach-college-dynasty-ui-improvements-steam-deck/) | The developer added dynamic resizing, more compact play cards, text-fit changes, consistent number display, and additional notifications for smaller screens. | Secondary reporting about an official update; useful for responsive intent, not exact breakpoints. |

High-value direct screenshot references:

- [Week Dashboard](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2151290/ss_170730a5dd0c36e09e3da962920babc70be5539e.1920x1080.jpg)
- [Team/School dossier](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2151290/ss_29f75fc8ff3ef15bb43571330c3d0e593df3e518.1920x1080.jpg)
- [Player dossier and career history](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2151290/ss_09f2588b1e0dc0e8f1bab0a9b68cc827e8f68de6.1920x1080.jpg)
- [Player game log](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2151290/ss_65c22431ac76c6e75114361edd2f6aed170341da.1920x1080.jpg)
- [Live game](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2151290/ss_9e14276b865d65470a4a37f46d90db899c7bb41e.1920x1080.jpg)
- [Game summary/box-score family](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2151290/ss_e21a01a8d575165dfedce7644940aec38a40ad55.1920x1080.jpg)
- [League news](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2151290/ss_fc80e5c6702cb682bec9b88b9d39a420846e3c0a.1920x1080.jpg)
- [League history](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2151290/ss_967a5f763db0ce889a095984163cc30519305535.1920x1080.jpg)
- [Dense, configurable leaderboard](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2151290/ss_038373ebce5db8a934623593b7ba44bf49e9e79a.1920x1080.jpg)
- [Recruit scouting dossier](https://i.imgur.com/jNaTEah.png)
- [Historical recruiting class](https://i.imgur.com/ZRWD8gC.png)

## Experience target

### The person and the job

The player is on a phone, several games or several seasons into a dynasty.
Five minutes ago they read a result, changed a rotation, or compared recruits.
Five minutes from now they expect to have made a defensible decision and moved
the calendar forward. Their primary verb is **manage**: scan, compare, drill
into an exact entity, act, advance, and later revisit the consequence.

The application should feel like a **college athletics operations console**:
dense like a stat book, calm like a staff room, and briefly theatrical only at
games, commitments, awards, and tournament milestones.

### Domain, color world, signature, and rejected defaults

- **Domain:** scoreboard, scorer's table, rotation card, recruiting board,
  game film, staff room, schedule ledger, selection committee, record book,
  arena, bracket, box score.
- **Color world:** arena black, slate equipment cases, scoreboard white,
  hardwood amber, rim orange, action blue, result green, warning red, ranking
  gold, and team colors used only for identity.
- **Signature:** a persistent season command shell plus an exact-game stage.
  The shell always shows program, season phase, current event, and next action;
  every game destination uses the same matchup header from preview through
  final box score.
- **Reject:** giant dashboard hero copy → compact route title and immediate
  work surface.
- **Reject:** six abstract “workspace” buckets → explicit, learnable
  destinations in the left rail.
- **Reject:** every section inside an outlined card → quiet canvas, one panel
  surface, dense rows, and borders only where they separate data.
- **Reject:** decorative left accent stripes → full-row affiliation tint and
  team identity mark.
- **Reject:** rating pills → the FC:CD pattern of color on the numeral or grade
  itself.

## The defining FC:CD product grammar

### What is directly observed

1. **A fixed season shell persists across almost every screen.** A left rail
   carries team/coach context and explicit navigation. A top utility bar
   carries back/forward, dashboard, inbox, current phase/game, and contextual
   league shortcuts.
2. **The Week Dashboard is the operating hub.** It combines a five-step season
   strip, program summary, last and next games, a checklist, and the one bright
   advance action. The dashboard changes by season phase rather than forcing
   every phase into the same cards.
3. **Pages are data-first.** Most route titles are about 24–28 px in the 1920 px
   screenshots; the data begins immediately. Large display type is reserved
   for ceremonies, brackets, and final-game moments.
4. **Program, player, recruit, coach, and game identity headers are reused.**
   The header owns the entity identity and the local tabs; the body owns only
   the selected view.
5. **Color has stable jobs.** Amber/orange marks active navigation and important
   links; bright green marks safe progression/simulation and success; blue
   marks utilities and information; red marks danger or loss. Team colors
   identify teams. Ratings are colored text.
6. **Dense lists remain readable through repeated grammar.** Rows repeat logo
   or face, name, compact metadata, rating, status, and a right-side action.
   Columns use tabular numbers and muted secondary lines.
7. **Important entities are traversable.** Team names, players, coaches,
   recruits, and games lead to exact detail surfaces. The official feature list
   explicitly frames historical data as reachable “with just a click.”
8. **Milestones are allowed to be theatrical.** Signing ceremonies, award
   ceremonies, playoff selection, bracket views, and final-game screens break
   the ordinary density on purpose.

### What must be improved rather than copied

The Operation Sports review reports that navigation away from weekly action
pages can require too many steps and that returning to recruiting historically
lost filter state. The official v1.4 notes later call out preserving filter and
sort state on several offseason pages. CBB Dynasty must take the stronger rule:

- every entity click opens that exact entity;
- browser/back returns to the same tab, filter, sort, page, selection, and
  scroll position;
- no exact-object click may fall back to a generic index;
- a user can cross from box score → player → program → history and return
  without rebuilding context.

## Global shell specification

### Desktop anatomy

The following dimensions are **measured/inferred from the 1920 × 1080 public
screenshots**, not published FC:CD design tokens.

```text
┌──────────── 280 px command rail ────────────┬────────────────────────────────┐
│ mark / collapse                             │ 64–72 px utility bar            │
│ program or coach context card               │ back · forward · home · inbox   │
│                                             │ current phase/game · shortcuts  │
│ HOME                                        ├────────────────────────────────┤
│   Week Dashboard                            │ optional phase/event strip      │
│   League News                               ├────────────────────────────────┤
│   Recruiting                                │ compact route title + action    │
│ TEAM MANAGEMENT                             │                                │
│   My Team · Rotation · Game Plan …          │ route-owned data surface        │
│ LEAGUE                                      │                                │
│   League · Stats · History …                │                                │
│                                             │                    settings ○  │
└─────────────────────────────────────────────┴────────────────────────────────┘
```

- **Observed:** the full rail is about 280 px at 1920 px. It is dark and nearly
  the same color as the page, separated by one quiet vertical rule.
- **Observed:** the identity card near the top shows logo/portrait, program or
  coach, record, current week/phase, and season.
- **Observed:** group labels are small uppercase text. Active navigation uses a
  muted brown/amber surface and amber icon/text, not a left stripe.
- **Observed:** the top bar uses compact square blue dashboard and inbox
  buttons, an amber current-phase button, then contextual outline buttons.
- **Observed:** content width follows the task. Wide ledgers consume most of
  the available canvas; profiles and decision dialogs use a narrower centered
  sheet. One universal max-width is not used.
- **Basketball adaptation:** at ≥1440 px use the full command rail. Between
  1100 and 1439 px reduce it but retain labels. Below 1100 px collapse to a
  64–72 px icon rail with accessible names and tooltips. Tables may scroll
  inside their own work surface; the application itself must never overflow.

### Navigation hierarchy

The left rail must expose destinations, not implementation domains:

```text
HOME
  Home / Next Event Dashboard
  League News
  Recruiting

TEAM MANAGEMENT
  My Team
  Rotation & Lineups
  Game Plan
  Practice & Development
  Playbook / Schemes
  Coach's Office / Staff
  NIL & Retention

PROGRAM
  Program Overview
  Facilities
  Finances & Boosters
  Schedule

LEAGUE
  League Overview
  Scores
  Standings
  Rankings
  Statistics
  Tournament
  History
  Leaderboards / Record Book

SYSTEM
  Settings
```

On a public program dossier, local tabs are:

```text
Summary · Schedule · Roster · Coaches · Program · History
```

On a player dossier:

```text
Overview/Stats · Game Log · Attributes · Career
```

On a recruit dossier:

```text
Recruiting Battle · Visits · Priorities/Fit · Scouting · Career
```

On an exact game:

```text
Preview/Live/Summary · Impact Plays · Play-by-Play · Shot Chart · Box Score
```

### Typography and density

- **Observed:** the everyday UI uses one compact, slightly condensed sans
  family with strong 600–700 headings and dense numerals. A collegiate slab
  display face appears only in ceremonies/brackets.
- **Inferred implementation:** use `Roboto Condensed` throughout the operating
  UI, with a system condensed fallback. Use a collegiate slab only for
  milestone banners. Do not mix unrelated sans, mono, and display families on
  ordinary pages.
- Page title: 26–32 px, 700, tight leading.
- Entity title: 32–44 px only when the identity card is the page's main anchor.
- Section heading: 18–22 px, 650–700.
- Body/table: 14–16 px; metadata: 12–14 px.
- Table numbers: tabular lining numerals. Monospace is optional for clocks and
  dense stat columns, not for every label.
- Standard data row: 52–68 px. A player/recruit row with face and two metadata
  lines may reach 76 px. Ordinary rows must not become 100 px feature cards.
- Use an 8 px spacing system: 8 within tight groups, 12 between label/value,
  16 panel padding, 24 between major sections, and 32 only at route breaks.

### Surfaces, borders, and radii

The palette below is an **implementation approximation sampled from public
screenshots**, not an assertion of FC:CD source tokens:

```text
canvas / rail       #151c24
panel               #212b35
panel strong/header #38434d
deep inset          #171d24
primary text        #f5f7f8
secondary text      #9aa4af
quiet rule          rgba(190, 205, 220, 0.16)
amber interaction   #f5a623
blue utility        #2f66ed
cyan information    #28a8f2
green progression   #4bdc2a
red danger          #ff5148
```

- Use surface shifts and 1 px quiet separators as the normal depth strategy.
- Panels use roughly 12–16 px radius; inputs 6–8 px; compact labels 4 px.
- Do not add a colored border to the left side of cards, rows, ratings, alerts,
  or selected entities.
- Do not outline every nested block. A panel may contain rows separated by one
  horizontal rule without wrapping each row in another card.
- Shadows are reserved for modal separation and the season-advance CTA. They
  must not be combined randomly with strong borders.

### Semantic color grammar

- Amber/orange: active tab/nav, important text link, pending season phase.
- Bright green: safe advance/simulate, confirmed success, win.
- Blue: utility action, informational callout, inbox/home shortcut.
- Red: destructive action, loss, blocker.
- Gold: ranking, honor, championship, award.
- Team colors: marks, matchup accents, and affiliation only.
- Neutral statistics: white/gray. A points-per-game value is not green merely
  because it is large.

Only one solid green primary progression action may dominate a view. Secondary
actions are outline or text actions. If two bright calls to action compete, the
hierarchy has failed.

## Ratings and statistics grammar

This is a non-negotiable shared component contract.

### Observed FC:CD behavior

Public screenshots repeatedly show color on rating glyphs rather than a badge:

- 90s are vivid green;
- upper 80s move through green/lime;
- low 80s are yellow-green;
- upper 70s are yellow/gold;
- low 70s and upper 60s are amber/orange;
- values around the high 50s are red-orange;
- potential grades follow the same semantic progression, with `A`/`A-` green,
  `B` lime/olive, `C` gold/amber, and `D/F` orange/red.

### Basketball implementation

Use a continuous, perceptually tuned red → orange → gold → lime → green scale
for ratings from 40 through 99. The foreground color changes; the background,
border, radius, and padding do not.

Recommended anchors:

| Rating | Foreground intent |
| ---: | --- |
| 95–99 | vivid green |
| 90–94 | strong green |
| 85–89 | green to lime |
| 80–84 | lime to yellow-green |
| 75–79 | gold/yellow |
| 70–74 | amber |
| 60–69 | orange |
| 40–59 | red-orange to red |

Rules:

1. `92 OVR` renders `92` in the rating color and `OVR` in muted text. It is not
   a pill.
2. A large player header may use a 36–44 px rating numeral; a table row uses
   18–22 px. Both use the same color function.
3. Potential is a letter grade beside `POT`, not a second style system.
4. Unknown scouting values render `??` in muted gray. Uncertainty ranges use
   normal text, for example `58–76`, until a single rating is justified.
5. Improvement/regression arrows are separate from the base rating color.
6. Basketball statistics use one shared table grammar: label, total, per-game
   value, percentage where applicable, and tabular alignment. Do not put each
   stat in a colored chip.
7. Human affiliation is shown through the whole row's subtle surface tint,
   logo/portrait, and a small “Your team” label. Never use a left stripe.

Suggested affiliation treatment:

```text
normal row        panel surface
your-team row     team-primary mixed into panel at 8–12%
selected row      utility-blue mixed into panel at 10–14%
your + selected   selected tint plus visible “Your team” text; no extra border
```

## Page-by-page reference

## 1. Home / Next Event Dashboard

### Purpose

Answer four questions without navigation: where am I in the season, what just
happened, what happens next, and what must I do before advancing?

### Evidence

- **Observed:** the dashboard places a five-position week/phase strip directly
  below the top utility bar.
- **Observed:** the route title and one green `Advance week`/`Save and advance`
  action sit on the same horizontal line.
- **Observed:** a single program summary panel shows team identity, coach,
  prestige/level, record, six core team metrics, and national ranks.
- **Observed:** last game, checklist, and current/next game form the next row.
- **Reported:** the weekly dashboard and reminder checklist are a major reason
  the game becomes easy to learn.

### Basketball layout

```text
last result ─ current day/game ─ next game ─ next event ─ phase milestone

Day 48 / Conference Play                              [Advance to Day 51]

┌ program + coach + rank + record + six team metrics ─────────────────────┐
└──────────────────────────────────────────────────────────────────────────┘
┌ last result ────────┐ ┌ required/recommended checklist ┐ ┌ next game ──┐
└─────────────────────┘ └────────────────────────────────┘ └──────────────┘
```

- Basketball has more games than football, so the strip is event-based: last
  final, current date, next game, following game, and the next phase milestone.
- Clicking any final opens that exact game summary/box score.
- Clicking any future game opens that exact preview.
- Clicking the live/current game opens that exact Gamecast.
- The checklist contains only actionable items with exact destinations. It
  distinguishes required, recommended, and complete; it never uses ornamental
  “evidence” language.
- A dashboard must not start with a 40–56 px marketing headline, page thesis,
  or a grid of generic KPI cards.

## 2. Team / Roster / Player

### Purpose

The roster is for comparing personnel and deciding roles. The player dossier
is for understanding one player's value, development, usage, eligibility, and
history. A public program dossier is for scouting another team, not managing
the user's rotation.

### Evidence

- **Observed:** a program dossier begins with one large identity panel and
  local tabs: Summary, Schedule, Roster, Coaches, School, History.
- **Observed:** player identity headers consistently combine portrait, team
  mark, name/position/class, size, archetype, star rating, OVR, POT, honors, and
  local tabs.
- **Observed:** player stats and game-log rows are dense; games and opponents
  are directly legible, with W/L result color used only for outcome.
- **Observed:** the depth chart uses position columns with names and colored
  rating numerals, plus a focused settings panel—not one card per player.

### Basketball roster layout

- Full-width sortable ledger as the default, grouped or filterable by
  `All · Guards · Wings · Bigs · Scholarship · Walk-on · Unavailable`.
- Default columns: player, position, class/eligibility, role, availability,
  OVR, POT, minutes, PPG, RPG, APG, and status.
- Optional density controls may expose advanced columns, but the identity and
  rating grammar never changes.
- The user's rotation/lineup editor is a separate operational destination. Do
  not make the roster page simultaneously be a card grid, detail inspector,
  rotation editor, and pregame wizard.
- Clicking the row, name, or portrait opens one shared player dossier. Preserve
  the originating filter, sort, page, and scroll on return.

### Player dossier layout

```text
portrait | TEAM  PG Marcus Cole  Sr      85 OVR  B+ POT        ★★★★☆
         | 6'2" · 188 lb · floor general · hometown · honors
         |                         Stats · Game Log · Attributes · Career

selected tab body: dense season table / game log / attribute groups / timeline
```

Attributes are grouped by basketball meaning—athleticism, finishing, shooting,
creation, defense, rebounding, IQ—and use the shared rating foreground scale.

## 3. Recruiting

### Purpose

Recruiting is a weekly allocation problem: identify roster needs, compare the
national pool, build a board, discover ability, understand the battle, spend
attention, schedule visits, and secure commitments.

### Evidence

- **Observed in the guide:** the recruiting landing surface starts with a
  compact summary of target count, commitments, offers, NIL, integrity, and
  remaining actions; a position-needs strip follows; then the recruit pool.
- **Observed in the guide:** local links switch among All Recruits, My Targets,
  My Commits, Outstanding Offers, and Roster without leaving recruiting.
- **Observed:** recommended targets are presented as a dense comparison list,
  not one oversized prospect at a time.
- **Observed:** target priority is a compact ordered table with up/down controls
  and save/cancel.
- **Observed:** the recruit dossier uses Recruiting Battle, Visits, Priorities,
  Scouting, and Career tabs. The scouting view groups athletic and positional
  attributes while showing OVR/POT, star rank, scouting percent, and actions.
- **Reported:** a board can hold up to 40 recruits; the battle exposes the top
  five programs and relative standing; coaches contribute weekly actions.

### Basketball layout

```text
Recruiting                         18 actions remaining  [Advance recruiting]
┌ targets / limit | commits | offers | NIL | staff actions | integrity ─────┐
└────────────────────────────────────────────────────────────────────────────┘
All Recruits · My Board · Visits · Commitments · Offers · Roster Needs
PG 2/1/4   SG 3/0/3   SF 1/1/2   PF 2/0/3   C 1/0/2
filters + saved search + sort + result count
┌ dense, full-width prospect ledger ────────────────────────────────────────┐
└────────────────────────────────────────────────────────────────────────────┘
```

- Keep the board full width. Opening a prospect uses a modal/full dossier, not
  a permanently visible inspector that makes the comparison table too narrow.
- Default pool load and pagination are explicit. Search/filtering applies to
  the full authoritative pool, not only already-loaded pages.
- Board rows show identity, pool, stars/rank, OVR or scout range, POT, fit,
  current standing, attention, status, and one context action.
- The dossier's default tab answers **Can we get this player?** The scouting
  tab answers **How good might they be?** The visits tab answers **When and why
  should we host them?** Do not combine these into an unexplained side card.
- Every control persists on return: pool, filters, sort, page, selected player,
  and scroll.

## 4. Team Schedule, League Scores, and Exact Box Score

### Purpose separation

- **Team Schedule:** “What has my program played, and what is next?”
- **League Scores:** “What happened around the league on this date/week?”
- **Exact Game:** “What happened in this particular matchup?”
- **History:** “What happened in a prior season?”

These are related datasets, not interchangeable pages.

### Evidence

- **Observed:** program dossiers own a Schedule tab.
- **Observed:** League News owns Previous Week Games and Upcoming Week Games as
  league-wide views.
- **Observed:** small game blocks consistently show marks, record/rank, score,
  venue/date, and game type.
- **Observed:** the exact final-game surface uses one matchup header with tabs
  for Summary, Impact Plays, Log, and Box Score. The summary shows comparison
  bars, period scoring, win probability, leaders, and team statistics.

### Team Schedule

- One season selector and one compact chronological ledger.
- Final row: opponent, location, result, score, date, competition, and
  `View box score`.
- Current row: `Open Gamecast`.
- Future row: opponent, date/time, location, competition, and `View preview`.
- The entire meaningful game row is clickable; the text action clarifies the
  destination. No click routes to a generic scores index.

### League Scores

- Default to the current date or most recent completed date.
- Use a compact date/week scrubber with previous/next and jump-to-date.
- Filters: conference, program, game status, regular/postseason, ranked, and
  tournament round.
- Group games by date, then competition or conference. Human-program games use
  the affiliation tint.
- Historical-season selection is available, but deep archival storytelling
  belongs in History.

### Exact basketball box score

```text
competition / certified-classic strip
date · site        AWAY  74 — 78  HOME         attendance / officials
                  FINAL / P2 03:12
Summary · Impact Plays · Play-by-Play · Shot Chart · Box Score

team comparison + scoring by half/OT + win probability
leaders + complete player box tables + team totals
```

- The header remains identical from preview through live game and final recap.
- The Box Score tab includes every dressed player, DNP reason, minutes, points,
  shooting splits, rebounds, assists, steals, blocks, turnovers, fouls, and
  plus/minus if authoritative.
- Player and team names are exact links to their dossiers.
- The return action names its source, for example `Return to Home` or `Return
  to League Scores`, and survives reload.

## 5. Game Preview

### Purpose

Help the user decide whether and how to play the exact matchup, then prepare a
rotation and plan using opponent evidence.

### Evidence

- **Observed:** a compact Game Preview page places `Watch game` at the upper
  right and uses a centered matchup card with competition, marks, ranks,
  records, week/location, and Preview, Visitors, and Matchup History tabs.

### Basketball layout

- Reuse the exact-game header.
- Default Preview tab: projected outcome, spread/strength comparison, pace,
  offensive/defensive ratings, recent form, injuries, and three matchup keys.
- Lineups tab: projected starters, rotation minutes, availability, and direct
  player links.
- Scouting tab: opponent tendencies and play-type profile.
- History tab: prior meetings and rivalry context.
- Primary action: `Choose game mode` or the already-selected exact mode.
  Secondary actions: edit rotation and game plan. Do not repeat the primary CTA
  in both the global header and the page body.

## 6. Gamecast

### Purpose

Make the game state legible at a glance, make the next coaching decision
obvious, and allow the user to move between coaching, watching, and review
without leaving the exact game.

### Evidence

- **Observed:** FC:CD's live view is dominated by the playing surface and
  matchup score header, not a collection of equal dashboard cards.
- **Observed:** the score header owns period/clock/down-state and tabs for Call
  Plays, Subs, Summary, Impact Plays, Log, and Box Score.
- **Observed:** the playing field fills the main left column; the right column
  contains the immediate simulation control and selected offense/defense
  choices. Recent plays sit below.
- **Observed:** the final state keeps the same surface and exposes one
  `Finish game and advance week` action.

### Basketball layout

```text
┌ exact matchup / score / period / clock / possession / timeouts ──────────┐
│ Live · Lineups · Summary · Impact · Play-by-Play · Shot Chart · Box Score│
└───────────────────────────────────────────────────────────────────────────┘
┌──────────────── regulation court, primary visual ───────────┐ ┌ controls ┐
│ live possession, shot locations, lineup markers             │ │ decision │
│                                                             │ │ lineup   │
└─────────────────────────────────────────────────────────────┘ │ sim      │
┌ recent possessions / play-by-play ──────────────────────────┐ └──────────┘
```

- The court uses a true 94:50 full-court ratio or a deliberate 47:50 half-court
  crop. Lines, paint, arc, restricted area, center circle, baskets, possession
  direction, and shot coordinates must be geometrically coherent.
- Hardwood is a restrained warm surface; team color appears in marks, paint,
  possession marker, and shot/event encoding. Avoid a tan rectangle with
  approximate lines.
- The active five for both teams and substitutions remain visible without
  forcing a route change.
- `Next possession/checkpoint`, timeout, substitution, tempo, and strategy are
  grouped by the decision they affect. A control is disabled with a reason or
  works immediately; there are no decorative buttons.
- There is exactly one finish/save action, and it appears only when the game is
  final. There is exactly one primary live-advance action before the final.

## 7. League and League News

### Purpose

League pages answer public-world questions; they are not alternate views of
the user's program.

### Evidence

- **Observed:** League News is a newspaper-like route with compact navigation
  for News, Dashboard, League Rankings, Previous Week Games, and Upcoming Week
  Games, plus conference tabs.
- **Observed:** the lead story receives the only large headline. Rankings form
  a narrow list and recaps/previews form a denser story grid.
- **Observed:** league statistical leaderboards use a segmented category bar
  and multiple dense top-ten panels.
- **Observed:** configurable tables expose columns, filters, density, export,
  search, sort, and an exact `View Game` action.

### Basketball layout

- `League Overview`: current standings/rankings/tournament picture and latest
  movement.
- `Scores`: date-scoped league-wide games.
- `Standings`: conference tables with official tiebreak order.
- `Rankings`: poll/committee table plus movement.
- `Statistics`: player/team leaderboards with stable category tabs.
- `Tournament`: conference and national brackets, bubble/seed context.
- `Programs`: directory and program dossiers.
- `League News`: editorial summaries and generated stories only.

The user program is subtly highlighted wherever it appears, but a league page
must not spend its first screen on a giant personal-program summary.

## 8. History

### Purpose separation

History has two audiences that must remain distinct:

1. **My Program:** the user's seasons, games, coaches, rosters, recruiting
   classes, awards, records, and tournament runs.
2. **National/League:** champions, award winners, rankings, conference
   champions, tournament brackets, all-time records, players, coaches, and
   programs.

### Evidence

- **Observed:** League History uses one row per year with champion, four major
  awards, top teams, and conference champions. A year-range selector sits at
  the upper right.
- **Observed:** team history is a local tab on the program dossier with team
  and year selectors.
- **Observed:** historical player dossiers keep team history, awards, jerseys,
  game logs, attributes, draft result, and honors accessible.
- **Observed:** recruiting class history includes original recruit type,
  schools, career totals, final OVR/POT, and draft outcome.

### Basketball layout

- Top-level selector: `My Program · National`.
- My Program default: chronological season ledger with record, conference
  finish, tournament result, coach, top players, recruiting class rank, and
  exact season opener.
- National default: compact year ledger with champion, Final Four, major
  awards, final top ten, and conference champions.
- A selected season expands or routes to a dossier: schedule/results, roster,
  leaders, awards, bracket, recruiting class, staff, and program changes.
- Record Book is a sibling destination, not a duplicate History landing page.

## 9. Inbox

### Purpose

Inbox is the user's operational correspondence: what changed, what requires a
decision, and what exact object should open next. League News is editorial and
must remain separate.

### Evidence and limitation

- **Observed:** a blue envelope button is persistent in the FC:CD top utility
  bar, beside the dashboard shortcut.
- **Observed:** League News is a distinct left-rail route and newspaper-like
  page.
- **Inference:** the public screenshot set does not establish the exact inbox
  list layout or archive behavior. Do not claim FC:CD evidence for those
  details.

### Basketball layout

- The top-bar envelope opens a compact recent-items panel; `View all` opens the
  full Inbox route.
- Full Inbox filters: `Unread · All · Archived`, with optional source filters
  `Program · Recruiting · Roster · League`.
- Each item has persistent identity, timestamp/date, read state, source, short
  title, concise consequence, and one exact destination.
- Decision items state the deadline and remain unread until inspected or
  explicitly marked. Informational items may be bulk-marked read.
- Archive/restore persists by save and season.
- A final-game item opens the exact game. A recruit item opens the exact
  prospect and tab. An injury item opens the exact player/availability view.
- Do not fabricate “authoritative,” “evidence trail,” “memory wire,” or similar
  product-development terminology as player-facing news.

## Current-build delta: what must materially change

The comparison below uses the latest repository captures, including
[Dashboard](../output/playwright/premium-dashboard-1680.png),
[Recruiting](../output/playwright/premium-recruiting-1680.png),
[Schedule](../output/playwright/premium-schedule-1680.png),
[Gamecast](../output/playwright/premium-live-game-1680.png), and
[History](../output/playwright/premium-history-1680.png).

| Current-build pattern | FC:CD reference difference | Required correction |
| --- | --- | --- |
| Six abstract left-rail workspaces—Home, Recruiting, Team, Program, League, History—hide most destinations behind route tabs. | FC:CD exposes the weekly loop and major team/league destinations directly in labeled rail groups. | Replace workspace buckets with the explicit hierarchy in this spec. Tabs remain local to one entity or tightly related task only. |
| Pages begin with an eyebrow, 40+ px title, explanatory sentence, and then a second framed tab bar. | FC:CD uses compact titles and gets to the operating surface immediately. | Reduce ordinary titles to 26–32 px; remove marketing-style subtitles unless they prevent an error; eliminate redundant framing around tabs. |
| Nearly every semantic group is another bordered rectangle, often nested two or three levels deep. | FC:CD relies on canvas/panel surface shifts and row separators. | Remove container chrome that does not define a real interaction boundary. One panel may own many rows. |
| Accent-colored left edges and outline treatments still exist in parts of the production system. | FC:CD active nav uses a whole-item tint; ratings use colored glyphs; lists use normal row boundaries. | Delete the left-accent grammar globally. Use whole-row affiliation/selection tints. |
| Some pages use large modern sans text while the player-statistics workspace uses a different condensed/display system and a different shell. | FC:CD is typographically consistent across ordinary routes. | Choose one compact operating font and one scale. The shell, table, modal, and live game must visibly belong to one application. |
| Recruiting is a permanent split view with a constrained board and large prospect inspector. | FC:CD prioritizes a full-width comparison ledger; prospect detail is a focused dossier/modal. | Give the ledger the width. Open the recruit dossier on demand and preserve the board state on return. |
| Home and Schedule repeat “choose how to play” and pipeline explanations in several bordered blocks. | FC:CD has one dominant advance/play action and compact phase context. | One primary next-event action per screen. Put progression explanation into status text, not a second workflow diagram. |
| League Scores currently leads with a large personal-team result and only the narrow saved result window. | FC:CD separates team schedule from league-wide previous/upcoming games. | Make Scores date-scoped and league-wide; keep personal games in Program Schedule and exact game routes. |
| Inbox is presented as a “League News” hero with fabricated evidence/authority language and dashboard-derived items. | FC:CD visibly separates the persistent envelope/inbox from the League News newspaper. | Build a real persisted operational inbox and keep League News editorial. |
| History leads with an explanatory archive hero, metrics, and another large selector block before the historical data. | FC:CD League History begins with the year ledger itself. | Put `My Program · National` and year selection at the top; show season/year rows immediately. |
| Gamecast allocates substantial space to stepper chrome, status panels, and control outlines; the court is visually secondary and geometrically weak. | FC:CD makes the playing surface the primary visual and groups the immediate decision at right. | Rebuild around an accurate court, exact score header, active lineups, and one decision control stack. |
| Parallel rating and stat treatments remain across routes. | FC:CD repeats one numeral/grade grammar everywhere. | Route every OVR, POT, attribute, and scouting display through one shared foreground-color function and one stat table component family. |

The first five corrections—navigation, title/density, surface grammar,
typography, and rating/stat grammar—must happen at the shell/component level.
Polishing pages individually before those foundations are replaced will retain
the current appearance.

## Page composition rules

1. Every route declares one primary question. Anything that does not help
   answer it moves to another tab/route or is removed.
2. Identity appears once. Do not repeat team name, rank, record, phase, and
   save status in three separate cards.
3. A tab changes the body beneath the identity header; it does not create a new
   mini-dashboard inside every page.
4. Tables are the default for comparison. Cards are for identities,
   milestones, one-to-one matchups, and decisions.
5. Every data screen implements loading, empty, error, and populated states
   using the same footprint so the layout does not jump.
6. Every game, player, coach, program, and prospect click resolves to an exact
   stable ID and route.
7. Every primary action proves its result in the same screen or exact next
   screen. No silent mutation and no dead affordance.
8. User affiliation is consistent across scores, standings, rankings,
   statistics, recruiting battles, program directories, and history.

## Responsive and accessibility requirements

- At 1680 and 1280 px the full information hierarchy remains visible without
  reducing body text below 13 px.
- At 1024 px the icon rail is acceptable; route title, primary action, core
  filters, and first data rows must remain above the fold.
- Wide tables scroll internally and retain a sticky identity column and header.
- Focus is visible on every interactive element. Hover alone never carries
  required meaning.
- Colored ratings always meet contrast against the panel. Text or icon labels
  accompany win/loss, status, and availability colors.
- Reduced motion removes glow/pulse transitions; content changes remain clear.
- Modals trap focus, name their purpose, and restore focus to the originating
  row or action.

## Definition of visual and product acceptance

A page does not pass because it contains the requested controls. It passes only
if all applicable checks are true:

### Shell

- The page is unmistakably part of the same season shell as every other route.
- The left rail exposes the destination at the expected hierarchy level.
- Exactly one route/tab is active.
- Program, phase, route, and action context do not contradict one another.

### Visual system

- Ordinary page title is 26–32 px, not a marketing hero.
- Spacing uses the 8 px system and is optically symmetrical.
- Nested borders have been removed unless each border defines a real control.
- There is no decorative left accent border.
- There is no decorative gradient.
- Rating numerals and potential grades use the shared foreground scale without
  a badge container.
- The user's affiliation is visible in under one second in every mixed-entity
  table.

### Function

- Row/name/logo clicks open the exact expected entity.
- Back/return restores route, tab, filter, sort, page, selection, and scroll.
- Primary buttons work once, expose progress, prevent double execution, and
  show a recoverable error if the operation fails.
- Final game, future game, recruit, injury, staff, and award messages resolve to
  their exact destination.
- Personal and league-wide pages do not silently substitute for each other.

### Data density and usefulness

- The primary work surface begins within roughly 160 px of the utility bar on
  ordinary routes.
- At 1680 × 945, a standard roster/recruiting/standings page shows at least
  eight useful rows without shrinking text below 13 px.
- Every visible metric has a clear owner, time period, and unit.
- Player statistics and attributes use distinct but consistent grammars:
  statistics are neutral aligned values; ratings are colored evaluations.

### Exact page checks

- Home final opens exact box score; future game opens exact preview.
- Team roster opens exact player and returns to the same row.
- Recruiting filters the full pool and preserves state after prospect detail.
- League Scores opens exact games and defaults to the relevant date.
- Preview, Gamecast, and Box Score share one game identity header.
- Gamecast has one primary live action and one final/save action only when
  final.
- History visibly separates My Program from National history.
- Inbox is persisted, filterable, and distinct from League News.

## Implementation order forced by the reference

1. Replace shell navigation and typography.
2. Replace surface, spacing, border, and rating/stat primitives.
3. Build the shared program, player, prospect, and game identity headers.
4. Recompose Home around season strip, program summary, games, and checklist.
5. Recompose Team/Roster and Recruiting around full-width ledgers and exact
   dossiers.
6. Separate Program Schedule, League Scores, and exact-game routes.
7. Rebuild Game Preview/Gamecast/Box Score around the shared game stage and
   accurate court.
8. Recompose League, History, News, and Inbox using their distinct purposes.
9. Run the acceptance list at 1680, 1280, and 1024 and reject any page that
   still looks like the pre-reference workspace/card system.

This order is not optional polish sequencing. The current build's dominant
visual character comes from its shell, large title scale, nested panels, and
abstract route buckets. Until those are removed, editing individual page
content cannot produce an FC:CD-like basketball product.
