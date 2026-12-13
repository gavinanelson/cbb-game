# CBB Dynasty Design

## Start with the decision a coach came here to make

On opening the app after a simulation, a coach should immediately see who
plays next, what changed and what needs attention before advancing. On a
player row, they should be able to compare minutes or shooting, open that
player and come back without losing their place. Use the same order and
language on phone and desktop.

### Shared visual rules

- Start each section on the page gutter. Align its heading, first label and
  row content. Add space before adding a container. Keep one inset for
  controls of the same size and leave at least 44 CSS pixels for phone taps.
- Keep rows, table scrollers and tabs flat. Put a single straight neutral
  1px divider between adjacent items. Never wrap it around a corner. Show
  selection with text and weight or a full-row tint. Keep the controlled
  program identifiable in text. Preserve the keyboard focus ring.
- Use the shared 8px radius for controls, 12px for standalone work surfaces
  and 16px for dialogs. Give a rounded surface either a complete uniform
  outline or no border. Avoid edge accents, card shadows and decorative
  gradients. Keep the shapes and ticks that explain a court or slider.
- Color only the rating numeral on the red, orange, gold and green scale.
  Keep labels and ordinary statistics neutral. Keep the signed plus/minus
  convention. Never put a rating in a pill or recolor stats for ownership.

### What to keep from the phone

- **One continuous black page.** Carry black through startup, navigation and
  the workspace. Use white for names, scores and the main action, legible
  gray for context and basketball orange for the current choice and actions
  in text. Real team marks and player portraits carry identity.
- **Let the rows do the work.** Align names, minutes and statistics. Separate
  groups with a heading, space or a fine rule. Save a distinct surface for
  something that needs it, such as a menu or a player sheet. Use system type.
  Remove the outline around each option and the stripe under the active tab.
  Weight and a programmatic selected state should accompany color. Keep
  keyboard focus visible.
- **Keep Home familiar.** The matchup leads. Show points left and the reset
  date together, then the next poll and unread results in the same rhythm.
  Open the exact update from its row. Only interrupt an advance when a
  decision will actually expire.
- **Keep detail close.** Start with the saved starters, bench, reserves and
  unavailable players, ordered by minutes within each group. Let the coach
  sort from column headings and restore lineup order. Keep shooting splits,
  free throws, plus/minus, shot charts and profiles within reach. A sparse
  first view still needs to answer real basketball questions.
- **Edit in place.** Hold anywhere across a player's name and drag to set
  minutes. Keep the name, role and value visible in their original positions.
  A thick rounded progress bar with minute ticks shows the amount. Show the
  200-minute balance as it changes. Let a coach adjust an Auto-set draft or
  a market-based NIL offer without repeatedly typing numbers.
- **Keep a selector anchored.** Tap to open choices, or hold and slide
  vertically through them. Keep the selected value where the finger first
  landed. Move a closely spaced column of text past it, without a panel or
  boxes around the choices. Keep a keyboard path on desktop.
- **Adapt the layout to the space.** Use a single vertical scroll on a phone,
  with a reachable menu and a way back from detail. Use the extra width on
  desktop for additional columns, a persistent navigation rail and adjacent
  context. Keep the same priorities, selection cues and actions.

### Apply the same reading order to existing screens

Start with what changed or what needs a decision. Follow it with the action
and the few numbers that explain it. Leave supporting history and breakdowns
within reach. A page title already tells the coach where they are. Spend the
next line on the subject, time period, or deadline. Skip that line when it
would only repeat the title.

| Screen | First read and action | Supporting detail |
| --- | --- | --- |
| Home and Inbox | Next matchup on Home. In Inbox, lead with decisions due, then unread results and polls. | Routine status, schedule, league links |
| Schedule and game day | Opponent, date, result or action for that exact game | Matchup details, mode consequences and box score |
| Roster and Rotation | Player, role, minutes and remaining team minutes | Shooting splits, eligibility, player profile |
| Practice | Selected player, availability, training plan and whether it has changed | Player picker, workload, eligibility and ratings |
| Game plan | Opponent and which games this plan affects | Individual calls and the reasons a change is blocked |
| Recruiting | Points and reset, then targets in priority order | Class search, filters, visits, offers, commits and weekly review |
| Program, Staff and Retention | Current record, open job or roster decision and its deadline | Health, individual evaluations and history |
| Finance and Facilities | Due payments or project funding, with the relevant action | Balances, past obligations, agreements and cost breakdown |
| League, Scores and History | Season or week, competition and the relevant table or results | Filters, other periods, records and individual games |
| Statistics and leaders | Active population, qualifying rule and sortable numbers | National highlights and individual profiles |
| Setup, Settings and recovery | Current choice, what it changes and whether it is saved | Explanations and confirmation before changes with lasting consequences |

Keep deadlines, unsaved changes, costs and reasons for disabled actions
visible alongside the decision. A phone can put the roster behind **Change
player**. A desktop can leave it beside the same plan. In either layout,
choosing a player must update the identity, controls and report together.
Check this order again after a selection, an edit, a failed save and a return
from detail. Check the first day of a dynasty as well as a populated week.

