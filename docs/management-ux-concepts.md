# Management UX Prototype Notes

> Visual-status note: the original nine-screen set is superseded for color,
> typography, surfaces, cards, and statistic presentation. It remains useful
> only for comparing workflow interaction models. `rotation-b-reset` is the
> current isolated visual benchmark.

All concepts use North Harbor University, the same 2026–27 roster, the same
200-minute rotation, and the same recruiting class. They are high-fidelity
interaction studies inside the existing desktop shell, not alternate visual
themes.

## Rotation A — Minute allocation ledger

- **Core interaction:** edit an exact minute value with minus, plus, text entry,
  or a compact allocation bar. Auto-balance may take minutes from a named donor.
- **Primary information:** player hierarchy, exact minutes, position split, and
  the 200-minute team constraint.
- **Detail reveal:** selecting a player updates the consequence inspector and
  highlights affected top lineups; relationship matrix and full coverage live
  behind secondary tabs.
- **Faster:** exact weekly adjustments, medical-limit responses, and answering
  “how many minutes does he play?”
- **More difficult:** authoring precise substitution timing and seeing starter
  rest patterns.
- **Prototype complexity:** medium; exact editing is simple, while atomic
  auto-balance and consequence tracing carry most of the implementation cost.
- **Best fit:** spreadsheet-comfortable sim players and coaches who think in
  target minutes but still want consequences interpreted.

## Rotation B — Rotation timeline

- **Core interaction:** drag, resize, or replace player stint blocks across five
  court-position tracks on a 40-minute game clock.
- **Primary information:** who shares the floor, substitution timing, rest
  windows, and closing-unit continuity.
- **Detail reveal:** selecting a block highlights every stint for that player
  and opens a compact player consequence panel; the summary below converts the
  timeline to player minutes.
- **Faster:** solving bad overlaps, long fatigue runs, missing ball handling,
  and specific substitution patterns.
- **More difficult:** setting a broad target minute total or maintaining a
  complex schedule at very fine time resolution.
- **Prototype complexity:** high; accessible drag/resize, collision rules, and
  schedule-to-minutes projection require the most interaction engineering.
- **Best fit:** basketball tacticians who think in game flow and substitution
  sequences.

## Rotation C — Lineup-first builder

- **Core interaction:** define named situation lineups and allocate expected
  usage shares; the system derives player minutes and offers a fine-tune pass.
- **Primary information:** lineup purpose, five-player composition, usage,
  projected efficiency, chemistry, and conflicts.
- **Detail reveal:** selecting a lineup expands why it works, where it is used,
  and which player totals it creates; individual fine-tuning appears in the
  adjacent projection panel.
- **Faster:** expressing coaching intent, maintaining special-situation groups,
  and comparing whole-unit tradeoffs.
- **More difficult:** guaranteeing exact individual minutes when players appear
  in many overlapping groups.
- **Prototype complexity:** high; lineup usage must resolve overlapping player
  memberships, constraints, and fine-tuned overrides predictably.
- **Best fit:** strategy-first players who think in units, identities, and
  situational basketball.

## Roster A — Hierarchy ledger + player inspector

- **Core interaction:** browse players grouped as starters, rotation, reserves,
  and unavailable; select without navigating away.
- **Primary information:** roster hierarchy, role, minutes, and the one status
  most relevant to current team management.
- **Detail reveal:** the right inspector interprets production, morale,
  development, NIL, draft/transfer risk, and recommended action. Balance views
  remain compact beneath the ledger.
- **Faster:** weekly scanning, sorting, finding exceptions, and taking a player-
  specific action.
- **More difficult:** understanding positional depth as a spatial whole.
- **Prototype complexity:** medium-low; grouping, selection persistence, and
  the adaptive inspector use familiar list patterns.
- **Best fit:** detail-oriented users who prefer stable lists and fast keyboard
  traversal.

## Roster B — Depth map + decision queue

- **Core interaction:** browse the roster in five positional lanes with players
  stacked by current depth and role; select a tile to update a lower decision
  brief.
- **Primary information:** positional balance, role competition, class
  succession, and lineup-ready depth.
- **Detail reveal:** the selected-player brief expands below the map; the side
  queue contains only current morale, role, medical, NIL, draft, or transfer
  decisions.
- **Faster:** seeing thin positions, succession gaps, and where a player sits
  relative to teammates.
- **More difficult:** dense numeric comparison across the whole roster.
- **Prototype complexity:** medium; positional lanes are straightforward, but
  multi-position placement and future-roster projection need clear rules.
