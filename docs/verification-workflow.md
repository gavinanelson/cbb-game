# CBB Dynasty verification and orchestration workflow

## Stage boundary: preflight before evidence

The acceptance directory is not a debugging workspace. Use disposable scratch
state for implementation, focused tests, locator/readiness development, and
harness debugging. These activities may produce local logs, but they do not
produce an acceptance manifest or a status-ledger retry entry.

An immutable acceptance run may start only when all of the following are true:

1. the bounded implementation and focused regression tests are green;
2. harness contract tests and scenario-schema validation are green;
3. semantic readiness conditions and accessible locators have been reviewed;
4. the expected result is a task-level acceptance candidate, rather than an
   intentionally partial sweep;
5. source inputs are frozen and the exact package has been freshly built and
   hashed.

Build once for that fingerprint. Producer lanes and the independent reviewer
reuse the exact package path and digest. Evidence manifests reference that
package; they do not copy it into every run directory. During iteration, use
the smallest focused test or real-runtime lane that can falsify the current
hypothesis. Run broad workspace/native suites once at the certification gate.

Once certification begins, failures remain immutable as described below. Two
failures in the same harness/locator/timing/schema/evidence-assembly category
end the certification window and return the task to preflight. Consolidate
preflight findings into one ledger update when the task changes state, its
source is invalidated, a substantive product defect is found, or the session
hands off.

## Purpose

This workflow prevents a recurring failure: implementation and fixture tests
look green while the player's real click path is broken or the delivered UI is
visually unacceptable. It turns every worklist item into a reproducible loop
with a durable handoff.

## The verification ladder

Each applicable task climbs every required layer. A higher layer does not erase
a failure below it, and a lower layer cannot substitute for a higher one.

1. **Static and unit (`A`)** — types, lint, pure logic, component behavior.
2. **Boundary integration (`A`, `P`)** — real contracts, native command,
   persistence, and exact before/after witnesses.
3. **Real application flow (`R`, `C`)** — start with touch controls in a mobile
   build against a real saved dynasty. Record the device or emulator, build,
   and input method. Repeat on packaged Electron for desktop acceptance.
   Keep platform results separate. Browser previews provide development feedback.
4. **Relaunch (`P`)** — terminate the process, relaunch, and compare exact
   authoritative state. A React rerender or browser refresh is insufficient.
5. **Visual craft (`V`, `M`)** — fresh full-page and open-state screenshots,
   manual review, responsive/zoom/stress states.
6. **Independent reproduction (`M`)** — a different agent repeats the written
   acceptance flow without relying on the implementer's session state.
7. **Shared T3 handoff (`R`, `C`)** — rerun the certified critical path in the
   user-visible T3 preview and leave the correct screen open.

## Session-start loop

1. Read `AGENTS.md`, `docs/work-status.md`, and the selected worklist item.
2. Inspect the dirty worktree and currently running processes. Preserve changes.
3. Compute or record the working-tree/build fingerprint.
4. Audit any `IN_PROGRESS` or `INTERRUPTED` work left by a prior session. Keep
   its artifacts, mark the run interrupted, and resume or deliberately return
   it to `TODO`/`BLOCKED` before selecting unrelated work.
5. Open the latest manifest for the task and its dependencies. Reject evidence
   whose build or save fingerprint does not match.
6. Reproduce the current highest-severity failure before editing. Capture the
   route, visible controls, inputs, outcome, console/network/page failures, and
   save digest.
7. Mark the task `IN_PROGRESS`, name owner/reviewer, and assign explicit file or
   domain ownership.

## Implementation loop

For each small behavioral slice:

1. State the user action and observable result before changing code.
2. Add the lowest-level regression needed to localize the defect.
3. Implement the smallest coherent correction.
4. Run focused static/unit/boundary tests.
5. Exercise the same action through visible controls in the real application.
6. If it mutates state, capture before, after, and full-relaunch witnesses.
7. Inspect console errors, page errors, and failed/cancelled network requests.
8. Capture and manually inspect the affected visual states.
9. Record results in the task manifest; do not promote screenshots blindly.
10. Move to `IN_REVIEW`, release file ownership, and hand the exact written flow
    to the independent reviewer.

