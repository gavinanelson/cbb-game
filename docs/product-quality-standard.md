# CBB Dynasty product quality standard

## Status and authority

This document is the release gate for CBB Dynasty. It turns “looks finished,”
“works,” and “feels fast” into observable pass/fail requirements. A feature is
not done because it renders, its unit tests pass, or a developer can complete it
once. It is done only when every applicable gate below passes in a packaged
production build against an authoritative saved dynasty.

This standard is intentionally stricter than `docs/page-purpose-ia.md`. The IA
document says what each destination should do; this document decides whether
the implementation is good enough to ship. If an implementation and this
standard disagree, the implementation fails. If a requirement here conflicts
with an explicit later product decision, update this document in the same
change so the exception is visible and testable.

No agent or developer may report a redesign, page, or playable build as
“complete,” “polished,” or “done” while a P0 or P1 gate is failing.

### Severity

| Severity | Definition                                                                                                                                                                                                              | Release effect                                                                                        |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| P0       | Save corruption, lost mutation, blocked season loop, crash, inert primary action, wrong-object navigation, or fabricated authoritative data                                                                             | Stop immediately. No playable build may be handed off.                                                |
| P1       | Broken core route, cold route over budget, horizontal app overflow, clipped control, missing loading/error recovery, inconsistent rating/stat grammar, inaccessible required action, or visible demo/raw-engine content | Blocks release. No waiver.                                                                            |
| P2       | Noticeable visual inconsistency, redundant control, avoidable extra step, weak copy, or secondary interaction outside its budget                                                                                        | Fix before calling the affected workspace polished. A release waiver must name an owner and deadline. |
| P3       | Minor refinement with no effect on comprehension or task completion                                                                                                                                                     | May be queued only after every route passes P0–P2 review.                                             |

### Required evidence

A claim passes only with all of the following evidence:

1. the exact packaged-build commit or working-tree fingerprint;
2. an authoritative save identifier and its before/after revision witnesses;
3. automated test output;
4. production performance traces from the reference machine;
5. full-page screenshots at the required viewports;
6. the completed manual scripts in this document;
7. review by someone other than the person or agent who implemented the page.

“I clicked through it,” a component snapshot, a render-only test, or a dev-server
screenshot is not evidence of completion.

## Product truth

### The human and the job

Design first for a coach managing a dynasty on a phone. They scan the saved
world, compare evidence, make a decision, advance or play a game, and inspect
the consequence. The interface should feel like a dense, calm coaching office:
a schedule card, recruiting board, rotation sheet, scouting dossier, box score,
record book, and budget ledger. It must not feel like a generic SaaS dashboard,
an AI-generated card gallery, or a collection of unrelated prototypes.

### Reference research translated into requirements