- **Best fit:** visual roster builders and players planning several seasons
  ahead.

## Recruiting A — Priority board + recruit inspector

- **Core interaction:** filter and sort a comparison-critical recruiting
  ledger, select a prospect, then preview an action beside its cost and likely
  effect.
- **Primary information:** pursuit priority, interest, leader, attention,
  visit, NIL expectation, and movement.
- **Detail reveal:** the inspector explains scouting, priorities, school fit,
  stability, roster role, and differentiated actions. Batch controls appear
  only after multi-selection.
- **Faster:** managing a large board, comparing similar recruits, and making
  repeated weekly allocations.
- **More difficult:** seeing how the whole class fits together without opening
  the class preview.
- **Prototype complexity:** medium; the ledger is conventional, while batch
  allocation and action-preview accounting require careful state handling.
- **Best fit:** recruiting power users who manage many prospects with saved
  filters and repeatable plans.

## Recruiting B — Class construction board

- **Core interaction:** work from roster-need lanes and a class-composition
  plan, moving candidates between focus, watch, and contingency tiers.
- **Primary information:** class fit, scholarship shape, role opportunity, and
  the next best action for each need.
- **Detail reveal:** selecting a candidate opens a concise action preview;
  scouting and school-race depth live in a secondary drawer.
- **Faster:** deciding who to pursue, avoiding redundant recruits, and planning
  a balanced class.
- **More difficult:** scanning a very large national pool or comparing many
  small ranking differences.
- **Prototype complexity:** medium-high; roster-need inference, candidate
  tiers, and class-plan consequences must stay synchronized.
- **Best fit:** program builders who recruit from future roster needs rather
  than national rank.

## Player A — Coach's decision brief

- **Core interaction:** the overview opens as an interpreted brief with current
  decisions, role-specific stats, status reasons, and actions with immediate
  consequence previews.
- **Primary information:** who the player is, how he is being used, whether the
  relationship is healthy, and what decision matters now.
- **Detail reveal:** category accordions and the stable profile tabs expose raw
  ratings, statistics, development, personality, chemistry, NIL, and career.
- **Faster:** answering “what should I know and do?” without reconstructing the
  story from metrics.
- **More difficult:** rapid raw-rating comparison against multiple teammates.
- **Prototype complexity:** medium; most complexity sits in interpretation and
  context-aware actions rather than novel controls.
- **Best fit:** narrative dynasty players and coaches who want interpretation
  before data depth.

## Player B — Season cockpit

- **Core interaction:** pivot among role, performance, development, and
  relationship lenses around a persistent player identity and season arc.
- **Primary information:** trend over time and the causal relationships between
  minutes, performance, role satisfaction, chemistry, draft outlook, and NIL.
- **Detail reveal:** selecting an event or relationship updates the adjacent
  evidence panel; raw data remains in the same stable profile tabs.
- **Faster:** diagnosing why a player's situation is changing and forecasting a
  retention or draft decision.
- **More difficult:** executing a quick one-off role action compared with the
  brief-first concept.
- **Prototype complexity:** medium-high; the causal season model and linked
  evidence states demand stronger data provenance than the brief.
- **Best fit:** long-save storytellers and development-focused players who care
  about cause and trajectory.

## Rendered prototype set

