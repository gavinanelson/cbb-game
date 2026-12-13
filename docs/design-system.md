# CBB Coach Desktop Design System

> **Superseded visual direction (August 2026).** The Arena Night / Premium
> Broadcast system below is retained only to explain legacy selectors during
> migration. New product work follows
> [`football-coach-basketball-blueprint.md`](football-coach-basketball-blueprint.md)
> and the `coach-ui` token layer. The new system is a calm, blue-charcoal,
> desktop management simulation with an approximately 280 px navigation rail,
> a 72 px season toolbar, Archivo/system-sans typography, amber navigation,
> cobalt utilities, green advance actions, dense tables, and original
> basketball-specific interactions.

## Legacy design thesis

CBB Dynasty blends **Arena Night** and **Premium Broadcast**: a cinematic
college-basketball atmosphere wrapped around a serious front-office operating
system. It should feel part arena control room, part national-game broadcast,
and part recruiting ledger. The result is a working instrument for a coach
making consequential decisions across a long season, but it carries the
confidence, team identity, and visual energy of an expensive sports game.

The locked reference viewport is **1680 × 909**. At that size the interface
uses a fixed 204 px navigation rail, a 58 px season bar, one compact
decision/possession ribbon, and a full-bleed arena-night workboard. Normal pages
do not use bottom navigation or a generic interchangeable-card shell. The
hierarchy favors the current decision, program identity, next competitive
moment, and their evidence.

The signature visual is the **broadcast matchup stage**: a selectively branded
hero surface for the next opponent, live score, postseason path, or major
commitment. It uses program marks or monograms, a strong central game/decision
spine, and a restrained arena-light treatment. It is never repeated behind
ordinary cards. The generated per-program SVG identity set is staged as
content-addressed, locally packaged assets and is used by the shared shell,
dashboard, team, recruiting, and live-game surfaces. A stable monogram remains
the error and preview fallback.

The current runtime `ProgramView` does not expose the pack's stable
`logoAssetId`. The renderer therefore verifies an ID/name catalog match first
and uses unique exact generated display-name lookup when a seeded world has
shuffled program IDs. This is a bounded compatibility fallback, not proof of
stable asset-ID identity binding. Preview-only or unmatched programs retain
their monogram instead of borrowing another program's mark.
The compact **possession ribbon** remains the persistent operational signal for
season position, simulation progress, live-game state, and the next decision
window.

## Visual principles

1. **Operate with broadcast confidence.** Screens lead with the action,
   matchup, comparison, or decision the user can make, and give the most
   important competitive context the scale it deserves.
2. **One dominant work surface.** Prefer a ledger, board, timeline, court, or
   table with a supporting inspector over equal cards competing for attention.
3. **Basketball identity with restraint.** Possessions, lineups, periods, shot
   locations, roles, program marks, arenas, standings, and calendar phases
   shape the UI. Program branding belongs in the rail, matchup stage, selected
   identity, and major competitive moments—not behind every panel.
4. **Density without crowding.** Expert data remains available, but operational
   copy never shrinks to manufacture density. Headers, row labels, units,
   grouping, focus, and current context remain visible.
5. **Explain the result.** Every status or projection exposes its causes,
   confidence, sample, and source when relevant.
6. **Motion follows state.** Movement communicates progress, selection, or
   playback. Nothing pulses, floats, sweeps, or parallax-scrolls for decoration.

## Palette: Arena Night

Arena Night is the global product palette. These tokens and values are
authoritative in design files, CSS, charts, and documentation.

| Token                 | Hex       | Primary role                                 |
| --------------------- | --------- | -------------------------------------------- |
| `--surface-app`       | `#030912` | Application background                       |
| `--surface-shell`     | `#06101A` | Command rail and persistent shell            |
| `--surface-main`      | `#081522` | Primary workboard                            |
| `--surface-elevated`  | `#0D1E2C` | Cards, inspectors, drawers                   |
| `--surface-secondary` | `#112636` | Nested controls and secondary panels         |
| `--surface-hover`     | `#172F41` | Hover and emphasized secondary surface       |
| `--text-primary`      | `#F5F7F9` | Primary content and high-emphasis labels     |
| `--text-secondary`    | `#A8B5C2` | Explanations and secondary labels            |
| `--text-tertiary`     | `#728497` | Metadata and disabled context                |
| `--interactive`       | `#F36A1F` | Active route, primary action, selection edge |

