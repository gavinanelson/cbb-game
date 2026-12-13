# CBB Dynasty Design

This document is the management-product companion to
[`docs/design-system.md`](docs/design-system.md). The design-system document is
retained as a legacy migration reference. The current product and visual
authority is
[`docs/football-coach-basketball-blueprint.md`](docs/football-coach-basketball-blueprint.md),
which translates Football Coach: College Dynasty's management-game philosophy
into an original college-basketball interface. This document remains
authoritative for how the game organizes and explains management decisions.

## Management UX System

Design for touch on a phone first. For example, a coach should be able to
tap a player, change minutes, see who gains or loses time, and save the
rotation. On desktop, use the extra space to show the timeline and those
consequences together.

### Visual reset directive

The first management-prototype set is superseded as a visual reference. Only
the application shell's general navigation and the Rotation B timeline
interaction model carry forward. Its blue surfaces, broadcast-display type,
metric cards, nested boxes, badge density, and statistic treatment do not.

Football Coach: College Dynasty is the structural and information-presentation
reference for the reset. The game improves that foundation with clearer
basketball relationships and immediate consequence previews, while retaining
its restrained management-game character:

- near-black neutral canvas and charcoal ledger rows;
- layered blue-charcoal surfaces with no decorative gradients;
- amber for current navigation, cobalt for utility actions, and green for the
  single advance/play action;
- flat ruled sections instead of nested cards;
- Archivo/system-sans utility typography rather than sports-display headings;
- aligned tabular statistics, comparison color only when meaningful, and
  compact row-based history;
- a soft 8/12/16-pixel radius system for controls, tracks, and structural
  surfaces, with open ruled sections instead of repeated containers;
- three structural regions at most: navigation, primary work area, and
  contextual consequence rail.

The production `Rotations` route now carries this direction. The earlier
`rotation-b-reset` remains historical comparison material, not a visual target
and not a separate product surface.

### Current production rotation direction

The rotation workspace uses one shared schedule state across three working
views: `Game timeline`, `Player minutes`, and `Lineup groups`. They are lenses
on the same plan, not separate editors.

- Five soft timeline tracks cover the full 40 minutes at PG, SG, SF, PF, and C.
- A draggable substitution boundary atomically transfers minutes between the
  two adjacent players, so position coverage and the 200-minute total remain
  intact. Arrow keys provide exact one-minute movement.
- Exact numeric entry and plus/minus controls rebuild the real timeline and
  name the player who gained or lost the affected minute.
- Selecting a stint or player updates one persistent consequence rail with
  position use, fatigue, role satisfaction, chemistry reason, shared-floor
  teammates, and the pending delta from the saved plan.
- Lineup groups are derived from actual timeline segments. They are never
  manually maintained copies that can drift away from player minutes.
- Replacement choices are limited to available positional fits and are
  disabled when the candidate is already on the floor during the selected
  interval.
- The pregame runbook collapses to a thin context rail on this route so the
  primary management workspace fits the normal desktop viewport.
- Undo, reset, hard-constraint validation, save state, disabled state, and
  authoritative save errors remain visible beside the plan they affect.

### Product promise

Managing a college basketball program should feel like coaching with a complete
staff in the room: the coach sees the decision, the relevant evidence, and the
likely consequences together. The interface may contain deep simulation data,
but it must not require the user to reconcile disconnected tables or memorize
facts from another route.

Every management workflow follows the same information sequence:

1. **Summary first.** State the current condition, the decision that matters,
   and any blocking constraint.
2. **Relevant context second.** Show only the evidence that changes the
   decision in the current workflow.
3. **Full detail on demand.** Preserve depth in contextual panels, expandable
   sections, focused tabs, and dedicated profiles.
4. **Actions beside their subjects.** A minutes control belongs beside the
   player's minutes; a recruiting action belongs beside its cost and expected
   effect.
5. **Preview consequences immediately.** Pending changes visibly update totals,
   affected people, constraints, projections, and explanations before save.
6. **Connect related information.** Use selection, highlighting, shared
   geometry, and explicit cause/effect language instead of requiring mental
   joins across screens.
7. **Use a stable grammar.** A player, status, rating, resource, and projection
   use the same presentation rules everywhere.

### Management screen anatomy

Every management screen contains five layers in this order of emphasis:

1. **Purpose and current context.** The route title answers what the screen is
   for. A compact context line names the season phase, team condition, or
   selected subject.
2. **Primary decision area.** One ledger, board, timeline, lineup builder,
   player brief, or other working surface dominates the screen.
3. **Consequence area.** A persistent adjacent region explains what the current
   selection or unsaved change affects.
4. **Supporting detail.** Filters, balance summaries, comparisons, and reasons
   surround the decision without competing with it.
5. **Secondary analytics.** Matrices, networks, histories, and raw data live in
   tabs, drawers, or expandable regions unless they directly drive the current
   decision.