### Where the decisions came from

Only the coach's mobile feedback sets the visual direction. Later feedback
on the installed app supersedes the initial navy and bottom-tab proposal.
Older desktop references describe workflows and historical comparisons.

- [Mobile-First Game Development](t3-thread://v2/5bd311f7-0571-471f-af09-dfa5bd85b7cd/e81281ca-0ad8-4787-bccd-0621312581ca) and [Create a Mobile Game Version](t3-thread://v2/5bd311f7-0571-471f-af09-dfa5bd85b7cd/4293563d-aff3-41d5-8b39-a547ec664575) — priority, contrast, navigation, tables and depth.
- [Home Updates and Ranking Guidance](t3-thread://v2/5bd311f7-0571-471f-af09-dfa5bd85b7cd/24e7617e-e907-4e13-8d1d-5f0d937c589b) and [Recruiting Time and Action Cadence](t3-thread://v2/5bd311f7-0571-471f-af09-dfa5bd85b7cd/baf198c6-edf4-4652-b56f-c1bcfd2ca0c2) — the Home layout, deadlines and updates.
- [Explain the Recruiting System](t3-thread://v2/5bd311f7-0571-471f-af09-dfa5bd85b7cd/7a1e1e4b-27d4-4234-ac55-6ea60c28eda1), [Deeper NIL Recruiting System](t3-thread://v2/5bd311f7-0571-471f-af09-dfa5bd85b7cd/000c27de-57fc-4f0e-9589-65210d048a87) and [Improve Recruiting and Player Development](t3-thread://v2/5bd311f7-0571-471f-af09-dfa5bd85b7cd/b89227c4-6e62-499d-8d0e-83ace33a467b) — clear priorities, quick offers and sorting.
- [Explore Location Page Designs](t3-thread://v2/5bd311f7-0571-471f-af09-dfa5bd85b7cd/54818d39-4aba-469c-865f-b44bd35bbd6d), [Advanced Roster Rotation Setup](t3-thread://v2/5bd311f7-0571-471f-af09-dfa5bd85b7cd/4f8b587f-398a-451d-a62a-f72c50a7e999) and [Add Mobile Rotation Minute Slider](t3-thread://v2/5bd311f7-0571-471f-af09-dfa5bd85b7cd/cac0d984-0c31-46dc-a729-2f5c2c49eedc) — group priorities, minute targets and touch controls.
- [Consistent Scroll Wheel Selectors](t3-thread://v2/5bd311f7-0571-471f-af09-dfa5bd85b7cd/d69934e7-447e-45da-9acb-b51b61060926) — a fixed selection point for short lists of options.

These are design requirements. Check current implementation and verification
status in [the work log](docs/work-status.md).

## Management workflows

The sections below describe the basketball information and actions each
workflow needs. Apply the mobile design decisions above when choosing
what stays on screen and what opens on demand.

### Current production rotation direction

Team → Rotation opens on a single coaching plan. Select the five starters,
divide 200 regulation minutes among the players and choose which groups to
prioritize. The staff chooses substitutions as the game unfolds. Projected
fives estimate the effect of edits. Season results show what actually happened
in completed games with possession data.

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
3. **Consequences.** Show what an edit affects next to the control or just
   below it. On a wide screen this can sit alongside the list.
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

Open details in a sheet on the phone or alongside the list when space
allows. Keep the selected person or game visible and put the next action
beside its expected effect. Return to the same selection on close.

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

**Who should play together, and who covers the bench minutes?**

- Select one eligible starter per position independently of player targets.
  Drag to set minutes or enter an exact value. Auto-balance tries to move
  minutes to or from eligible teammates. With it off, resolve the remaining
  budget and coverage before saving. Undo or reset the draft before committing.
- A plan covers 40 minutes at each position. A player's number is a target.
  Foul trouble, fatigue, matchups and game context can change the actual split.
- Name a group of two to five players. Play them together, keep at least one
  on the court, stagger them, cap how many share the floor or favor them late
  in a close game. Priorities guide the staff. A high priority cannot put a
  disqualified player back in the game.
- Compare two players' projected time together, apart and both resting. Use
  Projected fives to check likely combinations before saving. Neither preview
  commits the coach to a substitution time.
- In Live Coach, select the outgoing and incoming player at a coaching window.
  The staff gives a manual change time to take effect before rotating again.
- In Season results, select a saved group, pair or five. Compare shared time,
  possessions, scoring efficiency and turnover rate against the team. Show
  sample size and leave rates undefined when there are no possessions.

### Roster management system

The primary question is: **What does my team look like, and where are the
problems?**

Open in saved lineup order. Group starters, bench, reserves and unavailable
players. Within each group, show the most minutes first. Break ties by
overall rating, then name. Label a player's role the same way in the list
and profile.

A column heading lets the coach compare the entire filtered roster. A second
tap reverses the order. Give the coach a way to return to the saved lineup
without losing the filter. Keep minutes, position and availability close to
the name. Open the player for development, morale, chemistry, NIL, draft and
transfer details. Keep positional and class balance summaries compact.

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