Semantic signals are `#45BF83` green for success or positive movement,
`#E26964` red for danger or blocking failure, `#5CA6D1` blue for information
and progress, and `#DFB857` gold for warnings and rankings.

### Color behavior

- Surfaces move one step lighter as content rises. Use selective, low-contrast
  gradients for the program hero, matchup spine, and possession ribbon only;
  ordinary cards and tables remain quiet.
- Burnt orange owns active navigation, contextual primary actions, current-tab
  indicators, selection edges, and focus. It is not a decoration color and
  never substitutes for semantic red, green, blue, or gold.
- Program identity is scoped through `--program-accent`,
  `--program-secondary`, `--program-logo-bg`, and `--program-selection` on the
  application shell. Program colors may identify the crest, hero, matchup, or
  selected identity; they must not silently change shared action semantics.
- Borders use subtle translucent blue-gray (`rgba(151, 176, 196, 0.14)` by
  default). Stronger borders remain translucent rather than introducing new
  near-duplicate solid grays.
- Data visualization uses semantic blue, gold, green, and secondary text before
  orange. Red is reserved for a genuine danger, violation, or negative result.
- Every signal is paired with a label, symbol, direction, or status copy. Color
  never carries meaning alone.

### Semantic color tokens

```css
:root {
  --surface-app: #030912;
  --surface-shell: #06101a;
  --surface-main: #081522;
  --surface-elevated: #0d1e2c;
  --surface-secondary: #112636;
  --surface-hover: #172f41;

  --text-primary: #f5f7f9;
  --text-secondary: #a8b5c2;
  --text-tertiary: #728497;

  --interactive: #f36a1f;
  --signal-success: #45bf83;
  --signal-danger: #e26964;
  --signal-info: #5ca6d1;
  --signal-warning: #dfb857;

  --border-subtle: rgba(151, 176, 196, 0.14);
  --border-strong: rgba(151, 176, 196, 0.24);
  --surface-selected: rgba(240, 100, 24, 0.12);
}

.app-shell[data-program-theme] {
  --program-accent: #f36a1f;
  --program-secondary: #2f789d;
  --program-logo-bg: #102a3b;
  --program-selection: rgba(240, 100, 24, 0.14);
}
```

## Typography

All fonts are bundled as local WOFF2 assets with their licenses. Production
builds must make no request to Google Fonts or another remote font service.
Preload only the faces required above the fold; other bundled weights may load
locally on demand.

| Role                 | Family           | Weights       | Usage                                                                   |
| -------------------- | ---------------- | ------------- | ----------------------------------------------------------------------- |
| Sports display       | Barlow Condensed | 600, 700      | Route headings, matchup labels, scores, clocks, records and major ranks |
| Interface and prose  | Archivo Variable | 400–750       | Navigation, body copy, controls, forms, table labels, explanations      |
| Data and diagnostics | IBM Plex Mono    | 400, 500, 600 | Stable IDs, seeds, logs, and true diagnostic readouts only               |

Recommended asset layout:

```text
apps/desktop/src/assets/fonts/
  barlow-condensed-600.woff2
  barlow-condensed-700.woff2
  archivo-variable.woff2
  ibm-plex-mono-400.woff2
  ibm-plex-mono-500.woff2
  ibm-plex-mono-600.woff2
  LICENSES/
```

Type tokens:

```css
:root {
  --font-display: "Barlow Condensed", "Arial Narrow", sans-serif;
  --font-body: "Archivo Variable", "Source Sans 3", "Segoe UI", sans-serif;
  --font-data: "IBM Plex Mono", "Cascadia Mono", monospace;

  --text-meta: 0.8125rem;
  --text-body: 0.9375rem;
  --text-card-title: 1.125rem;
  --text-page-title: clamp(2.125rem, 2.3vw, 2.625rem);
  --text-major: clamp(1.75rem, 2.7vw, 2.75rem);

  --leading-tight: 1.05;
  --leading-ui: 1.25;
  --leading-body: 1.45;
}
```

- Route headings use Barlow Condensed 700 at 34–42 px, line-height 1.05, with
  restrained `0.01em` tracking.
- Score, game clock, record, and major rank values use Barlow Condensed 700 at
  28–44 px.
- Card titles use Archivo at 15–18 px. Section eyebrows use Archivo at
  12–13 px; they are compact labels rather than decorative display type.
- Navigation, body, controls, and table content use Archivo at 13–15 px.
  Longer explanations use 15 px and 1.45 line-height. Never solve density by
  shrinking operational text below 13 px.
- Barlow Condensed is reserved for route headings, records, scores, clocks, and
  major rankings. It is not the default navigation, button, prose, or table
  face.
- Operational numbers use Archivo with `font-variant-numeric: tabular-nums`.
  IBM Plex Mono is reserved for stable IDs, seeds, logs, and genuine diagnostic
  output. Do not set dates, ordinary currency, labels, or narrative text in
  mono merely to imply technical precision.

## Geometry and layout tokens

```css
:root {
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-5: 24px;
  --space-6: 32px;
  --space-7: 48px;

  --radius-control: 6px;
  --radius-panel: 9px;
  --radius-hero: 12px;
  --rule-1: 1px;
  --rule-2: 2px;

  --command-rail-width: 204px;
  --season-strip-height: 58px;
  --possession-ribbon-height: 40px;
  --inspector-width: 330px;
  --workboard-gutter: 16px;

  --table-row-compact: 38px;
  --table-row-default: 42px;
  --table-row-comfortable: 48px;
  --control-height: 32px;
  --control-height-large: 40px;

  --motion-fast: 100ms;
  --motion-state: 160ms;
}
```

Cards use 8–10 px radii with 16–20 px padding; program and matchup heroes use
10–12 px radii with 24–32 px padding. Controls remain tighter. Large pill cards,
floating glass panels, oversized shadows, and excessive rounding undermine the
operations-desk character. Depth comes from layered surfaces, rules, grouping,
sticky structure, and selective gradients; deep shadow remains reserved for a
modal or overlay inspector.

## Application frame

At 1680 × 909:

- The **navigation rail** is fixed at 204 px on the left and spans the full
  height. It leads with the fictional program mark, program name, and coach.
- The **season bar** occupies the top 58 px of the remaining canvas.
- The **page header** contains title, useful subtitle, route tabs, and contextual
  page actions. It sits directly beneath the season bar.
- The **possession ribbon** is a compact 40 px decision/progress strip.
- The **workboard** consumes the flexible width with 16 px gutters.
- Selection inspectors are page-owned columns or drawers, not a permanent global
  third column.

```text
┌── rail 204 ──┬─ back/forward ─ Week 18 · Jan 24 2027 ─ tools ─ ADVANCE ┐
│ program/coach├──────────────── page header / tabs / actions ────────────┤
│ HOME         │ REQUIRED-DECISION / POSSESSION STRIP                    │
│ TEAM MGMT    ├──────────────────────────────────────────────────────────┤
│ PROGRAM      │ route-owned dense workboard and selection inspector     │
│ LEAGUE       │                                                          │
│              │                                                          │
│ SETTINGS     │                                                          │
└──────────────┴──────────────────────────────────────────────────────────┘
```

### Navigation rail

- Groups appear in this order:
  - **Home:** Week Dashboard, Inbox & News, Recruiting, Live Game.
  - **Team Management:** My Team, Rotations, Game Plan, Practice &
    Development, Schemes, Staff, NIL & Retention.
  - **Program:** Program Overview, Facilities, Finances & Boosters, Schedule.
  - **League:** League Overview, Scores, Standings, Rankings, Statistics,
    National Tournament, History, Leaderboards.
  - **Settings** remains anchored at the bottom.