For a [phone wave](AGENT_GIT_WORKFLOW.md#phone-updates), run steps 1–4 as
each change lands and keep a checklist of the touch flows for steps 5–10.
Run those flows together on the combined Android build. Use an earlier
local build when a change needs Android-specific diagnosis or verification.
While runtime checks are pending, name the gap in the handoff and keep
finished implementation in `IN_REVIEW`. Each task still needs its own
evidence and independent review on the applicable fingerprint.

If the runtime check fails while unit tests pass, the task fails. Improve the
harness so the regression is caught before continuing.

## Independent-review loop

The reviewer must:

1. Start from the manifest's named save and clean launch instructions.
2. Use the assigned build fingerprint, not a newer dev server by accident.
3. Perform the visible-control flow without direct state injection.
4. Confirm every observable acceptance criterion.
5. Relaunch for persisted tasks.
6. Inspect screenshots at every required viewport/zoom plus required states.
7. Check page/console/network failures.
8. Write `PASS` or a precise reproduction of the failure into the manifest.

The reviewer does not repair the task during review. A failure returns the task
to `IN_PROGRESS`, and a separately assigned repair may follow.

## Crash-safe task handoff

Persist a handoff after every sub-agent completion, verifier failure, and
integration result. Do not wait for the end of the root session. The handoff
contains:

- task ID, owner, reviewer, and current state;
- files/domains changed and shared-file ownership released or retained;
- source/build/evidence fingerprints;
- starting fixture and reproduction state;
- first failing step and original failure artifact;
- commands, exit codes, and evidence run IDs;
- running processes, ports, preview tabs, and whether they are safe to resume;
- unresolved defects and exact next action.

At the next session start, compare the handoff with the filesystem, evidence,
and live processes. Mark stale ownership `INTERRUPTED`; never turn an ordinary
crash or unfinished internal dependency into `BLOCKED`.

## Canonical saved-state family

FND-003 must create immutable, deterministic acceptance saves with documented
seed and digest:

| Save                    | Required starting state                                                                                                          |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `new-dynasty`           | No career; setup begins at the first real decision.                                                                              |
| `reported-play-failure` | Safe copy or deterministic reconstruction of the user-reported mode-selection/Play failure, with provenance and original digest. |
| `regular-due-game`      | Controlled program has one exact scheduled game ready.                                                                           |
| `active-game`           | A game is safely resumable before finalization.                                                                                  |
| `completed-game`        | Exact final, box score, stats, record, and history exist.                                                                        |
| `recruiting-week`       | Board, budget, offers, visits, and a resolvable checkpoint.                                                                      |
| `postseason-offseason`  | Controlled postseason game and required offseason decisions.                                                                     |
| `recovery`              | Known valid backup plus intentionally damaged primary save.                                                                      |
| `visual-stress`         | Long names, maximum realistic rows, warnings, unavailable players, and dense data.                                               |

Never mutate a canonical source in place. Copy it into an isolated user-data
directory for a run and record the copy's before/after digests. Instant, Watch,
and Live Coach each use a separate isolated copy of the same immutable
`regular-due-game` source.

## Interaction inventory

FND-002 owns a machine-readable inventory. Each entry must include:

- stable action ID;
- route and required saved-state fixture;
- accessible control name/locator;
- prerequisite and enabled/disabled rule;
- exact expected navigation, mutation, or disclosure;
- canonical object ID when relevant;
- expected persistence/reload result;
- loading, success, empty, and failure outcomes;
- evidence task and current verdict.

FND-006 must inspect every visible inventory action. Enabled actions are
exercised. Valid disabled actions require a documented reason, visible
explanation, satisfiable prerequisite route/action, transition to enabled, and
successful final interaction. A required control that never becomes enabled
fails. A click is inert if it causes no documented navigation, disclosure,
mutation, download, or clearly communicated validation response. Inert controls
and permanently unavailable primary routes are release blockers.

## Critical real-user journeys

### Due-game loop — run separately for all three experiences

1. Launch the real application with `regular-due-game`.
2. Open the exact game from Home.
3. Return and open the same game from personal Schedule.
4. Choose Instant, Watch, or Live Coach.
5. Verify the Play control is immediately visible, enabled, unobscured, and
   actionable. The `regular-due-game` fixture fails if Play is disabled. Test a
   valid disabled reason and prerequisite path separately with a future-game or
   unresolved-decision fixture.
6. Press Play through the visible control.
7. Complete the mode using only visible game controls.
8. Confirm one final and exact recap/box score.
9. Confirm Schedule, record, standings, team/player statistics, Inbox/history,
   and league state changed exactly once.
10. Terminate the process, relaunch, and confirm equality.

### Weekly management loop

Home -> Inbox action -> roster/availability -> Rotation -> Strategy -> Practice
-> Development -> Recruiting -> advance. Confirm every saved choice is consumed
by the next appropriate event and survives relaunch.

### Recruiting loop

Search -> exact prospect dossier -> board add -> scout -> offer -> visit ->
budget check -> confirm week -> interest/commitment result -> signing -> roster
arrival -> relaunch.

### Season loop

Regular season -> controlled conference tournament -> controlled national or
secondary postseason -> awards/history -> offseason review -> retention,
portal/draft, recruiting, staff/facilities/finance decisions -> explicit year
rollover -> valid new schedule/roster -> relaunch.

### Recovery loop

Create backup -> mutate current save -> corrupt or invalidate the primary under
the controlled test fixture -> launch Recovery -> choose exact backup -> restore
-> relaunch -> verify recovered digest and visible state.

## Visual review workflow

Visual automation detects mechanical failures; a reviewer decides whether the
interface is coherent and attractive.

Capture each route and state on phones first using the
[phone checks](product-quality-standard.md#required-viewports-and-stress-data).
For desktop, capture 1280x720, the current T3 target-laptop viewport of
1280x800, 1440x900, 1680x1050, and 1920x1080. Review 100%, 125%, 150%, and 200%
zoom plus loading, empty, error, disabled, busy, success, long-name, max-data,
modal/drawer, keyboard focus, and reduced-motion states.

Review and record each question:

1. Can the page purpose and primary action be named in five seconds?
2. Is there exactly one primary region and at most one primary action?
3. Which boxes, borders, labels, icons, or buttons can be deleted?
4. Are surviving surfaces visibly rounded through the shared token scale?
5. Are page gutters, internal padding, rows, controls, and content lines aligned?
6. Is any surface nested only to create visual decoration?
7. Are statistics neutral, ratings on the one gradient, and controlled entities
   obvious without recoloring their statistics?
8. Do long names, scrolling, sticky areas, tables, dialogs, and the court remain
   usable without clipping or overlap?
9. Does the route resemble a specific coaching tool rather than a generic card
   dashboard?

The reviewer records defects against exact screenshots. A capture is promoted
only after those defects are closed and recaptured.

## Evidence manifest

Write each run to
`artifacts/acceptance/<task-id>/<build-fingerprint>/<run-id>/manifest.json` and
never overwrite a failed run with a retry. Use this minimum JSON shape:

```json
{
  "schemaVersion": 1,
  "runId": "<immutable-run-id>",
  "taskId": "LOOP-003",
  "verdict": "PASS",
  "requiredEvidence": ["R", "P", "A", "C", "F", "M"],
  "evidence": {
    "R": ["ui-action-trace.json"],
    "P": ["save-witnesses.json"],
    "A": ["commands.json"],
    "C": ["browser-diagnostics.json"],
    "F": ["fingerprint.json"],
    "M": ["review.json"]
  },
  "dependencyManifests": [
    {
      "taskId": "LOOP-002",
      "runId": "<dependency-run-id>",
      "buildFingerprint": "<sha256>",
      "path": "<relative-path-to-manifest>"
    }
  ],
  "build": {
    "commit": "<commit-or-uncommitted>",
    "sourceFingerprint": "<sha256>",
    "buildFingerprint": "<sha256>",
    "evidenceFingerprint": "<sha256>",
    "builtAt": "<ISO-8601>",
    "platform": "<os/arch>",
    "packagePath": "<relative-artifact-path>",
    "packageSha256": "<sha256>"
  },
  "save": {
    "fixture": "regular-due-game",
    "seed": "<seed>",
    "sourceSha256": "<sha256>",
    "isolatedUserDataDirectory": "<relative-run-path>",
    "beforeDigest": "<sha256>",
    "afterDigest": "<sha256>",
    "relaunchDigest": "<sha256>"
  },
  "acceptance": [
    {
      "step": "Select Instant and press Play",
      "locator": "role=button[name='Play']",
      "preconditions": {
        "visible": true,
        "enabled": true,
        "insideViewport": true,
        "unobscured": true
      },
      "expected": "The exact selected game enters Instant simulation once",
      "observed": "<observed-result>",
      "result": "PASS",
      "evidence": ["trace.json", "after-play.png"]
    }
  ],
  "uiActionTrace": {
    "inputMode": "physical-or-playwright-visible-control",
    "directMutationCalls": 0,
    "path": "ui-action-trace.json"
  },
  "commands": [
    {
      "command": "<command>",
      "workingDirectory": "<relative-path>",
      "startedAt": "<ISO-8601>",
      "completedAt": "<ISO-8601>",
      "exitCode": 0,
      "stdoutSha256": "<sha256>",
      "stderrSha256": "<sha256>"
    }
  ],
  "processLifecycle": {
    "terminatedAt": "<ISO-8601>",
    "restartedAt": "<ISO-8601>",
    "relaunchWitness": "relaunch-witness.json"
  },
  "console": { "errors": [], "pageErrors": [], "failedRequests": [] },
  "screenshots": [
    {
      "path": "<relative-path>",
      "sha256": "<sha256>",
      "route": "statistics",
      "savedState": "regular-due-game",
      "viewport": { "width": 1280, "height": 800 },
      "zoomPercent": 100,
      "deviceScaleFactor": 1,
      "reducedMotion": false,
      "inputState": "pointer",
      "capturedAt": "<ISO-8601>",
      "captureStatus": "complete",
      "reviewStatus": "approved",
      "reviewer": "<different-agent>",
      "reviewerVerdict": "PASS",
      "issues": []
    }
  ],
  "review": {
    "implementer": "<agent>",
    "independentReviewer": "<different-agent>",
    "reviewedAt": "<ISO-8601>",
    "notes": "",
    "issues": []
  },
  "firstFailure": null,
  "retryOfRunId": null,
  "retryHistory": [],
  "remainingFailures": []
}
```

The evidence validator created by FND-005 must reject missing fields, stale
fingerprints, implementer self-review, unsatisfied or missing dependency
manifests, package paths without a binary digest, direct mutation shortcuts,
screenshots that were captured but not independently approved, and absent
required evidence codes.

## Fingerprints and evidence lifetime

Until FND-005 supplies the command, compute three distinct identities:

1. **Source fingerprint** — SHA-256 over sorted relative paths and bytes for all
   tracked and untracked production, test, configuration, documentation, and
   lock files returned by Git's tracked/untracked inventory. Exclude
   `.git/`, `node_modules/`, `target/`, build/dist/release directories,
   generated captures, acceptance artifacts, caches, logs, and local saves.
2. **Build fingerprint** — source fingerprint plus toolchain/environment inputs
   that affect the binary and SHA-256 of each built renderer/native/package
   output.
3. **Evidence fingerprint** — build fingerprint plus fixture digest, scenario
   version, viewport/input environment, and evidence schema version.

Documentation-only changes may change the source fingerprint without changing
an already built binary. The package SHA-256 remains mandatory and determines
which runtime was actually tested.

Task acceptance remains attached to its implementation fingerprint. A later
change reopens only tasks whose declared owned or dependent scope changed;
mark them `REVERIFY` and retain their old runs as historical. Release gates,
however, always rerun on one final immutable build fingerprint. The ledger must
label every evidence link `current`, `scope-invalidated`, or `historical`.

## Existing commands and their limits

Useful baseline commands include:

```text
npm run test:ts
npm run typecheck
npm run build
npm run test:browser-preview-story --workspace @cbb/desktop
npm run package:dir
npm run test:packaged-story --workspace @cbb/desktop
npm run capture:visual --workspace @cbb/desktop
```

These are inputs to the evidence ladder, not completion by themselves. In
particular, the current browser preview story proves route checkpoints and the
current visual harness proves fixture geometry; neither proves every visible
control or the user's exact due-game launch flow. FND-004/FND-006 must close
that gap.

Running `test:packaged-story` alone may reuse a stale default application. For
authoritative evidence, create a fresh uniquely named package from the recorded
source fingerprint, hash it, and pass its exact absolute path explicitly:

```text
CBB_PACKAGED_APP_PATH=/absolute/path/to/fingerprinted/cbb-dynasty.app \
  npm run test:packaged-story --workspace @cbb/desktop
```

FND-004 must replace this two-command footgun with one wrapper that builds,
hashes, and tests the same artifact.

## Failure and invalidation rules

- A failed runtime flow overrides passing unit/component tests.
- A user reproduction on the same build reopens the task immediately.
- Any change to game creation/finalization invalidates Instant, Watch, Live
  Coach, statistics, record, recap, and season-loop evidence.
- Any persistence schema or rollover change invalidates relaunch, recovery,
  offseason, and longitudinal evidence.
- Any shared token/shell/primitive change invalidates dependent screenshots and
  manual visual review.
- A newly built fingerprint requires new runtime/relaunch proof; do not copy a
  prior manifest and change the hash.
- A failure is never hidden by auto-promoting new baseline screenshots.

## Session-end loop

1. Run the applicable focused and integration gates.
2. Ensure every evidence file names the exact build and save.
3. Update `docs/work-status.md` with task state, owners, immutable run manifests,
   blockers, invalidated evidence, and the next dependency-ready task.
4. Append a concise session-log entry.
5. Leave no abandoned ownership marked `IN_PROGRESS`.
6. Report concrete working flows and concrete failures to the user.
7. T3 may be used during FND-001 diagnosis and later live checks. Only present
   it as the certified playable handoff after REL-007 passes.

The project stays `IN_PROGRESS` until REL-007 passes.