At the 1680 × 909 reference viewport, the page should communicate its primary
question without scrolling. The workboard may scroll for depth, but selection,
current totals, unsaved state, and the main action remain visible.

### Decision-preview contract

A management mutation has three visible phases:

- **Current:** the saved value and its explanation.
- **Pending:** the edited value, delta, source of the change, and every
  consequential warning or benefit.
- **Resolved:** a concise confirmation using the same action verb as the
  initiating control.

Pending values are never implied by color alone. They use a signed delta and a
cause. A rotation change, for example, shows:

- the player's new expected minutes and position split;
- which player or lineup supplied or lost minutes;
- shared-court and lineup changes;
- fatigue and role-satisfaction movement, with reasons;
- chemistry movement, with the relationships that caused it;
- position-coverage conflicts;
- the team total against the required 200 minutes.

Saving is unavailable when a hard constraint is unresolved. Soft warnings do
not block saving, but their likely consequence remains visible beside the save
action.

### Contextual side panels

The right-side inspector is a consequence surface, not a second dashboard. It
keeps the current selection visible, answers the page-specific questions about
that selection, and places the next relevant action beside its expected effect.
It does not reproduce the workboard's columns.

Inspectors use this order: identity, current interpretation, pending
consequence, status reasons, affected relationships, and actions. The selected
subject and any unsaved delta remain visible while the workboard scrolls.

### Player information levels

The application uses exactly three player-information levels.

#### Level 1 — compact player reference

Used in tables, rotation blocks, lineup cards, news, comparison lists, and
recruiting boards.

Required:

- portrait when the row geometry permits;
- name;
- position and class;
- overall, scouting range, or the appropriate uncertainty marker;
- role or archetype;
- exactly one context-specific status.

Examples of the final status slot are morale on a roster, fatigue in a live
game, interest on a recruiting board, NIL value on a retention screen, and
draft projection on a draft screen. Additional status domains do not become
more columns; they move into Level 2.

#### Level 2 — contextual player inspector

Opened without leaving the current workflow. It always shows identity, physical
profile, overall or scouting range, archetype, role, a role-appropriate primary
stat line, current form, morale, role satisfaction, chemistry, development,
draft outlook, NIL status, and relevant actions.

The ordering adapts to context:

- **Rotation:** minutes, position split, lineup relationships, fatigue, role
  satisfaction, and chemistry.
- **Roster:** role, production, availability, morale, development, draft risk,
  transfer risk, and the most relevant coach action.
- **Recruiting:** scouting confidence, priorities, competing schools,
  relationship, commitment stability, roster fit, projected role, and
  available recruiting actions.
- **NIL:** current agreement, estimated value, satisfaction, competing demand,
  transfer risk, and budget consequence.

The inspector answers “who is this, what is happening, why, and what can I do?”
It does not repeat every column from the originating surface.

#### Level 3 — full player profile

A dedicated route with these stable tabs:

- Overview
- Ratings
- Statistics
- Game Log
- Shot Chart
- Development
- Personality
- Chemistry
- NIL
- Career

Overview interprets the player rather than dumping all known fields. It begins
with a written basketball summary, a role-specific primary stat line, and the
current decisions. Raw values belong to their subject tabs.

### Player stat grammar

#### Primary stat line

Show four or five values chosen by role:

- lead guard: PPG, APG, TOV, 3P%, usage;
- off-ball guard or wing: PPG, RPG, 3P%, defensive impact;
- creator wing: PPG, APG, usage, true shooting, turnover rate;
- center: PPG, RPG, BLK, FG%, foul rate.

The same player uses the same primary stat line wherever a primary line appears
during that season.

#### Efficiency

Lead with one interpreted efficiency measure, such as `58.7 TS% · above team
average`. Expansion reveals FG%, 2P%, 3P%, FT%, eFG%, and TS% with attempt
volume. Six percentages never receive equal visual weight by default.

#### Ratings

Summaries use basketball categories: creation, shooting, finishing, playmaking,
perimeter defense, interior defense, rebounding, athleticism, and IQ. Category
summaries reveal individual ratings on demand. Every ratings view identifies
two or three strengths and weaknesses in plain basketball language.

#### Trends

Use a sparkline or compact chart only when direction over time changes the
decision. Every trend includes its interval and comparison. Decorative charts
that merely redraw a number are excluded.

### Status grammar

Morale, chemistry, fatigue, role satisfaction, transfer risk, draft risk,
commitment stability, and recruiting interest use a shared five-step scale:

| Step | Meaning | Display requirement |
| --- | --- | --- |
| 1 | Critical / very low | Label, semantic danger signal, and immediate cause |
| 2 | Concern / low | Label, warning signal, and cause |
| 3 | Stable / neutral | Label, neutral or information signal, and cause |
| 4 | Positive / high | Label, success signal, and cause |
| 5 | Exceptional / very high | Label, success signal plus qualitative reason |