- Exactly one route is active. It uses a 2–3 px `#F36A1F` edge, dark selected
  fill, visible label, and `aria-current="page"`.
- Notification badges identify recruiting updates, messages, roster issues,
  and required decisions. Color never carries the number alone.
- At compact widths the rail collapses to 64 px code-native icon marks; labels
  remain accessible names.
- Every destination navigates. Unwired destinations open an honest structured
  preview stating ownership and the integration boundary; they are not dead
  links.

### Season bar

- Back and forward controls occupy the left edge and are disabled when no local
  history exists.
- The persistent context is **Week 18 · Jan 24 2027** in the current preview.
- News, Rankings, Messages, and Tasks are compact season tools with visible
  counts when applicable.
- The right edge contains a prominent contextual advance action plus the exact
  blocking reason. Required decisions block advancement; optional tasks do not.
- The action label says what will happen: “Advance to Week 19,” “Simulate game,”
  or “Resolve signing day,” never “Continue.”

### Standard page header

- Title and one useful sentence lead; no marketing hero is allowed.
- Tabs are directly attached to the header rule and retain one active state.
- Page actions remain at the upper right. Unwired actions are disabled and
  explicitly described as preview-only.
- Route changes focus the title without unexpectedly scrolling the workboard.

### Locked screen compositions

**Week Dashboard**

- Page opening: week context, confident but controlled 34–42 px headline, one
  useful sentence, route tabs/actions, then the required-decision ribbon.
- Top row: branded program/record hero, dominant broadcast matchup stage, and
  weekly checklist with required versus optional work.
- Second row: horizontal Program Pulse strip with readable values, trends, and
  short explanations.
- Third row: four dense columns for Results & Schedule, Recruiting Updates,
  News, and Rankings.
- Bottom row: full-width top performers.
- The first viewport must answer opponent, attention required, recent changes,
  team status, and whether advance is safe.

**Recruiting**

- Left 58%: KPI strip, searchable/filterable board table, then
  class/needs/pipeline footer.
- Right 42%: fixed selected-prospect inspector with identity placeholder,
  scouting read, school/stability/priorities, and four differentiated actions.
- The loaded board, scouting ranges, attention, priorities, visits, revision,
  and checkpoint status are authoritative. The renderer never exposes hidden
  talent truth.
- Offers remain visibly locked with the `economy-ledger-required` blocker until
  the economy ledger owns that mutation; clicking the blocker does not alter
  Recruiting or orchestration state.

**My Team / Rotations**

- Tabs: Overview, Roster, Roles, Chemistry, Development, Medical, Contracts.
- Wide layout uses roster table / rotation builder / player profile columns.
- Roster columns are POS, PLAYER, CLASS, OVR, ROLE, MIN, MORALE, CHEM, NIL,
  STATUS and are keyboard-sortable.
- Selection updates both rotation emphasis and the player drawer. The drawer
  includes role, averages, morale, chemistry, NIL, draft outlook, development,
  known personality, and full-profile navigation.
- A bottom metric/control strip summarizes team state; Auto-Set Rotation and
  Export remain disabled until their authoritative workflows exist.

**Live Game**

- Full-width scoreboard banner.
- Three columns: play-by-play / court-gamecast and stats / on-floor, foul,
  fatigue, tactics, and win-probability context.
- Bottom coaching/simulation controls.
- A skeleton may demonstrate ownership, but must not imply that a Rust-authored
  game session or event stream is running.

## Possession ribbon

The possession ribbon is always present, but its data adapts to context.

### Ordinary season state

Show:

- Current season phase and date.
- Last resolved meaningful event.
- Next scheduled event or blocking decision.
- Program possession of the next action: **You**, **Staff**, **League**, or
  **Simulation**.