The [official Football Coach: College Dynasty Steam page](https://store.steampowered.com/app/2151290/Football_Coach_College_Dynasty/)
describes one connected loop spanning game planning, practice, recruiting,
development, facilities, statistics, team and league history, awards, careers,
and records. It explicitly says teams, coaches, players, games, statistics, and
attributes are accessible with a click. Therefore, these are linked views of
one saved world, never disconnected demos.

The official FC:CD screenshots establish the interaction and visual reference:

- [weekly dashboard](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2151290/ss_170730a5dd0c36e09e3da962920babc70be5539e.1920x1080.jpg): persistent season/program context, a compact week strip, one obvious advance action, and direct access to the current game;
- [recruit dossier](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2151290/ss_d3c157e8cd29925bf0e20542c1cf0368db147b3b.1920x1080.jpg): flat dark surfaces, dense grouped attributes, and colored rating numerals without decorative colored badge containers;
- [live game](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2151290/ss_9e14276b865d65470a4a37f46d90db899c7bb41e.1920x1080.jpg): the due game is a direct destination, not a detour through a league index;
- [team history](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2151290/ss_ea3a1b0cefc3c145ee39e1682ba50d53b03dbfc3.1920x1080.jpg) and [league history](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2151290/ss_967a5f763db0ce889a095984163cc30519305535.1920x1080.jpg): personal and national memory are distinct scopes with durable drill-downs.

The [official NCAA men’s basketball statistics and records hub](https://www.ncaa.org/championships/statistics-and-records/mens-basketball/)
separates current rankings, team-by-season records, archived rankings,
individual/team records, tournament records, brackets, champions, and box
scores. CBB Dynasty follows that same distinction between current league
discovery, a controlled program’s schedule, and immutable history.

Accessibility gates use WCAG 2.2 AA. In particular, the
[W3C target-size guidance](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)
sets a 24 by 24 CSS-pixel minimum target or equivalent spacing. This product
uses a higher 32-pixel control floor for important standalone actions while
still meeting the WCAG minimum in dense tables.

### Product signature

Every season workspace has one compact coach’s strip between the page header
and work surface. It answers three things in one scan:

1. What phase, week, opponent, or scope am I in?
2. What decision is unresolved?
3. What exactly happens next?

On game day the same position becomes the possession/game-state strip. This is
the sole recurring signature element. A page must not invent another hero,
accent rail, status ribbon, or ornamental identity treatment.

## Baseline audit: 2026-08-02

The following are current failures, not future risks. Line numbers may move;
the named files and behaviors are the durable evidence.

| Failure                                                           | Repository evidence                                                                                                                                                                                                                                                                                             | Severity                                           |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| The visual system is not a system.                                | Renderer styles total more than 41,000 lines. Static audit finds 42 distinct `border-radius` expressions, 255 `box-shadow` declarations across 31 files, 196 gradient declarations across 20 files, and roughly 1,900 raw hex/RGB color declarations. The four largest legacy sheets alone exceed 15,000 lines. | P1                                                 |
| The explicitly rejected left accent stripe is widespread.         | Static audit finds 354 `border-left` declarations across 34 renderer stylesheets. `data-grammar.css` adds a 4px colored left edge to every rating badge; `user-affiliation.css` adds left stripes to rows, cards, scores, rankings, and schedule hover states.                                                  | P1                                                 |
| Ratings do not match the FC:CD reference.                         | `data-grammar.tsx` continuously interpolates custom colors and `data-grammar.css` wraps values in a tinted, bordered badge. The official recruit screenshot uses flat grouped panels and color on the rating numeral itself: low values red, 50s orange, 60s amber, 70s yellow, 80s lime/green.                 | P1                                                 |
| Startup is gated by unrelated work.                               | `App.tsx::hydrateDynasty` waits on one `Promise.all` containing dashboard, roster, programs, league snapshot, league-memory sync, postseason/history, program operations, player-season statistics, and economy before setting the runtime to ready. A slow history/economy load therefore blocks Home.         | P1                                                 |
| Scores has a two-stage cold path.                                 | League-memory synchronization occurs during global hydration; the first finals page is fetched only in a later effect. `LeagueScoresView` cannot render authoritative content until both complete. This matches the reported slow Scores entry.                                                                 | P1                                                 |
| Inbox is not an inbox.                                            | `InboxNewsView` constructs a fixed four-item array from dashboard, roster, and league summaries. It has no persisted message identity, unread state, search, filtering, bulk action, or source-object receipt. Its latest-final item routes to `scores`, not to that game.                                      | P0 for wrong routing; P1 for missing core behavior |
| Object navigation still has generic-index fallbacks.              | `WeekDashboardView::openCompletedGame` navigates to `scores` when a result opener is absent. `InboxNewsView` routes a completed game to `scores`. An object click must never silently degrade into an index route.                                                                                              | P0                                                 |
| Demo and authoritative concepts coexist in production components. | `WeekDashboardView`, `LeagueView`, `TeamStatisticsView`, and other production routes contain demo fixtures/fallback copy. `TeamStatisticsView` imports `demoLeaguePrograms` and `demoLeagueSnapshot`. A runtime-boundary failure can therefore show plausible but false data.                                   | P1                                                 |
| Route state is primarily in-memory.                               | The renderer exposes 28 `RouteId` values and reducer navigation. Entity/list round trips are not uniformly durable or addressable, making back-to-source, deep links, and preservation of filters/scroll inconsistent.                                                                                          | P1                                                 |

This audit is the starting point. Passing tests that assert the existing markup
does not turn these failures into acceptable behavior.

## Global visual contract

### Chosen direction

Use **precision and density in service of coaching decisions**. The canvas is a
black on phone and desktop, with subtle neutral surfaces where needed.
Follow the [mobile decisions](../DESIGN.md) for visual treatment. Typography
and spacing establish hierarchy. Color communicates action, identity, rating,
or state—never decoration.

### Design-token gate

All component styles must resolve through one shared token layer. The exact
token names may vary, but the system must contain only these roles:

| Role                                     | Required behavior                                                                                                                                 |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Canvas                                   | One black app background.                                                                                                               |
| Surface 1                                | Primary work surface, 3–6 lightness points above canvas.                                                                                          |
| Surface 2                                | Popover/dialog/selected surface, 3–6 points above Surface 1.                                                                                      |
| Rule                                     | Neutral low-contrast 1px separator.                                                                                                               |
| Text primary/secondary/tertiary/disabled | Four visibly distinct contrast levels.                                                                                                            |
| Interactive                              | Orange text for links, focus and choice. Black on white for the primary action.                                                              |
| Program identity                         | Controlled-program color, confined to marks, identity chips, court paint, and explicit identity context. It never replaces the interactive color. |
| Success/warning/danger                   | Semantic green/amber/red for state, not decoration and not ratings.                                                                               |
| Rating scale                             | The shared screenshot-calibrated rating gradient defined below.                                                                                   |

Pass conditions:

- `rg` finds no raw hex, RGB, HSL, or OKLCH value in a component stylesheet;
  primitives may appear only in the single token-definition file.
- Every rendered color can be named by one role above.
- Removing a color must remove meaning. If meaning is unchanged, that color use
  fails.
- Program colors never reduce text contrast below 4.5:1.

### Depth, borders, and shape

The product uses **surface shifts plus neutral hairline separators** as its one
depth strategy.

Pass conditions:

- No card or panel drop shadows. Shadows are permitted only on a modal,
  dropdown, or popover that physically overlays content, and only the shared
  overlay shadow token may be used.
- No decorative gradients. A gradient is permitted only when it encodes a
  continuous chart scale or creates the physical hardwood material on the
  court; it must not appear on buttons, cards, headers, badges, or page
  backgrounds.
- Rounded controls and surfaces are borderless or have one uniform outline
  on all four sides. Never emphasize a single edge, including on hover, focus,
  selection, status, ratings or team ownership. Keep keyboard focus outlines.
- Rows and tabs stay flat. Use spacing first, then one straight neutral
  hairline between adjacent items when needed. The divider ends squarely.
  Never apply a radius to a divider or double it across neighboring rows.
  Keep a selected team identifiable by a full-row tint and text. Indicate
  active tabs with label color and heavier type. Keep the entire tab free
  of accent lines, including underlines. Preserve keyboard focus rings.
- Check computed styles at phone and desktop widths. A shared button rule
  must never force a radius on every row, cell or tab that accepts a tap.
- A neutral 1px vertical separator is allowed only when it spans the full
  structural boundary between two regions, such as rail and workspace or
  list and detail.
- Borders are 1px. A 2px line is allowed only for the keyboard focus ring or
  basketball court markings. No other 2px+ border ships.
- Radius scale is exactly `8px` controls, `12px` structural work surfaces,
  `16px` overlays, and `999px` only for true circular avatars or status dots.
  The rounding must remain visually apparent at the target laptop width. No
  other radius value appears in production CSS.
- A visual ray drawn from the canvas to content crosses at most two enclosing
  container edges. Nested bordered card-inside-card-inside-card layouts fail.
- Three or more equal metric cards above the fold fail unless side-by-side
  comparison is the page’s primary job. A ledger, schedule, court, rotation
  sheet, bracket, or dossier must shape the work surface instead.
- A border or filled surface fails when whitespace, alignment, typography, or a
  single shared separator would communicate the same grouping. Delete the
  container before refining its border or radius.
- Rounded corners do not justify creating more boxes. Apply the radius scale to
  the small number of functionally necessary surfaces that survive the
  deletion test.

### Spacing and alignment

All layout spacing uses a 4px base grid.

| Token     | Value | Use                              |
| --------- | ----: | -------------------------------- |
| micro     |   4px | icon/text and tight label gaps   |
| tight     |   8px | compact control internals        |
| related   |  12px | related fields/cells             |
| component |  16px | control groups and panel padding |
| section   |  24px | separate sections                |
| major     |  32px | rare top-level separation        |

Pass conditions:

- Padding and gaps resolve to `4, 8, 12, 16, 24, or 32px`; zero is allowed.
- Desktop page gutters use at least `24px`; the target laptop layout uses at
  least `16px`. A route may be denser inside a ledger, but its page edge may not
  collapse into the browser or rail boundary.
- Controls use at least `8px` block and `12px` inline padding unless a shared
  compact table-control primitive documents a denser accessible variant.
- Structural work surfaces use at least `16px` internal padding. Overlays use at
  least `20px` effective content padding and must account for their close
  control without covering content.
- A component has symmetric block padding unless a documented baseline or
  table-row alignment requires otherwise.
- Identical primitives have identical internal padding on every route.
- Page title, coach’s strip, primary surface, tables, and footer actions share
  the same left content line.
- Icon/text pairs use an 8px gap and optical vertical alignment.
- No text, avatar, coach card, tooltip, badge, or button crosses its parent
  bounds at 100%, 125%, 150%, or 200% zoom.

### Typography

- Use one UI sans family and one tabular data face. No page-specific family.
- Scale is limited to 24/20px page titles, 16px section titles, 14px primary
  body, 13px dense body, 12px supporting text, and 11px table metadata.
- Page and section headings use 600–700 weight. Body text uses 400–500.
- Table headers may be uppercase at 11px; paragraph copy and navigation may
  not be all caps.
- All scores, records, ratings, money, percentages, times, dates, and table
  numeric cells use tabular numerals.
- User-facing copy contains no raw IDs, enum casing, implementation language,
  “authority,” “runtime,” “revision,” “fixture,” “demo,” or API failure text.

### Ownership highlight

The controlled program, its players, and its staff must stand out in any mixed
league table without using a left stripe or recoloring their statistics.

Pass conditions:

- The entire owned row uses one subtle, neutral selected surface.
- The identity cell includes visible `YOUR TEAM`, `YOUR PLAYER`, or `YOU`
  text. The marker is not a pill unless it communicates a persistent status.
- The accessible name contains the same ownership phrase.
- Rating/stat colors are unchanged by ownership.
- The same owned-row primitive is used in Scores, Standings, Rankings,
  Statistics, Programs, Recruiting competition, brackets, awards, and history.
- Color removed or grayscale mode still leaves ownership obvious from text.

### “No generic AI UI” review

A route fails craft review if any answer is “no”:

1. **Five-second test:** can an independent reviewer name the page’s purpose,
   current scope, and primary action after viewing it for five seconds?
2. **Squint test:** when blurred, is there exactly one primary region and at
   most one primary action?
3. **Swap test:** would replacing the layout with a generic sidebar plus equal
   card grid materially change the product? It must.
4. **Signature test:** is the coach’s strip present and doing real state work,
   not repeating the title?
5. **Primitive test:** can every border, radius, padding, badge, and color be
   traced to this standard?
6. **Deletion test:** can any visible label, border, icon, button, or panel be
   removed without losing meaning? If yes, remove it before passing.

## Navigation and information-architecture contract

### Persistent shell

The season shell has exactly seven top-level workspaces:

1. Home
2. Recruiting
3. Team
4. Program
5. League
6. History
7. Settings

`New Dynasty` exists outside the season shell. Pregame, live game, game recap,
player, coach, prospect, program detail, and historical dossiers are contextual
destinations, not permanent rail items.

Pass conditions:

- On phones, keep the current workspace and program identifiable and make all
  seven destinations reachable by touch. Preserve the player's place when
  opening and closing navigation.
- On desktop, the rail contains the seven labels above and no leaf-route list.
  The current workspace, program, season/year, day/week/phase, record, and
  coach are visible without scrolling and remain inside the rail bounds.
- A local tab changes only the current workspace’s question. It does not
  duplicate a top-level workspace.
- A page has one title, one location indicator, and one local tab row at most.
- A destination is never owned by two visible routes. Rotation alone edits
  minutes; Scores alone discovers league-wide current games; Schedule alone
  shows the controlled program’s path.
- Back returns to the exact source state: filters, sort, selected tab, page or
  cursor, and scroll position.

### Personal versus league scope

- Home and Program/Schedule are personal. They prioritize the controlled
  program and may show deeper scouting, preparation, analytics, and follow-up.
- League/Scores is the current-season league discovery wire. Its default is
  broad, filterable comparison and it gives the controlled team only the
  standard ownership treatment.
- Both scopes open the same canonical game object. The box score/recap layout
  does not change because entry came from Home versus Scores.
- History/My Program and History/National are separate before a season is
  selected. Their default ledgers never mix.

## Object-click routing contract

Names, scores, marks, and rows are objects, not decorative text. Clicking an
object must open that exact object. The router may use typed in-memory
locations or URLs, but the destination must be uniquely addressable and
restore correctly after reload.

| Object clicked            | Canonical destination                                      | Required state                                                                                                              | Forbidden fallback                                        |
| ------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Completed game or score   | Game viewer → Recap/Box Score for that `seasonId + gameId` | Final score, complete team/player box, play log/shot data when available, source-aware Back                                 | Scores index, Schedule index, latest game, empty Gamecast |
| Upcoming scheduled game   | Game viewer → Preview                                      | teams, date/site, records, matchup comparison, availability, scouting, game-plan summary, choose-experience action when due | Schedule index or generic live-game page                  |
| In-progress/due game      | Game viewer → Live/Choose Experience                       | exact game identity and current/persisted session                                                                           | latest game or route without identity                     |
| Program name/mark         | Program dossier                                            | identity, season context, overview/schedule/roster/staff/history tabs                                                       | Program directory                                         |
| Player name/portrait      | Player dossier                                             | stable player identity plus season scope; archived identity when historical                                                 | Team roster or Statistics index                           |
| Coach name/portrait       | Coach dossier                                              | career, current role, contract, attributes, history                                                                         | Staff index                                               |
| Prospect name             | Prospect dossier                                           | recruiting class, scouting confidence, pitches, offers, competition, actions                                                | Recruiting board                                          |
| Season/year in My Program | My Program season dossier                                  | controlled program’s immutable season                                                                                       | National history index                                    |
| Season/year in National   | National season dossier                                    | champion, bracket, final standings/polls, awards, leaders, games                                                            | My Program history                                        |
| Award/record holder       | The holder’s archived/current dossier                      | era/season context preserved                                                                                                | generic record book                                       |

Pass conditions for every object click:

- Visual feedback begins within 100ms.
- The destination skeleton or cached content appears within 150ms.
- The destination title includes the clicked object’s human-readable identity.
- No raw ID appears while loading or after failure.
- Failure leaves the source visible and shows a contextual Retry; it never
  redirects to an index.
- Rapid clicks cannot display an earlier request’s result over the later one.
- Enter/Space activation and pointer activation are equivalent.
- If the whole row is clickable, a duplicate `View details`/`Open` button to
  the same target is forbidden.

### Mandatory game-entry behavior

- Clicking the final on Home opens that final’s recap directly.
- Clicking `Open box score` on Schedule opens that exact final directly.
- Clicking a final on Scores opens that exact final directly.
- Clicking the next game on Home opens that exact preview directly.
- A final must never take the player to Scores first.
- The canonical game viewer owns Preview, Live, Recap, Box Score, Team Stats,
  Player Stats, Play-by-Play, and Shot Chart local tabs/states.

## Interaction contract

### Buttons and actions

- Every enabled button completes a named action or opens a named destination.
  An enabled inert button is P0.
- Labels use verb + object: `Scout Warren`, `Save rotation`, `Open box score`.
  Generic `Continue`, `View`, `Details`, and `Submit` fail when a more specific
  label is possible.
- Every page has at most one visually primary action. Secondary actions use
  text/neutral treatments; destructive actions use danger only at confirmation.
- Destructive and irreversible actions require a confirmation naming the
  object and consequence. Ordinary navigation never requires confirmation.
- Busy actions retain width, replace text with an equally specific busy label,
  set `aria-busy`, prevent duplicate mutation, and announce completion/failure.
- Disabled controls state the exact reason adjacent or in an accessible
  description. A disabled primary action with no reason fails.
- A mutation is successful only after the persisted revision/receipt returns.
  Optimistic UI must roll back on failure.

### Redundant-button rules

A control is redundant and must be removed when any is true:

1. The containing row/card already opens the same destination.
2. A local tab and a button in the first viewport lead to the same destination
   without different context.
3. Two labels trigger the same mutation with the same scope.
4. An always-visible button merely repeats the active navigation item.
5. `Back`, `Close`, and the system back affordance all appear together without
   distinct modal versus navigation behavior.
6. A filter has both an inline `All` option and a separate reset button when
   neither resets other filters.
7. A card footer restates a link already present in its heading.

Pass gate: create an action map for the route. Each visible control maps to one
unique `(verb, object, scope)` tuple. Duplicate tuples fail unless one is the
documented keyboard equivalent of the other.

### Tables, lists, filters, and selection

- A **view** changes columns; a **filter** changes rows. They are labeled and
  separated.
- Sortable headers expose sort state and cycle predictably: descending,
  ascending, unsorted when supported.
- Search filters locally within 100ms for loaded data; remote search debounces
  200–300ms and cancels stale requests.
- Filters show active state and one `Reset all` only when at least one filter
  is active.
- Table/list selection is different from navigation and uses a checkbox or
  explicit select affordance.
- Pagination/cursors preserve filters and sort. Loading another page does not
  jump scroll to the top.
- Tables over 300 rows virtualize or page; the DOM contains at most 200 body
  rows at once.
- Empty filtered results say which filters excluded the data and offer `Reset
filters`; an empty authoritative dataset does not pretend filters are the
  cause.

### Drawers, dialogs, and contextual detail

- Use a drawer only when the source list must remain visible for comparison.
  Use a full contextual route for deep dossiers and game objects.
- Focus moves into an opened overlay, is trapped there, and returns to the
  opener on close.
- Escape closes a non-destructive overlay. A dirty editor asks before discard.
- The overlay title names the selected object; it never says only `Details`.
- Overlay content never exceeds the viewport without an internal scroll region
  and a visible, reachable close control.

## Performance contract

### Reference setup and measurement

Measure on mobile first and record the device and build alongside the results.
Use the target laptop for the desktop budgets below. On each platform, use
the packaged production build with a local save. Use a reference dynasty with at least 100 programs, 1,500
active players, 1,000 prospects, a completed game, a due game, and ten archived
seasons. Run ten trials and report median and p95. “Cold” means process restart
and empty route cache; “warm” means the app is open and the source was loaded
once. Timings start at pointer/key activation and stop when the primary content
and primary action are usable.

### Budgets

| Event                                 |              Median |        p95 | Additional gate                                                               |
| ------------------------------------- | ------------------: | ---------: | ----------------------------------------------------------------------------- |
| App shell visible                     |              ≤350ms |     ≤500ms | Rail and page skeleton usable; no blank window.                               |
| Home primary content, cold process    |              ≤700ms |   ≤1,000ms | Must not wait for history, economy, all-program stats, or league-memory sync. |
| Any cached workspace switch           |              ≤100ms |     ≤150ms | No full-page loading state.                                                   |
| Any cold workspace first viewport     |              ≤500ms |     ≤800ms | Local skeleton by 150ms.                                                      |
| Scores current week, cold             |              ≤650ms |     ≤900ms | First 50 finals usable; rest may page.                                        |
| Scores current week, warm             |              ≤150ms |     ≤250ms | Cache survives round trip.                                                    |
| Game preview/recap, cold              |              ≤500ms |     ≤800ms | Exact game identity visible by 150ms.                                         |
| Game preview/recap, warm              |              ≤100ms |     ≤200ms | Back/source state preserved.                                                  |
| Player/prospect/program dossier, cold |              ≤400ms |     ≤700ms | Header identity may come from clicked row immediately.                        |
| Local filter/search/sort              |               ≤50ms |     ≤100ms | No dropped keystrokes.                                                        |
| Ordinary persisted mutation           |              ≤500ms |   ≤1,000ms | Feedback at 100ms; receipt required.                                          |
| Heavy simulation step                 | ≤2s before progress |        N/A | Progress updates at least every 1s; cancel only if safe.                      |
| Route transition layout shift         |                   — |  CLS ≤0.05 | Skeleton geometry matches content.                                            |
| Interaction responsiveness            |                   — | INP ≤200ms | No main-thread task over 100ms during route entry.                            |

### Loading architecture gates

- Bootstrap loads only save summary, controlled-program identity, and Home’s
  first-viewport dashboard data. Everything else loads by route or idle
  prefetch.
- No route waits on data owned by a different route.
- A failed optional prefetch cannot change a ready page to error.
- Scores fetches the current week directly; archive synchronization may run in
  the background and may not block current scores.
- Every request is cancellable or guarded by a latest-request token.
- Results cache by `(save revision, route scope, object identity, filters,
page)` and invalidate from explicit revision witnesses, not time alone.
- Returning from a dossier to a list does not refetch unchanged data.
- A route shows stale-but-valid cached data with a quiet refreshing state
  instead of blanking the page.
- Production JS entry payload is ≤350KB gzip and initial CSS is ≤120KB gzip.
  Route-specific code/styles load on demand. CI records and fails budget drift.

## Ratings and statistics presentation contract

### Ratings: FC:CD-style numerals, not badges

Ratings represent modeled ability or quality on a 0–100 scale. They use one
shared screenshot-calibrated red→orange→yellow→green scale everywhere.
Values interpolate smoothly between the approved anchor colors so nearby
ratings remain distinguishable without changing presentation by page.

|  Anchor | Descriptor    | Required numeral color role     |
| ------: | ------------- | ------------------------------- |
|      40 | Poor          | red                             |
|      55 | Below average | vermilion/orange-red            |
|      65 | Average       | amber/orange                    |
|      75 | Good          | yellow/chartreuse               |
|      85 | Excellent     | lime green                      |
|      95 | Elite         | strong green                    |
| unknown | Not evaluated | muted neutral plus `?` or range |

The anchor colors and interpolation function must be visually sampled against
the official FC:CD recruit screenshot and approved together. Once approved,
they are frozen primitives; individual pages may not choose variants.

Pass conditions:

- Color is applied to the numeral or letter grade only.
- A rating has no tinted background, pill, badge box, outline, colored left
  edge, gradient fill, or progress bar in ordinary tables/dossiers.
- Label is neutral. Numeral is bold, tabular, and right-aligned in comparisons.
- Potential uses a letter grade (`A+` through `F`) with the same tier colors.
- Scouting uncertainty shows a range (`62–74`) or `?`; it does not invent a
  precise value. The accessible label includes `estimated` or `not scouted`.
- Trend arrows are separate from ability color and include text/accessible
  direction.
- Overall, potential, and attributes use one `RatingValue` primitive across
  roster, recruiting, development, game preview, programs, and player dossier.
- Automated coverage renders boundary values 49/50, 59/60, 69/70, 79/80,
  89/90, 100, unknown, and a range.

### Statistics: neutral evidence

Statistics are outcomes, not ratings. They remain neutral unless color encodes
a separately labeled state such as positive/negative change.

Pass conditions:

- Standard player columns: `GP, GS, MIN, PTS, REB, AST, STL, BLK, TOV, FG%,
3P%, FT%`; expanded views may add advanced metrics with definitions.
- Standard team comparison begins with record/sample, pace, offensive rating,
  defensive rating, PTS, FG%, 3P%, FT%, REB, AST, TOV.
- Per-game values show one decimal; percentages show one decimal plus `%`;
  whole counts show no decimal; records use an en dash; missing is `—`, never
  zero unless zero is authoritative.
- Every rate table shows its sample (`GP`, possessions, attempts, or minutes)
  and qualification rule.
- Column headers expose full definitions by tooltip/description and retain
  conventional abbreviations.
- Numeric cells are right-aligned with tabular numerals. Identity cells are
  left-aligned and sticky when horizontal table scrolling is unavoidable.
- Default sort answers the page question and is visibly marked.
- Team/player ranks use `#`; ordinal suffixes are not mixed into numeric
  columns.
- A box score uses NCAA-recognizable team/player rows and totals; team totals
  reconcile exactly with the saved final and player lines.
- Plus/minus shows positive values in green with a plus sign and negative
  values in red with a minus sign. Zero and missing values stay neutral.
  Other statistics stay neutral. Ownership uses the owned-row treatment.

## Loading, empty, error, and mutation-state rules

Every data surface must implement and test all applicable states.

### Loading

- Keep shell, title, tabs, known object identity, and filters visible.
- Show a geometry-matched skeleton after 150ms; do not flash a spinner for
  operations that finish sooner.
- Never replace the whole app with `Loading authoritative dynasty data…` for a
  leaf-route request.
- Skeleton blocks do not animate when reduced motion is requested.
- A busy button preserves its width and names the active operation.

### Empty

- State what is empty and why in domain language.
- Offer exactly one useful next action when one exists.
- Distinguish `no data exists`, `not yet in season`, `not qualified`, and `no
filter matches`.
- Never populate demo/example rows inside an authoritative dynasty.

### Error

- Preserve the last valid data when safe.
- Name the failed operation and its effect: `Scores could not refresh; showing
results through Day 42.`
- Provide contextual Retry. Retry calls only the failed request.
- Do not expose stack traces, raw IDs, request IDs, enum names, contract
  versions, revisions, runtime/authority terminology, or database paths.
- A request exceeding ten seconds fails into a recoverable error rather than
  spinning forever.

### Mutation

- Before: enabled only when input is valid; reason shown otherwise.
- Pending: one mutation in flight; relevant scope locked; navigation either
  safe or explicitly guarded.
- Success: persisted receipt/revision updates the visible model and is
  announced; no toast is required if the changed object is clearly updated.
- Failure: inputs remain, optimistic changes roll back, and Retry is safe.
- Reload proof: after every critical mutation test, restart or reload and
  verify the change from authoritative storage.

## Responsive, overflow, and accessibility gates

### Required viewports and stress data

Review each route on a phone first. Start at 390×812 CSS pixels and check a
narrower phone at 340 CSS pixels wide. Record the actual viewport. Complete
the main action by touch, including confirmation and return to the source.
Check that system bars, fixed controls, and the on-screen keyboard leave
inputs and actions reachable. Provide a touch path for anything that uses
hover, precise dragging, or keyboard shortcuts on desktop.

Then review desktop at 1280×720, 1280×800, 1440×900, 1680×1050, and 1920×1080, plus
100%, 125%, 150%, and 200% zoom. Stress fixtures include a 40-character program
name, 30-character player/coach names, 1,000 prospects, 100 score rows, maximum
table columns, an empty season, an API error, and a pending mutation.

Pass conditions:

- `document.documentElement.scrollWidth === clientWidth`; no app-level
  horizontal scrollbar at any required viewport/zoom combination where WCAG
  reflow applies.
- Main workspace, rail, header, coach context, and all primary actions remain
  inside their bounds.
- Tables may use an explicit internal horizontal scroller only after optional
  columns collapse; identity column remains sticky and a scroll affordance is
  visible.
- No fixed-height content container clips text. Truncation is allowed only for
  repeated table identities and must expose the full value on focus/hover.
- Modals and drawers fit within the viewport and scroll internally.
- The basketball court preserves its correct aspect ratio and markings; it
  never stretches to fill arbitrary card geometry.
- At 1280×720 the first viewport still contains page identity, coach’s strip,
  primary question, and primary action.

### Accessibility

- WCAG 2.2 AA contrast: 4.5:1 normal text, 3:1 large text and non-text UI.
- Every pointer target is at least 24×24 CSS px; standalone buttons and icon
  actions are at least 32px high/wide. Adjacent dense targets retain 8px visual
  separation where possible.
- Keyboard order follows visual order. All functionality works without a
  pointer.
- Focus ring is visible on every interactive element and is not clipped.
- Route changes focus the page heading; overlays restore focus to their opener.
- Tables use captions or labelled regions, scoped headers, and `aria-sort`.
- Tabs use tab/tablist/tabpanel semantics and arrow-key navigation.
- Status is never color-only: ratings expose descriptors, ownership exposes
  text, results expose W/L and score, and errors include copy/icons.
- Reduced motion disables nonessential animation; no bouncy or decorative
  motion exists.
- Automated axe checks report zero serious/critical violations, followed by a
  keyboard-only manual pass.

## Page-purpose matrix

Every current `RouteId` is accounted for below. `roster` and `leaderboards` are
aliases to retire, not additional products.

| Route ID               | Canonical owner and purpose                                                       | First viewport must answer                                                                    | Primary action / canonical drill-down                                                 |
| ---------------------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `week-dashboard`       | Home · Today: decide what to do before advancing                                  | program/record/phase, recent final, next game, blocking work, exact advance consequence       | Advance or choose due-game experience; final → exact recap; next game → exact preview |
| `inbox-news`           | Home · Inbox: process saved-world events needing attention                        | unread/needs-action first, event source, age, consequence                                     | Open selected event’s exact source object; mark/read/archive are persisted            |
| `recruiting`           | Recruiting · Class Plan/Board/Visits/Commitments: fill future roster needs        | scholarship/class needs, weekly resources, prioritized board, top risk/decision               | open exact prospect; perform scoped recruiting action and persist it                  |
| `live-game`            | Contextual Game viewer: preview, play/watch/coach, or inspect one identified game | teams, state, score/clock when live, mode, possession or final context                        | choose experience/start/advance/finish/close as state permits; final → recap tabs     |
| `my-team`              | Team · Roster: understand who is available and how the roster fits                | roster hierarchy, role, class, availability, OVR/POT, key production                          | open exact player; edit minutes only via Rotation                                     |
| `roster`               | Retired alias                                                                     | redirects immediately to Team · Roster without duplicate chrome or state loss                 | no independent action or page                                                         |
| `rotation`             | Team · Rotation: allocate five starters and 200 minutes                           | current starters, 200-minute total, conflicts/availability, saved state                       | validate and save rotation; open player without losing draft                          |
| `game-plan`            | Team · Game Plan: set next-opponent tactical choices                              | opponent, matchup evidence, current plan, consequences/tradeoffs                              | save validated matchup plan                                                           |
| `schemes`              | Team · Playbook: manage installed system apart from one-game overrides            | installed offense/defense, roster fit, familiarity, available alternatives                    | install/save scheme with consequence preview                                          |
| `practice-development` | Team · Practice: allocate weekly preparation and development                      | remaining time/load, fatigue/injury risk, team focus, player priorities                       | save weekly practice plan                                                             |
| `program-overview`     | Program · Overview: understand institutional health and trajectory                | identity, expectations, trend, prestige, finances/facilities/retention warnings               | open the most urgent program decision, not advance calendar                           |
| `staff`                | Program · Staff & Career: evaluate staff and coaching career                      | coach identity, staff roles/skills, contract, security/expectations, vacancies                | open exact coach or make a valid staff/career decision                                |
| `nil-retention`        | Program · Operations/Retention: keep the right roster together                    | risk-ranked controlled roster, promises/NIL/role factors, available resources                 | open player retention case and save offer/plan                                        |
| `facilities`           | Program · Operations/Facilities: compare long-term investments                    | current levels/benefits, projects, cost/time, budget effect                                   | fund/queue one validated project                                                      |
| `finances-boosters`    | Program · Operations/Finance: understand and allocate resources                   | cash, revenue/expense ledger, commitments, forecast, booster/NIL capacity                     | approve a scoped budget/capital decision                                              |
| `schedule`             | Program · Schedule: follow the controlled program’s season path                   | personal record, past finals, next game, site/date, conference/postseason context             | final → exact recap; upcoming → exact preview                                         |
| `league-overview`      | League · Overview: orient to the current national and conference picture          | season/day/phase, controlled conference race, national polls, tournament context               | open the exact league board or program dossier relevant to the next comparison        |
| `scores`               | League · Scores: discover current-season games across the league                  | selected day/week, final/live/upcoming groups, filters, owned-team highlight                  | open exact game; filter by conference/team/tournament/date                            |
| `standings`            | League · Standings: understand conference races                                   | selected conference, official order, records, games back, tiebreak context, owned row         | open exact program                                                                    |
| `rankings`             | League · Rankings: compare polls and résumé movement                              | poll/snapshot, rank/movement, record, résumé evidence, owned row                              | open exact program; switch poll without losing scope                                  |
| `statistics`           | League · Statistics: compare qualified team/player production                     | team/player scope, sample/qualification, saved column view, filters, sorted ledger            | open exact player/program statistical dossier                                         |
| `national-tournament`  | League · Tournament: understand field, bubble, and path                           | in-season résumé/bubble or revealed bracket, controlled-program path                          | open exact tournament game/program; play due controlled game                          |
| `programs`             | League · Programs: find and compare any program                                   | searchable sortable directory with conference, record/rank, prestige/talent, coach, owned row | open exact program dossier                                                            |
| `program-detail`       | Contextual Program dossier: inspect one identified program without losing source | program identity, conference/record/rank, current performance context, controlled affiliation | return to the exact source state; controlled program → personal Schedule               |
| `history`              | History · My Program/National: revisit immutable saved-world seasons              | scope split first, then season timeline/dossier with clear archived context                   | open exact personal or national season/entity/game                                    |
| `leaderboards`         | Retired alias/preset                                                              | redirects to History · National/Records or Statistics preset with source scope retained       | no independent page/chrome                                                            |
| `settings`             | Settings: configure the game and protect the save                                 | active tab, current values, unsaved state or save health                                      | apply validated preference/import/backup/restore action                               |
| `new-dynasty`          | Onboarding outside season shell: create one valid controlled world                | current step, choices, validation, consequences, resumable progress                           | create world/accept appointment only after review                                     |

## Manual QA protocol

### Shared setup

Before a route script, start the packaged build from a clean process with:

- one authoritative controlled program;
- at least one completed game with persisted analytics;
- one upcoming game and one due-game state;
- a valid 200-minute rotation;
- unread/actionable inbox events;
- recruiting resources plus scouted and unscouted prospects;
- current league standings/rankings/statistics;
- one archived controlled season and one archived national season;
- a known saved mutation receipt for reload comparison.

For every page, record cold and warm timing, capture all required viewports,
complete a pointer pass and keyboard-only pass, run the five craft checks, and
inspect loading/empty/error states. Then run the page-specific script.

### Home · Today (`week-dashboard`)

1. Cold-start on Home. Confirm shell ≤500ms p95 and usable Home ≤1,000ms p95
   while history/economy failures are artificially delayed.
2. In five seconds, identify program, record, phase, latest final, next game,
   unresolved work, and exact calendar action. Any missing/duplicated answer
   fails.
3. Click the latest final. Confirm the exact game recap opens directly, never
   Scores, and Back restores Home scroll.
4. Click the next game. Confirm that game’s Preview opens directly.
5. Trigger the calendar action in a disposable save. Confirm it advances only
   what the copy promised and persists after reload.

### Home · Inbox (`inbox-news`)

1. Confirm unread and needs-action events appear first with source and age.
2. Search and filter by unread/type/team; each operation meets its budget and
   Reset all appears only when needed.
3. Open a completed-game message. Confirm that exact recap opens, not Scores.
   Open recruiting/injury/ranking messages and confirm each exact source object.
4. Mark one read and archive another. Reload; both states must persist and the
   Home unread count must reconcile.
5. Force load and mutation errors; valid events remain visible and Retry is
   scoped. A fixed synthetic four-card summary fails.

### Recruiting (`recruiting`)

1. Confirm Class Plan exposes positional/class needs before the national board.
2. Filter/sort/search 1,000 prospects; inspect owned-program competition
   highlighting and no clipped long names.
3. Open one exact prospect, scout them, and confirm uncertainty changes without
   inventing precision. Return with board state preserved.
4. Make an offer/visit/attention action. Confirm cost, remaining resources,
   competition state, receipt, and persistence after reload.
5. Visit Board, Visits, and Commitments; each tab has a distinct question and
   no duplicate action to the same prospect state.

### Game viewer (`live-game`)

1. Enter the same upcoming game from Home and Schedule; confirm one canonical
   Preview object and source-aware Back.
2. Choose Instant, Watch, and Live Coach in separate disposable saves. Every
   mode must start the exact due game and show immediate feedback.
3. In Live Coach, advance possessions, change a valid coaching control, and
   verify clock, score, lineups, play log, and court agree.
4. Finish and close. Confirm final score, team totals, player lines, and saved
   record all reconcile after process restart.
5. Reopen from Home, Schedule, and Scores. Each opens the same recap directly.
   Inspect Preview, Recap, Box Score, Play-by-Play, and Shot Chart states at all
   viewports; no raw IDs/enums or distorted court pass.

### Team · Roster (`my-team` and `roster` redirect)

1. Confirm `roster` redirects to the canonical Roster with one header/tab row.
2. Scan position/class/role/availability/OVR/POT/key stats and verify standard
   rating/stat formatting.
3. Open a player and return; filters, sort, selection, and scroll persist.
4. Confirm Roster has no minute editors or duplicate `Save rotation` action.
5. Test no players, long identities, injury/eligibility combinations, and
   maximum roster without overflow.

### Team · Rotation (`rotation`)

1. Start with a saved valid rotation and confirm five starters, 200 total
   minutes, availability conflicts, and remaining minutes at first glance.
2. Create under-200, over-200, unavailable-player, and duplicate-lineup errors;
   each identifies the exact player/constraint and prevents save.
3. Save a valid change, reload, and confirm all minutes/starters persisted.
4. Open a player and return without losing the unsaved draft after cancel; a
   committed save must remain committed.
5. Keyboard-edit every minute/lineup control and verify no range/input clipping
   at 1280×720 and 200% zoom.

### Team · Game Plan (`game-plan`)

1. Confirm opponent, availability, tendencies, current plan, and matchup
   consequences are visible before controls.
2. Change pace/offense/defense with keyboard and pointer; the impact summary
   updates and no raw enum is shown.
3. Save, reload, and confirm the plan applies to the exact upcoming game.
4. Verify invalid combinations explain why Save is disabled.
5. Confirm Playbook installation and Game Plan override are clearly distinct
   and no duplicate controls claim ownership.

### Team · Playbook (`schemes`)

1. Confirm installed systems, roster fit, familiarity, and alternatives are
   legible before an install action.
2. Open system detail and return with comparison state preserved.
3. Install/save one scheme; verify consequence warning and persisted receipt.
4. Confirm matchup-only overrides remain in Game Plan, not duplicated here.
5. Test unknown fit, unavailable catalog, and save error states.

### Team · Practice (`practice-development`)

1. Confirm weekly time/load, fatigue/injury risk, team focus, and individual
   priorities reconcile.
2. Allocate below, exactly, and above the weekly budget; only exact valid plans
   save and errors identify the conflict.
3. Save and reload the plan; then advance and confirm development/recovery
   results cite the chosen plan.
4. Open a player without losing the draft.
5. Stress maximum roster and long focus descriptions at all viewports.

### Program · Overview (`program-overview`)

1. In five seconds identify expectations, trajectory, prestige, finances,
   facilities, retention risk, and the most urgent program issue.
2. Confirm every program/player/coach object opens its exact dossier.
3. Confirm the page does not duplicate Home’s advance or weekly checklist.
4. Test new program/no history and mature dynasty/max history.
5. Verify no internal IDs or operational revision language appears.

### Program · Staff & Career (`staff`)

1. Confirm coach identity, staff roles/ratings, contract, security,
   expectations, and openings are distinct sections—not equal cards.
2. Open every coach and return with state preserved.
3. Perform one available hire/fire/contract/job action in a disposable save;
   confirm warning, receipt, and reload persistence.
4. Verify unavailable actions state the exact reason.
5. Test coach mode versus program mode and long coach names without rail/header
   overflow.

### Program · Retention (`nil-retention`)

1. Confirm the table contains only the controlled roster and is default-sorted
   by actionable retention risk.
2. Open a case and verify role, promises, NIL, playing time, eligibility, and
   risk explanations reconcile with Team.
3. Save one retention action and confirm resources/risk update and persist.
4. Force insufficient-resource and stale-revision errors; no offer may vanish
   or double-apply.
5. Confirm owned-player treatment uses surface + text, never left stripes.

### Program · Facilities (`facilities`)

1. Confirm current levels/benefits, candidate projects, cost, duration,
   prerequisite, and budget impact can be compared in one viewport.
2. Select a project and verify forecast/consequence before commit.
3. Fund/queue in a disposable save; verify cash/project state after reload and
   calendar advance.
4. Test unaffordable, prerequisite-blocked, in-progress, complete, empty, and
   failure states.
5. Confirm no decorative project-card mosaic or duplicate Fund buttons.

### Program · Finance (`finances-boosters`)

1. Reconcile cash, income, expense, commitments, forecast, booster/NIL, and
   facility capital to the saved authority.
2. Filter/sort the ledger; numeric formats and signs remain consistent.
3. Make one valid allocation and verify receipt plus reload persistence.
4. Force overspend and load errors; existing ledger remains readable and
   mutation cannot partially apply.
5. Confirm one page title/tab row and no nested duplicate finance chrome.

### Program · Schedule (`schedule`)

1. Confirm personal record, chronological path, latest final, next game, and
   postseason/conference context at first glance.
2. Click multiple finals; each exact recap opens directly. Click multiple
   upcoming games; each exact Preview opens directly.
3. Return from each game and confirm season position/scroll remains.
4. Test preseason empty, completed season, postseason, cancelled/rescheduled,
   and error states.
5. Confirm no league-wide filter wire or duplicate Scores page embedded here.

### League · Scores (`scores`)

1. Cold-open and verify current week’s first 50 games usable within 900ms p95;
   return warm within 250ms p95.
2. Change day/week, conference, team, status, and tournament filters. Scope and
   active filters remain clear; stale requests cannot overwrite later choices.
3. Confirm every controlled-team game uses surface + `YOUR TEAM`, with no left
   stripe or recolored score.
4. Open three finals, one upcoming, and one live game; each exact canonical game
   state opens directly and Back preserves filters/scroll.
5. Test no-games day, filter-empty, load-more failure, archive handoff, and
   maximum names/rows without a whole-page spinner or overflow.

### League · Standings (`standings`)

1. Switch conferences and verify official order, overall/conference records,
   games back, streak, and tiebreak explanation.
2. Confirm the controlled program uses the shared owned-row treatment.
3. Open three programs and return with conference/sort/scroll preserved.
4. Test preseason ties, in-season ties, completed season, and missing
   tiebreak data.
5. Verify all record/stat formats and right alignment.

### League · Rankings (`rankings`)

1. Switch Media, Coaches, Analytics, and Résumé; each shows snapshot date,
   movement, record, and relevant evidence.
2. Confirm owned program highlighting is consistent and not a stripe.
3. Open a program and return with poll/snapshot/scroll preserved.
4. Test unranked controlled team, first poll, ties, and unavailable poll.
5. Confirm rank movement is not communicated by color alone.

### League · Statistics (`statistics`)

1. Switch Player/Team and saved column views; views change columns and filters
   change rows.
2. Verify sample/qualification, default sort, abbreviations, decimal/percentage
   rules, neutral stats, and owned rows.
3. Search/filter/sort maximum data within budget and keyboard-navigate headers.
4. Open controlled and non-controlled player/program dossiers; Back preserves
   view/filter/sort/page/scroll.
5. Test no qualifiers, zero attempts, missing values, historical handoff, and
   load error.

### League · Tournament (`national-tournament`)

1. During season, verify field/bubble/résumé; after reveal, verify bracket and
   controlled path. These states must not appear simultaneously without clear
   phase labels.
2. Open programs and exact games from multiple bracket nodes.
3. Play/inspect the controlled team’s due tournament game and confirm the node
   updates from persisted result.
4. Test pre-selection, revealed, live round, completed, controlled-team absent,
   and empty/error states.
5. Verify bracket connectors, labels, scores, and long names do not overlap.

### League · Programs (`programs`)

1. Search/filter/sort the directory by program, conference, region, prestige,
   record/rank, talent, and coach within budget.
2. Confirm the controlled program’s surface + `YOUR TEAM` treatment.
3. Click mark, name, coach, and roster/schedule/history deep links; each exact
   object opens, never the directory itself.
4. Return with query/filter/sort/page/scroll preserved.
5. Test 100+ programs, long identities, no matches, and load error without card
   gallery or overflow.

### History (`history` and `leaderboards` redirect)

1. Confirm the first choice is exactly My Program versus National and that
   neither default ledger mixes the other scope.
2. In My Program, open a season and verify record, conference/postseason,
   roster/leaders, recruiting/departures, staff/program milestones, and linked
   games.
3. In National, open a season and verify champion/bracket, final
   standings/polls, awards/leaders/records, recruiting/coaching movement, and
   linked games.
4. Open archived game/player/program/coach objects and confirm archived
   identity and season context survive round trips/reload.
5. Confirm `leaderboards` redirects to the intended Records/Statistics scope
   with no duplicate chrome. Test no archived seasons and a ten-season archive.

### Settings (`settings`)

1. Visit Game, Accessibility, Data Packs, and Save & Recovery as local tabs;
   confirm one settings header/tab row.
2. Change a reversible preference, reload, and confirm persistence plus actual
   product effect.
3. Preview a data-pack change before apply; invalid packs cannot mutate the
   save.
4. Create/verify a backup and perform restore only in a disposable save;
   confirm exact target/consequence and post-restart authority.
5. Test dirty navigation, validation, unavailable desktop service, corruption,
   and recovery errors without internal paths/IDs.

### New Dynasty (`new-dynasty`)

1. Confirm it renders outside the season shell as a resumable stepper with one
   current step and one forward action.
2. Complete world/rules, mode, program/coach, identity, and review; go back and
   forward without losing selections.
3. Search/filter programs and open fit/expectation information without leaving
   the flow.
4. Attempt each invalid combination; the exact field and corrective action are
   identified and creation remains blocked.
5. Create once. Confirm one saved world, configured control, Home landing, and
   identical state after restart; duplicate submission must be impossible.

## Automated quality gates

CI and local release verification must include:

1. typecheck, lint, unit, integration, native contract, and packaged smoke tests;
2. a route manifest test proving every `RouteId` maps to the page-purpose matrix
   or an explicit redirect;
3. a click-contract test for every game/program/player/coach/prospect identity;
4. persisted end-to-end tests for recruiting, rotation, practice/game plan,
   calendar advance, all three game experiences, recap reopen, and save reload;
5. rating boundary/unknown/range tests and stat-format snapshot tests;
6. CSS-token lint: no component raw colors, forbidden radii, decorative
   gradients, card shadows, or colored left-edge borders;
7. accessibility automation plus keyboard integration tests;
8. screenshot regression at every route and required viewport using stress
   data, with intentional diffs reviewed rather than blindly updated;
9. overflow assertions on document, rail, workspace, primary panel, dialogs,
   and court;
10. cold/warm performance traces with CI budget comparison and a hard failure on
    regression;
11. a production build scan that rejects user-facing raw IDs/enums and the words
    `demo`, `fixture`, `runtime`, `authority`, or `revision` outside developer
    diagnostics;
12. an inert/redundant action audit: all enabled controls exercised, and action
    tuple duplicates reported.

Automated green status is necessary but insufficient; the independent manual
craft review remains mandatory.

## Release definition of done

A release or redesign is done only when every statement below is true:

- [ ] All P0 and P1 issues are closed with reproduction and regression evidence.
- [ ] Every route in the matrix passes its full manual script in the packaged
      production build.
- [ ] Every route passes the five-second, squint, swap, signature, primitive,
      and deletion craft tests with an independent reviewer.
- [ ] The static visual audit reports zero colored left-edge accents, zero
      component raw colors, only the approved radius scale, zero card shadows,
      and zero decorative gradients.
- [ ] Ratings visually match the approved FC:CD reference: screenshot-calibrated
      red-to-orange-to-yellow-to-green numeral colors with smooth transitions,
      no badge containers or stripes, everywhere.
- [ ] Personal Schedule/Home and league Scores remain clearly separated while
      every game click opens the same canonical game object directly.
- [ ] Controlled-program entities are obvious in every mixed league view from
      surface + text and remain obvious without color.
- [ ] Inbox is persisted, filterable, searchable, actionable, and every item
      opens its exact source object.
- [ ] Home, Scores, game recap, Inbox, recruiting, and every cold route meet p95
      performance budgets on the target laptop.
- [ ] Unrelated route data cannot block Home or the active route.
- [ ] Every enabled control works; every critical mutation persists after a
      process restart; no duplicate action tuple remains.
- [ ] A complete season-loop smoke test passes: Home → weekly decisions → due
      game → chosen experience → persisted final → exact recap → Home.
- [ ] A recruiting-loop smoke test passes: Class Plan → prospect → scout/offer/
      visit → checkpoint → updated board/commitment → reload.
- [ ] Loading, empty, error, busy, success, long-name, max-data, zoom, keyboard,
      reduced-motion, and viewport states pass for every applicable page.
- [ ] No authoritative route shows fabricated demo data or raw implementation
      terminology.
- [ ] Typecheck, lint, all tests, packaged build, accessibility, screenshot,
      overflow, and performance gates are green on the same build fingerprint.
- [ ] The reviewer who did not implement the page signs the evidence table.
- [ ] The final playable version is opened in the shared T3 preview only after
      all checks above pass.

### Stop rule

If any checkbox above is unchecked, the correct status is **in progress**, not
done. Work continues on the highest-severity failure. Time spent, number of
agents, volume of code, passing unit tests, or a visually improved screenshot
does not override this rule.

### Release evidence table

| Build fingerprint | Save/revisions | Automated report | Performance report | Screenshot set | Manual scripts | Independent reviewer | Result      |
| ----------------- | -------------- | ---------------- | ------------------ | -------------- | -------------- | -------------------- | ----------- |
| _required_        | _required_     | _required_       | _required_         | _required_     | _required_     | _required_           | PASS / FAIL |