A scale is always named. `Concerned · role below expectation` is valid;
`62` or a red dot alone is not. Risk and uncertainty use readable bands and
reasons rather than false precision.

### Rotation and lineup system

The primary question is: **Who is playing, when are they playing, and how does
the rotation function?**

The system supports three valid authoring models that share one projection
engine:

1. **Minute allocation:** edit exact player totals and let the system expose the
   downstream lineup consequences.
2. **Rotation timeline:** edit substitutions and stints across five court
   positions; player minutes are derived from time on court.
3. **Lineup first:** allocate usage to named lineup groups; player minutes are
   derived from lineup usage, then may be fine-tuned.

All three show total team minutes, player minutes, position distribution,
starter/bench role, fatigue, role satisfaction, chemistry, and lineup usage.
Changing authoring mode does not create independent rotation states; it changes
the lens on the same projected rotation.

#### Minute-editing controls

Exact minutes use a compact stepper: minus, an editable numeric field, and plus.
Timeline geometry provides the proportional display in timeline mode; no
decorative allocation bar is repeated in the player ledger. The field accepts
direct keyboard entry and arrow-key adjustment. The stepper announces the
player name, current value, minimum, maximum, and validation state.

Timeline and exact-minute edits preserve five-player coverage and 200 total
minutes by moving real minute cells to or from eligible teammates. The change
notice names every player whose total moved; the visible timeline shows where
the transfer occurred. Sliders may support rough exploration in a secondary
view, but they do not replace exact entry. Every input method produces the same
pending-change model and undo behavior.

Drag interactions use grab handles, keyboard alternatives, and a visible
destination preview. Dragging never silently overwrites another assignment.

#### Rotation timelines

The timeline has five positional tracks across a 40-minute game. Blocks show a
player identity, duration, and selected state; substitution boundaries align
to one-minute steps. Dragging a boundary resizes the two adjacent stints as one
reversible action, while replace swaps the assigned player after checking
positional fit and simultaneous-floor conflicts. A closing-five strip beneath
the tracks names the final lineup, the Lineup Groups view translates every
schedule segment, and the contextual rail translates the schedule into exact
player minutes and consequences.

#### Lineup builders

Lineup-first editing treats named situation groups as the authored objects.
Each group shows its five players, purpose, expected usage, offense, defense,
net, chemistry, sample, strength, and weakness. Usage changes immediately
recalculate player minutes and surface coverage, fatigue, and role conflicts.

#### Relationship visualization priority

The primary relationship visualization depends on the authoring model:

- minute allocation uses **top lineup cards** and affected-lineup highlighting;
- the timeline uses the **rotation timeline** itself;
- lineup-first uses **lineup-group cards** and their shared player identities.

The shared-minutes matrix is a secondary `Relationships` view because it is
powerful for comparison but too dense to compete with editing. A selected
player highlights his row, column, common teammates, and affected lineup cards.
A player network is permitted only in a focused relationship drawer with direct
labels and a data-table alternative; it is not a default dashboard ornament.

The shared-minutes matrix is primary when the question is “who plays with
whom?” Top-lineup cards are primary when the question is “which five-player
groups work?” The timeline is primary when timing matters. These views share
selection state but never compete at equal weight on the main workboard.

#### Rotation constraints

- Regulation team minutes total exactly 200.
- Position coverage is evaluated by game segment, not only by player labels.
- Availability and medical limits are hard constraints.
- Fatigue, role promises, and chemistry are soft consequences unless the game
  rules explicitly elevate them.
- Automatic reallocation names the donor before it occurs and keeps the action
  reversible until save.
- Closing, foul-trouble, defensive, shooting, and small lineups may overlap in
  identity, but each names the situation it is intended to solve.

### Roster management system

The primary question is: **What does my team look like, and where are the
problems?**

The default view groups players by meaningful roster status: starters,
rotation, reserves, and unavailable/redshirt. It combines a sortable identity
ledger with a contextual inspector; it is not an undifferentiated player
table. Positional and class balance are compact visual summaries, and warnings
appear only when they imply a current decision.

The default surface must communicate role, minutes, morale, chemistry,
development, NIL exposure, draft risk, and transfer risk without turning each
domain into an equal-weight column. The row carries one contextual status; the
selected player inspector and balance summaries carry the rest.

Roster ledgers group starters, rotation, reserves, and unavailable/redshirt
players before applying sort order within a group. A depth-map alternative
groups by basketball position and roster succession. Both use the same compact
player reference and persistent selected-player inspector.

### Recruiting management system

The primary question is: **Who should I pursue, and what should I do next?**