Example:

```text
NOV 11 · RECRUITING WEEK 6  |  Atlanta visit completed
NEXT: Allocate 18 attention points  |  YOU HAVE THE BALL
```

### Background progress state

The ribbon is the primary progress surface for day, week, season, import, and
validation work:

- Use a real progressbar with accessible value/min/max when total work is known.
- Show specific progress text: “Simulating 87 of 362 games — Mar 3.”
- Use an indeterminate treatment only when the engine cannot provide a total;
  the label still states the current safe checkpoint.
- Semantic blue fills progress from left to right beneath the text. Gold marks
  the most recent completed checkpoint. Progress does not continuously shimmer.
- Cancellation says when it will take effect: “Stop after current game.”
- Completion remains visible long enough to read, then becomes the latest event.

### Live-game state

Show teams, score, period, game clock, shot clock, possession direction, bonus,
timeouts, current simulation speed, and the next decision window. The ribbon
does not decide a result; it presents Rust-authored state and event batches.

### Motion

- Progress width and live-possession direction may transition for 160 ms.
- Do not animate score counting, flash the whole ribbon, bounce possession
  arrows, or add ambient sweeps.
- Under `prefers-reduced-motion: reduce`, update values instantly and preserve
  all status text.

## Density and data tables

The default density is expert-compact: 42 px rows, 32 px controls, sticky
headers, and 13–15 px text. Users may choose compact 38 px or comfortable 48 px
rows. Density changes row geometry, not information availability.

Data-grid requirements:

- Virtualize when the row set is unbounded or exceeds 100 rows. Recruiting,
  roster history, national leaderboards, game logs, and 30-year history views
  should assume virtualization.
- Use stable row IDs and preserve selection, scroll, sort, filters, column widths,
  and visible columns when the user returns.
- Keep column headers, primary identity, and active filter summary visible.
- Right-align numbers; align decimals and currency with tabular numerals.
- Left-align narrative labels. Center only short categorical values where it
  improves scanning.
- Use explicit units in headers and tooltips. A value such as `12.4` cannot rely
  on context to mean points, possessions, percent, or millions.
- Mark projections, estimates, confidence and samples in the cell—not only in a
  tooltip.
- Pinned columns and horizontal table scrolling are acceptable inside a data
  grid; the application shell itself must not scroll horizontally.
- Virtualized grids require a tested ARIA grid implementation, announced row
  count, stable focus, and an accessible non-virtualized export or table view.
  Do not pretend a div-only viewport is a semantic HTML table.
- Overscan enough rows to keep keyboard movement stable. Never unmount the
  focused row while the user is interacting with it.
- Bulk actions appear only after selection and state exactly what they affect:
  “Allocate attention to 6 prospects.”

## Charts, court visuals, and alternatives

- Use SVG for shot charts, court diagrams, brackets, relationship maps, trends,
  and analytical comparisons.
- Every SVG has a programmatic title and description linked with
  `aria-labelledby`.
- Provide a visible **View data table** toggle for every analytical chart. The
  table preserves filters, units, sample size, confidence and selected series.
- Shot-chart alternatives list shooter, period/time, x/y coordinate, zone,
  action, contest, result, lineup and opponent filter context.
- Encode series with at least two of color, shape, line style, pattern or direct
  label. Do not rely on red/green.
- Directly label important marks when space permits; legends remain keyboard
  reachable and can toggle series.
- Large point clouds summarize or bin for visual performance while the
  alternative table provides complete data.
- PixiJS is limited to optional live-event playback. It does not replace the
  React management surface, SVG analytics, textual play-by-play, or accessible
  event table.

## Core component primitives