- [Rotation A — minute allocation](../output/management-prototypes/management-rotation-a-1680.png)
- [Rotation B — rotation timeline](../output/management-prototypes/management-rotation-b-1680.png)
- [Rotation C — lineup-first builder](../output/management-prototypes/management-rotation-c-1680.png)
- [Roster A — hierarchy ledger](../output/management-prototypes/management-roster-a-1680.png)
- [Roster B — depth map](../output/management-prototypes/management-roster-b-1680.png)
- [Recruiting A — priority board](../output/management-prototypes/management-recruiting-a-1680.png)
- [Recruiting B — class construction](../output/management-prototypes/management-recruiting-b-1680.png)
- [Player A — coach's decision brief](../output/management-prototypes/management-player-a-1680.png)
- [Player B — season cockpit](../output/management-prototypes/management-player-b-1680.png)
- [Nine-screen contact sheet](../output/management-prototypes/management-contact-sheet.png)

All screenshots are 1680 × 909. The browser audit confirmed a 1680 × 909
viewport and document box for every route.

## Review passes

| Concept | Squint and hierarchy | Swap and signature | Task and density | Consequence and token |
| --- | --- | --- | --- | --- |
| Rotation A | 200-minute total, ledger, and selected-player inspector read in that order. | Player portraits, position splits, lineup faces, and the 200-minute rule make it basketball-specific. | Exact changes are fastest; secondary relationship detail stays behind controls. | Verified `34 → 36`, Reyes `27 → 25`, total `200`, fatigue warning, positions, chemistry, and affected lineups in one update. |
| Rotation B | Five positional tracks dominate; derived totals remain subordinate. | A game clock, substitutions, closing band, and named lineups resist generic scheduling-app swap. | The 40-minute game is readable without video-editor chrome; fine timing remains the expert cost. | Selected stints connect work/rest, role, fatigue, chemistry, and the closing recommendation. |
| Rotation C | Lineup cards dominate; derived minutes and conflicts form the consequence rail. | Named basketball situations and five-player identities provide the signature. | Coaching intent is faster than exact targets; six groups remain scanable without equal-weight dashboard cards. | Usage, metrics, sample, strengths, weaknesses, minutes, role satisfaction, fatigue, chemistry, and coverage share one state. |
| Roster A | Team condition, grouped ledger, and selected-player story are immediately distinct. | Starters/rotation/unavailable hierarchy and draft/NIL/chemistry language prevent an admin-table feel. | Best weekly scan; one contextual status per row avoids column sprawl. | Player selection resolves production, morale, development, NIL, draft/transfer risk, and coach action beside the roster. |
| Roster B | Positional lanes and the decision queue are the two clear anchors. | Court positions, depth order, minutes, succession, and recruiting holes make the structure domain-specific. | Best at future depth; intentionally weaker for whole-roster numeric comparison. | Selected-player and next-season summaries connect roster shape to recruiting and retention actions. |
| Recruiting A | Resource totals, board, and selected-recruit action preview read in order. | Weekly attention, visits, NIL, school race, and roster fit distinguish it from a CRM. | Best repeated board management; comparison-critical columns only. | Each preview shows cost, remaining points, priority fit, relationship direction, NIL effect, and explanatory confidence. |
| Recruiting B | Class plan and three need lanes dominate; the candidate inspector is secondary. | Scholarship shape, roster holes, player roles, and contingencies make it unmistakably dynasty recruiting. | Fastest class construction; national-pool scanning becomes a secondary action. | Candidate selection connects roster fit, weekly cost, relationship effect, NIL impact, and class-plan verdict. |
| Player A | Identity, interpreted coach read, and current decisions dominate raw ratings. | Written basketball interpretation, role stats, draft talk, NIL, and chemistry make the page specific. | Fastest “what matters now?” answer; raw detail remains in stable tabs. | Actions sit beside trust, draft-choice, timing, and NIL consequences. |
| Player B | Identity, causal strip, season trend, and evidence rail read as a single story. | Role lock, on-court relationship, game events, draft movement, and coach decision supply the signature. | Strongest diagnosis of change; quick one-off actions are deliberately slower. | The causal chain links role, usage, form, relationships, draft outlook, and the next conversation. |

### Cross-concept review result

- **Token test:** all nine use the same shell geometry, Arena Night tokens,
  typography families, surface rules, state colors, radii, and focus behavior.
- **Density revision:** the first render exposed 6–9 px labels. The revision
  removed that floor; operational content is readable, and only redundant
  jersey numerals or compact shell/prototype metadata remain below the
  production 13 px rule.
- **Accessibility review:** controls use labels, numeric constraints, button
  semantics, selected/pressed state, focus-visible rings, reduced-motion
  handling, and text reasons in addition to status color.
- **Task result:** each primary question is answerable without navigating to a
  second route or mentally joining disconnected screens.

## Recommendation for approval

Use **Rotation A** as the default weekly rotation workspace, with the
**Rotation B timeline** as the Game Flow view and **Rotation C lineup groups**
as reusable presets/secondary authoring. Make top-lineup cards the default
relationship consequence and the shared-minutes matrix the focused comparison
view.

Use **Roster A** as the default roster page and expose **Roster B** as its Depth
view. Use **Recruiting A** as the weekly board and **Recruiting B** as the Class
Plan view. Use **Player A** as the default Overview and bring the causal arc
from **Player B** into a Season Arc subview.

This recommendation combines the fastest recurring workflows with the strongest
basketball-specific analytical views. It is a recommendation only; no
production direction is implemented before product approval.
