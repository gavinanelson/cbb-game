# CBB Dynasty page-purpose and information-architecture specification

## Status

This document is the implementation contract for reorganizing the game before
individual screens receive another visual pass. It answers, for every current
route, why the page exists, what information deserves the first viewport, what
the player should do there, what data the screen needs, and where it belongs.

The target is an original college-basketball management game informed by the
interaction philosophy of *Football Coach: College Dynasty* (FC:CD), not a
literal reproduction of its art, wording, names, or assets.

## Reading order and supporting controls

Use the [mobile reading order](../DESIGN.md#apply-the-same-reading-order-to-existing-screens)
on existing and new routes. Keep titles, actions and numbers in that order
of importance when the layout changes width. Preserve the same control
names and selected state across phone and desktop.

| Location | Control | Expected result |
| --- | --- | --- |
| Inbox | Update row | Due decisions precede unread news. The latest final opens that exact box score. |
| Final on phones | Game, Plays and Shots | Open the summary by default. Switch to the play feed or the selected team’s shot details. Back returns to Game before leaving the recap. |
| Game shot chart | All, period, Makes, Misses and each court | Filter both courts together. Tap a court to inspect the same selection for that team. |
| Schedule | School name, Preview or result | Open the opponent’s program from its name. Preview opens the scheduled game and a result opens the exact box score. |
| Game preview, live scoreboard and final | Team name or mark | Open that team’s current season Feed. Players shows the full roster. Back returns to the game with its selected view intact. |
| Phone box score | Score or team abbreviation, player row, Full box score | Select either team, open one player’s shot details or expand the sortable table with all splits. |
| Practice on phones | Change player | Expand the roster, choose a player and return focus to the trigger. Desktop keeps the roster alongside the selected player. |
| Practice | Ratings, eligibility and workload | Expand or collapse the selected player's report. Close it when the player changes. |
| Practice | Save training plan and Run weekly checkpoint | A changed plan enables Save. A saved plan enables the checkpoint confirmation. |
| Recruiting | Targets, Class Plan, Class, Visits, Offers, Commits and Review | Open Class Plan when roster outlook is available. Direct prospect links open that recruit. Targets starts in priority order. Restore search, filters and sort when returning to a list. |
| Scores on phones | Season and filters | Reveal season, team, conference and matchup choices. Keep the week control visible. |
| Team statistics | National team leaders | Toggle the national breakdown without replacing the team table or its sort. |
| Program | Priority action | Open the relevant staff, facilities, schedule or history destination. |
| Finance | Review next payment | Focus the payment for the first due obligation when one exists. |

### Simulation and history control inventory

| Surface | Control | Expected result |
| --- | --- | --- |
| Home menu or desktop header | Sim season | Review the stopping point and recruiting choice before advancing. |
| Live coach | Tempo, Defense | Show the saved choices at the checkpoint. Apply the selected tactic and reflect the result when the save returns. |
| Final → Plays | Period, Show, event details | Filter by half or overtime. Switch to Possessions to expand a sequence. All plays and All periods restore the whole log. |
| Scores | Previous, Box score | Fetch earlier results when needed. Only present a box for a recorded game. |
| Finances → Players | Offered recruit, Back to Finances | Inspect the named recruit by ID and return to the obligation. |
| Practice → Chemistry & people | Partner, Record shared-floor work, Confirm | Add the stated work to this pair. Reselecting either order after relaunch shows the saved totals. |
| Future game preview | Sim to this game | Preselect this game by ID. Cancel leaves the calendar unchanged. |
| Simulation | Stopping point | One or five saved games, next loss, next postseason game, selected tipoff or season review. A tipoff is never simulated past the selected game. |
| Simulation | Pause for recruiting | Read the active board before crossing a reset. Stop for usable points, visits, expiring offers or an unknown board. Unchecked skips reminders. |
| Simulation | Start simulation, Pause simulation, Back to Home | Save each Instant result and finish any in-flight transaction before returning. |
| Simulation | Open last box score, Review recruiting, Choose how to play | Open the exact saved result, the board before expiry, or the selected unplayed matchup. |
| Watch | Play, Pause, speed 1×, 2×, 4×, 8× | Advance one checkpoint per tick. Stop in the background, on error and once at a close finish per period. |
| Watch | Reveal next segment, Next possession, Sim to final, Save final | Stop playback before stepping or finishing. Save one authoritative result. |
| Final | Game story disclosure | Show lead changes, leading scorer and any documented field-goal stretch. |
| Recruiting | Find other prospects | Switch to the same position among open, untargeted players sorted by interest. Clear filters to broaden the list. |
| Tournament | Selection opponent, View bracket | Open the named program or switch to the saved bracket. |
| History | My Program, National, Seasons, Games, Awards, Records, year picker | Change scope and page. Switch seasons by touch or keyboard and load only the selected archive. |
| Games | Find team, Within 5, Clear filters, More finals, Retry | Filter loaded scores, include margins of five, reset, append the next national page or retry the failed page. |
| Games and Records | Final rows and season highs | Open the exact controlled game and season. Return to the history page. Other national finals show scores only. |
| Awards and Records | Trophy year, most wins, national honors, archive details | Revisit the season, switch to the national awards list or expand saved data. |

## Product direction

### Human, job, and feel

- **Human:** a solo dynasty coach on a phone, usually between games. Five
  minutes ago they read a result, adjusted the rotation, or compared recruits.
  Five minutes from now they want to have made a defensible decision and know
  exactly what advancing the calendar will do.
- **Core job:** scan the current state, compare evidence, decide, play/watch/sim
  the next event, inspect the consequence, and build a program whose history is
  still legible decades later.
- **Feel:** a dense, calm coaching office and film room. It should feel like a
  practiced instrument, not a collection of dashboard cards or a broadcast
  graphic package.

### Domain, color world, signature, and rejected defaults

- **Domain:** scouting report, recruiting board, rotation card, coach clipboard,
  box score, possession log, shot chart, practice plan, bracket, media guide,
  record book, booster ledger.
- **Color world:** black, charcoal, chalk white, rim orange, result red, performance
  green, ranking gold.
- **Signature:** every workspace has a compact **coach's strip** between its
  header and work surface. It names the current phase or opponent, the one
  unresolved decision, and the exact next-event action. On Game Day the same
  strip becomes the possession strip. It is the connective tissue between
  analysis, decision, simulation, and consequence.
- **Reject generic card mosaics:** replace them with a dominant ledger,
  comparison board, bracket, court, or timeline shaped by the page's job.
- **Reject 25 equal sidebar links:** replace them with seven stable workspaces
  and local tabs.
- **Reject decorative sports color:** use program color for identity, orange for
  interactive text and white for the primary action. See [DESIGN.md](../DESIGN.md).

The user's direction already confirms this product direction: structure and
page purpose come before embellishment; statistics and ratings must share a
consistent grammar; low ratings are red, middling ratings orange, and good
ratings increasingly green.

## Research translated into product rules

1. The [official FC:CD Steam page](https://store.steampowered.com/app/2151290/Football_Coach_College_Dynasty/)
   describes one management loop spanning game plans, practice, recruiting,
   player development, facilities, statistics, league/team history, awards,
   careers, and records. These are linked views of one saved world, not isolated
   minigames.
2. FC:CD's official [weekly dashboard screenshot](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2151290/ss_170730a5dd0c36e09e3da962920babc70be5539e.1920x1080.jpg),
   [recruit inspector](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2151290/ss_d3c157e8cd29925bf0e20542c1cf0368db147b3b.1920x1080.jpg),
   [live game](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2151290/ss_9e14276b865d65470a4a37f46d90db899c7bb41e.1920x1080.jpg),
   [team history](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2151290/ss_ea3a1b0cefc3c145ee39e1682ba50d53b03dbfc3.1920x1080.jpg),
   and [league history](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2151290/ss_967a5f763db0ce889a095984163cc30519305535.1920x1080.jpg)
   show the useful pattern: persistent program/season context, a small number of
   stable workspaces, local tabs, comparison-first tables, and drill-down that
   preserves the list behind it.
3. The official [OOTP views and filters manual](https://manuals.ootpdevelopments.com/index.php?man=ootp23&page=filters)
   makes a valuable distinction: a **view** chooses which columns answer the
   question; a **filter** chooses which people or games are included. CBB
   Dynasty should apply this distinction to rosters, recruiting, scores, and
   statistics instead of mixing column toggles and row filters.
4. Football Manager's official [recruitment revamp](https://www.footballmanager.com/features/recruitment-revamp)
   starts recruitment with squad planning and future needs, then turns gaps
   into recruiting focuses. Recruiting here should likewise begin with class
   need and projected roster holes, not a context-free national list.
5. The NCAA's official [men's basketball statistics and records hub](https://www.ncaa.org/championships/statistics-and-records/mens-basketball/)
   separates the current scoreboard/rankings, team-by-season data, archived
   rankings, records, previous brackets, and box-score forms. That validates a
   strict separation between current Scores and durable History while keeping
   one recognizable basketball-stat grammar.

## Audit of the current route structure

The current `RouteId` union contains 28 route names. The sidebar exposes most
of them as equivalent leaf destinations even though their scope and behavior
are not equivalent.

### Concrete problems found in the repository

- `my-team` and `roster` both render `MyTeamView`; `roster` is a hidden alias.
- `my-team` says it owns all 200 minutes while `rotation` separately owns the
  rotation. The same decision has two homes.
- `game-plan` and `schemes` both render `StrategyView` with a section flag.
  They are correctly related, but the rail presents them as unrelated pages.
- `staff` and `facilities` are sections of `ProgramsOperationsView`; Finance
  embeds that same component again. They are one Program workspace.
- connected `scores` uses `LeagueScoresView`, but it only selects a season,
  presents a flat finals list, and offers no game-recap action. Its event
  contract also lacks typed game context needed for conference, tournament,
  date-range, and site filters.
- when league memory is unavailable, `schedule` and `scores` both fall back to
  `SeasonGamesView`, erasing the distinction between “my path” and “what
  happened nationally.”
- `statistics` and `leaderboards` overlap; the connected route sends both
  through `StatisticsWorkspace`. Current-season leaderboard presets belong
  inside Statistics. All-time records belong in History.
- `league-overview` is the League workspace landing view, not an alias for
  Scores or Standings. It owns orientation to the current conference race,
  national polls, and tournament picture before the user drills into one exact
  board or program.
- `program-detail` is a contextual exact-entity dossier. It must preserve the
  source route and list state and return there; it is not an additional primary
  navigation destination or a generic Programs fallback.
- `history` mixes the current controlled program, national awards/records,
  transition receipts, and archived seasons in one flow. The two questions
  “what has my program done?” and “what happened nationally?” are not separated.
- `ProgramDirectoryView` supports `onSelectProgram`, but `App.tsx` does not
  supply it, so the cards cannot open program detail in the connected route.
- `settings` renders editor-pack controls and the full save/recovery surface
  sequentially instead of giving each system a stable tab.
- Game Day and New Dynasty are transient states. They should not occupy normal
  season-navigation slots.
- several program-operation commands are intentionally unavailable. The UI may
  explain missing authority, but unavailable controls cannot be the dominant
  content of a destination.

## Target navigation

### Phone menu and roster controls

Tap Menu to open the navigation sheet immediately. A one-finger right
swipe across at least a quarter of the screen takes one Back step first. It can
start away from the edge. Handle the open dialog or selector first, then
the current editor, detail or box score subview, then the previous page.
At Home with nothing open, the same swipe opens Menu. For example, from
a prospect pitch, successive swipes return to the prospect, the recruiting
board, its source page and eventually Menu. Back never submits an edit.
In the phone layout the menu, full-screen player profile or current page
follows a horizontal touch or mouse drag. Release below the threshold to
return to the starting position. An open menu can slide off either side.
Reduced motion skips the movement and keeps the same release threshold.
Form fields, rotation minute bars and live court controls keep their own
gestures. If a table has columns hidden to the left, a right swipe reveals
them before navigating. In Rotation, close visible minute and starter
controls before returning to an unfinished group on another tab. Only
cancel the group when its editor is visible.

Close and Android Back dismiss the menu and keep the current page. Season
contains Home, Schedule and Inbox. Team contains Roster, Rotation, Game plan,
Practice, Playbook and Recruiting. Program contains Program and Finances.
League contains League, Programs, Standings, Rankings, Tournament, Scores
and History. Settings appears below the League group. On Android, What’s new
sits between Settings and the save actions. It shows the installed version
and release notes offline. Tap Close, press Escape or Android Back, or swipe
right a quarter of the screen to dismiss the notes and keep the current page.
Each destination closes the menu and opens its named route. The current
route carries a check and an accessible current state. On desktop, Player,
OVR and Minutes sort the roster and reverse on
repeat. Show lineup restores the saved groups without clearing the filter.

### Desktop navigation

Only seven workspaces remain persistently visible. The current leaf `RouteId`s
can stay temporarily for migration and tests, but they must be grouped by the
workspace and local tab shown here.

```text
HOME
  Today                       /dashboard
  Inbox                       /dashboard/inbox

RECRUITING                    /recruiting
  Board · Class Plan · Visits · Commitments

TEAM                          /team
  Roster · Rotation · Game Plan · Practice · Playbook

PROGRAM                       /program
  Overview · Staff & Career · Operations · Schedule
  Operations: Retention · Facilities · Finance & Boosters

LEAGUE                        /league
  Overview · Scores · Standings · Rankings · Statistics · Tournament · Programs

HISTORY                       /history
  My Program · National
  Each side owns its Seasons · Games · Awards · Records subviews

SETTINGS                      /settings
  Game · Accessibility · Data Packs · Save & Recovery
```

### Contextual destinations

- **Live Game:** `/games/:gameId/live`; opened from the coach's strip,
  Dashboard, Schedule, Scores, or Tournament. It replaces the workspace tabs
  with Gamecast, Decisions, Play-by-play, Box Score, and Impact.
- **Game recap:** `/games/:gameId/{summary,box-score,play-by-play,impact}`.
- **Player:** `/players/:playerId/{overview,stats,game-log,ratings,history}`.
- **Prospect:** `/prospects/:prospectId/{overview,scouting,recruitment,visits}`.
- **Program:** `/programs/:programId/{feed,schedule,plays,players,school,coaches,history}`.
- **Coach:** `/coaches/:coachId/{overview,skills,contract,career}`.
- **New Dynasty:** onboarding only; it yields into Home after creation and
  control selection.

All entity routes use stable IDs. Opening an entity retains the source route,
filters, sort, selected row, and scroll position. Closing it returns to that
exact state.

### Persistent frame

On phones, show the current location, the decision at hand, and its primary
action first. Let the coach open navigation and details by touch and return
to the same place. The fixed rail and side-by-side inspector below describe
the desktop adaptation.

```text
216px command rail | back/forward · season/day/phase · exact next-event action
                   | page title · context · local tabs · route actions
                   | coach's strip: last change · blocker/decision · next event
                   | route-owned work surface      | optional 360px inspector
```

- The rail width is fixed at 216 px and may collapse to 60 px below the desktop
  comfort breakpoint. Program/coach text truncates inside its own bounds.
- The main grid always uses `minmax(0, 1fr)`; every flex/grid child that can
  contain a table uses `min-width: 0`. Horizontal overflow stays inside the
  table surface, never on the app shell.
- Page padding uses only 16 px or 24 px. Surface padding uses 12 px, 16 px, or
  20 px. Inline gaps use 4/8/12 px. Arbitrary one-off padding is a defect.
- Data pages may use the full workboard width. Focused forms cap their text
  measure, not the whole application.
- No page starts with a grid of equal cards. The dominant content must be a
  ledger, split pane, court, bracket, timeline, or focused editor selected for
  the page's decision.

### Single-choice boxes

Use a labeled single-select for each dropdown. The renderer gives every
such field the same wheel. Keep the field visible. Its active line keeps
the field's font, alignment and vertical midpoint even during a partial
swipe. Only the neighboring labels move. Use the interaction color for
the active line and tightly spaced text with a soft shadow above and
below it. Keep the space around the field clear. Keep buttons, navigation
tabs, checkboxes, text inputs and continuous sliders distinct.

| Gesture | Result |
| --- | --- |
| Tap or click the box | Open at its current value. Swipe anywhere on the screen, including beside the text, or scroll with the mouse wheel, then tap a choice to apply it. |
| Hold the box, then drag vertically | Preview the value in the fixed row. Release to apply once. A quick phone swipe over the closed box scrolls the page. |
| Space or Enter, then arrows, Home, End or typing | Open and browse. Enter, Space or Tab accepts. |
| Tap outside, Escape or Android Back | Close without changing the field. |

Disabled choices cannot be applied. Browsing alone never sends a change
to a lineup, filter, setting or saved plan.

## Shared data grammar

### Ratings and attributes

Every player, recruit, coach, and program attribute uses one `RatingCell`
contract. Rating color is meaningful and is not reused for ordinary statistics.

| Value | Meaning | Treatment |
| --- | --- | --- |
| 90–100 | elite | deepest performance green, highest contrast |
| 80–89 | excellent | dark green |
| 70–79 | good | medium green |
| 60–69 | ordinary / playable | amber |
| 50–59 | below standard | orange |
| 0–49 | poor | red; darker as value falls |
| unknown | not scouted / unavailable | slate `??`, never implied truth |

Requirements:

- The numeric value remains visible; color is redundant communication, not the
  only communication.
- All values use the same scale and thresholds everywhere. A recruit's `74`
  cannot be green on one page and orange on another.
- Scouting uncertainty renders a range (`62–74`) plus confidence, with the bar
  spanning the range. A newly revealed direction may use an up/down marker.
- Potential is labeled separately from current ability and may be a range or
  grade only if the simulation contract makes that distinction authoritative.
- Position/role fit is its own value; it does not silently alter displayed
  overall rating.
- Compact tables use a tinted cell and 3 px meter. Inspectors may use a longer
  labeled bar. Both consume the same tokens and accessible label.

### Statistics

Every box score, player table, team table, recap, and history ledger uses one
`StatCell` and column-definition contract.

- Right-align numbers and use tabular numerals.
- Put the sample first or keep it pinned: GP and MIN are always available when
  rates are shown.
- Default player view: `GP · MIN · PTS · REB · AST · STL · BLK · TOV · FG · 3P · FT`.
- Default team view: `W-L · PPG · Opp PPG · Margin · Pace · ORtg · DRtg · eFG% · TOV% · ORB% · FTr`.
- Makes/attempts display together (`5–11`); percentages use one decimal place;
  per-game rates use one decimal; counting totals use integers.
- A national or conference rank appears as quiet secondary text (`#12`), not a
  competing badge. Movement is a signed delta with an arrow.
- Missing is an em dash, zero is `0`, and “not qualified” is explicitly `NQ`.
- Team identity is the sticky first column. The selected metric may receive a
  restrained column tint; the whole row does not become a rainbow.
- `View` controls columns/presets; `Filter` controls included rows. Sort is a
  column behavior. These controls stay distinct.

### Common page states

Every page implements `loading`, `empty`, `ready`, `saving/busy`, `saved`,
`error`, and `unavailable` where applicable. Empty states explain what must
happen for data to exist. Errors keep prior authoritative data visible when
safe. A primary action that cannot work is disabled with a specific reason.

## Current-route migration inventory

| Current route | Current rendering | Target owner | Migration decision |
| --- | --- | --- | --- |
| `week-dashboard` | `WeekDashboardView` | Home · Today | Keep; make it the only default season landing. |
| `inbox-news` | `LeagueInboxView` or `InboxNewsView` | Home · Inbox | Move to a Home tab; unread count lives on Home rail item. |
| `recruiting` | `RecruitingView` | Recruiting · Board | Keep as a primary workspace; add Class Plan, Visits, Commitments tabs. |
| `live-game` | `LiveGameSkeletonView` | contextual game route | Remove from persistent rail; open only for due/live/latest games. |
| `my-team` | `MyTeamView` | Team · Roster | Keep as canonical roster route; remove minutes editing from this tab. |
| `roster` | `MyTeamView` | Team · Roster | Retire as a navigable page; redirect to canonical Team/Roster. |
| `rotation` | `RotationManagementWorkspace` | Team · Rotation | Sole owner of starters, group priorities and 200 target minutes. |
| `game-plan` | `StrategyView` | Team · Game Plan | Keep as opponent/season tactical editor. |
| `schemes` | `StrategyView` | Team · Playbook | Keep as a local Team tab; distinguish installed system from matchup overrides. |
| `practice-development` | `DevelopmentViewRoute` | Team · Practice | Keep; separate weekly team preparation from individual development within page. |
| `staff` | `ProgramsOperationsView` | Program · Staff & Career | Keep content, remove leaf rail item; include coach profile, staff, contract, expectations, jobs. |
| `nil-retention` | `CareersViewRoute` | Program · Operations · Retention | Move beside Facilities and Finance; connect risk to roster and agreements. |
| `program-overview` | `ProgramOverviewView` | Program · Overview | Keep as program identity/trend home, not another weekly dashboard. |
| `facilities` | `ProgramsOperationsView` | Program · Operations · Facilities | Move to nested Operations tab; investment comparison is dominant. |
| `finances-boosters` | `FinanceWorkspace` + embedded operations | Program · Operations · Finance | Move to nested Operations tab; one auditable ledger, no nested duplicate page chrome. |
| `schedule` | `SeasonGamesView` | Program · Schedule | Keep for controlled-program path and editable future games. |
| `league-overview` | `LeagueOverviewView` | League · Overview | Keep as the League landing view for conference races, national polls, and tournament context; drill into exact boards and programs. |
| `programs` | `ProgramDirectoryView` | League · Programs | Keep; connect `onSelectProgram` to addressable program detail. |
| `program-detail` | `ProgramDossierView` or scoped unavailable state | contextual Program dossier | Keep contextual only; open the exact identified program and return to the preserved source route/list state. |
| `scores` | `LeagueScoresView` or `SeasonGamesView` fallback | League · Scores | Rebuild as current-season league score wire with date/week and scope filters. Never fall back to My Schedule. |
| `standings` | `LeagueView` | League · Standings | Keep; conference race and qualification/tiebreak context only. |
| `rankings` | `LeagueView` | League · Rankings | Keep; poll/resume comparison, movement, and rationale. |
| `statistics` | `StatisticsWorkspace` | League · Statistics | Canonical current-season team/player statistics workspace. |
| `leaderboards` | `StatisticsWorkspace` / `TeamStatisticsView` | League · Statistics or History | Retire page: current presets move to Statistics; all-time records move to History. |
| `national-tournament` | `NationalTournamentView` | League · Tournament | Keep; bracket/selection/path, with contextual visibility before and during postseason. |
| `history` | `HistoryView` | History · My Program / National | Split the mixed flow into two explicit top-level tabs. |
| `settings` | editor pack + recovery views | Settings | Split into Game, Accessibility, Data Packs, Save & Recovery tabs. |
| `new-dynasty` | `NewDynastyView` / `DynastyProgramPicker` | onboarding | Keep outside the season rail; use resumable steps and one final create/accept action. |

## Page-purpose specifications

The following defines the target pages after consolidation. “Primary
information” is what owns the first viewport. “Data” lists authoritative inputs,
not values React should derive as simulation truth.

### Home · Today

- **Purpose:** answer “what requires my attention before the next event?”
- **Primary information:** exact next event/opponent; last result; required,
  recommended, and optional tasks; current record/rank; any advance blocker.
- **Primary action:** the exact safe action: `Play North Harbor`, `Simulate to
  Day 41`, `Resolve signing day`, or `Start 2028 season`.
- **Secondary actions:** open Rotation, Game Plan, Practice, Recruiting, latest
  recap, or Schedule without losing the dashboard context.
- **Data:** `DynastySummary`, `WeekDashboard`, next-game/opponent summary,
  roster legality, 200-minute validity, recruiting attention state, practice
  state, inbox unread count, postseason/offseason blocker receipts.
- **Location:** Home / Today; default landing after load, creation, game finish,
  or calendar advance.

#### Home and Inbox update controls

PAGE-001 development inventory, pending independent verification. Use a
Division I save before and after a weekly release.

| Action | Visible control and condition | Expected result and relaunch |
| --- | --- | --- |
| home.week | This week → Inbox | Review outstanding decisions before news. Both views read the same saved state. |
| home.recruiting | Recruiting, Review recruiting, Advance anyway | Open the board to spend points, handle visits and make offers. Warn before crossing a deadline. Only the explicit override skips the warning. |
| home.rotation | Rotation | Open assignments to fill 200 minutes or replace ineligible players. Recalculate the reminder from saved assignments. |
| home.practice | Practice for fatigue or a saved player decision | Open the named player. Lead with Chemistry & people for pending eligibility, injury, discipline, transfer, leadership or role issues. |
| home.finances | Finances when an installment is payable | Open team finances. Exclude outstanding offers and previously paid installments. |
| home.resume | Resume game, Continue postseason | Resume the saved game or advance to the next postseason decision when no matchup is scheduled. |
| home.media-poll | Home → Media Top 25, below Recruiting, or Inbox → Rankings. Available when the saved dashboard provides the poll schedule. | Open League → Rankings on Media. Show the next release through the final regular-season edition. Keep New until the rankings data loads. A skipped edition omits movement. |
| home.latest-final | Home → Schedule → New · Box score, or Inbox → Latest final, after a new controlled game finishes. | Open that game’s recap. Loading or a failed request leaves the cue intact. Only the matching recap clears it. Omit the result row before the first final. |

Read markers belong to the current device, save, season and program. The
first load establishes a baseline. Missing local storage must leave ranks,
dates and game links usable. Neither action changes dynasty data.

### Home · Inbox

- **Purpose:** explain what changed in the saved world and which changes need a
  response.
- **Primary information:** unread actionable events grouped by day and source,
  then results, rankings, recruiting, injuries/eligibility, staff, and program
  news.
- **Primary action:** open the source entity or required response.
- **Secondary actions:** mark read/unread, filter event type, season, program,
  conference, or “actionable only.”
- **Data:** league-memory events with typed source route/entity, read state,
  day/season, program identities, explanations, action requirement, and source
  digest.
- **Location:** Home / Inbox. It is not a separate permanent rail link.

### Recruiting · Board

- **Purpose:** decide which prospects deserve scarce scouting, attention,
  visits, offers, and contingency slots.
- **Primary information:** class needs pinned above a sortable prospect ledger;
  inline race on phones and a selected prospect inspector on desktop; weekly budget/attention always
  visible.
- **Primary action:** commit the selected recruiting action (`Scout`, `Add to
  board`, `Allocate`, `Schedule visit`, `Offer`) and receive a saved receipt.
- **Secondary actions:** search/filter by pool, position, class, region, rating
  range, potential, fit, interest, battle position, and board status; compare
  prospects; advance recruiting checkpoint only when valid.
- **Data:** recruiting board/cycle, roster-by-class projection, scholarships or
  roster slots, weekly attention and visit capacity, scouted rating ranges,
  confidence/revision, fit, interests, contenders, offer/visit/commit status,
  economy revision and command receipts.
- **Location:** standalone Recruiting workspace / Board.

#### Phone recruiting controls

| Control | Result |
| --- | --- |
| Prospect row | Expand one race at a time. Show leading schools and offers, our settled interest and rank, pending pitch gains and estimated rival interest in 50-point ranges. Tap again or go Back to collapse. |
| Add to targets | Save the selected off-board recruit. Open, off board keeps the adjacent player in view. |
| Scout player | Spend five points once. Show saved scouting and weekly points on the same row. |
| Pitch, Schedule visit, Make offer | Open the selected recruit’s editor. Keep costs, eligibility, confirmation and cancellation behavior from the full profile. |
| Complete visit | Resolve the selected visit when due. |
| Replacing | On a target, choose a roster player by ID. Select Unassigned to remove the link. Changes save immediately. |
| Full profile | Open the same prospect’s report, priority controls, offer details and visit management. Back returns to the expanded row. |

#### Class discovery and opening targets

- The position buttons, pool, minimum stars, maximum ask, affordability,
  status, sort and reverse controls apply to the whole class before paging.
  Search accepts a name, region, archetype or exact rank with a leading #.
  Clear filters returns to the current list. Phone tabs retain their
  selections while switching between lists.
- Recommended selects open races where the school ranks in the top three
  and, when initialized, the budget covers the minimum. The four highest ranks at each
  position in each ask range (up to $250K, over $250K through $1M, above
  $1M) make the list after the other filters. We lead requires
  first place. Open, off board excludes active targets. The + Target
  action uses the same saved mutation as the dossier.
- On Targets and Class, the status filter includes Worked on (saved
  points, scouting, last pitch, offer or visit) and Spent this week
  (positive weekly points). Both apply before pagination. A suggestion
  or priority alone counts as neither. Show this week's spend separately
  from the last pitch, offer amount, visit state and upcoming decisions.
- New boards seed one priority target up to $1M and one backup up to
  $250k per position when available, preferring top-three standing.
  The first three national prospects are on Watch while their pools are
  open. These are editable suggestions. The game makes no offer for you.
- The national and position ranks include every pool. The stars and
  decimal grade show public evaluation. Estimated OVR reflects present
  ability on the roster scale, using only a public projection until
  scouted. See [class calibration](recruiting-calibration.md).

Pitch attention comes out of the weekly budget on submission. Interest from
all of this week’s pitches posts once at the weekly reset, after prior gains
fade and before decisions. The Review list shows the net change. Scouting
spends attention immediately and adds no interest. Offers and visits keep
their own timing. Earlier saves retain interest already credited.

#### Annual market values

The 2026–27 model prices a year of guaranteed recruiting compensation.
The UI calls this NIL. Estimates exclude independent endorsements and do
not represent a player's actual contracts or a whole roster budget.

- [CBS Sports' October 2026 reporting](https://www.cbssports.com/college-basketball/news/nil-roster-spending-value-tiers-ncaa-hoops-2026-27-season/)
  informs the top transfer benchmarks of about $4M for guards and wings
  and $5M for centers.
- [RosterIndex's December 2026 role estimates](https://rosterindex.com/portal/basketball)
  combine revenue sharing and third-party NIL. They inform the scale
  for reserve, rotation and starting talent. They are modeled estimates.
- The game interpolates between public grades to cover the full field.
  Transfer guards at grades 750, 820 and 920 command $200k, $500k and
  $1.85M. Forwards at PF get a 10% premium and centers 25%.
  The international, high school and junior college multipliers of
  85%, 75% and 60% are game tuning assumptions. Values round to $1,000.
  Every team sees the same price regardless of its budget. Scouting
  changes what you know about the player, never the price.
- Prices use the same dollar scale across dynasty years. A new recruiting
  cycle samples the head coach's offense for role fit. Older cycles without
  that information use neutral scheme points. Signed agreements remain in
  force. A pending offer below half can be withdrawn and replaced, and
  the next weekly decision reopens an ineligible verbal.

#### Offer controls

| Control | Decision | Effect |
| --- | --- | --- |
| Annual NIL, amount buttons, slider, Minimum and Reset | Compare the guarantee to the public market value and available budget. | Draft only. Minimum sets exactly 50%. Below 50% blocks review. Market earns 1,000 bonus points, capped at 1,250. |
| Lineup and minutes | Choose reserve through featured starter and a minutes range. | Existing positional promises constrain the offer. |
| On court | Compare fit points and choose a basketball role. | The offer adds fit points. On arrival, the winning role influences playing tendencies without changing skill ratings. |
| Review offer, Send offer or Cancel | Check the complete terms and funds left. | Sending reserves funds. Cancel retains the draft. |

### Recruiting · Class Plan

- **Purpose:** answer “what will next year's roster still be missing if the
  current class signs?”
- **Primary information:** position/role matrix for current roster, projected
  departures, signed commitments, active targets, and remaining need across the
  next two seasons.
- **Primary action:** convert a roster gap into a saved board filter/focus.
- **Secondary actions:** reorder priorities, set contingency depth, compare
  target against incumbent/projected players, view class quality and balance.
- **Data:** roster class years/eligibility/transfer/draft risk, commitments,
  projected roles, positional minutes, board prospects, class limits.
- **Location:** Recruiting / Class Plan; cross-linked from Team/Roster.

#### Class Plan controls

| Control | Result |
| --- | --- |
| Class Plan beside Targets | Show next season’s roster by position and group current players by outlook. Portal risk is the staff estimate of entering the portal. A known decision takes precedence. |
| Assign target | Choose an active target to cover a specific player. Repeat for backups. The plan includes targets outside the current page and filters. Changing priority keeps the link. Removing a target clears it. |
| Replacement or unassigned prospect row | Open that exact prospect on the Class list. |
| Find prospects | Open unassigned off-board prospects at the incumbent’s position sorted by interest. Use + Target, then Replacing to save the link. |

Only commitments change incoming depth. At-risk players remain in the
projection until a departure is confirmed. Several backup options for one
player create no extra openings, offers or commitments.

### Recruiting · Visits

- **Purpose:** allocate limited visit dates and pitches without conflicts.
- **Primary information:** date/availability calendar, scheduled prospects,
  visit cost, pitch fit, rivalry/home-game leverage, and conflicts.
- **Primary action:** schedule or reschedule a visit.
- **Secondary actions:** choose pitch/host, cancel, open prospect, open game.
- **Data:** recruit availability, program calendar, visit capacity/cost,
  interests, pitch grades, scheduled games/events, authoritative visit state.
- **Location:** Recruiting / Visits.

### Recruiting · Commitments

- **Purpose:** understand who has signed, who is soft/firm, and where the class
  is exposed.
- **Primary information:** commitment ledger with status, rating/potential
  range, role, date, conditions, and class-fit consequence.
- **Primary action:** resolve a required offer/agreement/signing checkpoint.
- **Secondary actions:** open player, inspect timeline, withdraw where rules
  allow, compare class nationally.
- **Data:** commitment/offer/agreement records, signing phase, scholarship/slot
  counts, class ranking and roster projection.
- **Location:** Recruiting / Commitments; historical classes move to History.

### Team · Roster

- **Purpose:** answer “who do I have, what can each player do, and who needs
  attention?”
- **Primary information:** one dense roster ledger grouped or filtered by role,
  with eligibility/availability, class, position, OVR/POT, key ratings, season
  sample, role, morale/retention risk, and current minutes.
- **Primary action:** open the selected player's persistent inspector/profile.
- **Secondary actions:** set role, shortlist for development, filter/sort,
  change view preset, open Rotation or Class Plan.
- **Data:** `ProgramRosterView`, player identity, eligibility/availability,
  ratings with provenance, assignments, stats, health/load, morale/chemistry,
  agreement/transfer/draft signals.
- **Location:** Team / Roster. It displays minutes but does not edit them.

#### Player profile controls

Tap a roster row to open that player. The generated portrait follows the
player ID from recruiting through signing and changes of school. It is
decorative beside a name and has no separate tap target.

- On phones, tap a recent opponent for that game's line and shot chart.
  Back returns to the player. Back again restores the sorted roster.
- Expand Conditioning for stamina, fatigue and workload. The position
  ratings show the saved minute allocation beneath each position.
- With a saved Practice plan, expand Skill ratings for the player's
  strongest skills first or Development for potential, training, morale,
  trust, role satisfaction and transfer risk.
- Expand Season totals & efficiency after a recorded appearance to compare
  per-game production with totals. A dash means there is no denominator.
  Tap any open heading again to collapse it. Desktop supports Enter and
  Space on the same headings and Escape to return to the roster.

### Team · Rotation

The coach selects five starters, allocates 200 target minutes and gives
priority to groups of two to five players. On phones, open Roster → Edit
rotation or Menu → Rotation. Minutes and Groups share a single draft, shown
together in Plan on desktop. The editor
validates availability, position coverage, group membership and the budget
before the revision-checked save. Projected fives estimates overlap. Season
results compares combinations using possession data from completed games.
The staff chooses substitutions during play. Live Coach allows manual changes.

#### Rotation control inventory

| Visible controls | When available and what to verify | Persistence |
| --- | --- | --- |
| Roster → Edit rotation, Menu → Rotation | Open the current program’s rotation. | Navigation |
| Auto-set | Draft 200 minutes and five starters from position fit, eligibility, limits, stamina, fatigue and workload. Retain groups or propose a closing five and guard coverage. Undo reverses the recommendation. | Draft |
| Change starters, Hide starters | Expand or collapse the five starter selectors on a phone. | View only |
| Swap role and minutes | Tap a player, choose an eligible swap and verify both targets and starting roles. Keep group membership attached to players. | Draft |
| Compare shared minutes, Player | Open Groups for the selected player or switch the comparison subject. | View only |
| Minutes, Groups, Fives, Results on phones / Plan, Projected fives, Season results on desktop | Inspect the draft, estimated overlap or completed regular-season games. Unbalanced plans explain missing projections. | View only |
| Starting PG, SG, SF, PF, C | Select eligible starters with minutes. Moving a starter fills his old slot with an eligible teammate when possible. A missing replacement leaves the five unchanged. | Draft |
| Minutes by position, player names under each bar | Expand the five 40-minute bars. Select a player to open his editor. Compare his share across positions. | View only |
| Position bar or Edit, minus and plus, exact minutes, Apply position split, Cancel | Show all eligible players including reserves, their position rating (OVR when unavailable), starter role, total and remaining capacity. Move minutes in steps up to five or type a number. Keep 40 at this position and leave the other four intact. Enforce player limits and keep starters and group members active. Cancel or Back discards this edit. Apply holds the changed splits. Undo reverses one transfer. | Draft, then existing rotation save |
| Suggested splits | Choose a full position or a pair at the current total. Two-position players also get weighted options. Preview teammate changes by position before Apply split. Check Cancel edits, exact entry and Undo. | Player editor |
| Position minute fields, Apply split, Cancel edits, Auto split | Give a multi-position player whole minutes at each eligible position, including zero. Apply updates his total and holds those minutes during teammate edits. Unapplied changes block Save until applied or canceled. Auto-balance fits the remaining minutes. Manual mode allows incomplete drafts. Auto split or editing that player’s total releases the constraint. Auto-set replaces the draft. Verify Undo and save a changed split with the same total. | Exact position minutes save with the rotation. Locks are local to this editor session. |
| Player row, Compare with | Inspect one player and select another active player to compare time together, apart and resting. | View only |
| Auto-balance, minute bar, target field | On a phone, press anywhere on an eligible player’s name bar and slide left or right to preview fewer or more minutes. Each notch marks five minutes up to the player’s limit. Release to apply in one-minute increments. Scrolling or cancelling leaves the draft intact. Tap to reveal the full-width slider. Drag or use arrow keys to change minutes. Tap the number to type an exact target. A drag is one undoable change. Enter accepts and Escape cancels an entry. A failed transfer leaves targets intact. | Draft |
| Add group, Edit, Remove, Priority | Add up to 12 groups, change or remove a group and reprioritize it. Remove a group to make space. | Draft |
| Group name, Instruction, Priority, player checkboxes | Choose two to five active players. Check eligibility and position conflicts. | Group editor |
| Shared minute goal, Maximum on the floor | Set an optional goal for Play together or a cap below group size for Limit overlap. | Group editor |
| Apply group, Cancel | Apply valid changes to the draft or discard the edit with Cancel or Escape. | Draft |
| Undo, Reset | Reverse the last change or restore the saved plan after editing. | Draft |
| Save (Save rotation on desktop), Keep editing, Commit rotation | Finish the current game and any open group editor. Confirm a changed, valid 200-minute plan. Check the saved revision after relaunch. A failed save keeps the draft. | One atomic save |
| Compare, Combination, Retry | Choose a saved group, pair or five and inspect possession splits. Retry a failed read. | View only |
| Live Coach player coming out, player coming in, Sub | At a coaching window choose an active player and eligible reserve. Check the substitution in the game and after resume. | Game history only |

### Team · Game Plan

- **Purpose:** decide how this roster will attack the next opponent.
- **Primary information:** controlled team vs opponent comparison, opponent
  tendencies, and the active opponent override relative to season defaults.
- **Primary action:** save the opponent-specific plan or explicitly use the
  season default.
- **Secondary actions:** pace, shot profile, offensive priorities, transition,
  coverage, pressure, rebounding, matchup assignments, reset/clear override.
- **Data:** `GamePlanView`, opponent identity/tendencies, rotation state,
  available roster, staff recommendations, strategy revision/receipt.
- **Location:** Team / Game Plan; defaults and opponent override are visibly
  separated.

### Team · Practice

- **Purpose:** spend limited preparation and development capacity before the
  next event.
- **Primary information:** weekly team focus and load at top; selected player's
  individual plan and evidence below/in an inspector.
- **Primary action:** save the weekly practice plan.
- **Secondary actions:** individual skill focus, intensity/recovery, chemistry
  partner, development/recovery checkpoint when due, delegate to staff.
- **Data:** development authority/revision, next opponent, team/player plans,
  workload, medical/eligibility, staff ability, confidence and checkpoint
  receipts.
- **Location:** Team / Practice.

### Team · Playbook

- **Purpose:** define the actions and coverages the team knows, not the choices
  for one opponent.
- **Primary information:** installed offensive and defensive libraries with
  familiarity, fit, teaching cost, and which items the current Game Plan uses.
- **Primary action:** install/remove or prioritize a scheme within constraints.
- **Secondary actions:** filter offense/defense/situation, inspect diagram,
  compare fit, set season default, send to Game Plan.
- **Data:** scheme catalog, installed set, familiarity/proficiency, roster fit,
  practice cost, staff bonuses, game-plan references, revision.
- **Location:** Team / Playbook.

### Program · Overview

- **Purpose:** answer “what kind of program am I building and how is it
  trending?”
- **Primary information:** identity, expectations/job security, prestige,
  conference context, fan/arena pulse, and multi-year performance/recruiting/
  development trend.
- **Primary action:** open the most relevant program decision or My Program
  History.
- **Secondary actions:** inspect rival, conference, recent seasons, arena,
  recruiting outcomes, draft/pro advancement, and milestones.
- **Data:** program identity, current dashboard/standing, coach expectation,
  prestige/attributes, facilities, economy summary, multi-year program records.
- **Location:** Program / Overview. It is strategic and multi-year, not a clone
  of Home/Today.

### Program · Staff & Career

- **Purpose:** understand staff capability, contracts, expectations, job
  security, and career opportunities.
- **Primary information:** current staff table and controlled coach dossier;
  open vacancy/offer/decision receives priority when present.
- **Primary action:** resolve the active staff or career decision.
- **Secondary actions:** inspect coach, responsibilities, abilities, contract,
  evaluations, candidates, job offers, and career timeline.
- **Data:** programs operations/careers authority, coach identities/abilities,
  roles, contracts, expectations/opinion, candidates/offers, command capability
  and receipts.
- **Location:** Program / Staff & Career.

### Program · Operations · Retention

- **Purpose:** decide which players are at risk and which promises, roles, or
  resources can realistically keep them.
- **Primary information:** retention-risk ledger sorted by urgency with causes,
  current promises/agreement, projected role/minutes, and available capacity.
- **Primary action:** make and save a retention action.
- **Secondary actions:** evaluate risk, compare cost/consequence, open Rotation,
  transfer ledger, or player profile.
- **Data:** careers/economy authority, player risk factors, promises,
  agreements/endorsements, role/minutes, budget, decision deadlines, receipts.
- **Location:** Program / Operations / Retention.

### Program · Operations · Facilities

- **Purpose:** compare long-horizon capital investments.
- **Primary information:** facility inventory plus current-vs-next-level rows
  showing cost, construction time, maintenance, effect, and dependency.
- **Primary action:** start/advance the selected valid project.
- **Secondary actions:** compare projects, inspect effect provenance, view
  finance capacity and prior projects.
- **Data:** facilities/projects, level/effects, costs/maintenance, quotes,
  program/economy revision, enabled command capability and receipt.
- **Location:** Program / Operations / Facilities.

### Program · Operations · Finance & Boosters

- **Purpose:** know what money is available, committed, conditional, or at risk.
- **Primary information:** auditable current/future ledger grouped by revenue,
  staff, player agreements, operations, capital projects, and booster sources.
- **Primary action:** submit or resolve the selected financial/booster decision.
- **Secondary actions:** inspect line-item provenance, quote future obligation,
  filter season/category, open associated player/staff/project.
- **Data:** economy view, capital summary, booster requests/resources,
  agreements/endorsements, staff costs, project costs, future commitments,
  revision/digest/receipts.
- **Location:** Program / Operations / Finance & Boosters.

### Program · Schedule

- **Purpose:** understand the controlled program's competitive path and open
  the next or prior game.
- **Primary information:** chronological season ledger with result/status,
  opponent, site, game type/round, rank snapshot, and team/opponent record.
- **Primary action:** play/watch/sim the due game, or open the selected final.
- **Secondary actions:** filter month/game type, open opponent, negotiate future
  nonconference games when allowed, advance when no game blocks the calendar.
- **Data:** controlled-program full schedule, game IDs/status/scores/site/type,
  opponent identities and rank/record snapshots, editable schedule authority,
  next-event blocker and game receipts.
- **Location:** Program / Schedule. It never shows an all-league score wire.

### League · Scores

- **Purpose:** answer “what happened across the league on this day or in this
  week?”
- **Primary information:** date rail plus compact games grouped by day and game
  type; selected game opens a recap inspector without losing the list.
- **Primary action:** open the selected game recap or eligible live game.
- **Secondary actions:** move day/week/range, filter conference/team/tournament/
  status, sort by time/upset/margin/rank, favorite a team, jump to bracket.
- **Data:** typed game ID, season/day/date, status, home/away/neutral, teams,
  scores, ranks at tip, records, conference IDs, game type/phase/round, start
  order, classic/upset indicators, recap availability.
- **Location:** League / Scores for the current season. Archived ranges deep-link
  to History / National / Games with filters preserved.

### League · Standings

- **Purpose:** show who controls each conference race and why.
- **Primary information:** selected conference table in official tiebreak order
  with overall/conference record, streak, games back, qualification line, and
  controlled program pinned.
- **Primary action:** open a program or its remaining schedule.
- **Secondary actions:** change conference/division, inspect tiebreak, compare
  projected seeds, open conference tournament.
- **Data:** league snapshot, conferences, ordered entries, tiebreak fields,
  qualification rules/seeds, program identities, current day.
- **Location:** League / Standings.

### League · Rankings

- **Purpose:** explain how teams are evaluated and who is moving.
- **Primary information:** selected poll/committee table with current rank,
  movement, record, résumé anchors, and controlled program pinned.
- **Primary action:** open a program résumé.
- **Secondary actions:** switch poll, compare two programs, inspect movement and
  rationale, jump to Tournament selection watch.
- **Data:** all published poll snapshots, prior rank, scores/basis points,
  résumé metrics and explanations, program identity/record, snapshot day.
- **Location:** League / Rankings.

### League · Statistics

- **Purpose:** compare current-season performance in the right sample/context.
- **Primary information:** Player/Team toggle, season/scope controls, then a
  dense sortable table using the shared stat grammar.
- **Primary action:** open the selected player/program statistics profile.
- **Secondary actions:** choose saved view/columns, filter rows, totals/per-game
  toggle, minimum qualification, conference/team/position, export.
- **Data:** team and player stats, GP/MIN samples, traditional and advanced
  metrics, qualification rules, program/player identities, season scope.
- **Location:** League / Statistics. Current leaderboards are presets here.

### League · Tournament

- **Purpose:** show the current postseason field, selection stakes, and path.
- **Primary information:** during season, selection/bubble board and program
  résumé; after reveal, the bracket; selected program path remains available.
- **Primary action:** open/play the controlled program's next tournament game.
- **Secondary actions:** inspect seed/rationale, open team/game, switch region/
  round, open tournament Scores.
- **Data:** tournament authority, field/seeds, bracket nodes, statuses/scores,
  selection résumé and explanations, controlled program path, transition
  receipt.
- **Location:** League / Tournament; surfaced contextually near postseason.

### League · Programs

- **Purpose:** find any program and enter its persistent entity history.
- **Primary information:** compact sortable directory, not a card gallery:
  program, conference, record/rank, prestige, roster/talent, coach, location.
- **Primary action:** open the selected program.
- **Secondary actions:** search, conference/region/prestige filter, compare,
  open schedule/roster/history directly.
- **Data:** program identities, league standings/rankings, prestige/attributes,
  controlled marker, coach and roster/talent summary.
- **Location:** League / Programs.

#### Public scouting controls

| Control | Result |
| --- | --- |
| Home opponent, League team name or mark, Programs school | Open that school’s Feed. Read-only scouting never switches control. |
| Search programs, Conference, Sort by | Match school, location, conference or arena. Combine with conference and sort by school, media rank or wins. Clear filters or Show all programs resets search and conference. |
| Roster in the directory, Full roster on Feed | Open that team's roster with the projected five first. |
| Feed, Schedule, Plays, Players | Stay with the same program. Read the selected school’s Quad 1, 2 and 3 records from its current regular-season team sheet. See recent margins, starters and games. Open play logs from detailed games and browse the roster. |
| View bio, School, Coaches, History, Team feed | Review the arena and facilities, head coach and archived records or return to the feed. The season shortcut opens History. |
| Compare, comparison school, Close comparison | Compare season scoring and record to another program. |
| Splits, Hide splits | Show home, away and neutral records and average margins. |
| Play log game, Earlier plays, Later plays | Open a saved log or move through it by 100 plays.  |
| All, Guards, Wings, Bigs | Filter primary positions. Shooting guards appear with guards and wings. |
| OVR, PPG, RPG, APG, MPG | Sort descending, then reverse. Missing statistics stay last. Show lineup restores the rotation order. |
| Player name or portrait | Open the exact profile with skills, position ratings and any recorded production. Close returns to the same roster and sort. No development or rotation changes. |
| Head coach | Open the school’s Coaches page with the coach's preferred systems and abilities. |
| Schedule opponent, final | Open that opponent’s Feed or the exact recorded box score. Simulated scores without detailed game data are labeled Score only. They contribute to the team record and do not contribute to player averages. |
| Back, Android Back | Close the player, retrace opponent schedules, then return to the source. The directory, standings and rankings retain filters and scroll within the session. |
| Retry | Request the selected school’s data again after a failed read. |

### History · My Program

- **Purpose:** answer “what have I built here?” without national noise.
- **Primary information:** season timeline for the controlled program with
  record, conference finish, postseason finish, final rank, class result,
  awards, and major program change.
- **Primary action:** open a selected season dossier.
- **Secondary actions:** switch Seasons/Games/Awards/Records, open roster,
  schedule, player, coach, recap, rival matchup, or milestone. In coach mode,
  toggle `Current program` and `Coaching career`.
- **Data:** controlled-program year records and games, final standings/rankings,
  postseason, roster/staff, recruiting classes, transfers/draft outcomes,
  awards/records, prestige/facility/economy milestones, coach tenures.
- **Location:** History / My Program. Current season may appear as clearly
  labeled live context; archived years are immutable.

### History · National

- **Purpose:** answer “what happened in the whole college-basketball world that
  year?”
- **Primary information:** season rows/dossiers with national champion,
  tournament, conference champions, major awards, final top teams, and stat
  leaders.
- **Primary action:** open the selected season or durable entity.
- **Secondary actions:** switch Seasons/Games/Awards/Records, open bracket,
  final standings/rankings, recruiting classes, coach changes, or game recap.
- **Data:** complete season archive, champion/bracket, final standings/polls,
  awards, statistical leaders/records, conference winners, recruiting classes,
  staff changes, all-game index and stable entity identities.
- **Location:** History / National. Historical score-range selection lands in
  National / Games, never in current Scores.

### Settings

- **Purpose:** configure the game and protect the save without mixing system
  tools into season management.
- **Primary information:** local tab-specific settings and current save health.
- **Primary action:** apply a validated setting/import/restore operation.
- **Secondary actions:** Game rules/preferences; Accessibility; Data Pack
  preview/apply; Save & Recovery create/verify/restore.
- **Data:** settings schemas, editor-pack authority/preview, dynasty summary,
  backup catalog/integrity/restore preview, command receipts.
- **Location:** Settings at the bottom of the command rail.

#### Game accent controls

In Settings → Game, choose basketball orange, court gold, green, blue,
purple or varsity red. A check marks the selected swatch. Hex accepts six
digits with or without a leading #. Invalid edits keep the last valid choice.
Dark colors keep their entered value and show the lighter tint used for text.
Reset returns to basketball orange. Check the selected tab, navigation,
focus outline and text actions immediately and after relaunch. Other coach
preferences, team colors, ratings and results stay unchanged. Android keeps
these local preferences separate for each dynasty.

### New Dynasty onboarding

- **Purpose:** create one valid saved world and choose who the player controls.
- **Primary information:** a resumable stepper: world/rules, dynasty mode,
  program/coach, identity, review.
- **Primary action:** create the league or accept the appointment at the final
  step.
- **Secondary actions:** search/filter programs, inspect program fit and
  expectations, back/forward without losing selections.
- **Data:** creation options/seed/rules, program directory and attributes,
  dynasty mode/control, validation errors, creation/configuration receipts.
- **Location:** outside the season shell; successful completion lands on Home.

## Scores interaction specification

Scores is the clearest example of why page purpose must drive layout.

```text
Scores  [Day | Week | Custom]  [<] Aug 17—23 [>] [Today]
        Sun 17  Mon 18  Tue 19  Wed 20  Thu 21  Fri 22  Sat 23
          8      12      4       18      9       7       14
        Scope: All / My conference / My team / Favorites
        Conference [All]  Team [Any]  Game type [All]  Status [All]

Wed Aug 20 · Conference games
  Final  #4 Harbor State 78   Pine Tech 71       [Recap]
  7:00   North Union          Lake City           [Open]
Wed Aug 20 · National tournament
  Final  East 2 ...                                [Recap] [Bracket]
```

Requirements:

1. Default to the calendar's current seven-day window, with the current day
   selected. Basketball has multiple games per week, so week is a browsing
   frame, not the simulation step.
2. The date rail exposes prior/next week buttons, direct day buttons with game
   counts, Today, and a `Day / Week / Custom` scope. Custom uses an accessible
   two-handle day-index range or equivalent start/end date controls.
3. Filters are additive and URL/state-addressable: conference, team, game type
   (`nonconference`, `conference`, `conference tournament`, `national
   tournament`), status, ranked-only, favorites.
4. The sort defaults to chronological. Optional sorts are biggest upset,
   closest margin, and highest-ranked matchup. Sort never destroys date groups
   unless the player chooses a non-chronological view.
5. A row always opens a typed game route. Final opens recap; live opens
   Gamecast; scheduled opens matchup. No raw game ID appears as user-facing
   detail.
6. Tournament filtering stays on Scores for current-season results; Bracket is
   a parallel visualization under League/Tournament.
7. Selecting an archived season moves into History/National/Games. The same
   date/team/game-type filters remain populated so the user does not start over.

### Required contract change for Scores

`LeagueMemoryEvent.kind === "final"` currently supplies `sourceId`, day, two
program IDs, and scores. Replace or augment this with a typed game projection:

```ts
interface ScoreWireGame {
  gameId: string;
  seasonId: string;
  seasonYear: number;
  day: number;
  status: "scheduled" | "live" | "final";
  phase:
    | "nonConference"
    | "conference"
    | "conferenceTournament"
    | "nationalPostseason";
  roundLabel?: string;
  conferenceId?: string;
  neutralSite: boolean;
  homeProgramId: string;
  awayProgramId: string;
  homeScore?: number;
  awayScore?: number;
  homeRankAtTip?: number;
  awayRankAtTip?: number;
  homeRecordAtTip?: string;
  awayRecordAtTip?: string;
  startOrder?: number;
  recapAvailable: boolean;
}
```

The query boundary accepts season, inclusive day range, scope filters, sort,
cursor, and limit. Filtering thousands of games in React after loading every
row is not the target.

## History split specification

History has exactly two primary tabs:

1. **My Program** — controlled-program and coaching-career memory. This answers
   personal dynasty questions.
2. **National** — the world's season archive. This answers league questions.

Both tabs use the same secondary structure (`Seasons`, `Games`, `Awards`,
`Records`) so learned navigation transfers. Their data does not mix in the
same default ledger.

### My Program season dossier

- header: season, coach/program, record, conference finish, final rank,
  postseason finish;
- team: roster, rotation leaders, statistical leaders, awards, departures;
- building: recruiting class, transfers, draft/pro outcomes, staff changes;
- program: prestige, facility, finance, expectation and rivalry milestones;
- games: full controlled schedule with linked recaps;
- records: records set/broken and year-over-year trends.

### National season dossier

- champion and complete bracket;
- conference champions and final standings;
- final polls/résumés;
- national/conference awards;
- statistical leaders and new records;
- recruiting classes and transfer movement;
- coach carousel and major program changes;
- searchable all-game index.

### Required history contract additions

`HistorySeasonDetail` currently exposes champion IDs, one controlled-program
record, controlled games, awards, and records. It does not fully support the two
dossiers. Add versioned projections for:

- final conference standings and polls;
- tournament bracket/round result references;
- national/team/player stat leaders with samples;
- program season roster and staff references;
- recruiting class and transfer/draft outcomes;
- coach tenures/changes;
- program prestige, facility, and finance milestones;
- a paged all-game archive query;
- explicit rules/version context for the archived season.

## Entity navigation requirements

The redesigned information architecture fails if names are not links.

- Any program mark/name opens Program detail.
- Any player name opens Player detail.
- Any coach name opens Coach detail.
- Any score or game context opens the correct Game state.
- Any prospect name opens Prospect detail.
- Entity headers expose local tabs and back-to-source.
- Historical entities resolve their archived identity even if a current entity
  with the same display name exists.
- Current list filters, sort, column view, selection, and scroll survive the
  round trip.

## Implementation sequence

1. **Route ownership:** introduce workspace metadata and redirects for
   `roster` and `leaderboards`; remove transient routes from the persistent
   rail; implement local tabs.
2. **Shared grammar:** ship `RatingCell`, `StatCell`, column presets, filter bar,
   table density, identity links, common page states, and spacing tokens.
3. **Critical playable loop:** Home → Rotation → Game Plan → game mode → live/
   instant simulation → recap → Home, with persisted receipts.
4. **Recruiting loop:** Class Plan → Board action → visit/offer/attention →
   recruiting checkpoint → updated Board/Commitments.
5. **Schedule and Scores:** keep controlled schedule and national score wire
   separate; add typed game navigation and score-wire query.
6. **Team and Program workspaces:** migrate leaf pages into tabs and remove
   duplicated nested chrome.
7. **History split:** deliver My Program first, then National, then complete
   durable entity links and archived score browsing.
8. **Route-by-route verification:** keyboard, 1280/1440/1680 widths, loading/
   empty/error/saving, long names, maximum tables, and one complete multi-week
   playthrough in the shared T3 preview.

## Acceptance criteria

- The persistent rail has seven workspace entries, not 25 leaf links.
- No two visible routes claim ownership of the same decision.
- Every page's first viewport answers its key question and presents no more
  than one primary action.
- All rating displays use the same thresholds, accessible label, and semantic
  gradient.
- All statistical tables use the same number formatting, sample, sort, missing
  value, and identity-link rules.
- Scores can browse day/week/custom ranges, filter league/team/tournament, and
  open a typed game route.
- Schedule remains the controlled program's path; Scores remains the league
  wire.
- History visibly separates My Program and National before choosing a season.
- Live Game and New Dynasty are contextual flows, not permanent season links.
- No program, player, coach, prospect, or game identity ends in a dead label.
- No raw stable ID is shown as ordinary user-facing copy.
- Program/coach context never escapes the rail; all work surfaces fit at 1280
  px without app-level horizontal scrolling or clipped actions.
- Recruiting and the full game loop are verified through real mutations and
  reloads, not render-only tests.