| Primitive            | Responsibility and required states                                                                                     |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `AppShell`           | Command rail, season strip, possession ribbon, workboard and inspector geometry; enforces shell breakpoints            |
| `CommandRail`        | Route groups, active state, badges, keyboard navigation, compact mode                                                  |
| `SeasonAdvanceStrip` | Program/date context, save status, phase-aware advance action and blocking-decision state                              |
| `PossessionRibbon`   | Idle season context, known/unknown progress, cancellation checkpoint, live-game state, completion and failure          |
| `Workboard`          | Route heading, actions, filters and dominant working surface                                                           |
| `ContextInspector`   | Selected-entity details, causes, confidence, actions, loading/error and focus restoration                              |
| `DataGrid`           | Sort, filters, column controls, density, selection, virtualization, sticky/pinned structure and accessible alternative |
| `EntityRow`          | Stable identity, status, primary measures, explanation affordance and selected/focused states                          |
| `StatValue`          | Value, unit, comparison, sample, projection/estimate label and tooltip definition                                      |
| `StatusFlag`         | Icon + text + optional color; never color-only; square-ended rather than decorative pill by default                    |
| `DecisionQueue`      | Blocking versus informational decisions, deadline, reason, owner and action                                            |
| `Timeline`           | Ordered calendar/events with current marker, resolved/pending states and accessible list                               |
| `CourtSvg`           | Ruleset geometry, shot/action overlays, keyboard selection and table alternative                                       |
| `ChartFrame`         | Title, description, filters, legend, sample note, SVG, table toggle and empty/error states                             |
| `Tabs`               | Roving focus, arrow-key movement, Home/End and stable selected panel                                                   |
| `Button`             | Primary, secondary, quiet and destructive variants; loading does not change width                                      |
| `FormField`          | Persistent label, help, unit, validation, disabled/read-only distinction and error association                         |
| `DrawerDialog`       | Responsive inspector, confirmations and focus trap/return                                                              |
| `InlineNotice`       | Information, warning, error and success with title, cause and next step                                                |
| `SkeletonRegion`     | Reserves final geometry; never replaces route title, filters or known headers                                          |
| `EmptyState`         | Explains why empty and offers the most relevant corrective action                                                      |
| `Toast`              | Confirms non-blocking completed actions; never the sole location of an error or durable result                         |

Components expose semantic variants rather than arbitrary palette props.
`<StatusFlag tone="danger">Ineligible</StatusFlag>` is valid;
`<StatusFlag color="#E26964">` is not.

## Keyboard behavior

Keyboard support is part of the component contract, not a release-polish pass.

- `Ctrl/Cmd + K`: global search and command palette.
- `G`, then a documented route key: go to a primary route. Chords do not fire
  while focus is in an editable control.
- `/`: focus the current workboard's filter/search field when one exists.
- `A`: open the phase-aware advance menu when focus is outside an editor. It
  never skips a confirmation or blocking decision.
- Command rail: Up/Down moves within the group; Home/End moves to bounds; Enter
  activates. Tab exits the rail instead of visiting every route.
- Tabs: Left/Right, Home/End and roving tabindex follow the ARIA tab pattern.
- Data grid: arrows move one cell, Page Up/Down moves a viewport, Home/End moves
  within a row, Ctrl/Cmd + Home/End moves to grid bounds, Space toggles selection,
  and Enter opens the inspector or primary row action.
- Inspector: Escape closes when safe and restores focus to the originating
  control. Modal dialogs trap focus and also restore it on close.
- After route navigation, focus moves to the route heading. After a mutation,
  focus remains on the initiating control unless the result requires attention.
- Shortcut help is searchable and reachable from the command rail. Never use a
  single printable key for a destructive action.

## Focus, contrast, and motion

- Meet WCAG 2.2 AA contrast for text, controls, focus, charts and status.
- The default focus treatment is a 2 px burnt-orange outline with a subtle
  orange halo. On orange surfaces, add a light inner/outer ring so focus never
  disappears.
- Hover is not focus. Selected is not focused. Each state has a distinct visible
  treatment.
- Color is never the only carrier of commitment strength, availability,
  eligibility, profit/loss, make/miss, ranking movement or possession.
- Support text scaling to 200% without clipped controls or lost actions.
- Respect operating-system high-contrast/forced-color settings and do not remove
  native focus indication without an equivalent.