The comparison ledger contains only rank, player, position, scouting range,
interest, leader, commitment state, invested attention, visit status, NIL
expectation, and key trend. Selection opens a contextual recruit inspector with
scouting interpretation, priorities, leading schools and reasons, relationship,
offers, visits, stability, roster fit, projected role, and actions.

Every recruiting action previews:

- attention cost and remaining weekly points;
- expected relationship direction and confidence band;
- which priority the action addresses;
- NIL budget effect;
- visit availability;
- plausible commitment or flip effect in qualitative language.

Exact success probabilities remain hidden unless a separate game-design rule
explicitly reveals them. Batch allocation, saved plans, comparisons,
recommendations, roster-need filters, class composition preview, and
auto-management for low-priority prospects are first-class workflows.

#### Recruit comparison

Comparison supports two to four prospects. Identity, scouting range,
confidence, interest, priorities, school race, NIL expectation, roster fit,
projected role, and weekly trend align by field. Differences receive emphasis;
identical low-value fields collapse. The comparison remains qualitative where
the simulation does not reveal exact probability.

#### Action-cost and consequence previews

An action control shows cost, remaining attention, priority addressed,
relationship direction, NIL impact, visit constraint, and
commitment-stability effect before confirmation. Its explanation names the
recruit priority or competing-school weakness that makes the effect plausible.
Batch actions show aggregate cost and exceptions before applying.

### Progressive-disclosure patterns

Use these patterns consistently:

- **Persistent selection:** selection survives sorting, filtering, density
  changes, and switching secondary views.
- **Contextual inspector:** Level 2 information and actions without navigation.
- **Expandable row:** one local explanation, projection breakdown, or issue;
  never a hidden second screen.
- **Focused tabs:** alternate representations of the same decision, such as
  Lineups, Relationships, Coverage, and Fatigue.
- **Drawer:** deep comparison, relationship matrix, or action preview that
  temporarily needs more width.
- **Dedicated profile:** full Level 3 detail and history.
- **Hover/focus explanation:** definition or provenance only; never the sole
  home of a decision-critical fact.

### Information-density guardrails

- Operational text remains at least 13 px at default scaling. Compact prototype
  metadata may use the existing shell's 10–12 px labels only when it is
  redundant, non-interactive, and not needed to make the decision; production
  controls, table values, and explanations return to the 13 px token.
- A primary workboard has one visual anchor, not a grid of equal cards.
- Comparison surfaces expose no more than the fields needed for the current
  question; optional fields belong to saved views or column settings.
- A metric is not placed in a card merely to make it look important.
- Summary, explanation, and action remain visible without page hopping.
- Tables may scroll internally; the application shell may not.
- Changes use direct visual linking: shared highlight, connecting rule, source
  label, before/after value, or affected-items list.
- Tooltips supplement persistent labels and accessible descriptions; they do
  not hide constraints, causes, or consequences.

### Interaction states

- **Empty:** explains why the region is empty and provides the next valid
  action, filter reset, or recruiting/depth need.
- **Loading:** preserves geometry with labeled skeleton regions; totals and
  controls never display stale values as if current.
- **Warning:** names the violated soft constraint, its cause, and likely effect.
- **Selected:** combines a program-accent edge, surface shift, and accessible
  selected state; color is not the only cue.
- **Hover:** previews clickability without moving layout or revealing essential
  facts.
- **Focus:** uses a high-contrast two-pixel ring with offset and remains visible
  on dark and selected surfaces.
- **Disabled:** retains the label, lowers emphasis, blocks activation, and
  provides an adjacent reason when the cause is not obvious.
- **Pending:** shows before/after values, signed delta, source, unsaved status,
  and undo or cancel.

### Keyboard and accessibility behavior

Management screens preserve a logical order: page purpose, summary, primary
workboard, consequence inspector, supporting detail. Tab moves among actions;
arrow keys move within grids, tabs, steppers, timelines, and lineup groups.
Enter or Space selects and activates. Escape cancels a drag, closes a drawer,
or returns a pending control to its prior state.

Tables and matrices expose row and column headers. Timeline blocks announce
player, position, start, end, and duration. Drag and resize operations have
keyboard move/resize commands and live-region announcements. Status never
relies on color alone and always includes a text reason. Portraits are
decorative when an adjacent name identifies the player and otherwise receive
the player's name. Focus is never trapped in inspectors or drawers. Reduced
motion removes animated transitions without removing change highlighting.

### Prototype review criteria

Management concepts are compared on:

1. time to answer the screen's primary question;
2. clarity of action-to-consequence relationships;
3. speed for repeated weekly management;
4. support for precise expert control;
5. readability on a phone first, then at the desktop reference size;
6. keyboard and screen-reader viability;
7. ability to scale to larger rosters, histories, and recruiting boards;
8. cost of errors and ease of recovering an unsaved decision.

No concept becomes the production direction until alternatives have been
reviewed against these criteria.
