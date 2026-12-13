# CBB Dynasty project instructions

## Mobile first

Unless Gavin specifies a platform, assume game requests and feedback are
about mobile. Plan, build, and verify the player's full flow on a phone with
touch controls first. Adapt it to desktop afterward. Keep simulation rules
and saves shared.

Show phone results first in updates and UI PRs. Identify the runtime tested
and any gaps. A narrow browser preview helps with layout, but only a mobile
build can demonstrate mobile behavior. Keep the desktop checks below for the
desktop pass.

## Batch phone changes by default

Gavin sends changes one at a time or as a list. Treat them as one wave until
he asks for a phone update. Start work immediately. Group related requests
in the same branch and PR when practical. Keep focused checks, UI previews,
review and the usual merge process moving. Don't queue an Android build,
bump the phone version or replace the download after each edit or merge.
Build earlier only when requested or needed to diagnose or verify a specific
change on Android. Keep those test builds local.

**“What's in this wave?”** lists merged changes and outstanding work without
building. **“Update my phone”** or an equivalent request triggers the
[combined phone update](docs/AGENT_GIT_WORKFLOW.md#phone-updates). One
owner builds and checks the agreed changes together, then hands off one
update. Carry later changes into the next wave automatically. Report any
pending phone checks explicitly. All acceptance requirements still apply.

## T3 and GitHub delivery

Follow [the delivery workflow](docs/AGENT_GIT_WORKFLOW.md) for implementation
requests, including documentation. Unless Gavin sets a different stopping
point, own an isolated worktree from origin/main, commit, push, link the PR,
address checks and reviews, then use the shared merge slot and squash merge.
Never push directly to main. For UI changes include reviewed inline screenshots
in the PR. Use `npm run pr:screenshots` for quick fixture previews and
`npm run pr:publish -- <files>` for reviewed PNGs. Keep acceptance evidence
separate. Honor the human review and independent verification requirements.
For questions, investigations and reviews, return findings without changes.

## Current product truth

This project is **IN PROGRESS**. Do not describe it as complete, polished, or
playable merely because it renders, unit tests pass, a fixture capture looks
clean, or a scripted smoke test reaches several routes.

Current user-observed release blockers supersede older green evidence:

- From a real saved dynasty, `Open Game -> Live Coach / Watch / Instant -> Play`
  is currently reported to fail to start the game. Treat this as an open P0
  until reproduced and closed on the current build.
- Strategy, Practice, and Development have appeared unavailable from primary
  navigation. A primary destination may not ship as a permanent unavailable
  surface.
- The current interface is over-contained, visually inconsistent, and has
  unacceptable padding. The desired direction is fewer boxes, visibly rounded
  surviving surfaces, consistent internal padding, and purpose-led layouts.

Historical evidence remains useful for diagnosis, but it does not certify the
current working tree or the user's current save.

## Required reading order

Before planning or editing, the root orchestrator and every implementation or
verification agent must read the documents relevant to its assignment. The
root orchestrator must read all of these in order:

1. `docs/work-status.md` — mutable source of current truth and next work.
2. `docs/orchestrator-worklist.md` — canonical dependency-ordered backlog.
3. `docs/verification-workflow.md` — mandatory evidence and review loop.
4. `quality/README.md` — reserved machine-readable registry/state structure.
5. `docs/product-quality-standard.md` — release and visual quality gate.
6. `docs/playability-audit.md` — historical capability and known-gap context.
7. `docs/fccd-reference-spec.md` and `docs/page-purpose-ia.md` when changing UI,
   navigation, page purpose, ratings, statistics, or entity routing.
8. `docs/testing.md` when changing a harness, persistence boundary, native
   command, package, or release gate.

Authority order is:

1. latest explicit user direction;
2. `docs/orchestrator-worklist.md` and `docs/product-quality-standard.md` for
   scope and acceptance, applying the stricter requirement if they differ;
3. `docs/work-status.md` only for current execution state, ownership, evidence
   links, latest failures, and next work.

The mutable status ledger may never weaken scope or acceptance. Update genuine
document conflicts in the same change.

## Orchestrator start and resume protocol

When the user asks a new session to orchestrate or continue the worklist:

1. Read the required documents above. Do not reconstruct status from memory.
2. Inspect `git status` and preserve all user and prior-agent changes.
3. Audit every existing `IN_PROGRESS` or `INTERRUPTED` task before selecting
   new work. Resume it, return it to `TODO` with a reason, or mark it `BLOCKED`.
   Preserve partial diagnostics from a crashed session.
4. Read the latest evidence manifests linked from `docs/work-status.md`.
5. Reproduce the highest-priority open P0 in the real application before broad
   implementation. For the current project, begin with the blocked Play path.
6. Select only tasks whose dependencies are satisfied. Mark them
   `IN_PROGRESS` in `docs/work-status.md` before delegating.
7. Delegate bounded, non-overlapping work. Keep one slot for independent
   verification whenever possible.
8. Assign a single integrator for shared routing, `App.tsx`, global styles,
   persistence schema, calendar orchestration, and game finalization. Do not
   allow agents to edit those shared surfaces concurrently without a handoff.
9. Integrate one wave, run its required evidence loop, update the ledger, then
   start the next dependency-ready wave.

The root orchestrator owns the ledger and final status. Sub-agents report
results and evidence paths; they do not declare the project complete.

## Task states

Use only these states in `docs/work-status.md`:

- `TODO` — not started or prior evidence invalidated.
- `IN_PROGRESS` — actively owned in the current session.
- `INTERRUPTED` — the prior session or agent ended without a complete handoff;
  audit and resume this before choosing unrelated work.
- `IN_REVIEW` — implementation finished; independent verification pending.
- `REVERIFY` — the task previously passed, but a declared owned/dependent scope
  changed; its evidence remains historical until the affected gates rerun.
- `PASS` — every acceptance criterion and required evidence item passed on the
  same build fingerprint and an independent reviewer reproduced it.
- `BLOCKED` — cannot continue because of a genuine external dependency or a
  required user decision. An unfinished internal dependency stays `TODO`.

`IMPLEMENTED` is not a completion state. If code exists but real-runtime,
persistence, visual, or independent evidence is missing, use `IN_REVIEW`.

An agent may not mark its own implementation `PASS`. A different agent must
reproduce the acceptance flow. Any regression reopens the task and every
dependent proof invalidated by the changed behavior or build.

## Definition of evidence

Unit tests are necessary and insufficient. Use the evidence codes defined in
the worklist:

- `R` — real-runtime interaction through visible controls.
- `P` — persisted before/after/relaunch state comparison.
- `V` — manually reviewed screenshots of the real route and required states.
- `A` — automated unit/integration/native/static results.
- `C` — console, page-error, and failed-network-request report.
- `M` — independent manual acceptance checklist.
- `F` — build, save, seed, environment, and timestamp fingerprint.
- `T` — measured performance trace.

Store each immutable evidence run under
`artifacts/acceptance/<task-id>/<build-fingerprint>/<run-id>/manifest.json`.
Never overwrite a prior failure with a retry. Evidence from one fingerprint
must never certify a different build. Fixture-only or mock-bridge screenshots
cannot satisfy `R`, `P`, or final `V` evidence.

## Development versus certification

Do not use the immutable acceptance pipeline as the development loop. Every
task has two distinct stages:

1. **Development/preflight** — diagnose and implement with focused tests,
   disposable scratch state, harness contract tests, and the smallest relevant
   runtime lane. Preflight failures do not create acceptance manifests, copy a
   packaged application, or add retry-by-retry status-ledger entries.
2. **Certification** — begins only after focused implementation tests pass, the
   scenario and semantic readiness assertions have been reviewed, the harness
   contract suite passes, the source is frozen, and one package has been built
   and hashed. From this point, every acceptance failure is preserved
   immutably under `artifacts/acceptance/` as required below.

Reuse the exact hashed package for producer lanes and independent review on the
same fingerprint. Record its path and digest; do not duplicate the package in
each run directory. During development run targeted tests first. Run broad
native/workspace/package suites once per certification candidate, not after
every local correction.

If two certification attempts fail for the same harness, locator, timing,
schema, or evidence-assembly class, stop certification and return the task to
development/preflight. Correct and fully preflight that class before creating
another immutable run. Status-ledger updates are required for task transitions,
substantive product defects, source invalidations, and session handoffs—not for
each disposable preflight retry.

For the open P0 game loop, prefer one complete vertical slice over a broad
inventory sweep: exact selected game -> mode -> Play -> completion -> one final
and box score -> downstream season state -> full relaunch. Do not resume the
exhaustive all-control audit while a dependency-ready P0 game-mode slice remains
unproved unless the latest explicit user direction changes that priority.

## Mandatory runtime verification

For user-visible behavior, verification must use the real application and real
persistence. Exercise the same visible controls a player uses; do not replace a
click flow with direct state injection or an internal command call.

For game-loop work, the minimum proof is:

1. Load the canonical due-game save.
2. Open the exact game from Home or Schedule.
3. Select the assigned experience.
4. Press the visible Play control.
5. Complete the game through that experience.
6. Confirm one exact final and box score.
7. Confirm schedule, record, standings, player/team statistics, and history.
8. Quit the process completely, relaunch, and confirm the same state.
9. Repeat independently for Instant, Watch, and Live Coach on the same build.

A smoke script that only confirms pages loaded does not prove this flow.

Use the T3 Code collaborative preview for the shared-browser handoff and for
live interaction checks. Inspect a semantic snapshot before interaction,
prefer accessible locators, and record console/network/page failures. A T3
preview is the final handoff surface, not a substitute for packaged Electron
and persistence verification.

## Mandatory visual direction

Apply `docs/product-quality-standard.md`; additionally, treat these as current
non-negotiable product decisions:

- Use FC:CD's information architecture and coaching-management philosophy, not
  a literal pile of dense rectangular panels.
- Delete unnecessary containers before styling the survivors.
- Group primarily with whitespace, alignment, type, and separators.
- Surviving controls, work surfaces, drawers, and dialogs use the shared,
  visibly rounded radius scale.
- Every primitive has consistent internal padding. Page gutters and content
  lines must align on phones, laptops, and desktops.
- A rounded surface has either no border or a complete, uniform outline.
  Keep rows and tabs flat. Separate adjacent items with one straight neutral
  hairline. Never wrap a separator around a corner or accent a single edge.
  Use text, weight or a full-row tint for selection and ownership.
- Do not use colored left-edge accents, decorative gradients, card shadows,
  pill-shaped ratings, or a generic equal-card dashboard.
- Statistics remain neutral. Ratings alone use the shared
  red -> orange -> gold -> green numeral scale.
- The controlled program and its people use a full-row treatment plus text,
  without recoloring numeric statistics.

Review phone screenshots and touch interactions first using the
[responsive checks](docs/product-quality-standard.md#required-viewports-and-stress-data).
The desktop pass requires full-page screenshots at 1280x720, the current T3
target-laptop viewport of 1280x800, 1440x900, 1680x1050, and 1920x1080. Review
100%, 125%, 150%, and 200% zoom plus relevant loading, empty, error, disabled,
populated, max-data, long-name, modal/drawer, keyboard, and reduced-motion
states. Automated overflow checks do not replace manual judgment of padding,
hierarchy, containment, alignment, or visual taste.

## Primary-route policy

A primary navigation destination must be fully functional or removed from
primary navigation. Do not hide unfinished work behind a normal-looking
`Unavailable`, `Coming soon`, empty fixture, or permanently disabled action.
A transient unavailable state is allowed only when it explains the specific
saved-state prerequisite and gives the user a working next step.

Every visible control must have an inventory entry. Enabled controls are
exercised. Valid disabled controls require a visible reason, a satisfiable
prerequisite path, a proved transition to enabled, and a successful final
interaction. A required control that never becomes enabled fails. Every game,
player, team, coach, prospect, message, score, and record link must open the
exact canonical object, not a generic index page.

## Session updates and stopping rule

During a long orchestration session, update the user with concrete completed
flows, current failures, and evidence—not agent counts or volume of code.

Before ending a session:

1. Update every touched task in `docs/work-status.md`.
2. Link evidence manifests and record exact remaining failures.
3. Mark abandoned `IN_PROGRESS` ownership `INTERRUPTED`. Use `BLOCKED` only for
   a genuine external dependency or required user decision.
4. Name the next dependency-ready task.
5. Do not say “done,” “playable,” or “polished” while any required task is not
   `PASS`.

After every sub-agent result—not only at session end—persist a structured
handoff in the status ledger or linked run manifest: task IDs, files changed,
current fingerprint, reproduction state, first failing step, commands/results,
evidence run IDs, running processes/ports, unresolved defects, and exact next
action. This is what lets the next session resume after a crash.

The product remains `IN_PROGRESS` whenever a dependency, acceptance criterion,
evidence item, independent review, or real-runtime flow is missing. Time spent,
passing unit tests, a successful build, screenshots without overflow, or many
completed agents do not override this rule.