- Functional transitions last 100–160 ms. Reduced-motion mode disables
  interpolation, animated scrolling, chart drawing, and live-path tweening while
  keeping event order and progress text intact.
- Auto-advancing playback pauses when the user opens a dialog, focuses a
  decision control, or requests a reduced-motion/manual-step mode.

## Loading, empty, error, and completion language

Interface language is factual, active, and specific. It names the object, what
happened, whether data changed, and the next useful action.

### Loading

- “Loading recruiting board…”
- “Calculating lineup fit for 9 eligible players…”
- “Simulating 87 of 362 games — Mar 3.”
- Keep known headings, filters, and column geometry visible. Skeleton only the
  unknown content region; do not show a spinner on an otherwise blank screen.

### Empty

- “No prospects match these 2 filters. Clear filters.”
- “No lineup has enough possessions for a reliable comparison. Include lineups
  with fewer than 50 possessions.”
- “No decisions need you today. The next scheduled event is Nov 12.”
- Never use “Nothing here,” “No data,” or whimsical locker-room copy.

### Error

- “Recruiting plan wasn't saved. Your previous allocation is unchanged. Try
  again.”
- “Simulation stopped after Feb 28. No Mar 1 results were saved. Restart from
  the last checkpoint.”
- “This pack uses schema 7; this build supports schema 6. Open compatibility
  details.”
- Errors do not apologize, blame the user, or hide recovery behind a generic
  “Something went wrong.”

### Completion

- “Rotation saved.”
- “Identity pack applied to this save. 362 program IDs were preserved.”
- “Week advanced to Nov 12. Three decisions need review.”
- Button, progress, toast and history language use the same action verb.

## Responsive minimums

This is a desktop product, not a mobile layout stretched across a monitor.

| Viewport                      | Required behavior                                                                                                                                              |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `1680 × 909` locked reference | 204 px rail, 58 px season bar, 40 px ribbon, full Week Dashboard composition, and three-column My Team composition                                             |
| `1120–1679 px` full           | Keep the 204 px rail while space permits; page-owned inspectors narrow before moving below their primary table                                                 |
| `820–1119 px` compact         | Rail collapses to 64 px icon mode with accessible names; My Team becomes roster/rotation with the player drawer below; Week Dashboard becomes two-column bands |
| `720–819 px` minimum preview  | Keep the 64 px rail, internally scroll tables, stack primary workboard regions, and preserve title/advance context                                             |
| Below minimum                 | Show a concise “Increase window size” recovery screen with current and required dimensions; preserve save/progress state and allow safe cancellation           |

At every supported size:

- The advance action, save state, possession ribbon and route identity remain
  visible.
- The shell does not scroll horizontally.
- At the reference height, the workboard may scroll vertically inside the fixed
  shell so readable 13–15 px type and complete content are never clipped.
- Tables may scroll within their bounded region and keep primary identity pinned.
- Dialog actions and inspector close controls remain on-screen at 200% text.
- Live game may move secondary analytics into tabs but cannot hide score, clock,
  possession, lineups, coaching controls or play-by-play access.

## Explicit exclusions

Do not ship:

- Equal-width dashboards made from interchangeable rounded metric cards.
- Remote fonts, runtime font CDNs, or a design that changes when offline.
- Decorative motion, ambient court animations, glowing score effects, or
  transition delays that slow repeated work.
- An all-canvas, all-WebGL, or all-PixiJS management interface.
- Counterfeit real-world school, league, tournament, apparel, or sponsor marks.
  Fictional program marks and restrained basketball/program imagery are
  encouraged where they identify real game entities.
- Giant marketing-style hero sections. Broadcast treatment is reserved for
  matchups, scores, commitments, rankings, postseason status, and other major
  competitive moments.
- Gradient-heavy surfaces, glassmorphism, deep shadows, or neon “sports tech”
  styling.
- Important meanings encoded only through red/green or through a tooltip.

## Visual QA checklist

### Layout and density

- [ ] Capture Week Dashboard, My Team, Recruiting and Live Game at 1680 × 909.
- [ ] Verify the rail is exactly 204 px, season strip 58 px, ribbon 40 px and
      inline inspector 330 px at the locked reference viewport.
- [ ] Repeat the four core views at 1024 × 768 and verify the 64 px compact rail.
- [ ] Confirm no application-level horizontal scroll and no clipped sticky
      actions.
- [ ] Test compact/default/comfortable table densities with long names, large
      currency values, negative values, missing values and multi-digit rankings.
- [ ] Test recruiting and history grids with thousands of rows and a 30-year
      save; confirm stable keyboard focus and return position.
- [ ] Confirm the dominant work surface is visually obvious and the screen has
      not drifted into an equal-card dashboard.

### Typography and assets

- [ ] Run with the network disabled; all three font families render from bundled
      WOFF2 files and license files are packaged.
- [ ] Confirm fallback fonts do not clip scores, table rows or controls.
- [ ] Inspect 100%, 125%, 150% and 200% text scaling.
- [ ] Confirm tabular numerals align clocks, scores, currency and comparisons.

### Interaction and accessibility

- [ ] Complete every primary route and one full recruit-to-sign, rotation-edit,
      game-coach and save/reload flow using only the keyboard.
- [ ] Verify route, grid, inspector and modal focus entry/return.
- [ ] Run automated contrast checks and manually inspect focus on every palette
      surface, including forced-colors mode.
- [ ] View charts in grayscale and confirm series/status remain distinguishable.
- [ ] Verify every chart has a matching accessible table and preserves filters.
- [ ] Enable reduced motion and confirm progress, cancellation and live-event
      order remain understandable without animation.
- [ ] Confirm hover, focus, selected, disabled, read-only, loading and error
      states are visually distinct.

### State and resilience

- [ ] Exercise known-progress, unknown-progress, cancellation, completion and
      failure states in the possession ribbon.
- [ ] Confirm long simulations keep the renderer navigable and announce
      progress without excessive screen-reader updates.
- [ ] Review loading, empty, partial-data, stale-data, validation-error,
      native-process failure and damaged-save states.
- [ ] Confirm error language states whether data changed and offers a specific
      recovery action.
- [ ] Verify semantic red is reserved for genuine danger, blue for information,
      green for success, gold for warning/rank, and orange for active/primary
      interaction.

## Self-critique

This direction is specific because its structure comes from the actual work of a
college-basketball dynasty: a fixed command rail for recurring program domains,
a season/advance control for the core time loop, a ledger-like workboard for
dense comparison, a reason-focused inspector for explainability, a broadcast
matchup stage for the next competitive moment, and a possession ribbon that
turns basketball's unit of action into the application's shared status
language. The condensed display face recalls arena scoreboards while fictional
program marks, opponent framing, and selectively lit hero surfaces supply
college-basketball identity. Layered navy surfaces,
readable neutral text, restrained semantic signals, and one burnt-orange
interaction color create a premium night-game control room rather than a
generic dark dashboard. Scoped program colors add identity to the crest, hero,
matchup, and selection without changing product semantics.

The deliberate risk is combining a matchup stage with a possession ribbon.
Used poorly, the pair could become themed decoration or steal vertical space
from dense work. The matchup stage therefore appears only for a real opponent,
live score, commitment, postseason path, or comparable major event. The ribbon
must always answer **where are we, who owns the next action, and what is
progressing?** If it cannot answer one of those questions, it stays visually
quiet rather than manufacturing motion or copy.

The system avoids a templated result by spending its personality on one
broadcast moment, the persistent basketball status language, and the asymmetric
workboard. It intentionally removes the usual sports-dashboard shortcuts—equal
stat cards, indiscriminate team wallpaper, gradients on every surface, fake
sponsors, and constant animation. The remaining risk is over-density. QA must
protect readable type, stable focus, explanation space and the responsive
inspector instead of solving crowding by shrinking text.
