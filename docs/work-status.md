# CBB Dynasty orchestrator status

Last updated: 2026-12-13

Overall status: **IN PROGRESS — DO NOT CLAIM PLAYABLE OR POLISHED**

### Recruiting class planning and weekly points

**SYS-REC / PAGE-004 — IN_REVIEW.** Class Plan is the default for ordinary
Recruiting visits on phone and desktop. A prospect link still opens the
requested player. Targets remains available in priority order when a roster
outlook is missing. Based on 034efd6, source and test diff ff45f88d501a.
All 33 focused recruiting tests, desktop type checks, script syntax and
whitespace checks passed. The packaged journey now checks the opening
selection and switching to Targets and back.

Runtime preflight is blocked at `mac-queue storage` before game launch.
The file open stalled during the access check. See the local process sample
in output/recruiting-plan/storage-sample.txt. No game, port or acceptance
manifest. Next verify storage access, then check Menu → Recruiting → Targets
→ Class Plan and re-entry on the isolated Zephyr Springs save. Android touch
checks remain in the combined phone wave. No save or download change.

SYS-REC, REC-001 through REC-004 and PAGE-004 IN_REVIEW on
t3/recruiting-planning-quality-life from e186077. Phone-first roster outlook,
replacement groups, pending pitch impact and opponent estimates. Root owns
shared contracts, recruiting bindings, integration and preflight. Prior results
below remain historical. No Android release requested.

SYS-REC, REC-001–004, PAGE-004 points handoff on e186077 plus
sim-recruiting diff 7f43b3905944. engine.rs, models.rs, production.rs
and tests/coaching.rs cover queued interest, prior-save digest and removal.
cargo test -p sim-recruiting passed 27, Clippy, formatting and diff clean.
No failure, ports, active jobs or acceptance IDs. Next check board bindings,
phone layout and real relaunch.

SYS-REC and PAGE-004 outlook handoff on e186077 plus sim-bindings
recruiting/outlook.rs and sim-careers production.rs and engine.rs.
Two initial recruiting::outlook tests, formatting and diff checks passed.
No failed step, live process, port or acceptance run. Next rerun binding
suite with pressure labels and persisted Careers reopen assertions.

Independent development review for SYS-REC, REC-001–004 and PAGE-004
on 7ddc53c plus d5f92dc8dc4b. No edits, processes, ports or acceptance IDs.
First failure in source review was inactive signees in the assignment list.
A second issue kept First page focused on a later recruit. Both corrected.
Recruiting renderer 31 tests, contracts 27 tests and git diff --check passed.
Next exercise the exact target and reload, check search and paging and review
phone layouts. Reuse the roster read only across matching checkpoints.

Root preflight on 7ddc53c plus these edits, native-dev c5b4bc5d3048,
renderer recruiting-view-0KT7uj4E and index-BBBtpC9m. Evidence in
output/recruiting-plan. No certification manifest or PASS. Zephyr Springs,
recruiting-week seed 3003006, isolated development Electron profile.

- first.log and relaunch.log show two targets for Darius A. Alden,
  10 points spent on Zaire Zhou, 5,284 settled and +428 pending after
  quitting and reopening. Third assignment saved in 1.32s after skipping
  the extra list reload. Initial saves took 10s and 32s. Filtered search
  took 1.23s. These single timings do not certify performance.
- Advance recruiting week through the visible confirmation yielded 5,712
  and 100/100 attention. final.log rechecked Week 1 after process restart,
  all three links for the same guard, no queued interest, and desktop
  navigation to the exact #32 target then First page. No console, request
  or page errors. First run viewport reset during capture. Use final/
  for the 390 and 340 phone layouts, five desktop sizes and four emulated
  scales. Viewport review only. Each run retained separately.
- Nine recruiting binding tests passed in bindings.log including invalid
  roster IDs, grouped links on a one-player page, clearing a link, private
  rival scores, legacy reads, portal decisions and Careers reopen. Desktop
  build, type checks and 31 focused recruiting tests passed.
- ts.log passed 686 Vitest cases and four native staging checks. Strict
  Clippy passed for sim-careers, sim-bindings and sim-recruiting. The
  1280x800 Recruiting fixture passed paging, focus and confirmation
  checks in fixture.log. All preflight processes closed.
- Next verify touch selection, Back, week reset and upgrade on Android in
  the combined wave, then independent packaged search-to-sign and relaunch
  on one fingerprint. No release or phone download change.

**Earlier SYS-REC, REC-001 through REC-004, PAGE-004 — IN_REVIEW.** [Class depth, freshman production, NIL funding and mobile recruiting](#recruiting-balance-and-discovery) on 4b22f2d. Earlier preflight is historical. See
[Weekly recruiting reminders](#weekly-recruiting-reminders),
[NIL and on-court roles](#nil-and-on-court-roles) and the earlier
[Android 0.12.0 decision flow](#android-recruiting-decision-flow).
Physical phone checks and formal certification remain open.

Canonical registry size: **87 task IDs**

**Mobile first.** Start with the [phone checks](product-quality-standard.md#required-viewports-and-stress-data).
The shared T3 viewport of 1280x800 CSS pixels remains part of desktop review.

This is the mutable session ledger. `docs/orchestrator-worklist.md` defines the
stable scope and acceptance criteria. Only the root orchestrator updates task
states after reviewing evidence. At session start, any existing `IN_PROGRESS`
or `INTERRUPTED` task must be audited and resumed before unrelated work begins.

### Opponent programs from games

PAGE-002, PAGE-005D and PAGE-006C · IN_REVIEW on t3/opponent-program-view
from e186077. Phone schedule, pregame, live and final school links open the
selected program’s current season. Scores and game tabs retain box scores.
No phone release, persistence change or acceptance manifest.

- Independent preflight, scouting_review on e186077 plus renderer edits.
  Inspected the App, preview reducer, game, schedule and phone Back changes
  with git diff -w, rg and sed. git diff --check passed. No edits, run IDs,
  processes or ports. Found that reopening the source final from a Feed
  could lose the game’s original return route and that Schedule button
  labels masked the date, venue and result. Both fixed and checked below.
- Root development preflight in output/opponent on the isolated 2026 Auburn
  director save. auburn.log records 390px Electron Schedule → SE Louisiana
  → Players, pregame → opponent, Live Coach Lineups → opponent → same
  possession digest, Sim to final, 88–60 in gam_163e401920798. Verified
  visiting Auburn from the game opened on SE Louisiana’s Schedule and
  returning through both. Reopening the source final from its Feed
  preserved the game tab and returned to Schedule. Accessible result names
  included date, opponent, venue and score. Also tested a scrolled row and
  West Virginia at 320px. confirm.log records a relaunch, desktop keyboard
  interaction and reduced-motion recap layouts at 320, 390, 430 and five
  desktop sizes at four emulated scales. These are viewport checks only.
- Updated the stale recap heading, persisted state and team ownership
  assertions, checked distinct program links and removed a rounded partial
  border found by capture. Retained fixtures.log and fixtures2.log.
  fixtures3.log passed Schedule and both recap widths. publish.log and
  publish/ on index-BOMij0SB.js and index-DR_jkv3B.css after relaunch show
  prg_00002545, 0–1, 16 players, Tyler Rolison’s line, game and shot filter
  return, and desktop school links. No console errors, page exceptions
  or failed requests recorded. Sessions closed. Earlier setup and locator
  retries remain in the same output directory.
- Desktop build, typecheck, 115 focused tests, formatting and 120
  verification tests passed. 593 desktop tests passed before the border
  fix. Game contract passed. Three unrelated fixture source checks still
  fail for retention, salary and offseason commit counts on both e186077
  and this branch (base.log, contracts2.log). Next independently reproduce
  on a frozen package and check touch, Watch playback, system Back and
  relaunch in the next combined Android build. No PASS claim.

### Game-wide visual rules

UX-002, UX-003, UX-005, UX-006, PAGE-003A and PAGE-003C follow-up
IN_REVIEW on t3/consistent-visual-rules from 19976d2. Shared geometry,
flat rows and tabs, gutters, selection and data color are documented in
DESIGN.md. Renderer source checks cover every stylesheet. Electron capture
checks inspect computed corners, edge consistency, tab decoration, shadows
and rating frames. Product acceptance and Android checks remain open.
No phone download change. Preserve earlier saves and the exhibition handoff.

PAGE-003A/C, practice_visual on 19976d2 plus edits. Changed development.css
and rotation-management-workspace.css for flat controls, fewer boxes,
and slider and picker corners. UX-002/003/005/006, fixture_visual on
the same base added computed style checks in visual-capture-fixture.ts.
Both ran git diff --check successfully. Source-only changes, no runtime
or failure yet, no process, port or acceptance runs. Next check actual
phone and desktop cascade, portraits, minute sliders and fixture detection.

UX-002/003/005/006 and PAGE-003A/C, visual_review on 19976d2 plus edits.
Read-only inspection of output/ui-rules/after PNGs at 390 and 1280 in
development Electron. No files changed, processes, ports or certification
runs. Flagged the minute meter against the bottom edge, varying range
thumbs, Practice data color and the dim Game Plan preview. Next check
the meaning of the data, inset the functional meter and unify controls.

Root preflight on 19976d2 plus the visual changes. The first real
Electron sweep found a partial Settings outline. Extending the check
to more elements also caught the Roster footer, Playbook grid and
Finances proposals. Fixed those edges and text clipping in finance
and backup detail. In development Electron, the isolated Abilene
Christian dynasty went through 60 captures in output/ui-rules/verified
including 320 and 390 phone layouts, 1280 desktop and Home size variants.
No shape, clipping, small text or page overflow flags. The full-page
zoom PNGs cropped the viewport, so use output/ui-rules/zoom-review for
the separate 20 Home viewport captures on the Auburn save at five
desktop sizes and 100, 125, 150 and 200 percent. No overflow flags.
After the last phone focus adjustment, repeated 11 affected checks
in output/ui-rules/focus-confirm on renderer index-BuK0p-nI.css.
Changed Practice intensity from 60 to 59 and back without saving,
verified the entire focus ring and matching fill across five selected
cells, switched to Chemistry and checked Game Plan and Playbook.
These are development checks only. No acceptance manifest or PASS.
Next verify touch, focus, scrolling, sliders and overlays on the next
combined Android build, then independently reproduce required states.

Additional preflight corrected stale fixture expectations for the
July 16 reset, due-game entry and the four live buttons plus coverage
and tempo selects. The expanded fixture checks then caught the shot
chart ledger and player drawer edges. Removed both partial outlines
and applied the shared primary action color to Next checkpoint.
Development logs in output/ui-rules include fixture-confirm.log
(Home, Schedule, appointment), fixture-detail*.log (prior diagnostics)
and fixture-publish.log (Recruiting, Live Coach, player drawer on
index-CkF-ho2L.css). All six fixture routes passed in their respective
runs. all-final.log records typecheck, 679 Vitest cases, four staging
checks, formatting, lint with warnings and 120 verification tests.
last-focused.log records 53 passing checks after the action color edit.
No native or save changes. No certification or device evidence.

Final development Electron run on index-CkF-ho2L.css, 19 captures
in output/ui-rules/publish from the Abilene Christian save. Reviewed
Home, Rotation and its minutes editor, Practice and Chemistry, Game
Plan and Settings. No computed shape, clipping, page overflow, console
or request failures in this sample. All owned sessions closed.

### Coaching week and playtest fixes

IN_REVIEW on t3/gameplay-quality-audit from 5228e49. PAGE-001 and
LOOP-009A are the first priority. Root owns Home, Inbox, App.tsx, shared
styles, navigation, calendar and integration. Parallel follow-ups cover
SYS-DEV and PAGE-003C, PAGE-006A/B and LOOP-008, PAGE-002 and LOOP-005.
Then check PAGE-004, PAGE-005B/C and PAGE-008. The same-revision Android
and Electron playtests are preflight at output/gameplay-audit/review/playtest.md.
The reported save remains unverified. The older exhibition timing handoff
is separate. No prior active task or acceptance evidence is being replaced.

PAGE-006A/B and LOOP-008, leaguefix on 5228e49 plus working edits.
Changed league-memory-view and test, league-view, league-scores.css and
league.css. CPU finals no longer open nonexistent boxes. Previous reads
older finals. Focused Vitest 13 passed, renderer tsc and whitespace clean.
No acceptance IDs, ports or processes. Next verify pagination, retry, links
and swipe in runtime. PAGE-004 and PAGE-005B/C finance follow-up started.

PAGE-002 and LOOP-005, courtfix on 5228e49 plus working edits.
Live-game-view, phone-game-stats, recap-scoring, scrimmage, scoped CSS,
tests and sim-core analytics changes expose tactic values, improve half and
play labels and abbreviate the HUD. Focused Vitest 32 passed, tsc passed.
Next exercise new callbacks, paging and title alignment with the integrated
runtime. No remaining process, port or acceptance run. PAGE-008A/C started.

PAGE-004 and PAGE-005B/C leaguefix on 5228e49 plus working edits.
Economy-view, economy-eligibility, recruiting-view, phone-recruiting and
scoped styles/tests. Offers resolve current recruits by ID, signed players
by roster. Historical identities missing from both remain unavailable.
32 focused Vitest cases, renderer tsc and whitespace passed. Next verify
the exact dossier through relaunch and compact controls. No process, port
or acceptance run.

PAGE-008A/C and PAGE-002 courtfix on 5228e49 plus working edits.
Recovery settings view, CSS and tests, program picker and tests, game text
in live-game-view and sim-core analytics. Scan and verification times tied
to matching files. Appointment explains control. Focused Vitest 53 passed,
desktop tsc passed. No release or acceptance ID. Next confirm phone layout
and check verified snapshot after reloading. PAGE-008B started.

PAGE-008B leaguefix on 5228e49 plus working edits. Season-flow-view,
test and season-simulation.css lead with the controlled team's actual record
and last result and count initialized domains. Vitest 10 passed and tsc passed.
Next confirm season-end layout and busy status on a narrow screen. No
remaining process, port or acceptance run.

SYS-DEV and PAGE-003C devfix on 5228e49 plus working edits. Development
binding and dynasty OVR helper, sim-development production, development view,
tests and CSS. Native shared_floor_persists_and_reloads_with_roster_overalls
passed after fixing two test fixture mismatches. Two reversed writes survived
SQLite reopen with matching digest and totals. Renderer tsc and 12 tests
passed. Next test the visible receipt and OVR in runtime. UI reports added
work, not accumulated totals. No processes, ports or acceptance run.

PAGE-001 and LOOP-009A independent source review by devfix on 5228e49
plus working edits. No edits, process or run ID. Four leads for root to
test and fix in App and coaching-week are the missing postseason action,
partial advance errors, stale recruiting checks and away-result wording.

PAGE-001, PAGE-004 and PAGE-005B/C. Independent courtfix used queued
development Electron at 390 × 812 with the Alabama 050Rbh profile on
5228e49 plus the 15:02 build. FirstWindow timed out, then plain Node
reached Home after a 21.6s recovery scan. Inbox to Recruiting, Jay search
13 to 2, Finances → exact Jay Garcia dossier and $994,000 offer persisted
after restart. See output/coaching-week/finance-run/1797192197217–226,
run.log and electron-stderr.log. No tracked edits, ports, processes or
acceptance ID. Next tighten obligation spacing and check dates on Android.

PAGE-003C, PAGE-008C. Independent leaguefix, 15:02 development build
from 5228e49, queued 390px Electron on H0Kkhj. Startup timeout then an
early stdin close, plain Node TTY retry succeeded. Roster and Practice
both 59, confirmed 100 possessions and two practices, no totals on reload.
Verified backup 1 matched active save in Preview. See output/coaching-week/
practice-run/1797192221788–1801 and run.log. No tracked reviewer edits,
process, port or acceptance run. Next show stored totals, align Chemistry
and fit backup list on phone.

PAGE-002, PAGE-006A/B and LOOP-005. Independent devfix tested the
QSmGyF Auburn profile in 390px development Electron from 5228e49 plus
working changes. No tracked edits. A rebuilt renderer removed a lazy asset
mid-run. Relaunch recovered Scores, Previous and Standings. The Arizona
recap showed 646 plays, 327 in the first half. A preview wait missed the
already open game. Tactics enabled at the checkpoint. Drop and Fast saved
before a 106–88 win over West Virginia. Full restart kept 3–1 and Kansas
next. output/coaching-week/court-run/1797192375169–183 and run.log.
No running processes, ports or acceptance ID. Next check the corrected
neutral venue label and phone layout on the rebuilt renderer.

PAGE-001 and LOOP-009A. Independent courtfix source review of the
integrated tree on 5228e49 found an unopened board could skip an entire
recruiting week silently despite the Home cue. No edits, commands beyond
inspection, ports, processes or acceptance evidence. Next align weekWarning
and coachingWeek and test the seven-day boundary.

SYS-DEV independent leaguefix review on 5228e49 with changes. Source
review only, no files changed, commands beyond inspection, processes,
ports or run IDs. Prior empty maps keep their digest. Downgrading after
a pair is recorded cannot be guaranteed. Next exercise the same request
again after the second write and verify the totals did not double.

PAGE-002 devfix source and snapshot review of tree 2b802d5. No edits
or process, port or acceptance ID. Arizona log court-run/1797192375172–173
showed three substitutions after a miss and the first-half screen reader
status using the final. Next retain substitutions in the details and label
the row and status using the filtered outcome.

PAGE-001, PAGE-003C. Courtfix reviewed 2b802d5 and prior snapshots,
no changed files, process, port or runtime. Confirmed dates, reminders
and selected player, but failure to load Practice suppressed alerts and
inbox wording implied unsupported actions. Next expose an actionable load
error and list the saved staff suggestions as guidance.

PAGE-003C, PAGE-004, PAGE-005B/C and PAGE-008C. Leaguefix compared
2b802d5 to practice-run/1797192221790,1797192221799 and finance-run/
1797192197223. No edits, process, port or fresh runtime. Recheck clipped
backup timestamps, tall metrics, detached offer and return navigation,
including the previously absent desktop Finances return.

Integration preflight on staged app tree eb2c4a5, base 5228e49. Root
reviewed the 196 distinct playtest captures in output/coaching-week/sheet0–5.
Home, Inbox and Scores use shared week boundaries. Player alerts list
staff suggestions, link to the affected player and distinguish a failed
read from first-time setup. Final logs support period and possession views.
An initial native play wording change broke current and legacy package
digests in final-build.log. Removed that change and retained UI formatting.
All 38 sim-core and 10 sim-development tests passed, one ignored, in
output/coaching-week/compatible.log. Confirmed native pair reload and
200 possessions over four practices in final-build.log. Extra replay
assertion and final UI rechecks pending. Initial intermediate failures
and superseded Android packages are not certification evidence.

PAGE-001, LOOP-009A, PAGE-003C and PAGE-008C. Leaguefix preflight
on 4059846 with queued Electron H0Kkhj. output/coaching-week/final-run/
1797193839119–132. Home, warning, Escape and stored 100/2 totals seen.
Five desktop widths fit. First failure was omitted Inbox recruiting while
the read was pending. Backup scan remained loading at 320 and 390. TTY
interrupted after exit waited on scan. No associated process, port or
acceptance run. Next share Home and Inbox read and show a pending cue.
Phone advances to the game, desktop to the next calendar stop. Name both
destinations to explain why the same save skips 23 or 17 resets.

PAGE-002 and PAGE-006A. Devfix 4059846, queued 390×812 Electron
on QSmGyF, no edits. output/coaching-week/recap/1797194004249–253.
Neutral score showed WVU vs AUB, 173 groups, seven-event expansion, 92
first-half rows and correct first-half announcement. Horizontal pan
revealed text bleeding through the sticky school column. Next give it
an opaque backing and recheck. No process, port or acceptance ID.

PAGE-001 and PAGE-005B/C. Courtfix rerun on 4059846, queued 390px
Electron Alabama 050Rbh, output/coaching-week/obligations/1797194145425–431.
Home loaded after 50s. No recruiting response to Advance after 25s and
Finances still loading after 26s. No logged console or page errors. No
edits or processes remain. Next prioritize recruiting before development,
show immediate pending feedback, provide the existing manual review choice
on a slow read and retry finance with more time. No certification evidence.

Root Android 15 on emulator-5592, 780×1624, local 0.13.0 from
4059846. Installed in place on isolated ACU 0–3, APK SHA-256
2712af6b41bfdc6ecafd9819c6122c3acc97b4966e315abb6e9064168eaa622a.
Slow system boot blocked early installs. Practice showed Cade 59 OVR,
saved 100 possessions and two practices with Rivera and retained both
after full app relaunch. Home and Inbox agreed on Missouri State, 100
points and Nov 18. Android reported system UI and app input timeouts.
Wait recovered the game. See output/coaching-week/android/{anr.log,
restart-dialog.png,totals-restarted.png,home-after.png,inbox.png}.
Emulator stopped. No phone release change. Electron season-run on
cbb-season-audit-lUKn25, 1797194310715–725, recruiting pause explicitly
off. ACU finished 17–12, reviewed 70–82 vs UT Arlington, opened 2028 at
0–0. Left that profile closed. Replaced misleading postseason calendar
cursor date with the season state and gave simulation progress a date.

Final renderer preflight, output/coaching-week/last-pass.log. Typecheck,
678 TypeScript tests, four staging checks and 120 verification tests
passed. Queue replay.log confirmed the earlier request after a second
write did not double count the pair. Reviewed prior failures retained.
Local APK d978340fdb06cac9835939710b8501f3c6de1bd2904e491fa9e0c828acb85a7c
includes additional shared reminders, timeout, date and sticky table
changes. This later APK has not had an Android runtime pass.

PAGE-006A. Devfix independent Electron rerun, 4059846 plus opaque
standings changes. Queued QSmGyF 390×812, horizontal wheel gesture.
output/coaching-week/final-standings/1797194505191–192 confirmed no
numbers show through names. No tracked edits, process, port or acceptance
run. Touch swipe remains open.

PAGE-001, PAGE-004, PAGE-005B/C. Courtfix queued 390×812 Electron
Alabama 050Rbh on 4059846 plus final reminders. Home, warning, Escape
and Inbox agreed on 100 points, Jun 8 reset and 22 weeks before Nov 3.
Finances opened Jay Garcia, his reserved $994,000 and returned to the
same amount via Finances. output/coaching-week/final-finance/
1797194545436–442. No edits, process, port or acceptance run. Slow fallback
tested with fake timers. Next verify desktop link and final spacing.

Integrated handoff, app tree 129d801f on 4059846. PAGE-001, LOOP-009A,
SYS-DEV, PAGE-003C, PAGE-002, LOOP-005, PAGE-004, PAGE-005B/C, PAGE-006A/B,
LOOP-008 and PAGE-008A/B/C changes IN_REVIEW. Root queued development
Electron, output/coaching-week/final-feed/1797194508976–994, H0Kkhj.
Home and Inbox showed the same 23 weeks. Cancel retained May 25. Checked
Home at five desktop widths. Backup 1 matched the active database in
read-only preview. After adjusting phone.css and recovery-settings-view.css,
the local Android build passed in style-refresh.log, APK SHA-256
00fe26416e3242aab89c8237f75c277ecea252b453dd30810994b7e686ffe488.
Electron post/1797194725308–309 confirmed a single selected backup row
at 390 and 320px. post-money/1797194726411–416 confirmed the exact Jay
Garcia round trip at 390 and 1280px with $994,000 unchanged. No restore
performed. All owned game sessions closed. No acceptance manifest.
Next reproduce the reported saved tipoff in all three modes, then repeat
Android cold relaunch with the latest APK and inspect input timeouts.
Physical phone, zoom and stress matrix, and independent packaged checks
remain open. Keep a pre-change backup for older clients.

PR #42 follow-up on c9047c3, app tree aa74355. PAGE-001 and PAGE-008A
remain IN_REVIEW. Root reproduced the Electron screenshot job failure.
visual-capture-fixture.ts expected Day 48 where Home now shows Jul 12.
Corrected the fixture date and waited for the exact Quartz Falls card
before testing the lazy picker. The 1024px preview exposed a sticky
footer covering program names. Added an overlap check, reproduced its
failure, and let the footer follow the scrollable list in
setup-offseason-recovery-polish.css. Queued npm run pr:screenshots
passed for Dashboard and Schedule, plus separate 1280/1024 Home and
1680/1024 appointment runs including Home, End and confirmation. Electron
tsc, configured Prettier, oxlint and whitespace passed. Local diagnostics
in output/coaching-week/pr-fixture-{first,other,widths,overlap,footer,ci}.log
and pre-footer/. Final fixtures in output/pr-screenshots/. No running
process, port or acceptance ID. Next check CI on the new head. The
reported save and Android cold relaunch checks remain open.

### Position chart and player split options

SYS-ROT and PAGE-003A follow-up IN_REVIEW from f7469a1. Root changed the
rotation editor, draft logic, styles, tests and control inventory. Verify
moving minutes to an eligible reserve without changing another position
and previewing a guard split at the same total. Independent rotation_review
on e69e45f reproduced an equal-total Save bug via Node and esbuild,
output/splits/review-same-plan.log. After trading five PG and SG minutes
and releasing both locks, Save vanished while the projection remained
changed. No tracked reviewer edits or acceptance run. Independent
mac-queue game Node test of phone-navigation.test.mjs passed transfer,
eligibility, limits, cancel, preset and undo at 340 px in Chromium.
See output/splits/review-touch.log. No processes or ports left by
reviewer. Root added a projected comparison and an equal-total regression.

- On 93f6bd5 the queued 340 px Chromium regression traded five PG and
  SG minutes between Andrés Reyes and Marcus Cole. Both chose Auto split,
  Save opened the confirmation, Keep editing and four Undos restored the
  original minutes. Limit, Cancel, 17/17 preview and manual edits passed.
  See output/splits/guard-touch.log and guard.log (52 focused tests).
- Chromium fixture review in output/splits/final.log and final-*.png at
  390, 340 and 320 px, five desktop sizes and four effective zoom widths.
  No detected overflow in the changed controls or logged console, page
  or failed request errors. Early preview1.log targeted ineligible Hart.
  Rechecked with eligible Cole. Initial Electron capture timed out in the
  queue (fixture.log). npm run pr:screenshots passed on retry for Rotation
  at 1680 × 909, with the development CSP warning (fixture2.log).
  Typecheck, lint with existing warnings, 658 Vitest and 120 verification
  tests passed (suites3.log). No remaining processes or ports for this task.
- Next on the combined Android build use a disposable dynasty. Open
  Rotation → Minutes by position, move five minutes to an eligible reserve,
  check the other four positions, try a guard preset, review teammate
  deltas and commit. Restart and verify exact shares and 200 minutes.
  Repeat the released-lock guard swap. Android, packaged desktop, stress
  states, real save and independent certification remain open. Development
  preflight only, no acceptance manifests or phone build.

### Shorter swipes and draggable phone navigation

UX-004 sensitivity follow-up IN_REVIEW from be9354f. Root changed
phone-navigation.tsx, phone-swipe.ts, phone.css, the touch regression and
phone navigation guides. Development preflight under output/sensitivity.
At 1362c99 Chromium drag, reversal, OS motion and priority checks passed
in motion1.log. 22 focused and 14 visual source tests, lint with warnings
and typecheck passed in tests2.log and visual-test.log.

- Independent swipe_review, read-only diff against be9354f and rg on
  1362c99. No edits, processes, ports or runtime runs. Found the in-game
  reduced motion preference was ignored and a wheel above Performance
  could move the profile behind it. Both addressed in 596a6f4, including
  new browser assertions. 22 tests, typecheck and lint with existing
  warnings passed again (tests3.log). Queued Chromium regression passed
  including the wheel and both motion settings (motion2.log).
- mac-queue build for the signed Android APK exited 1 before packaging
  on 596a6f4. SSD free 19.6 GiB below 20 GiB reserve (build2.log).
  Rechecked at 40.4 GiB free. Queued local diagnostic APK build on
  2c054aa passed (build3.log). No acceptance manifests or distribution.
- Android 15 ARM64 emulator 5596, WebView 124, 0.13.0 local APK SHA-256
  45d1d1ad444a71522a0465d1fa2e11a9701f7830b116fcfdc45955d07b68c1bc.
  Reused the matching native library after checking source and binary.
  First in-place install succeeded. Launcher and media services timed out
  and UI dump access failed (initial.png, initial.xml, logcat.log).
  Rebooted the same AVD and captured under android/ with a writable dump
  path. Alabama A&M, 2026 day 0. At 390 px a 76 px pull canceled, 113.5 px
  opened Menu and a left drag dismissed it. Reversing past the threshold
  back to 60 px restored Home. James Graham III to Roster to Home to Menu
  took three right swipes. Confirmed vertical scroll. Full stop and cold
  launch at 340 px restored the same dynasty. A 75 px swipe canceled and
  95 px opened Menu. See android/{commands.log,partial.png,reversed.png,
  from-player-moving.png,from-player.png,from-roster-moving.png,
  from-roster.png,after-home.png,scroll.png,cold.png,short340.png,
  menu340.png,logcat.log}. WebView cache warnings. No game ANR or crash.
  Emulator closed.
- Integrated the exact position split checks from e51c8a8, then the Game
  tab Back priority from 2bb53e6. The test recap initially failed to load
  after adding ProgramMark without a base URL (motion3.log). Supplied the
  fixture URL and checked page errors. Queued Chromium passed on b8b0b13,
  including Shots and team stats to Game, then back from the recap, group
  draft retention, exact minutes, mouse and touch (motion4.log). Renderer
  built with existing size warning (renderer.log).
- Independent swipe_android preflight on 2c054aa. The installed APK
  digest matched. mac-queue game with reviewer/phone.sh exited 0. On
  780 physical pixels, 190 canceled and 205 opened Menu. Reversed 380 to
  90 and restored Home. From Sami Pissis went to Roster, Home and Menu
  in three swipes. Left drag, vertical scroll and Android Back worked.
  See reviewer/{fingerprint.log,commands.log,logcat.log,reverse-in-progress,
  reversed,below,above,step-one-moving,step-one,step-two,step-three} with
  PNG captures. JavaBinder and disk cache warnings, no game crash, ANR or
  logged console/network errors. No tracked edits. Emulator 5596 closed.
- Reviewed Electron exhibition screenshots under desktop-* at five sizes
  and 100–200% zoom on b8b0b13. Enter opened Menu at 200%. Standalone CSP
  warning, no failed requests (desktop.log). After integrating e24d74e
  on 8fa2d7c, Chromium touch passed (motion5.log), 55 focused tests,
  typecheck and lint passed with existing warnings (tests6.log).
  Dashboard fixture passed at 1280×800 (fixture.log). No active processes.
- Combined phone checklist for UX-004. From Home drag right, reverse
  below a quarter of the screen and release. Stay on Home. Repeat past
  a quarter and release to open Menu. Drag Menu left to dismiss. Open
  Roster and a player. Swipe right three times to reach Roster, Home,
  Menu in order. Verify vertical scrolling and reduced motion. After a
  final, swipe from Shots or team stats to Game before leaving the recap.
  Repeat on the combined APK with the later recap and season changes.
  Physical device, packaged desktop and certification checks remain open.

### Dynasty pace and history

[PR 35](https://github.com/gavinanelson/cbb-game/pull/35) merged at
e24d74e. PAGE-007 and POST-002 remain IN_REVIEW. Follow-up from f991a9d
announces the selected perspective, page and year. The previously silent
season summary failed the History fixture. Its recap also asked for
game-visual-1 and received the live fixture game-visual-2. Fixed the fixture
matchup, verified the persisted ID in History and Scores and explicitly
opened archive search on each perspective. Verified 19 view tests,
three fixture contracts, History and archive at 1024 and 1680, Scores
and Recruiting at 1680. See output/dynasty/fixtures3 and fixtures5.
Preflight failures retained in fixtures.log, fixtures2.log and fixtures4.log.
Combined phone task also needs a TalkBack check on scope, page and year.

Desktop preflight on a040346 (same tree as e24d74e), Electron dev native
module with bundled renderer and isolated save. 553 desktop, 4 staging,
120 verification tests passed, build and typecheck passed in desktop.log.
First launch took longer than the initial five-second locator timeout.
Retried after startup. No page errors or failed requests recorded in the
attached renderer log. Closed both processes, no ports or acceptance IDs.

- Alabama five games → 4–1 → last box matched Kennesaw State 100–72.
  Postseason stop after 27 more games at Texas A&M. Within 5 → Auburn →
  Back kept the filter. Checked 1280×720 and 800, 1440, 1680 and 1920,
  and viewport screenshots at 100, 125, 150 and 200% zoom. Full-page
  capture at non-default zoom cropped the viewport, so reviewed z*.png
  at actual viewport dimensions. See fiveResult, postStop and close-*.
- Missed the national field. Viewed bracket, advanced at 11–23, checked
  2026 honors, titles and records from 2027. Some departed players show
  Player unavailable in the saved awards. Recheck historical identities
  before acceptance. Restarted Electron, reopened the archived 86–84
  Florida final and checked the new recap and headline on narrow Electron.
  National → More finals → Auburn → Back preserved 200 of 5471 loaded.
  Watch 8× → Pause → Sim to final in 2027, 92–70. See selection, review,
  coldArchive, coldFlorida, newStory, watchStep and yr2final in output/dynasty.
  Narrow Electron does not cover physical Android. No new download.

IN_REVIEW for LOOP-004, LOOP-009A, PAGE-002, PAGE-004, PAGE-007 and POST-002.
[Gameplay evaluation](campus-hoops-evaluation.md) and
[control inventory](page-purpose-ia.md#simulation-and-history-control-inventory).
Root integrated the shared renderer. Development preflight only, no
acceptance run IDs or independent runtime proof. No schema changes.

- Android 15 ARM64 emulator dynasty, 390 × 812, local diagnostic APK 0.13.0
  SHA-256 6f50c5ddec3458f5e76a55dfa25a5d826210a57fecd672e145f2a5179ae3a6cf,
  renderer 10d0e71. Local evidence in output/dynasty. New Alabama dynasty,
  day 162 cold restart → Choose how to play → Watch at 8× → Pause →
  Sim to final. Sam Houston 98–80, ten lead changes. Restarted, 1–0.
  Before Scores, National → Games loaded 100 of 140 regular-season
  finals after a slow initial sync. My Program → Within 5 → Clear filters
  → Sam Houston reopened the correct box. See dueRestart, playing,
  story, coldFinal, nat3, programFilter and reopened PNGs.
- Schedule → Seton Hall → Sim to this game → Pause for recruiting stopped
  at 0 games and opened the board. Adrian Banks → Find other PG prospects
  showed 325 untargeted guards. Repeated without pauses, saved Arkansas
  State and Oakland and stopped at Seton Hall day 172. Chose Instant,
  lost 71–81, restarted at 3–1. See protect, prospect, other, simEnd2,
  final2 and cold2 PNGs.
- Advanced through the recruiting warning. Live Coach against Kennesaw
  State, two checkpoints, change coverage then Sim to final, won 83–74.
  Cold restart at 4–1. Checked History, season bests, SEC standings and
  Back to a scrolled result after opening the first game (live5, liveCold,
  back5, seasonBest, sec and secteam PNGs). App closed, own emulator
  stopped. Logcat retained, no full network trace. Not Gavin's save.
- Integrated e51c8a8 rotation work at 9e8801a. Changed Instant's temporary
  Live Coach heading and the initial low-contrast Watch Play button after
  this diagnostic. No phone package delivered. For the combined build
  repeat each start and restart, verify the header and contrast, a tight
  last two minutes, background pause, recruiting pause and alternatives,
  sim to a game and postseason, selection result, archived awards and
  records, and filtered History → box → Back on a physical phone.
- Focused Vitest 135 passed, renderer typecheck, formatting, lint with
  pre-existing warnings and diff checks passed before final visual fixes.
  Next P0 is LOOP-002 on the canonical due-game save, followed by
  independent three-mode replay, full persistence and visual matrix.

- PAGE-007 static review handoff on be9354f plus edits. No files edited,
  evidence IDs, running processes or ports. Traced App, dynasty.rs,
  league_memory_persistence.rs and live_game.rs. First failure predicted
  on History → National → Games before Scores, then opening CPU scores
  with no full recap. Sync before reading the first page and restrict
  recap controls to controlled finals. Recheck both with an isolated save.

- LOOP-009A, PAGE-007 review follow-up on same source, no edits or
  runtime. Six focused suites passed (78 tests, one worker). Static
  schedule and index review found new invitational games may appear,
  national scores cover regular season. Clarify both labels. Android
  pending recap restart concern withdrawn after checking route cleanup.
  Guard against a late response after Back. No evidence IDs or ports.

- Final review handoff, LOOP-004/009A, PAGE-002/004/007, POST-002,
  same base, no files edited. Same focused test results, no new runs.
  Back to Games clashed with the parent scroll reset on route change.
  Move restoration after layout and verify on the device with both
  scores-index fixes. No acceptance IDs, ports or child processes.

- LOOP-004 and PAGE-002 playback handoff, be9354f plus edits. Renderer
  live-game-view, phone-game-stats, watch-playback, game-story, scoped
  styles and tests. Focused Vitest (one worker, 31), TS diagnostics, lint
  and whitespace clean. No failed step, evidence IDs, ports or games.
  Next check Watch speed, close finish, recap and restart on Android.

- PAGE-007 and POST-002 history handoff, be9354f plus edits. Renderer
  dynasty-history, postseason-history-view, scoped CSS and tests. Fixed
  initial JSX syntax error. Three focused Vitest suites (28, one worker),
  renderer TS, oxlint, Prettier and diff checks passed. No runtime, ports
  or evidence IDs. National search covers loaded finals. My Program only
  attributes honors with an explicit team identity. Next verify selection,
  current and archived results and return from recaps in the Android build.

Earlier storage check on be9354f. No implementation or task
evidence changed for LOOP-004, LOOP-009A, PAGE-002, PAGE-004, PAGE-007
or POST-002. npm ci succeeded. mac-queue build -- bash apps/android/native.sh
stopped before launch with 19.5 GiB free on the internal SSD, below the
20 GiB reserve. See output/dynasty/android-build.log. No running jobs or
acceptance manifests. Once storage recovers, check mac-queue status and
storage, then resume the mobile saved-game start check (LOOP-002) before
integrating simulation stops, Watch playback, recruiting and history.

### Quadrant records and active team tabs

PAGE-006C and UX-003 IN_REVIEW on b777a00. Gavin clarified the marked
header. The selected school's regular-season team sheet now supplies Quad 1,
2 and 3 win–loss records in place of all three scoring-margin ranks.
The four team tabs and recap selection use color and type weight without
any orange edge or underline. Changes cover the roster projection, shared
contract, program header, CSS, tests and phone guide. No migration.
Earlier screenshots and ranking descriptions below are historical.

- Local preflight under output/scouting. Native dev, contracts, renderer and
  Electron builds passed along with 185 focused tests, 59 contract tests,
  typecheck and formatting. Lint passed with existing warnings (quad-*.log).
- Integrated 667891d with the plus/minus profile and game changes.
  Renderer build, 190 tests and typecheck passed (quad-*40.log).
- 4bbd924, queued development Electron on the Alabama save after five
  games, day 176. Auburn 3–1 showed 0–1, 1–0 and 0–0 at 390 and 340 px.
  All four tabs had zero bottom border and no underline. Native opening
  and March checks passed through archive (quad-played.log, quad-native.log).
  Independent divider_review checked the diff and screenshots without
  edits or processes. No blockers. See output/scouting/quad-review.json.
- Integrated History 69103f2. 190 focused tests, typecheck and queued
  Dashboard, Schedule and History captures passed including opening the
  saved final. Reviewed the three previews. Separate source-text suite
  had the same four failures here and on unmodified 69103f2 (Careers,
  institutional authorization, live game layout, offseason action count).
  See output/scouting/history39-*.log. No open processes or ports.
  Next verify quadrant totals and active tabs with the new native projection
  in the combined phone update. Independent certification remains open.

### Straight dividers and complete controls

UX-003 and PAGE-006C border follow-up IN_REVIEW on b767390, integrating
phone swipes through f991a9d. Root reproduced the curved lines in earlier
Android captures and dev Electron on Home, Programs and tabs. Removed the
blanket radius for every button and the single-edge decorations in renderer
styles. Added the rule to AGENTS.md, product quality, visual-system-source
tests and the visual capture fixture. Local preflight in output/scouting.

- Independent divider_review, 6b70c96 plus the local theme changes. No
  source edits. Queued dev Electron using edges.cjs independent against the
  saved Alabama dynasty, 390×844 emulation and desktop. See independent-edge.log
  and edge-independent-*.png. Home, Programs, Auburn Feed and Players
  have straight dividers. First issue on desktop was square corners on
  Advance. No partial rounded borders or console errors reported. Process
  closed, no ports. Root restored the radius on primary actions.
- Real Alabama save, seed 8675309. Compare prior-edge.log and edge-prior
  images with confirm-edge.log and edge-confirm images. Queued Electron
  checked 18 phone layouts and six desktop layouts, including loaded
  Recruiting and Game Plan. Advance measured 8px after correction. No
  curved partial borders or page errors reported. Reviewed Feed at five
  desktop sizes and four emulated scales before that corner fix
  (matrix-edge.log). Last legacy accent cleanup and stronger fixture
  comparison of all four sides postdate those captures.
- 183 focused tests, desktop typecheck and TS formatting passed on b767390
  (edge-tests3.log, edge-types3.log). Renderer build, Chromium swipe
  regression and TS lint with baseline warnings passed during development.
  Dashboard, Schedule and Standings initially passed (edge-fixtures.log).
  Rerun hit a Vite timeout (edge-fixtures2.log), then mkdtemp ENOENT
  (edge-fixtures3.log). mac-queue storage exited 1 with /Volumes/CBBWork
  not mounted. Stopped local runs. No open processes or ports.
- Storage recovered. Final comparison on 680a5f8 passed for Dashboard,
  Schedule and Standings with the local Vite startup window extended
  after a timeout (edge-fixtures4.log, edge-fixtures5.log). Reviewed all
  three previews. The dev Electron window also timed out on startup
  (source-edge.log). A longer startup window succeeded. Home, Programs,
  Auburn Feed, Players, Schedule and desktop routes showed no uneven
  rounded borders (recheck-edge.log and edge-recheck PNGs).
- Integrated recruiting update 834209c. The shared contract and renderer
  built, 185 focused tests, desktop typecheck and the Chromium touch
  regression passed (latest-*.log). Standard pr:screenshots passed on
  Dashboard, Recruiting and Schedule including the updated recruiting race
  (latest-fixtures.log). Reviewed all three. No remaining local processes.
- Next in the combined Android update check Home, Programs, Auburn
  tabs and roster swipes, then Back from a saved game recap. Independent
  certification and physical phone checks remain open. No acceptance
  manifest for these development checks.

### Public program scouting

PAGE-006C · IN_REVIEW · root, t3/team-program-roster-views from 3ec6290.
Requested development slice for phone Programs, opponent scouting, roster and
player drill-down. Keep controlled team management separate. No certification.

- Source bcebf28 integrated main through be9354f. Latest Auburn screenshot
  direction supersedes the initial six tabs. Feed, Schedule, Plays and Players
  lead. View bio holds School, Coaches and History. The three national ranks
  use average scoring margin for 7 days, 30 days and the regular season.
  Changed program directory and dossier, feed, roster and shared player and
  game components, navigation, contracts, dynasty read projection, institution
  lookup, tests and phone guide. No database schema changes.
- Local development preflight in output/scouting. The original storage
  refusal cleared on December 13. Native-test.log (out-of-pack test ID),
  retake.log (JSON macro parse error) and feed-test.log (missing conference
  record) preserve the initial failures. Corrected the fixture, serialization
  and season record display, and kept the origin tab on nested Back.
  Queued cargo test -j2 -p sim-bindings
  division_one_dynasty_from_auburn_to_selection_and_archive passed including
  Alabama prg_00000333 against controlled Auburn prg_00000002, unchanged
  authoritative digest and archived tournament history (retake2.log).
  Renderer 82 tests in 9 files (next-tests2.log), desktop typecheck, changed
  TS formatting, Rust fmt and diff checks passed. TS lint with existing warnings.
  Earlier APK 191690e predates the Feed and is excluded from runtime checks.
- Android preflight, source bcebf28, signed local APK 0.13.0 SHA-256
  91242583fe13f4b8b3b337672b9166f2423e7ed249d8cc8d4e14e8767db8df86.
  build3.log, desktop-build3.log, touch-scout2.log, logcat-scout2.log and
  screenshots in output/scouting. Scout Android 35 emulator (390×844 and
  340×760), isolated 2026 Auburn director save. First boot exceeded 120s,
  second boot succeeded with a longer timeout. Home → SE Louisiana, sorted
  guards → Jaheim Nyam, School, Coaches, History and nested Schedule Back.
  Two visible Instant wins (88–60 and 76–66), Programs → Alabama → comparison
  and splits, then search → SE Louisiana → play pagination, 60–88 recap,
  score-only 57–88, return to filtered results and roster shortcut. Cold
  relaunch retained 2–0 and day 168. No game fatal or console errors observed.
  Emulator closed. Sticky player column was transparent during a horizontal
  swipe (SEpan.png). Corrected in e2b3afa. Main 0cc5218 merged as 007d641.
- d2a4cf8 integrates rotation updates through e51c8a8. Renderer 86/86
  and contracts 59/59 passed, desktop typecheck clean (postmerge.log,
  contracts-test.log, postmerge-ts.log). Queued dev Electron on isolated
  Alabama seed 8675309, NODE_ENV development with target/native-dev/index.cjs
  after a timeout and missing loader in the initial launch. League → Programs
  → Auburn, keyboard drawer and Escape, reduced motion, empty search and
  long-name school. After the sticky fix, emulated touches scrolled 104px
  and 125px with no rating bleed at 390 and 340 (au390, fixedpan,
  mobile340end, long340, desktop-drawer PNGs). Reviewed Feed with five
  viewport sizes and four scale factors (exact-*.png, Electron device
  emulation). Native window height was capped at 1018 and zoomed Playwright
  captures cropped, so also used exact viewport emulation for the matrix.
  No document overflow or reported page errors in the successful run.
  No certification manifests or physical phone checks. Next repeat roster
  swipe and player Back on the combined Android build and measure the
  remaining PAGE-006C performance and acceptance flows.
- Independent verify_programs preflight, source d2a4cf8, ledger 928580c.
  No tracked edits. Initial setup timed out and missed the loader. Retried
  mac-queue game with NODE_ENV development and CBB_SIM_BINDINGS_PATH
  pointing to target/native-dev/index.cjs and the desktop.cjs harness.
  Isolated Alabama save scout-tXJnzu. Verified Programs → Auburn, Feed,
  School, Coaches, History, Schedule, Plays empty state, nested opponent,
  roster shortcut, player profile and filtered return. At 390 and 340 the
  stats moved 104px and 125px while names stayed fixed. Closing Tahaad
  Pettiford kept Guards, OVR sort and scroll. Alabama stayed controlled.
  See output/scouting/verify-{feed,scrolled,narrow-pan,profile,return}.png.
  No subsequent errors, active processes or ports. No acceptance run IDs.
  Next repeat on the combined Android build.
- Integration with 2bb53e6 includes the phone recap changes. The shared
  navigation, game view and contracts merged cleanly. 112 renderer and
  59 contract tests passed, desktop types and renderer build passed
  (after-{tests,contracts,types,renderer}.log). The earlier Dashboard and
  Standings fixture checks passed (fixtures.log). Prior runtime evidence
  predates the new recap. On the combined phone build, check that opening
  an opponent's saved final lands on Game and Back restores that school.
  Local sessions shut down. No separately published APK.
- PR #36 integrated e24d74e (#35). Only this ledger conflicted. Retained
  both handoffs and checked the shared App and live-game changes. All 168
  focused tests across 16 files passed, as did desktop typecheck, renderer
  build and whitespace checks (output/scouting/integrate35-*.log). Existing
  runtime captures predate #35. The combined Android checks above remain open.
- scouting_review read-only preflight, base 3ec6290 plus working changes.
  Source inspection of dynasty.rs, live_game.rs, statistics.rs and program
  detail found a score-only CPU final would open a missing box score. No
  edits, runs, ports or processes. Projected detailed game IDs and filtered
  recaps, game logs and player averages accordingly. Review also found a failed
  standings read could stall roster loading and recap reload lost the school.
  Used the dynasty summary independently and preserved the school on recap
  return in App and game-navigation-state. Reviewer ran rg, sed, git diff and
  git diff --check (clean). Next verify Android and score-only vs detailed finals.

### Signed plus/minus colors

UX-005 and PAGE-002 follow-up IN_REVIEW on 97fca81. Root owns shared
stat formatting, phone game stats and player log, desktop box score and tests.
Green positive, red negative and neutral zero with signs preserved.

- On 48e59f1, 57 focused Vitest cases and desktop typecheck passed.
  See output/plus-minus/merged.log. Focused lint and formatting passed.
  Chromium fixture preflight in output/plus-minus/1797175956226 and
  ui5.log. At 390×812 and 340×812, selected both teams and sorted the
  full box by plus/minus. At 390×812 tapped a recent game into Performance.
  Checked computed colors through all five desktop sizes. No console,
  page or request errors. No acceptance manifests or changes to saves.
- Electron pr:screenshots on 97fca81 stopped before the box score.
  Open latest recap requests game-visual-1 while the fixture returns
  game-visual-2 (live-game-recap-identity-mismatch, electron.log).
  Used isolated component previews instead. Next check a saved final
  through Schedule, both teams, sorting and a player's recent game on the
  combined Android build and packaged desktop. Zoom and full acceptance
  remain open.

- Independent plus_review on 97fca81 vs f991a9d, read-only. All player
  plus/minus paths covered, no blocking findings. git diff --check and
  35 focused Vitest cases passed with two workers. No edits, runtime,
  evidence IDs, processes or ports. Next verify player details and recent
  games on the combined phone build and check desktop independently.

### Phone game recap and box scores

PAGE-002 phone recap slice, IN_REVIEW on 4eaf5f8. Development preflight
only. The broader PAGE-002 dependencies remain open. The renderer opens
Game with period scores, lead history, comparisons, paired courts and runs.
Team tabs retain sortable totals and individual shots. The native analytics
response projects made shots and free throws from existing events. No save
or simulation change.

- Chromium touch fixture, Auburn 89–78 Clemson, 390×844. Both team tabs,
  H2 makes into Auburn Shots, player detail, Back to Game, full box sorting
  and Plays exercised. Also checked 320, 340, 430 and 600 px. No observed
  console, page, failed request or measured overflow errors. Local
  output/recap/preview-1797174052144/{game,stats,shots,inspect,team,player,
  sort,opponent,back}.png and output/recap/preview-3.log. Earlier fixture
  exposed content above the sticky header and inaccessible filter labels.
  Both were corrected and rechecked. No acceptance manifests.
- 26 focused renderer tests passed. See output/recap/updated.log and the
  earlier checked.log. Native preflight originally stopped at the SSD
  reserve (native.log). Storage recovered. Canceled the waiting standalone
  build before it started (native-resume.log) to use the combined Android
  update. Check the sim-bindings archived scoring regression in PR CI.
- Next combined Android touch check, open a saved final in Schedule. Compare
  the periods to the final, filter H2 makes and tap each court. Switch teams,
  tap a player, sort the full box by points, then use Back and reopen the
  same final after a full quit. Check an OT game if available. Combined APK,
  physical phone, packaged desktop and independent verification remain open.

### Exact minutes by position

SYS-ROT and PAGE-003A exact split preflight IN_REVIEW on 32bddfa,
[PR 32](https://github.com/gavinanelson/cbb-game/pull/32). Root owns
the editor, projection, tests and verification. Development preflight
only, no acceptance manifests. No migration or simulation changes.

- Android 15 ARM64 emulator rot, WebView 124, local signed APK 0.13.0
  SHA-256 627ba6f9f4c16b18c7f0f661298d4cb759ce796b72d71a23aa460efc4fb68bfc.
  In-place update preserved Alabama A&M day 0 and Sami Pissis at PG 20 /
  SG 10. Checked two-digit values under all five bars at 390 and 340 px.
  Some names wrap to two lines. Set SG 30 alone, checked SG on his row,
  then Undo. Applied 18 / 12. Typing 19 / 11 disabled Save until Cancel
  edits restored 18 / 12. Committed, waited for Rotation saved, stopped
  the process, relaunched and saw the same 18 / 12, James Graham III
  22 / 18 and 200 total. First launch and save were slow under load.
  Android permission and media services reported ANRs and WebView
  logged seed and DNS warnings. No game ANR, fatal, console or failed
  request error observed in logcat.
- Evidence in output/rotation/final. See build.log, launch.log, android.log,
  {oldplan,chart390,chart340,chart340lower,secondary,undo,split,applied,
  blocked,canceled,confirm,committed,cold,reloaded,distribution}.png.
  Chromium 340 px touch regression passed (touch.log). Reviewed full
  Rotation workspace fixtures at five sizes and four effective zoom widths
  (desktop-*.png, sheet0.png, sheet1.png and matrix.log). No overflow
  in the new chart or fields. Initial Electron captures timed out starting
  Vite and waiting for an Electron slot (fixtures.log, fixtures-retry.log).
- Independent SYS-ROT / PAGE-003A Android preflight on 32bddfa and
  the same APK at 390 px. From Alabama A&M day 0 changed Pissis back
  to PG 20 / SG 10. Save took about 30 seconds. Force-stop, relaunch,
  Rotation and chart retained the split with 40 per position and 200
  overall. No failed interaction or tracked edits. WebView seed warnings,
  no observed app ANR, fatal, console or request failure. See review{Before,
  Chart,Typed,Applied,Confirm,Saved2,ColdHome,Reloaded,After}-small.png,
  reviewCommands.log and reviewRuntime.log under output/rotation/final.
  No acceptance run. Reviewer stopped app and root shut down emulator
  5592. Next verify the combined build and assess save latency on a phone.
- For the combined phone check, update over a disposable dynasty, open Rotation
  → Minutes by position, tap a two-position guard, shift a few minutes
  between his slots at the same total, Apply split, Save → Commit rotation.
  Check 40 at both spots and 200 overall after a full restart. Combined
  phone, physical device and packaged desktop acceptance remain open.

- Earlier preflight in output/rotation. On 3a3f285, 48 focused rotation
  tests and desktop typecheck passed (combined.log), seven GitHub checks
  passed. On the previous working source, 340 px Chromium touch test
  caught a delayed Save guard (touch2.log). Synchronous update passed
  invalid entry, apply, pending edit, cancel and undo (touch3.log).
  Reviewed desktop Chromium fixture at five sizes and four effective
  zoom widths (matrix.log, sheet0.png and sheet1.png). Some lower rows
  were outside the captures. These predate the final chart CSS and main.
- First failing step on the integrated source was the queued APK rebuild.
  mac-queue reported 19.6 GiB free on /Users/gavin below its 20 GiB
  reserve (repack.log). Stopped without retry or cleanup. Resumed
  after storage passed at 40.4 GiB free.

- Independent SYS-ROT / PAGE-003A source review on df83ba9 + working
  changes. No reviewer edits, run IDs, processes or ports. 47 focused
  Vitest rotation tests and git diff --check passed. Review found Save
  still accepted 20 PG / 10 SG while unapplied 21 / 9 was visible. A
  secondary-only allocation also showed the primary position. Root updated
  rotation-positions.tsx, rotation-management-workspace.tsx and the phone
  navigation test to guard Save, show actual minutes and explain that
  simulated substitutions use totals. Retested above.
- Android 15 ARM64 phone preflight on df83ba9 + working changes,
  3931691fc83990117aa3a6a1a19de541eb1e7f7ff44b3c7f1e3be6a937e7b191.
  Created Alabama A&M day 0 at 390 px, opened Rotation and chose Sami
  Pissis from Minutes by position. Changed PG 28 / SG 12 to 20 / 10,
  applied, committed, force-stopped and reopened. Saw PG 20 / SG 10 and
  200 total. See output/rotation/{rotation,chart,edit,values,applied,
  confirm,saved,cold,reloaded}-small.png and android1.log. Chart digits
  wrapped. Changed flex sizing in b71bfdf. Earlier screenshots and
  checks predate the pending-edit fix and be9354f integration.

### Coaching information hierarchy

UX-001 through UX-006, IN_REVIEW. Root updated the shared renderer, design
guide, page inventory, tests and visual/packaged readiness checks. Source
824715e includes 3ec6290. Development preflight only. Local evidence in
output/hierarchy/verified, earlier attempts in output/hierarchy and
output/hierarchy/final. No acceptance manifests. All owned games closed.

- Integrated the one-step swipe navigation from df83ba9 at 38f532f.
  Retested on the signed Android 0.13.0 APK SHA-256
  2a64ad790cea884bab50f4a717f677c9a0547a7ea06a9fb5f89bc2687e6f6ecf.
  Android 15 ARM64 emulator, Alabama A&M day 0, 390 px. Scouted West
  Florida, opened DePaul from Inbox, swiped right once and returned to
  Inbox. Selected Samuel Onu in Practice and confirmed his saved 64.
  See output/hierarchy/sync/{later,inbox,next,returned,selected}.png.
  Chromium touch regression, 610 Vitest, 4 staging and 120 verification
  tests, typecheck, formatting, lint and both builds succeeded (touch.log
  and check.log). Emulator closed. Earlier visual matrix remains preflight
  on 824715e. Independent runtime and packaged checks are still pending.
- Signed Android 0.13.0, API 35 ARM64 emulator, WebView 124. APK SHA-256
  cf5d288241c3fb3b9272e74d3c2f966e6028d40e0fad8f88112a2c39eb7779be.
  Isolated Alabama A&M 2026 day 0 at 390 and 340 logical pixels. Chose
  Samuel Onu from Practice, edited Conditioning from 50 to 64, saved, forced
  a full stop and relaunched. Reselecting Samuel showed 64 and Saved
  (compare.png, savestate.png, restored-samuel.png). Opened West Florida
  from Schedule, then DePaul from Inbox. Back returned to Inbox
  (phone-west.png, phone-next.png, phone-return.png). Reviewed standings,
  polls, Program and current History at 340. Android logs contain WebView
  graphics and DNS warnings, no fatal exception or console error observed.
- Development Electron with native bindings, separate Alabama A&M save.
  Repeated the opponent switch and returned to Inbox. Keyboard player
  selection and report expansion worked. Reviewed Practice at 1280×720,
  1280×800, 1440×900, 1680×1050 and 1920×1080 plus 100/125/150/200% zoom.
  Names now fit at 125%. Team statistics withheld ranks before the first
  final. Targets restored the Nolan search after a position shortcut.
  Desktop diagnostics empty. See practice-*.png, report.png, preseason.png,
  west-florida.png, next.png, targets.png and filter.png.
- check5.log records typecheck, lint (nine existing warnings), formatting,
  610 Vitest, 4 native staging and 120 verification tests, Electron and
  Android builds. Earlier Inbox, Practice and Program fixture previews
  passed (fixtures2.log). Prior failures include a stale heading variable,
  missing responsive breakpoints, clipped phone tables and wrong Back route.
  Retested the affected flows after corrections. No rules or schema change.
- Next, independently repeat the changed controls on a packaged build and
  device, including populated and archived seasons, stress data, recovery,
  keyboard and reduced motion. The full visual and persistence matrices and
  the saved-game Play blocker remain open.

- Independent source review of 6b0b281 against 24d2209 (merge base 1b270af).
  Inspected the Git diff, renderer, styles and verification scripts. No
  reviewer edits, builds, games, ports or evidence run IDs. First failure
  by inspection was an incomplete draft comparison in Practice. The review
  also found lost Targets filters after using position shortcuts, clipped
  phone team stats, missing affiliation in Scores, a stale opponent after
  visiting a later game in Schedule, and obsolete Finance and Recruiting
  readiness checks. Root addressed these in d194a5a and followed up
  on the device findings above. Independent runtime reproduction is outstanding.

### Swipe back before opening the menu

UX-004 follow-up IN_REVIEW on e72169e after integrating 3ec6290.
Root corrected hidden group handling in phone-navigation.tsx and
rotation-management-workspace.tsx and added the actual Rotation editor
to the touch regression. Development preflight under output/back/final.

- Signed APK 0.13.0 SHA-256
  8342ca4a92d3d44cddff9d5665694cbb49d9b1f005d11e70d7deb6f15ceeaf8e.
  Android 15 ARM64, restored Alabama A&M day 0, 390 px. Created an
  unfinished Second unit group, switched to Minutes, opened Sami Pissis.
  Swipe closed his editor. Next swipe restored the named group and both
  selections. Further swipes canceled the visible draft and returned to
  Roster. See named, expanded, folded, restored, canceled and back-roster
  PNGs and commands.log.
- One Android input timeout during James Graham III profile loading.
  See stall.log, trace.txt, profile, from-player, back-home, root-menu,
  waited and retry-* PNGs. WebView native wait and elevated I/O pressure
  at capture. Cause unconfirmed. After cold relaunch swipes returned to
  Roster, Home and Menu. Repeated profile navigation from Rotation and
  at 340 px without another timeout. See loaded, player-roster,
  roster-home, home-menu, second-* and narrow-* PNGs. Emulator closed.
- 22 focused tests, typecheck and lint passed with existing warnings in
  tests.log. Chromium regression now fills the group name, checks both
  steps and cancels the visible draft. Initial locator matched two Minutes
  buttons. Renamed the dummy button and passed in gesture2.log. Reviewed
  Electron exhibition screenshots across five sizes and 100–200% zoom,
  Enter opened Menu at 200%. Standalone CSP warning, no failed requests.
  Rotation fixture passed. See desktop-*, desktop.log and fixture.log.
  Electron closed.

Independent swipe_check on e72169e, same APK digest, mac-queue game
with final/reviewer/phone.sh exited 0. At 390 px swiped above Sami's
bar to close his minutes, swiped again to restore BlueLine and both
players, then canceled the visible group. See final/reviewer/{expanded,
after-one,after-two,cancelled}.png and logcat.log. System JavaBinder
exception and WebView seed warning. No game ANR or crash. No tracked
reviewer edits. Emulator 5596 closed. Next for UX-004 is to check the
profile loading stall on hardware and verify the packaged desktop app.

Earlier preflight on c682b7e from 24d2209. Root updated
phone-navigation.tsx, scripts/phone-navigation.test.mjs, the phone menu
inventory and Android guide. This supersedes PR 27's direct swipe to Menu.
Development preflight under output/back. No acceptance manifests.

- Android 15 ARM64 emulator, signed APK 0.13.0 SHA-256
  212773df899f08371d73ee81adc834a2ed6f2e5dbb89467cf4061b48ec46b06f.
  Restored Alabama A&M day 0. At 390 px a short swipe left James Graham
  III's profile open. Full swipes returned to Roster, then Home, then
  opened Menu. From Roster opened Rotation and expanded Sami Pissis.
  Swiping closed his editor, then returned to Roster. Tapping Menu still
  opened it directly and Android Back dismissed it. See profile, short,
  back-roster, back-home, root-menu, expanded, folded, prior and direct PNGs.
- At 340 px swiped out of the sort wheel, then opened Nolan Parker and
  Pitch. Swiped back to Parker, board with all 100 points, Home and Menu.
  Cold launch from Schedule restored Home with a fresh history. See
  wheel-back, pitch, player-back, board-back, home340, menu340, cold and
  cold-menu PNGs and commands.log. Two WebView seed errors in logcat.log,
  no game ANR or crash. Emulator 5596 closed.
- Chromium touch regression, 22 focused tests, desktop typecheck and
  lint passed with unrelated lint warnings. See gesture.log, focused.log,
  tests.log and lint.log. Electron exhibition render matched the previous
  eight captures at five sizes and 100–200% zoom. Enter opened Menu at
  200%. Standalone harness CSP warning in desktop.log. Reviewed desktop-*
  and Dashboard and My Team 1280×800 fixtures from npm run pr:screenshots
  (fixtures.log). Electron closed.

- Independent swipe_check reproduced both back paths on c682b7e and
  found a defect. Groups → Add group → Minutes → expand Sami Pissis,
  then swipe above his bar. The hidden group draft closed instead of
  his minutes. See reviewer/{editing,minutes,expanded,after-one}.png.
  Same APK, mac-queue game with reviewer/phone.sh exited 0. Emulator
  closed. WebView seed and cache errors, no game ANR. No reviewer edits.
  Fixed on e72169e as recorded above.

### Recruiting target activity

REC-002, REC-003 and PAGE-004 IN_REVIEW. Root owns option 4.4 with
an expandable race, quick decisions and full profile. Scope includes
phone and desktop boards, activity filters, the board query contract
and native filtering before pagination. No migration or simulation change.

Development preflight on 3038531 based on be9354f, under output/pursuit.
No certification run or acceptance manifest.

- PhoneRecruiting now expands one target at a time. PhoneDecisions shares
  eligibility and saves with Full profile. RecruitingRace includes our
  school outside the top five. RecruitingActivity and ActionSlots show
  history. The desktop inspector opens from the entire row. See the
  recruiting renderer files, phone-navigation test, contracts and
  sim-bindings recruiting.rs, Android README and page-purpose-ia.
- 24 recruiting and 27 contract tests passed (focused5 and contracts logs).
  Typecheck, formatting and lint passed with warnings (types7, format,
  lint3). Electron build and native loader staging succeeded. Five native
  tests initially passed. A new test request ID failed validation
  (native-tests.log). Lowercased it and added week reset assertions.
- All six native recruiting tests passed on rerun, including the weekly
  filter reset and offers without spending points (native2.log).
- Independent preflight REC-002, REC-003, PAGE-004 on 3038531 under
  output/pursuit/review (hashes.log, second.log, 14-scheduled.png).
  Electron main 4248a07b, native e743f25b. Queued game, isolated Akron
  save at 390 and 340 × 812. After initial startup locator timeout,
  reviewer confirmed Gabe King #79, race, scout, pitch, profile return,
  100 → 85 points, both filters and W1 visit. No page, request or console
  errors. Playwright failed to launch on restart, SSD then at 19.7 GiB.
  No tracked reviewer changes or remaining reviewer processes or ports.
  Next independently relaunch and check persisted decisions and offer.
- Android 0.13.0 built (SHA-256
  1564e29fc5469d98d2d4c2ff8998321dd345ba1c351c79ac49f5a56f25e12483).
  API 35 Pursuit emulator, isolated Alabama save, queued android.sh,
  commands.log, logcat.log. Dismissed Quickstep launcher ANR on boot.
  At 390 dp Jay Garcia #64 opened with five schools (race.png).
  Scout, 10-point pitch, W1 visit and $994k offer saved. Full profile,
  Android Back to race and Back to rows (offered, deep, returned, list).
  After force-stop and launch the same player retained all four actions,
  15 points, 85 left and the offer reserve. Worked on and Spent this week
  each returned one prospect (persist, workedMobile, weeklyNarrow).
  At 340 dp advanced to W1. Weekly spend cleared, Worked on retained Jay
  with a due visit, and completing the visit changed the mark to Visited
  (resetWeekly, resetWorked, completedReady). Emulator and port 5598 closed.
- The Android formatter kept .00 and split the K onto its own line at
  340 dp (raceNarrow). Set minimumFractionDigits to zero and give pitch
  and visit more room. 24 recruiting tests passed including the compact
  regression (focused6.log). The screenshots above predate this change.
  Next rebuild the APK, recheck the narrow board, run the swipe regression,
  desktop matrix and independent verification. No formal acceptance claim.
- Rebuild of 42726db blocked at queue admission. mac-queue build for
  apps/android/build.sh stopped after automatic cleanup at 19.9 GiB
  free on the SSD, below the 20 GiB reserve (package-queue.log).
  No game, port or build was left running at that stop.

#### Recruiting activity recheck

REC-002, REC-003 and PAGE-004 remain IN_REVIEW. Local diagnostics under
output/pursuit/final, separate from combined phone delivery and certification.

- Storage passed at 40.4 GiB. Queued apps/android/build.sh rebuilt
  0.13.0 on a3d4986 using the unchanged native library. SHA-256
  cf1e9ad3449ce949a71302d19a059174ce9953c6906530e932a8e6f2f7b97504
  (hashes.log). Queued final/android.sh updated the same API 35 Pursuit
  emulator in place. Quickstep and Permission Controller ANRs at boot,
  no game ANR in logcat.log. Emulator closed, port 5598 released.
- Alabama Day 7 retained Jay Garcia's scout, W0 pitch, completed visit
  and $994K offer in one line at 340 dp (board340, narrowRace). Opened
  his full profile and returned. Switching to Micah Bennett closed Jay.
  Scouted Micah for 5. At 390 dp Alabama appeared at its actual #7
  below five leaders for Jackson Rodriguez (outsideFive). Force-stop
  and relaunch retained 95 points left, two Worked on, only Micah in
  Spent this week (afterReload, worked, weekly). See commands.log.
- Independent REC-002, REC-003, PAGE-004 recheck under final/review
  (first, second and relaunch logs, run-xOJpYh, run-K0yk3I). No tracked
  reviewer changes. a3d4986 main d50b60e2, renderer db2fd3d6, native
  e743f25b. Initial 30s window timeout, retry allowed 40s for recovery.
  Queued retry.cjs separately per Electron process with 340 × 812 touch.
  Akron #79 Gabe King retained a scout, 15 points, pitch and W1 visit.
  Both filters returned only him. Confirmed a $938K starter offer,
  $5,588,750 → $4,650,750. After relaunch, four marks on one line, a
  3,819 lead, Wing stopper, 24–34 minutes and return to the same race.
  No page, console or request errors on successful runs. Reviewer exited,
  no ports. Next independently check the combined Android build.
- Integrated e24d74e, keeping rival, stage, signing context, alternatives
  and race tests alongside quick decisions and the activity query. Final
  renderer a0a537e, 8b3eefdc, main 5e7d0d9e and native e743f25b under
  final/final-hashes.log. With the saved Akron dynasty, queued Electron
  combined.cjs at 340 and 390 showed all four marks, the same expanded
  player on Back and the filtered PG class via Find other. See final.log
  and desk-9ngg63. Checked desktop 1280×720, 1280×800, 1440×900,
  1680×1050 and 1920×1080 and 100–200% zoom. Fixed stale height on
  crossing phone width. At 200% tapped the responsive row. No page,
  console or request errors in the final run. Earlier desk runs retained
  for appointment locator, zoom and viewport retries.
- Queued phone navigation regression passed (gesture3). 48 renderer tests
  including the race, 27 contract tests, format, lint with warnings and
  typecheck passed (integration3, contracts2, format4, lint4, types5).
  Initial fixture timed out in the queue, then expected the retired Top
  schools label. Updated visual-capture-fixture.ts to assert all three
  fixture schools and our row. Queued pr:screenshots for recruiting passed
  (fixture4). No active processes or ports for this work. Next review
  the PR and check the integrated rival and alternatives flow on Android.
- PR #38 head 79f1dff with main f991a9d. Resolved the shared phone
  navigation test by keeping real recruit selection and recap section
  state. Queued Chromium phone-navigation.test.mjs passed, including
  swipes from pitch, profile, expanded row and recap. All 48 focused
  tests, formatting, lint with warnings and typecheck passed under
  output/pursuit/swipe-merge. No game or port left running. Next check
  the merged-head CI and include the swipe flow in combined Android review.
- Combined phone update checklist: in Targets expand a row, compare rank
  and score, scout and pitch. Review a visit and NIL offer. Open Full
  profile and go Back twice. Reopen after quitting and compare both
  activity filters, then check weekly reset and visit completion.
  Physical device, combined build and formal acceptance remain open.

### Swipe right to open the dynasty menu

UX-004 swipe follow-up IN_REVIEW on e2e9ced. Root updated phone-navigation.tsx,
scripts/phone-navigation.test.mjs, the phone menu inventory and Android guide.
Development preflight under output/swipe. No acceptance manifests.

- PR 27 integrated the wheel selector CSS from 1b270af at 98d3b54.
  Both Chromium touch regressions, the 12 focused tests and desktop
  typecheck passed after integration. See sync-gestures.log and
  sync-tests.log. Android and Electron captures below cover e2e9ced.
- Signed 0.13.0 Android 15 ARM64 emulator, APK SHA-256
  b321883529844d33caf125b13ae35364530ae663647f35a7dff6db9217ee4c18.
  Created Alabama A&M day 0. At 390 px a swipe opened Menu on Home.
  Chose Roster, tried a short swipe, opened Menu with a full swipe from
  a player row and returned with Android Back. Roster, short and back
  PNGs match byte for byte. On Rotation a full drag on Devin Brown's
  name changed his draft from 12 to 40 minutes. Undid it. A swipe above
  the bars opened Menu. See commands.log and menu-{home,roster,rotation},
  minutes PNGs. At 340 px, Back preserved the scrolled Recruiting list.
  Panned the Standings table and swiped it back. The next swipe opened
  Menu. Forced a cold launch and swiped again on Home. See scrolled340,
  menu340, back340, table340, tableback340, menu-standings, relaunch and
  relaunched-menu PNGs. Emulator 5596 closed. Initial launcher ANR and
  WebView graphics and seed warnings in logcat.log, no game ANR. First
  build used an SDK without the NDK. Default native.sh passed in build2.log.
- Chromium touch test passed including vertical scroll, multi-touch,
  cancellation, dialogs and button fallback. 12 focused Vitest cases,
  desktop typecheck and lint passed with unrelated lint warnings. See
  gesture.log, tests.log and lint.log. Electron fixture previews passed
  for Home and Schedule in fixtures.log. Reviewed the isolated Electron
  exhibition renderer at all five sizes and zoom through 200%. Native
  key simulation missed the hidden window. Chromium Enter opened Menu
  at 200% with Close focused. See desktop-*.png and keyboard/test.log,
  keyboard/desktop-1280-800-2.png. Standalone harness CSP warning. Closed.
- Independent swipe_check source review on e2e9ced and git diff --check
  found no blocker. Same APK digest, mac-queue game with reviewer/phone.sh
  exited 0. At 390 px a 316 physical pixel swipe stayed on Home, 561
  opened Menu. Chose Schedule and swiped over a game row. Android Back
  returned to Schedule. At 340 px repeated with Close. See reviewer/
  home-short, home-menu, schedule, schedule-menu, back, narrow and closed
  PNGs. Quickstep ANR and WebView seed and cache errors in reviewer/logcat.log.
  No game ANR or crash. No tracked reviewer edits. Emulator closed.
  Next for UX-004 is physical phone and packaged desktop verification.

### Accent color

UX-003 and PAGE-008A accent preference follow-up IN_REVIEW on a37e8dc.
Root updated coach preferences, Game tab, shared palette, phone layout,
Settings heading and fixture, Android preference bridge, tests and guides.
Development evidence under output/accent. No acceptance manifests.

- Signed Android 0.13.0, Android 15 ARM64 emulator, APK SHA-256
  0654bd8d4877b3ce4c4fcd3a9e03389972e39a57bbdc32aeacbca89143b391c4.
  Restored Alabama A&M day 0. At 390 px, tapped all six vivid presets in
  Settings → Game. Cold launch after selecting red restored red on Home.
  At 340 px the initial scripted entry had only painted two digits when
  killed. Repeated with the full #43D8CF visible and confirmed it on Home
  after force-stop. Reset restored #FF7400. See vibrant-orange, vivid-*,
  logcat-vivid.log and vibrant.log. WebView logged cache and seed errors.
  Earlier 5dea17f checks include dark, invalid, neutral and keyboard states.
- Initial cca0e5b Android preflight lost a change on force-stop within
  half a second. e3c6db4 commits coach preferences per profile on Android
  and reads older WebView settings until first write. No dynasty DB change.
  Updated Settings heading and narrowed phone tab gaps. Earlier visuals
  are historical after the brighter palette request.
- 60 focused tests and desktop types passed, lint has unrelated warnings.
  See vivid-tests.log. All six presets stayed unchanged above 4.5:1 on
  #292929. See vibrant-samples.log and contrast-final.log for a separate
  140,608-color sample.

- Static preflight by accent_review at f683cc1. No files changed, processes,
  ports, runtime evidence or acceptance runs. Source inspection, rg and
  git diff --check found that #CECECE matched inactive tab text. Root
  reduced inactive weight to 500 in settings-workspace.css. Checked neutral
  gray on Android. The white wheel choice stayed anchored at the field.
- Independent Android preflight by accent_review on the same a37e8dc APK.
  Queued review/android.sh and adb touch input at 340 px on Alabama A&M day 0.
  At 200ms blue #329EFF was visible. Force-stop and cold launch retained it
  on Home and Settings. Repeated with #EF74DA and Reset to #FF7400.
  An incomplete five-digit entry correctly kept blue. See review/bright-*
  PNGs, commands.log, logcat.log and emu.log. Earlier zero-delay force-stop
  on 5dea17f had no visible tap confirmation. WebView seed/cache, DNS and
  graphics warnings. No tracked edits or open processes. Emulator 5616
  closed. Next check on physical hardware.
- Electron 43 development runtime with staged native bindings and a new
  Abilene Christian save. Keyboard Home opened Game from Save & Recovery.
  Exercised six swatches, invalid input, black, #CECECE (700 vs 500),
  #43D8CF across tabs and full quit/relaunch, then Reset. No console,
  request or page errors in desktop3.log. See electron-kLX5l7 for states.
  Earlier harness read color before paint and omitted the native path.
  Corrected both. The Mac capped window height at 1018 and scaled captures
  cropped zoomed views. Reviewed layout-f7DkVL with Electron viewport
  emulation at all five sizes and 100/125/150/200%, including scrolled
  fields at 1280x720 and 1280x800. No horizontal overflow in layout.log.
  Two single-fixture captures timed out in the queue. Both Settings
  fixtures then passed together in fixtures-both.log. Electron closed.
  Physical phone, packaged desktop and formal certification remain open.

### Private Android updates

REL-006 supporting work IN_REVIEW after integrating b7c79a2 with 64ccf30. Owner
root, independent workflow review play_review. The full release gate
stays TODO. No certification manifests. Development evidence in output/play.

- Kept main’s Android 0.14.0 (16) and the Play target SDK 36. The bundle
  script rejects codes at or below the sideload APK code. The first-upload
  example uses 20 to exceed local diagnostics through 19. Manifest checks,
  ten version cases, workflow policy and 11 publisher and workflow tests
  passed. See manifest/version.log and manifest/tests.log. The storage
  access probe stalled in file open. Stopped that probe and preserved
  manifest/storage-sample.txt. No build, runtime session, phone handoff or
  Play upload. Next confirm mac-queue storage succeeds before the combined
  upgrade and relaunch checks. Human release review remains pending.

- Resolved the navigation guide conflict. Programs remains in League and
  What’s new follows Settings on Android. Reviewed programs/menu390,
  menu340, notes390 and notes340 PNGs from a Chromium Roster fixture
  with a simulated Android bridge. Tapped through the menu and closed
  the notes at 390 and 340 px. The swipe regression, 14 renderer tests,
  11 workflow and publisher tests, typecheck, build and lint passed.
  See programs/{preview,gestures,renderer,validation}.log. Browsers closed.
  macOS still blocks the shared emulator library. No Android build or
  delivery for this documentation merge. Check the combined menu, swipe,
  upgrade and offline relaunch on the next Android build after SDK access
  is restored. Human release review is pending.

- Integrated draggable navigation and the phone update batching rule.
  The menu test targets the menu dialog separately from What’s new.
  On a 340 px Chromium touch viewport, an 84 px drag kept the notes
  open and 85 px dismissed them to Roster. See drag/gestures.log.
  The Play workflow now requires a manual request for a specific main
  SHA and checks its push verification before building. A merge alone
  cannot start a Play build. Publishing remains off. Human review must
  cover the revised trigger. See drag/validation.log and actionlint.log
  for policy, lint, formatting, 11 publisher and workflow tests and
  simulated verification results. Only success allowed the build.
  The 14 renderer tests passed. Rebuilt stale contract declarations
  for scoringPlays before repeating the renderer typecheck successfully.
  See drag/package.log and rebuilt.log.
- Diagnostic 0.14.0 (19) AAB SHA-256
  f6f2504c2721c2d3b10e230cfe1b7100a77c838576c8262c57de5605f2997f82.
  Bundle, upload signature, device split signers and 16 KB alignment
  passed. No delivery or checkpoint change. The emulator could not
  initialize graphics as CBBWork unmounted. Stopped, reported and
  confirmed storage recovered with mac-queue storage. On retry macOS
  blocked libandroid-emu-metrics.dylib in the shared SDK. Both attempts
  stopped before install. See drag/{20261213-102821,20261213-102933}/boot.log.
  No emulator left running. Next restore SDK access, install the retained
  drag-phone splits over 18 on PlayUpdate, check the saved dynasty and
  quarter-screen swipe from What’s new, then relaunch offline.
- Chromium preview with a simulated Android bridge and built CSS.
  Reviewed drag/menu390, notes390 and narrow340 PNGs. Text fit on both
  widths. Kept the tiled capture after resize, the timed-out retry and
  the mid-transition menu locally. A fresh 340 px viewport rendered
  the notes once. See drag/preview.log, narrow.log and compact.log.
  Browser closed. Physical phone and updated Android preflight remain open.

- Resolved the phone navigation conflict by keeping the release notes
  dialog and main’s one-step Back gesture. Updated the gesture instructions.
  Built signed 0.14.0 (18), AAB SHA-256
  15579eddee6a0666d0c7409a8c0e0da780a36052e43632b05090ba291a3c8769.
  Android 15 ARM64 emulator in airplane mode, same signer over build 17.
  Cold launch retained Alabama A&M day 168, the blue accent, the 57–88
  DePaul result and West Florida next. Opened What’s new from that recap.
  Three right swipes returned to the recap, then Home, then opened Menu.
  Reviewed notes18, dismissed, home, opened and small18 at 390 and 340
  logical px in swipe/20261213-091412. See upgrade.log and logcat.log.
  WebView seed and cache errors, no game ANR or fatal exception. First
  attempt launched before Android storage unlocked (swipe/20261213-091035).
  Confirmed unlock manually on retry and closed emulator 5618 after capture.
  In swipe/tests.log, package.log and bundle.log, 11 publisher and workflow
  tests, 14 renderer tests, typecheck, policy, signature, bundle validation
  and 16 KB alignment passed. The Chromium touch regression also
  dismissed What’s new without leaving Roster (swipe/gestures.log).

- Integrated the accent settings change from main. Only this ledger
  conflicted. Preserved both entries. Built and verified signed 0.14.0
  (17), AAB SHA-256 96d04cca30ee88f174db5930de2c4725b7313dae49ffe33b66a7987a70225a06.
  On the Android 15 ARM64 emulator, installed both splits over build 16
  offline. Alabama A&M retained day 168, the 57–88 DePaul result and
  West Florida next. Chose blue in Game settings, force-stopped and
  relaunched. Home and What’s new retained blue. Reviewed stable,
  relaunched, notes17 and notes17-small at 390 and 340 logical px in
  integration/20261213-085654. Emulator 5618 closed. Launcher and
  permission controller hangs at boot, WebView seed and cache errors,
  no game ANR or fatal exception. See upgrade.log and logcat.log.
  In integration/tests.log and package.log, 14 renderer and 11 workflow
  and publisher tests, renderer typecheck, bundle signature and alignment
  checks passed. Focused lint clean. Prior export comparison below is
  specific to the original build 15 to 16 upgrade.

- Android 15 ARM64 emulator 5618 in airplane mode. Created an Alabama A&M
  program on 0.13.0 (15), advanced to DePaul, played Instant and exported
  the dynasty. Installed both locally generated device splits over the
  original data with the same app certificate. Opened Menu → What’s new,
  dismissed with Android Back, force-stopped and cold launched 0.14.0
  (16). Same day 168, 0–1, West Florida next. Exported again, opened the
  saved 57–88 loss and checked Graham’s 23 points and eight rebounds.
  Close returned to the recap at 340 px. Reviewed 20261213-083908/
  before, updated, menu, whats-new, notes340, closed and recap PNGs.
  Both exports passed SQLite integrity and foreign key checks and were
  byte-identical, SHA-256 458dd7ac9f1d1d85e688d2cd8bff7e9c997651f4bd2146f50e215a1bb90cbfcc.
  See compare.log and upgrade.log. Emulator closed. Logcat recorded
  system phone, setup and calendar hangs on boot and WebView seed errors,
  no game ANR, fatal exception or console error.
- AAB SHA-256 2953b456433dc3c2e3d6fa71f3d85037b0c6934c97acfb8d2c309140451b1677.
  Bundletool validation, strict upload signature, app certificate
  comparisons and 16 KB alignment checks passed. See bundle.log and
  package.log. Actionlint, workflow policy, 11 workflow and publisher
  tests, eight renderer tests, typecheck, focused lint and Chromium
  menu swipe passed. See validate.log and swipe.log. npm audit reported
  13 moderate advisories, none high. Desktop does not expose this action.
- The GitHub play-internal environment is main-only. It has the separate
  upload credentials. Publishing is off. Next complete Play registration,
  renew Cloud authentication (sign-in timed out), import the existing
  app identity through Play App Signing and verify the first internal
  test on the owner's phone. Human release review, live publishing,
  independent device verification and the broader visual matrix remain
  open. See [setup](../apps/android/PLAY.md).

- play_review, REL-006, read-only preflight on 1b270af plus working tree.
  First failure in publish.mjs and the mocked Play tests. The documented
  internal track identifier is qa. Verify the existing track before upload
  and cover both known responses. Narrow unsigned policy wording in testing
  and release-matrix to the desktop workflow. No reviewer processes,
  ports or evidence runs. Review also reproduced four missed workflow
  mutations. Root changed workflow-policy.mjs to parse job guards,
  permissions and freshness checks and added regression coverage.
  Reviewer digest 6a1bffd6c9b44624e1ae2804cb20a0618750d9b4efe2eb2a0d88e9a55ccc890f.
  Reviewer reproduced 11 offline tests, npm run ci:check, shell syntax
  and git diff --check. Root reran all six policy tests including those
  mutations successfully. Subsequent device preflight recorded above.

### In-place wheel selectors

UX-003 and UX-006 blur refinement IN_REVIEW on b6da50f. Root changed
only wheel-select.css in the renderer. Local development evidence in
output/soft, no acceptance runs.

- Signed 0.13.0 Android 15 ARM64 emulator, APK SHA-256
  7ea50416ee5a9e7dedb394b194327178a5b04e43c77dc25d6546e7c89cec18d0.
  Alabama A&M day 0 restored. At 390 px, opened Priority in Recruiting,
  swiped beside it through School rank to Best chance and canceled with
  Back. Applying Recommended returned seven. At 340 px canceled a preview
  over helper text, then held and dragged to We lead for four. Compared
  open390, sort390, best390, settled390, best340 and held340 PNGs with
  the earlier output/anchor/second390.png. Labels stayed sharp, with less
  blur over the position row and separators. One WebView seed warning,
  no game ANR in logcat.log. Emulator 5594 closed.
- Electron dev with native bindings on another saved Alabama A&M dynasty.
  Verified side drag, Escape, SF typeahead, held drag to SG and keyboard
  End. Reviewed verified/updated-*.png across five desktop sizes and
  100–200% zoom. Both masks computed to 3px and 140ms. The initial
  harness expected literal zero for reduced motion. Confirmed the shared
  0.01ms rule in styles.css and reran with that limit. No page, console
  or request errors in verified/desktop.log. Electron closed.
- Renderer typecheck, 33 focused tests and the Chromium touch regression
  passed. See focused.log and gestures.log. The first Recruiting fixture
  timed out on Vite startup. The retry passed in verified/fixture.log.
- Independent review by soft_review on b6da50f. Source inspection and
  git diff --check clean. Same installed APK verified, Android 15 at
  390 px. Restored Alabama A&M day 0. Priority to Best chance via side
  swipe showed clearer positions and prospect stars. Back restored
  Priority and 36 prospects. No selector issue or game ANR. WebView
  logged one seed and four cache errors. See reviewer/{current,recruiting,
  open,middle,cancel}.png, emulator.log and logcat.log. Queued phone.sh
  exited 0, emulator 5594 closed. No tracked edits or open processes.
  Next verify on physical hardware and packaged desktop for the UX gate.

UX-003 and UX-006 follow-up IN_REVIEW. Root updated wheel-select.ts,
wheel-select.css, the Chromium gesture test and the single-choice inventory
on b5449db. cfa06a3 extends Android's 4px internal text inset to Electron.
Development preflight under output/anchor. No acceptance manifests.

- Android 15 ARM64 emulator, signed APK 0.13.0 on b5449db, SHA-256
  9a8579f1bd33bae0cf9c9d06f821793ec10afd6388ebf3d80b49101577efa8c2.
  Cold launch restored Alabama A&M day 0. In Recruiting at 390 px, opening
  Priority preserved its text origin. Two swipes beside it previewed
  Points spent then Best chance. Outside tap kept Priority. Held the status
  field and dragged to We lead for four prospects. At 340 px, a swipe on
  the other side previewed Recommended. Tapping it returned seven prospects.
  See before390, open390, beside390, second390, canceled390, held390,
  before340, beside340 and chosen340 PNGs. Emulator 5594 closed. Logcat
  recorded system service ANRs and WebView seed and cache errors during
  startup, no game ANR or selector errors. Earlier apk.log build moved
  text 4px on open. Compare board-check and opened-check to the corrected
  before390-check and open390-check. See build2.log and final-logcat.log.
- cfa06a3 passed the Chromium touch regression at 340 px, 33 focused
  tests, renderer build and typecheck, and lint with unrelated warnings.
  See gestures3.log and final/tests.log. Rebuilding the workspace contracts
  resolved stale ranking declarations in the first local typecheck.
  The Chromium fixture now puts its event output below the field to
  prevent test logging from moving it after a change.
- Electron dev runtime with native bindings restored Alabama A&M day 0
  on cfa06a3. The Recruiting field and preview centers matched within
  0.01px during an off-field drag. Escape canceled, typing accepted SF,
  and a held mouse drag applied SG. The first keyboard capture was still
  loading. Waiting for SG confirmed End previewed C under reduced motion.
  Reviewed final/updated-*.png at all five desktop sizes and zoom through
  200%, final/verified-keyboard.png and desktop-{closed,open}-check.png
  under final. No console, page or request errors in final/desktop.log
  or final/confirmed.log. Electron closed. The first fixture startup
  timed out. The Recruiting retry passed, see final/fixture.log.

Independent review by anchor_check on b5449db, source inspection and
git diff --check clean. No edits, acceptance runs, runtime or ports.
No blocking gesture defect. Independent Android preflight then used
mac-queue game with output/anchor/reviewer/phone.sh, exit 0. Verified
the installed APK matched 9a8579f1 above. At 390 px Any status stayed at
x49 on open. Swiping opposite previewed We lead, outside tap kept 36,
repeating and accepting showed four led by Xavier Banks. Dragging
diagonally out on hold reset to Any status and 36. At 340 px Back
canceled NIL ask to Priority. One WebView seed warning, no game ANR or
crash. See reviewer/{open,beside,cancel,apply,hold,narrow-sort,narrow-back}.png,
logcat.log and emulator.log. Emulator 5594 closed. No tracked edits.
This covers b5449db only. Physical device and packaged desktop remain
the next shared gate.

UX-003 and UX-006 selector interaction subset IN_REVIEW. Root integrated
wheel-select.ts, CSS, main.tsx, tests and the Single-choice boxes inventory
on 1a9d38b with 96fbc7a. Development preflight only, no acceptance runs.
Local evidence below is under output/wheel unless noted.

- PR 23 sync with 9ea6387 retained both histories. Only this ledger
  conflicted. Renderer typecheck, 40 focused tests including Rotation
  and the Chromium touch regression passed after integration. No open
  processes. Earlier Android and Electron runs describe 1a9d38b only.

- Signed 0.13.0 Android 15 ARM64 emulator, APK SHA-256
  4149cf4856b51114f0560043a9f0319872bc269dcbba477e833766f4749dc004.
  Cold launch restored Alabama A&M, day 0. At 390 px, Recruiting sort
  opened on Priority. Two swipes previewed Best chance. Back canceled.
  Hold and drag applied Est. overall. Tapping NIL ask put Omari Hayes
  first. At 340 px, swiped status and tapped outside to cancel. Held
  the pool field to select JUCO, then tapped Transfer. Nine results for
  each, with different players. Reviewed sort-390.png, sort-hold.png,
  sort-ask.png, status-choice.png, pool-340.png and merged-transfer.png.
  One WebView seed signature error in integrated-phone.log, no ANR.
  Emulator 5594 closed.
- Electron with development bindings on another Alabama A&M save.
  Restored day 0, canceled mouse wheel preview with Escape, typed SF
  and accepted it with Enter. Dragged to SG. Reviewed updated-*.png at
  1280×720, 1280×800, 1440×900, 1680×1050, 1920×1080 and zoom
  100/125/150/200%, including keyboard End with reduced motion.
  No console, page or request errors in updated.log. Electron closed.
  Typecheck, 497 Vitest tests with two workers and Recruiting fixture
  passed. First fixture timed out waiting for a slot, retry succeeded.
  See updated-tests.log, new-fixture*.log and output/pr-screenshots.
- Independent read-only review by wheel_review on 2f6c545 plus wheel TS
  2563fd63, CSS 24302d9b, tests aeb49c2e and entry b2b9b94b. Source
  inspection and git diff --check, no edits, runtime or ports. Found a
  first swipe could commit, long bold labels could shift the wheel,
  opening animated from zero and drag could overshoot disabled ends.
  Fixed all four. A synthetic click also closed a just-opened wheel.
  The Chromium gesture regression passed at 340 px after the fixes.
- Independent Android preflight by wheel_phone on 79513d3, APK baf0eb9c.
  No edits or open processes. On the earlier Recruiting design, cold
  launch at 390 px restored Alabama A&M. Two swipes previewed PG then SF.
  Back kept all 36. A 1250 ms drag applied SG, seven guards led by Rashad
  James. Tapping SF showed seven small forwards led by Rashad Reed. No
  selector failure or ANR. One Chromium seed signature and four cache
  errors. See review-*.png and review-logcat.log. Emulator exited 0.
- Historical failures on 79513d3 included package service failure, an
  Android input timeout creating the dynasty before opening a selector
  and a desktop launch without the binding path. Retried with streamed
  install and the staged development binding. See android-anr.log and
  phone-final.log. The width fix in 51008a5 stopped a fractional label
  width from forcing two-line spacing. The merged run above supersedes
  earlier screenshots and the clipped zoom captures.

- Independent integrated Android preflight by wheel_phone, 1a9d38b,
  APK 4149cf48 above, 390 px. Restored Alabama A&M day 0. Swiped
  Recommended and Open only through the original status line. Back
  restored Any status and 36. Held and dragged to We lead, four prospects
  headed by Xavier Banks. No selector failure, ANR, crash or source edits.
  One WebView seed signature error. See verified-{ready,board,open,swipe1,
  swipe2,cancel,hold}.png and verified-{logcat,emulator}.log. Emulator
  5594 closed, exit 0. No open sessions or ports. Next repeat on a physical
  phone and packaged desktop for the shared UX gate.

### Notched rotation progress bars

SYS-ROT and PAGE-003A remain IN_REVIEW after integrating 96fbc7a at
2e7fe3a. Both status histories retained. The shared theme changed the
tabs. The gesture and minute rules are unchanged. Preflight only.

- Android 15 ARM64, signed 0.13.0 APK SHA-256
  0b4dff6c8f4c5fb81d24b2ebbd30fc2e8f50b5a342299bc9f18c161282204480.
  Updated the saved Alabama A&M Day 0 dynasty. At 390×812 the orange
  Minutes tab and rounded bars shared the screen. Dragged Sami Pissis
  from 23 to 28, scrolled to Bilal Abdur-Rahman at 12, then used Undo.
  At 340×812 dragged to 19, tapped for exact entry, saved and confirmed
  the 200-minute receipt. See output/slide/sync21-{rotation,slide,bench,
  narrow,left,editor,confirm,saved}-sm.png. Android services reported
  ANRs and Chromium logged a seed error. No game ANR or fatal exception.
  Typecheck, lint (warnings) and 72 focused tests passed. Logs in
  output/sync21/{build,types,lint,diagnostics}.log.
- Independent cold start at 340×812 on the same 2e7fe3a APK, Alabama
  A&M. Confirmed 19/21 and 200 total. Dragging to 26, Undo and scrolling
  all worked. Verified orange selection and five-minute marks. See
  output/slide/sync21review{Home,Start,Drag,Undo,Bench}-sm.png and
  sync21review.log. Debugger, Chromium seed and EGL errors, no interaction
  failure. No source edits or acceptance run. Reviewer stopped the app.
- Root closed emulator 5588. Electron pr:screenshots passed at 1024 and
  1680. Reviewed the five desktop sizes at four effective zoom widths.
  The sticky toolbar still overlaps a scrolled heading at 200% on 1280.
  See output/sync21/{fixture.log,matrix.log,sheet0.png,sheet1.png}.
  No remaining test processes or ports. Next verify on physical hardware
  and complete independent packaged acceptance.

SYS-ROT and PAGE-003A phone row revision IN_REVIEW. Preflight only.
The user requested all player details inside one rounded progress bar.
The prior visuals are historical. Updated the Rotation control inventory.

- Android 15 ARM64 emulator, signed APK 0.13.0 on d85df54, SHA-256
  9ec1cb9abd1ccf6a38db721290ae582e050bde999606bbc89d1c9f6b55a75c78.
  Home → Rotation on Alabama A&M Day 0 showed Sami Pissis at 30.
  Held the name and slid left to 23. The fill ended between the fourth
  and fifth notches. Auto-balance gave Bilal Abdur-Rahman seven more
  minutes for 17. Scrolled over the bars to check bench and reserves.
  Switched from 390×812 to 340×812, tapped for exact entry and swaps,
  closed the editor and confirmed Save → Commit rotation. The receipt
  showed 200 and all positions covered.
- See output/slide/rounded-{rotation,sliding,draft,bench,narrow,expanded,
  save,receipt}-sm.png and output/notches/{diagnostics.log,rounded-build.log}.
  Emulator boot reported three Android service ANRs and a Chromium
  variations seed error. No app ANR or fatal exception. The first
  capture at 23cabf6 exposed a legacy 2px radius override. Removed both
  legacy radius overrides and verified visible 12px corners in d85df54.
  Typecheck, lint (warnings) and 49 focused tests passed. The minimum
  rating contrast over the filled section is 4.60:1 (contrast.log).
- Independent Android 15 check on the same d85df54 APK, 340×812.
  Reopened Alabama A&M Day 0 with 23/17 and 200 total. Sliding right
  on Sami’s name set 27 between notches. Undo restored 23/17. Vertical
  scroll left the plan unchanged. Confirmed rounding and all details
  together. See output/slide/notchReview{Home,Start,Right,Undo,Bench}-sm.png
  and notchReview.log. WebView cache, seed, EGL and debugger errors, no
  game crash or interaction failure. No source edits or acceptance run.
  Reviewer stopped the app and root closed emulator 5588.
- Electron fixture preview timed out starting Vite under contention
  (output/notches/fixture-first.log). Retried pr:screenshots successfully
  at 1024 and 1680. Reviewed five desktop sizes at four effective CSS
  zoom widths. At 200% on 1280 the scrolled heading can sit behind the
  sticky toolbar. Name bar and slider remain visible. See output/notches/
  {fixture.log,matrix.log,sheet0.png,sheet1.png}. No test ports or
  processes remain. Next verify on a physical phone and run the
  independent packaged acceptance matrix. No acceptance manifest.

### Phone rotation minute bars

SYS-ROT and PAGE-003A phone editing subset IN_REVIEW. Root preflight
on t3/mobile-rotation-minute-sliders from 2f6c545. No acceptance run.
The control inventory is under Team · Rotation in page-purpose-ia.md.

- Independent source review on aa54bf8 against 2f6c545, no edits, tests,
  runtime sessions, ports or evidence runs. The new fill reduced contrast
  under David Meriwether’s 52 OVR in rotation-management-workspace.css.
  Moved metadata below the fill in fe1a312. Lowest rating contrast is
  5.46:1 on neutral ink. See output/slide/contrast.txt.
- Android 15 ARM64 preflight, isolated Alabama A&M Day 0. On an earlier
  build (e230cb0d), dragging Sami Pissis from 40 to 35 assigned Bilal
  Abdur-Rahman 5. Undo restored 40 and 0. Vertical scroll and tap worked.
  Updated signed APK built on fe1a312, SHA-256
  1d4f5008cd4cf138eb014c55dfd5ebacfc2f9e8bef5ca111d730cc61634f33ed.
  All 43 focused cases, typechecks, formatting and lint (warnings) passed.

- On that APK at 390×812, held a name and dragged left, previewed 30
  and released at 29. Dragging right from the first name added five.
  At 340×812, Undo restored 29, then a four-minute slide gave Sami 33
  and Bilal 7. Tapping opened exact entry and swaps. Scrolling over
  players preserved the draft. Force-stop during “Committing…” reopened
  the previous 40/0. Retried, waited for “Rotation saved”, force-stopped
  and relaunched to the correct 33/7 and 200 total. See output/slide/
  {sliding,draft,increase,narrow-undo,narrow-slide,narrow-tap,bench,
  saved,reopened,committed,cold-rotation,cold-bench}-sm.png. An early
  UI dump found no root at launch. android-diagnostics.log shows Chromium
  seed errors and two Android service ANRs, no game ANR or fatal exception.
- Integrated recruiting base e09061a at a61faac after the APK build.
  Typecheck and 48 focused Vitest cases passed. Queued pr:screenshots
  passed Rotation at 1024 and 1680. Reviewed Electron fixture captures
  across all five desktop sizes using equivalent CSS viewports for
  100/125/150/200% zoom. No page overflow. Some scrolled headings sit
  behind the sticky toolbar. Electron logged the dev CSP warning.
  See output/slide/{fixture.log,matrix.log,sheet0.png,sheet1.png}.
  Electron closed. This fixture does not exercise desktop persistence.

- Independent touch preflight on the same fe1a312 APK, Alabama A&M Day 0,
  340×812. From Home → Rotation, slid Sami 33 → 30 → 35. Undo restored
  30. Tap opened the editor. Scroll preserved the draft. Saved, waited
  for the receipt and cold-started to 30 for Sami, 10 for Bilal and 200
  total. Ratings readable. No source edits, runtime failure or acceptance
  run. See output/slide/review{Start,Left,Right,Undo,Tap,Scroll,Committed,
  Reopen,ReopenBench}-sm.png and review{Before,After}.log. Chromium seed,
  EGL and debugger errors, no game crash or ANR. Reviewer stopped the
  app. Root closed emulator 5588. No test processes or ports remain.
- Next check touch on physical hardware with the integrated build and
  complete the independent packaged acceptance matrix. SYS-ROT and
  PAGE-003A remain IN_REVIEW.

### Player profiles and portraits

PAGE-003A and PAGE-004, player identity subset IN_REVIEW on
0e2bd6c with 90383ca. See the [control inventory](page-purpose-ia.md#player-profile-controls).
Preflight only. No acceptance run. Prior proofs for changed screens are
historical. Local output under output/profiles.

- Android 15 ARM64 emulator, separate Alabama program director dynasty.
  At day 0 the roster had no faces and the profile only showed a jersey
  and basic bio. Advanced and played Instant vs Sam Houston on day 162,
  98–80. See before-{roster,profile}.png, played.png, baseline-season.png.
  Earlier APK ac9d1137 restored that save, showed the same player when sorted,
  and went from no plan through Practice setup to the saved development
  numbers. At 340 wide, opened Amari Allen's game line and shot chart
  (game2.png). First pass had low facial contrast and a long scroll.
  Revised facial features and grouped details under expandable summaries.
- Integrated main's new minute drag and wheel selector. Typecheck, lint
  (existing warnings), format, 598 Vitest checks, four staging checks and
  120 verification tests passed. Logs in {typecheck,lint,format,test,
  verification,mobile-final}.log. No simulation or save changes.
  Earlier APK on 4f3edf8, SHA-256
  f8a6c2b45ebef81db86a67bdb662ae9b184446bbd83f6a3d96df39f376e8f75d.
- Android 15 WebView 124, integrated APK, 390×778 and 340 wide. Installed
  over the original save. Saw Allen's 18/5/7, 28/12 minute split and the
  same face in Rotation. Expanded all four sections, checked 93 handling,
  69% morale and 53.3% true shooting. Dragged 40 to 31, saw nine move to
  Cloer and undid the draft. Opened Holloway's 42-point recap from the
  box score and Adrian Banks from Targets. See roster, profile, development,
  condition, skills, totals, slide, undo, narrow, narrowProfile, box, shots,
  prospectList and prospect PNGs. Chromium cache-index errors on launch
  in integrated-logcat.txt. No AndroidRuntime crash. Emulator closed.
- Independent PAGE-003A preflight, 4f3edf8, no tracked edits. Installed
  SHA verified via adb. At 390×812 sorted by PPG, opened Holloway and
  reproduced 42/3/3, +12 and 17/33. See independent/fingerprint.log,
  profile390.png, performance390.png and window-780.xml. Back returned to
  the sorted row. adb force-stop and restart at 340×812 retained the face,
  stats and plan. First failure on scroll, a row fragment above the sticky
  header. Season totals showed 62.0% TS against 61.9% in the only box
  score. See independent/review.md, scrolled390.png and summary340.png.
  No acceptance ID. Emulator 5580 closed. Corrections on 0e2bd6c in
  phone.css, player-profile-data.ts and its regression test. Matched
  integer permille in native analytics. 122 focused tests passed.
  Earlier APK evidence is historical.
- Electron fixtures. First capture in desktop.log rejected all morale as
  preview content. The fixture now checks the exact development value
  for the focused player and still rejects duplicate or placeholder facts.
  Reran npm run pr:screenshots and reviewed the roster and drawer at
  1024×768 and 1680×909, plus roster and recruiting at 1280×800.
  See desktop2.log and desktop-final.log. Keyboard selection and restore
  succeeded. Web security warning in the dev shell. Fixture typecheck,
  lint and format passed. Separate test:visual-capture-fixture has the
  same five failing assertions on 90383ca and here (Careers, institutional
  decisions, live presentation, recap, offseason). See fixture-base.log
  and fixture-retest.log. No release certification.
- 0e2bd6c preflight. Typecheck, lint with existing warnings, formatting,
  599 Vitest, four staging, three focused capture tests and 120 verification
  tests passed. Reviewed Electron roster and recruiting at 1280×800 and
  roster drawer at 1680×909. See retest-{typecheck,lint,ts,verification,
  desktop,apk}.log. Android output/mobile/CBB-Dynasty.apk SHA-256
  34ab7cce3eeef9310e5fcd2b6fea7ea39babeda2baf9c171e92b3e1245f84bd6.
- Independent PAGE-003A recheck on 0e2bd6c, no tracked edits or acceptance
  ID. Queued Android 15 emulator, adb install -r and installed digest matched
  above. At 390×812 and 340×812, sorted by PPG and scrolled both directions.
  No row fragments above the headings. Opened Holloway, Sam Houston, Back,
  Development and season totals. Game and season agreed on 61.9% TS and
  60.6% effective FG. Force-stop and relaunch retained the same portrait,
  42/3/3 and minute split. Neither failure reproduced. See recheck/review.md,
  fingerprint.log, logcat.txt and sorted, scrolled, profile, game, growth
  and season PNGs. Chromium seed and cache errors and a separate UiAutomation
  file descriptor error. No game crash, no network trace. Emulator 5580
  closed. Next verify on physical hardware and complete packaged and zoom
  checks. LOOP-002 saved-game Play remains the next P0 mobile recheck.

### Rankings and bracketology

PAGE-006B and PAGE-006D · IN_REVIEW · rankings-bracketology.
Division I ranking and projection slice only. Dependencies and other page
gates remain open. See [models, sources, controls and simulated cut
lines](rankings-and-bracketology.md). All evidence here is preflight.
There is no acceptance manifest or independent runtime sign-off.

- Android 15 ARM64 emulator 390×812, signed 0.13.0 APK
  babfc989cb25089c766d710a97feeb6fdd78af8f9d4f8b19872aa3e5a02b80fa.
  Alabama seed 8675309. Sim season through Jan 16, 7–11. Fixed oversized
  marks, reopened the same save and checked all four Jan 11 boards,
  expanded evidence, Jan 16 bubble, No. 1 seeds and Arizona 18–1 dossier
  with Back to Tournament. Local output/rankings/weekly.png, field.png,
  seeds.png and bubble.png. No console or crash matches in phone2.log.
- On b7736f5 over 2f6c545, the Home and League dates share weekly_poll_days.
  mac-queue build ran Rust format, Clippy, opening polls, weekly memory,
  replay and SQLite Auburn conference stop through selection and archive.
  All passed, including the attached result before advance. TypeScript
  formatting, typecheck, npm run test:ts (584 plus four staging checks),
  npm run ci:check and desktop build passed. See output/rankings/merged.log
  and types3.log. Earlier sim-postseason suite passed. Detailed pre-integration
  run in desktop-build.log covered 16,413 finals on three seeds.
- Integrated Android APK on b7736f5,
  4f6552960cd2771cf490e174602f8825bef56250bcf781fdb488b59e7269eef7.
  Reopened day 236. Home Jan 11 → Media Jan 11 → Jan 16 bracketology.
  Checked 32 automatic and 44 at-large, last in San José State, first
  out Tennessee, seeds and all teams. Local output/rankings/ mediaPR,
  watchPR, bubblePR, outPR, seedsPR and allteams PNGs. No matching
  console errors or panics in phone3.log. Emulator 5576 stopped.
- Development Electron, integrated native module, separate Alabama save
  with the same seed. Initial harness failed to load the utility until
  the development module path was configured. Checked preseason, used
  Sim season to day 233, opened Home → Media Jan 11, keyboard-switched
  to Coaches, sorted by schedule and expanded evidence. Jan 13 projection
  placed Alabama #169 at 7–11. Full quit and restart preserved the record,
  edition, read state and projection. Opened Arizona 17–1 and returned
  to Seed lines. All teams showed 365 programs. No console, page or
  failed-request reports on the successful run. Electron closed.
  Reviewed the five desktop viewport sizes and sampled 100–200% zoom
  at 1440×900. Local output/rankings/ rank and board 720/800/900,
  fullRank and fullBoard 1050/1080, mediaZ, watchZ and seedsDesktopPR.
  Earlier seedZoom captures cropped so repeated via native window captures.
  Corrected a preseason model heading after Android. Rebuilt the desktop
  renderer, reran 14 tests and typecheck and checked both legacy fixture
  routes via npm run pr:screenshots.
- PAGE-006B/D preflight by ranking_review, read-only working diff on
  60d0a89. No tracked reviewer edits, build, profile, port or run ID.
  Inspection of dynasty.rs, postseason_progress.rs, rankings.rs and
  bracketology.rs found a second digest check after enriching history,
  future conference results, an unconsumed controlled final and divergent
  power ties. First failing step is Tournament at a pending conference
  game. Next exercise load-postseason-history from the persisted SEC stop,
  filter by dated finals, and check an immediate controlled win.
  Final review also flagged placeholder events in league memory. Reviewer
  ran git diff --check successfully. New Division I weekly event IDs use
  the publication date and skip preseason model slots. Legacy rows remain.
- PR #19 Rust regression investigation on e834a87. The 68-team generated
  season coordinator failed its aggregate checksum locally and on Linux.
  Replayed the same test on six historical source revisions, rebuilding
  changed crates and checking the loaded engine version. The old aggregate
  be10b991 and all 12 checkpoints passed on 46c9d9b. On af583e6, only
  recruiting changed. AS06 acquired pre_offer_fit for both programs.
  The new aggregate dfe8c5da held through b53284b. On 2300fd5 the v3
  possession engine changed Instant and Watch from 66–52 to 69–60.
  Only World and Editor state references changed. The editor stores the
  game digest before the first transition. All state references, the game
  digest, 12 checkpoints and aggregate 6943f36e matched on 2300fd5,
  2f6c545, e09061a and this branch. Updated the coordinator test to pin
  the engine, score, offer baselines and verified checksums. Existing
  [v2 replay behavior](tuning/possession-engine-v3.md#compatibility-and-limits)
  is unchanged. Use output/rankings/ci-repro.log, verified-*.log and
  ci-fixed.log. Discard the earlier comparison for analysis because Cargo
  reused older dependencies. The interrupted archive and logs remain local.
  The corrected test passed twice, alone with one thread and in the full
  sim-orchestrator suite. The sim-core previous-engine final and coached
  game regression, Rust format and strict orchestrator Clippy also passed.

- PR #19 integration on 65c4b1c after e09061a and 96fbc7a. Phone Menu
  now lists Rankings and Tournament together under League. Signed Android
  0.13.0 APK 9fd99c664927320e60a8aade014037e325622af43c3dd4f676123bcfb839d11d.
  Updated the same Android 15 emulator, 390×812. Both League entries
  opened and marked the correct destination on the day 236 save. Media
  Jan 11 and Jan 16 field and No. 1 seeds matched the earlier run.
  See output/rankings/leagueRank, leagueChecked, leagueTourChecked,
  leagueProjection and leagueSeeds PNGs. No matching errors in phone4.log.
  Electron reopened Alabama day 233, showed the Jan 13 projection, opened
  Arizona and returned to Seed lines. Reviewed integratedRank and
  integratedField captures at five sizes and 100/125/150/200% zoom on
  1440×900. See desktopSeeds.png and desktop-65c4b1c.log. Both apps closed.
  No acceptance run. All nine cut lines matched after the roster update.
  Coordinator, roster and bracketology tests, Auburn archive, contract,
  navigation and shared design tests passed. See main-331559a.log and
  menu-test.log. Rotation integration passed 27 focused tests and typecheck.
- 574ff96 integrates the shared selector from 90383ca. Signed Android
  APK 457b49ec64c746f21661e671869c590d0901d891929dc900fa4dabc6a8705f70.
  Reopened the day 236 save on Android 15 at 390×812. Home → Media →
  Sort by → Schedule strength preserved published ranks, including
  No. 5 BYU and No. 20 Memphis, and dismissing the wheel kept the order.
  Development Electron at 1440×900 on day 233 sorted all 25 rows,
  retained the choice on Escape and opened 76 projected entrants.
  Both apps closed. Typecheck and 23 focused tests passed. See local
  output/rankings/selector-build.log, selector-phone.log, selector-desktop.log,
  selectorWheel.png, selectorDismiss.png and selector-applied.png.

Next for this slice, independently exercise the current package on a
physical phone and packaged desktop through selection with the full
visual and persistence matrix, including the revised preseason heading.
Later seasons still reuse historical preseason orders. The broader
game-loop P0 and other dependencies remain open.

### Shared phone and desktop interface

UX-002 through UX-006 and PAGE-003A, shared interface subset IN_REVIEW.
Mobile feedback and source threads are in [DESIGN.md](../DESIGN.md).
The renderer changes cover the shared theme, shell, route controls, phone
menu, roster, rotation tabs, recruiting, Schedule and scrimmage controls.
No change to simulation, save formats or the separate gesture work.
Development preflight only. No acceptance ID. Earlier captures are historical.

- Android 15 ARM64, WebView 124, isolated emulator and Alabama A&M
  program director save on day 0, Nov 9 at DePaul. At 390×816 and 340×816
  on 75d57a6, opened the grouped menu, dismissed with Android Back, scrolled
  to transfers, compared the starting five and bench, sorted by OVR, opened
  Recruiting and Rotation, and initialized Practice through its visible
  prerequisite. Development eventually showed the player board. Emulator
  boot timed out once. One app restart stayed black over a minute and
  another stalled at launch. A retry and in-place reinstall both restored
  the matchup. See local output/design/{emulator*.log,android-diagnostics.log,
  pending.png,updated.png,phone-final-practice.png}. Chromium logged DNS,
  WebView and graphics warnings. Startup reliability remains open.
- Electron with native development bindings and a separate real dynasty.
  First launch timed out, see output/design/electron.sample. Retry on
  75d57a6 reached Home, Team, Schedule, Recruiting and the Practice
  prerequisite. Game Plan was observed loading only. Guards filter survived
  reversing Minutes and Show lineup. Arrow Down, Enter and Escape opened
  and closed Sami Pissis. The drawer showed Rotation for a starter. At
  150% the minutes column needed horizontal scrolling. Fixed both in
  App.tsx and home-team-polish.css. Removed the remaining Rotation stripe,
  boxed position and schedule filters, and win/loss score colors.
- Candidate 8ea496f on e09061a. Android 0.13.0 SHA-256
  188012beec8223656b80a7ddf2566cd538529ea926a6b4aa4b88d0bb1073ef5d.
  npm run typecheck, lint:ts (existing warnings), format:ts:check, test:ts
  (583 Vitest, four staging) and 120 verification tests passed.
  Native dev and ARM64 builds passed. The shared emulator SDK lacks the
  Android 36 compiler platform. Packaging passed with the installed build
  SDK. Local logs in output/design/{build,recheck,package-final}.log.
- Electron relaunch on 8ea496f restored the same day and opponent. Repeated
  roster sorting, filtering and keyboard selection. Sami Pissis now shows
  Starter and 40 minutes in both views. Reviewed roster at 1280×720,
  1280×800, 1440×900, 1680×1050 and 1920×1080, and 100/125/150/200%
  at 1280×800. At 150% the table fits 738 CSS pixels. At 200% it uses the
  phone roster. Checked Home, Schedule and the populated Recruiting board.
  No recorded console, page or request errors. See local output/design/
  relaunch.log, desktop-errors-*.json, final-desktop-*.png, final-player.png,
  final-zoom-*.png and final-<width>-<height>.png.
- On the first 8ea496f update attempt the emulator stayed offline for
  five minutes before install. Stopped that AVD. The sample includes
  pending disk writes. See output/design/{emulator-final.log,avd-final.sample}.
  Retry on the same AVD booted in 44 seconds. Applied 8ea496f over the
  previous install and opened the same save. At 390×816 used Menu, Android
  Back, Roster and Sami Pissis (Starter, 40 min). At 340×816 sorted by OVR,
  opened Rotation and Recruiting, force-stopped the app and reopened the
  same day and matchup. See output/design/final-{menu,roster,phone-player,
  ovr,rotation,class,relaunch}.png. WebView logged cache creation and
  variations seed errors in output/design/android-last-diagnostics.log.
- npm run pr:screenshots hit a Vite startup timeout. Retry passed Home,
  Team and Schedule. Reviewed the three previews separately from real
  save captures. See output/design/fixtures-{final,retry}.log. All owned
  game sessions and ports closed.
- UX-002–006 and PAGE-003A independent static review, 2f6c545 + initial
  diff dd976011. Source inspection and git diff --check passed for roster
  grouping and keyboard order.
  No files changed by reviewer, no runtime, ports or acceptance ID.
  Schedule's nested CTA label retained white on white in interface-contract.css.
  Switched it to inherit and added a visual-system source assertion.
  Same review also found competing white ink on Recruiting's advance
  control in editorial-ui.css. Removed obsolete fills and foregrounds.
  The same review found legacy selected stripes in Strategy and Development.
  Added both to the shared tab rule. Rechecked Schedule and Recruiting above.
- Next, independently repeat the menu, roster and profile checks on a
  physical phone and on packaged desktop. Complete the remaining route,
  loading, error, long-name, accessibility and interaction checks on a
  frozen build. Keep the existing due-game Play P0 open.

### Home poll updates

PAGE-001 weekly updates subset IN_REVIEW. Home owner, 0a16ae9 on
60d0a89. Parent dependencies remain open. Preflight only, no acceptance
manifest. The control inventory is under Home in docs/page-purpose-ia.md.

- Android 15 ARM64 emulator, 390×812 and 340×812, signed 0.13.0 APK
  SHA-256 813af1870a992a1e4f6e3213cc7f1be7b53ff775e8c21bf6656e4896d6ef8c96.
  Created Alabama A&M, opened Recruiting, advanced to DePaul on Nov 9.
  The new poll and 100 points both showed Nov 16. Force-stop and relaunch
  preserved New. Opening Media, returning and relaunching cleared it.
  Inbox opened the same poll. Instant at DePaul finished 57–88. Paused
  Sim season after four more games. Home showed the Nov 30 edition, Dec 7
  release and North Alabama 91–55. Opening the matching box score cleared
  only the result marker. Emulator 5586 closed. Local output/home/
  new-poll.png, reloaded.png, narrow.png, phone-rankings.png, phone-inbox.png,
  updates.png, north-recap.png and cleared.png. Android diagnostics recorded
  two Chromium variations seed errors, no AndroidRuntime crash.
- Independent code review of App.tsx, home-updates, phone.css, sim-world,
  sim-bindings and contracts on 60d0a89 + working diff. No edits, ports or
  runtime. Found a pregame Inbox placeholder inconsistent with the control
  inventory. Removed it and tested the count before the first result.
  Typecheck, formatting and 77 focused tests passed. Initial NDK lookup
  failed under the emulator SDK. Retried with the installed build tools.
- Electron development build, seed 8675309, separate Alabama A&M save.
  Advanced through days 120, 160 and 168. Enter opened Media. Inbox
  linked to the same poll. A full restart retained read status. No console,
  page or request errors. Electron closed. Reviewed output/home/home-*.png
  at 1280×720, 1280×800, 1440×900, 1680×1050 and 1920×1080. Native
  window captures native-zoom-*.png at 100/125/150/200% supersede clipped
  automation shots. Reviewed focus with reduced motion. Both focused Cargo
  tests and 120 verification tests passed. First fixture capture timed out
  waiting for a slot. Both widths passed on retry. The fixture lacks the
  Division I calendar. See [real saves in PR 18](https://github.com/gavinanelson/cbb-game/pull/18).

- Independent PAGE-001 Android preflight on the same APK, no source edits.
  At 390×812 day 190, tapped the Nov 30 update below 100 points, opened
  Media with Illinois first, returned and cold-started. Read state and
  Dec 7 date persisted. Initial WebView launch timed out and first UI dump
  had a null root. Recovered before interaction. Two Chromium seed signature
  and four cache errors, no fatal exception or ANR. See output/home/review/
  {before,media,after,cold-home}.{png,xml} and diagnostics.log. Emulator
  5586 closed. No outstanding processes or acceptance runs.
- Next verify a ranked program crossing a release on physical hardware.
  Packaged desktop, formal independent certification and the remaining
  PAGE-001 and SYS-INBOX scope stay open.

### Recruiting balance and discovery

SYS-REC, REC-001–004 and PAGE-004 IN_REVIEW. Development preflight on
4b22f2d rebased onto 2f6c545. Local evidence under output/balance/.
No acceptance manifest or certification claim.

- Android 15 ARM64 emulator with real SQLite save, 390×812 and 340×812.
  Signed 0.13.0 APK SHA-256
  6ca6f133bc8815e823d5c7f3dbc66102485438c156be7e0fcd91b01582903ff3.
  Alabama retained 15 targets and Theo Lawson’s $62,500 reservation,
  $7,279,375 remaining and 95 points after update. Class → PG →
  Recommended → high school → reverse NIL sort returned ten. Added
  Isaiah Clark in place, force-stopped, launched and found only Clark
  with rank 4 in 16 saved targets. At 340px search 4999 returned zero
  and Clear filters restored 16. Reviewed saved-offer.png, hs4.png,
  clark.png, empty4.png and clear4.png. No game ANR or fatal exception
  in phone4-log.txt. Android launcher Quickstep stalled at boot and
  was dismissed. Emulator 5578 closed.
- Earlier development APKs on 60d0a89 plus working edits, historical.
  Initial NDK lookup under the emulator SDK failed. Used the installed
  build toolchain and the shared emulator. Android system input failed
  on first boot at 5586. Retried with readiness checks. Open, off board →
  page two → Theo Lawson → Add to targets held the next row in place.
  Scouting and a minimum offer persisted after restart (page2.png,
  afterpage2.png, scout.png, reloaded.png). The first Recommended filter
  matched 395 of 401 Alabama shooting guards. Bounded by price and position,
  it returned 12 on the same save (choicesfilters.png).
- Independent REC-001–003, PAGE-004 preflight on 4b22f2d. No tracked edits.
  Ran mac-queue game -- mise exec node@24.18.0 -- node
  output/balance/review/check.cjs on Electron with the staged release module.
  Akron had 12 recommended high school centers, four with a $250K cap.
  Added Ezra Vega (13 → 14 targets), quit and reopened. My board search
  #884 returned only Vega on Watch, $244K ask and $5,588,750 budget intact.
  No failure, console, page or request errors. Both processes exited zero.
  See review/hash.txt and review/cbb_REC_Independent.tmY5ZJ/{events.log,
  limit-settled.png,restored.png}. No open ports. Next verify on hardware.
- Native and renderer preflight passed. See clippy4.log, board4.log (six
  native tests), production4.log ([16,227 game calibration](recruiting-calibration.md)),
  desktop-ts4.log (492 tests), types4.log and electron4.log. Earlier focused
  tests passed in domains2.log (70), roster.log, enroll3.log, twoyears2.log,
  all-ts.log, checks.log and trace.log. The first enrollment test build
  missed a module qualifier and the new price ranges triggered a Clippy
  overlap warning. Both were corrected. The initial production-mode Electron
  harness could not locate the staged loader. Use test mode and its absolute
  release loader path for development runs.
- Electron desktop development app, Alabama, staged release module SHA-256
  c4c1537aef2c03ac4c422c197a5c5391fb0e630c6bd687373deff47b36604a31.
  Recommended → SG → NIL ask → three or more stars and $1M cap → eight
  players. Reversed, cleared filters, added Malik Diaz from Open, off
  board, quit and relaunched. My board search #5 returned only Diaz.
  Diagnostic arrays empty. See desktop-run2.log and desktop-reloaded.png.
  Reviewed desk-{720,800,900,1050,1080}.png at the five desktop sizes.
  Native captures nativezoom-{1,1.25,1.5,2}.png replace cropped browser
  zoom captures. Smaller heights and high zoom require vertical scrolling.
  Fixture premium-recruiting-1680 passed. All sessions closed.
- Next verify a recruiting week and signing on physical Android and
  packaged desktop, then check the upper scoring tail with normal
  development and injuries. Formal acceptance, the full control inventory
  and independent certification remain open.

- REC-003 funding handoff on 60d0a89, development only. Changes in
  sim-economy src/{engine,production}.rs and tests/production_rollover.rs.
  Arithmetic over 45 tier/variation combinations found 45.3–46.2% more
  spendable room, unchanged reserves. Prior budgets receive future funding
  at rollover. Rustfmt and git diff --check clean. No runtime, run IDs,
  processes or ports. Next run the economy tests and verify an offer.

- REC-001/002, PAGE-004 board handoff on 60d0a89, development only.
  sim-bindings/src/recruiting.rs, contracts/src/index and tests, renderer
  recruiting-filters, recruiting-view, phone-recruiting, recruiting.css and
  phone tests. Node 24 typecheck, 54 Vitest cases, Oxlint, Prettier and
  git diff --check passed. No runtime, run IDs, processes or ports. Next
  run native recruiting tests and check Recommended → filter → sort by NIL
  → add target → Targets across a cold restart on Android.
- REC-004 initial preflight output/balance/first.log. After roster turnover
  129–140 freshmen averaged 15 points in three separate 5,409-game samples.
  Multi-position workloads and usage need adjustment before review.

- REC-001–004 and PAGE-004 independent source review on 60d0a89 plus
  working changes. The reviewer used git diff, rg, sed, nl and git diff
  --check (clean). No edits, processes, evidence runs or ports. Found an
  inconsistent standalone generation version in production.rs and lost
  place after adding from Open, off board beyond page one. Shared the
  calendar/version setup and retained the next visible prospect for both
  inline and dossier actions in phone-recruiting and recruiting-view.
  No journal compatibility defect found. Next exercise the Android list
  and cold reload.

### NIL and on-court roles

SYS-REC, REC-001, REC-003, REC-004 and PAGE-004 remain IN_REVIEW.
Development preflight on a41e8a7, based on 215c71b. Public annual prices,
50% guaranteed minimum, offer points, basketball roles, weekly decisions
and recruited newcomer tendencies. No acceptance manifest or PASS claim.

- Android 15 emulator, signed APK below, 390×812. On an existing Alabama
  week 5 save, Tyrese Cole showed $3M. Review stayed disabled at $1.4M.
  Minimum enabled it at $1.5M (+500). Changed Lead guard (+750) to Shot
  creator (+200), sent the starter offer, force-stopped and relaunched.
  The terms, 24–34 minutes and $1.5M reservation persisted. Week 6 resolved
  with $3,550,625 available. No matching filtered logcat errors. Local
  output/nil/{finalLowScroll,finalMinimum,finalRestart,finalWeek2}-small.png.
  Emulator 5598 closed.
- Electron development build with native bindings, isolated Alabama save,
  seed 8675309. Repeated the Jalen Banks case below, blocked $1,999,999,
  reviewed and sent $2M. After full relaunch the same role, minutes and
  points lead remained. No console errors, page errors or failed requests.
  Reviewed local output/nil/desk{720,800,900,1050,1080}.png at 100% and
  desk-final.png. At short heights, scroll the dossier to see all terms.
  Electron closed.
- Focused checks passed for sim-recruiting (22), sim-world newcomer
  rollover, three Vitest files (21), TypeScript, Clippy, formatting
  and CI policy. Pricing assumptions and control inventory are in
  [page purpose](page-purpose-ia.md#annual-market-values).
- Both release-mode tests in output/nil/seasons.log passed. The 364-school
  generated-world test ran two recruiting cycles and checked funded signings,
  capacity, determinism and exact roster rollover. The native offer test
  checked rejection, replay, rollback, withdrawal and reoffer. Reviewed
  the 1680×909 recruiting fixture from `npm run pr:screenshots` separately.
- REC-003/004 review by role_review on the 215c71b working diff. Read-only
  inspection of production.rs and recruiting-dossier.tsx identified two
  prior-save cases. An old signed prospect could miss enrollment and a
  pending underfloor verbal lacked a withdrawal path. No build, process,
  port, changed files or run IDs. Reviewer used git diff --check (clean),
  rg, sed and nl. Also found compensation fit grew above the visible cap.
  Moved enrollment outside bid selection, allowed withdrawal of pending
  low verbals and tied fit to market. Added regression cases in coaching.rs.
- REC-001/003/004 and PAGE-004 independent Android preflight by android_check.
  Source a41e8a7, 0.13.0 (15), SHA-256
  `6a16b21ea59dba57c7fdec1f0307bd5dceb207c571cfb6a4953468b60702113d`.
  Queued `bash output/nil-review/phone.sh` on Android 15 at 390×812.
  Fresh Alabama week 0, Jalen Banks $4M market. $1.99M blocked,
  $2M enabled +500 NIL. Changed Wing stopper (+550) to Corner shooter (+200).
  Sent starter 24–34 min. Cold restart retained role, #1 by 1,020 points,
  $2M reserved, $3,050,625 available. No failing step or filtered logcat
  errors. Local output/nil-review/{locked,corner,restart,reloaded}-small.png.
  No tracked edits or certification run IDs. Emulator 5578 closed.
  Next check signing and arrival on a physical phone.

Next dependency-ready verification covers a full recruiting cycle through
signed player arrival, physical phone checks and the remaining desktop
zoom and stress matrix. Packaged certification with independent review,
diagnostics and immutable evidence remains outstanding.

## Current truth

### Open P0

| ID | User-observed failure | Required next action |
| --- | --- | --- |
| P0-GAME-START | From a saved dynasty, Open Game -> Live Coach, Watch, or Instant -> Play does not start the game. | Recheck exact launch, then certify Instant, Watch and Live Coach completion and relaunch on one current package. |

### Open P1

| ID | User-observed failure | Required next action |
| --- | --- | --- |
| P1-PRIMARY-UNAVAILABLE | Strategy, Practice, and Development have appeared unavailable from normal navigation. | Inventory the exact states in `FND-002/FND-006`; finish or remove the primary routes through `SYS-STRAT`, `SYS-PRACT`, and `SYS-DEV`. |
| P1-VISUAL-SYSTEM | The interface has too many boxes, weak or inconsistent rounding, broken internal/page padding, loose alignment, and inconsistent presentation. | Capture the current truth in `UX-002`; replace the system through `UX-003` to `UX-006` before page-family redesign. |

### Evidence warning

Earlier unit suites, browser checkpoint stories, Electron captures, soak tests,
and route screenshots are historical diagnostic evidence. They do not close the
current P0/P1 reports because they did not reproduce the user's exact runtime
flow and visual review criteria on the current build/save.

Repository audit found the following concrete reasons:

- The current 12-stage browser-preview story calls the HTTP/native API and is
  intentionally non-destructive; it does not click the UI or start a game.
- The retained packaged application and packaged-story artifact predate the
  current renderer/CSS. That story UI-clicks Instant, uses direct API work for
  much of Watch, and contains no complete Live Coach UI journey.
- The visual runner captures 85 synthetic preload-fixture screens. It checks
  geometry but does not prove an authoritative saved-game flow or independent
  human approval. “Captured” must no longer be reported as “reviewed.”
- Browser mutation tests currently share
  `apps/desktop/.cbb-preview/cbb-dynasty-preview.sqlite`; isolated deterministic
  browser save directories do not yet exist.
- Playwright is not a repository dependency and some scripts search global
  installs or a hard-coded Chrome path, so those scripts are not reproducible
  from `npm ci` yet.
- `npm run verify` omits the complete UI click-through, packaged gameplay,
  screenshot review, inert-control, performance, and T3 acceptance gates.
- The renderer currently contains roughly 50,591 CSS lines across 44 files and
  around 30 overlapping global imports. A provisional static audit found 201
  `border-left`, 280 `box-shadow`, and 187 gradient declarations. The final
  loaded radius tokens are approximately 2px/2px/4px, explaining the nearly
  square appearance. FND-001/UX-002 must remeasure and fingerprint this baseline.

## Active gate

Current gate: **Phase 2 — saved-game completion and relaunch**

2026-12-12 platform priority change. Next, recheck LOOP-002 on mobile from
a saved dynasty through the visible Play control, then verify Instant through
relaunch in LOOP-003. Follow with Watch and Live Coach. Repeat on desktop
afterward. This change records direction only. No new runtime evidence or
task status changes.

LOOP-002 established start-only behavior on its prior fingerprint. The P0
remains open until the current game modes and downstream results are verified.
FND-006 retains its historical diagnostics while these slices take priority.

## Task ledger

Dependencies and acceptance criteria live only in the canonical worklist. This
ledger records execution state and immutable run links; it may not weaken them.

| Task | Priority | Status | Owner | Reviewer | Evidence / handoff |
| --- | --- | --- | --- | --- | --- |
| FND-001 | P0 | PASS | /root | /root/fnd001_review | [Packaged operator](../artifacts/acceptance/FND-001/0de90cc778c3b18cf1606464905ef9bafd66f97fb8b9570b3d78cdf4eb81d0a2/packaged-baseline-retry-20260803T205425Z/manifest.json) + [independent review](../artifacts/acceptance/FND-001/0de90cc778c3b18cf1606464905ef9bafd66f97fb8b9570b3d78cdf4eb81d0a2/independent-review-retry-20260803T210658Z/manifest.json). Truth-freeze acceptance passed; product flow and visuals failed. Advance silently leaves day 160, so Play remains unreachable in all modes and P0-GAME-START stays open. |
| FND-002 | P0 | PASS | /root/fnd002_inventory | /root/fnd002_review_branch_session | [Branch/session refreeze](../artifacts/acceptance/FND-002/741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a/source-inventory-branch-session-refreeze-20260804T021049Z/manifest.json) + [independent PASS](../artifacts/acceptance/FND-002/741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a/independent-review-branch-session-refreeze-20260804T024408Z/manifest.json). Static inventory acceptance passed at 471 records/132 exact targets/339 nulls with zero unresolved target, relationship, or disabled-contract audits. This does not certify any control as working; FND-006 and the open P0 Play flow remain. |
| FND-003 | P0 | PASS | /root/fnd003_canonical_saves | /root/fnd003_independent_review | [Producer x/y freeze](../artifacts/acceptance/FND-003/4c5b743e1872e09b36764c0307500fe9e63297a6d99bc2a9b692a9f650802c3d/producer-x-y-20260804t064356z/manifest.json) (`254fe1bf…`) + [corrected independent certification](../artifacts/acceptance/FND-003/4c5b743e1872e09b36764c0307500fe9e63297a6d99bc2a9b692a9f650802c3d/independent-review-certification-20260804t073648z/manifest.json) (`1c06d699…`). Same fingerprint `4c5b743e…`; 16 exact golden decodes, 18 public fixture/member loads across all nine families, public recovery/reopen, all nine immutable-source mutation/relaunch recipes, 53 raw TS/Vitest executions, 15 selected Rust tests, and zero registered-hash drift independently passed. This passes only the data/persistence prerequisite. The visible Play P0, STAFF-004/POST-004 source-binding gap, and postseason `loadGamePlan` validation defect remain open. |
| FND-004 | P0 | PASS | /root/fnd004_real_interaction_harness | /root/fnd004_independent_review | [Final producer](../artifacts/acceptance/FND-004/5feddd0f7a3cd39625be167b049e6982c9d98d8988f930af05197287c2dbd7ef/producer-20260804t083112489z/manifest.json) (`c3515f00…`) + [independent certification](../artifacts/acceptance/FND-004/1ef95fd0d10c1e5c7a9eb7d385519889e779f2b1ffcb89cdd76a4c76c3312af9/independent-review-certification-20260804t084632z/manifest.json) (`d5fd3ae4…`). The packaged visible-control harness independently passes R/P/C/A/F/M and catches the reported Play defect in all three modes; the isolated due-game control starts and finishes Pine Grove 53–47. `productFlowVerdict` remains `FAIL`; P0-GAME-START stays open. |
| FND-005 | P0 | PASS | /root/fnd005_registry_validator | /root/fnd005_final_independent_review | [Third producer](../artifacts/acceptance/FND-005/dcb204849a9fe320a9d40a80223bba8406e24970ab612c55744c949e8ca83171/producer-20260804t104013091z/manifest.json) (`93d3303a…`) + [independent PASS](../artifacts/acceptance/FND-005/318caf0c0795c07076399fde03ae8a4cb10c945aed9966d578edd7f822b40cd5/independent-review-20260804t105857z/manifest.json) (`6efdf75b…`). The native schema-v2 registry/validator/fingerprint/status prerequisite independently passes. Product P0/gaps and FND-006 remain open. |
| FND-006 | P0 | TODO | — | pending | Resume the six diagnosed Game Plan and Rotation explanations after the P0 gameplay paths. Prior Settings lifecycle diagnostics remain historical. |
| UX-001 | P1 | IN_REVIEW | /root | /root/design_review | See [shared interface](#shared-phone-and-desktop-interface). Full matrix pending. |
| UX-002 | P1 | IN_REVIEW | /root | /root/design_review | See [shared interface](#shared-phone-and-desktop-interface). Full matrix pending. |
| UX-003 | P1 | IN_REVIEW | /root | /root/design_review | See [shared interface](#shared-phone-and-desktop-interface). Full matrix pending. |
| UX-004 | P1 | IN_REVIEW | /root | /root/design_review | See [shared interface](#shared-phone-and-desktop-interface). Full matrix pending. |
| UX-005 | P1 | IN_REVIEW | /root | /root/design_review | See [shared interface](#shared-phone-and-desktop-interface). Full matrix pending. |
| UX-006 | P1 | IN_REVIEW | /root | /root/design_review | See [shared interface](#shared-phone-and-desktop-interface). Full matrix pending. |
| PERF-001 | P1 | TODO | — | — | Early performance baseline/instrumentation. |
| LOOP-001 | P0 | PASS | /root | /root/fnd005_final_independent_review | [Producer](../artifacts/acceptance/LOOP-001/9b04ba9fefd63ca9117e9b737de2975b50c2ea81e36e3218a33d6f241196ea29/producer-20260804t113209000z/manifest.json) (`0c1c6951…`) + [current independent recertification](../artifacts/acceptance/LOOP-001/e72a19b8f3b66987e0d30b91791f4eb80f6ebe521c13a68fef70e17584806b27/independent-review-recert-20260804t121110z/manifest.json) (`5cc493a0…`). Bounded diagnosis PASS only; P0-GAME-START, completion/finalization, LOOP-002–005, and the Instant result-stack overlap remain open. |
| LOOP-002 | P0 | REVERIFY | /root | pending | Recheck the integrated shell and session lifecycle. Historical launch evidence on one frozen package: Home/Schedule entry, Instant/Watch/Live Coach Start, precise disabled reasons, stale-selection rejection, zero duplicate starts, and clean diagnostics/process teardown. Completion and finalization remain open in LOOP-003 through LOOP-005. |
| LOOP-003 | P0 | IN_REVIEW | /root | pending | Android v3 Instant final and reopen checked. Verify repeat input and downstream relaunch independently. |
| LOOP-004 | P0 | IN_REVIEW | — | [preflight](#dynasty-pace-and-history) | Android v3 Watch checkpoint and final reopened. Independent verification pending. |
| LOOP-005 | P0 | IN_REVIEW | /root | pending | Android v3 tempo, substitution and final reopened. Independent three-mode verification pending. |
| LOOP-006 | P0 | TODO | — | — | Exact-once finalization. |
| LOOP-007 | P0 | TODO | — | — | Resume/reload/idempotency. |
| LOOP-008 | P0 | TODO | — | — | Canonical game navigation. |
| LOOP-009A | P0 | IN_REVIEW | — | [preflight](#dynasty-pace-and-history) | Verify pause, resume and calendar stops across seasons. |
| LOOP-009 | P0 | IN_REVIEW | /root | pending | Verify season review, rollover and archived results after restart. |
| SYS-ROT | P1 | IN_REVIEW | /root | pending | Auto-set, mobile coaching and possession v3 integrated. Independent verification pending. |
| SYS-STRAT | P1 | TODO | — | — | v3 consumes strategy. Full saved-plan acceptance still depends on LOOP-003–005. |
| SYS-PRACT | P1 | TODO | — | — | — |
| SYS-DEV | P1 | TODO | — | — | Integration epic; child evidence required. |
| DEV-001 | P1 | TODO | — | — | Planning/allocation. |
| DEV-002 | P1 | TODO | — | — | Resolution/outcomes. |
| DEV-003 | P1 | TODO | — | — | Gameplay/rollover projection. |
| SYS-REC | P1 | IN_REVIEW | recruiting balance | [preflight](#recruiting-balance-and-discovery) | Integration epic; child evidence required. |
| REC-001 | P1 | IN_REVIEW | recruiting balance | [preflight](#recruiting-balance-and-discovery) | Discovery/dossier. |
| REC-002 | P1 | IN_REVIEW | target activity | [preflight](#recruiting-target-activity) | Board/scouting. |
| REC-003 | P1 | IN_REVIEW | target activity | [preflight](#recruiting-target-activity) | Offers/visits/resources. |
| REC-004 | P1 | IN_REVIEW | recruiting balance | [preflight](#recruiting-balance-and-discovery) | Resolution/signing/reload. |
| SYS-INBOX | P1 | TODO | — | — | — |
| SYS-STAFF | P1 | TODO | — | — | Integration epic; child evidence required. |
| STAFF-001 | P1 | TODO | — | — | Projection/responsibilities. |
| STAFF-002 | P1 | TODO | — | — | Contracts/security. |
| STAFF-003 | P1 | TODO | — | — | Hiring/firing. |
| STAFF-004 | P1 | TODO | — | — | Coach control/carousel. |
| SYS-FAC | P1 | TODO | — | — | — |
| SYS-FIN | P1 | TODO | — | — | — |
| SYS-RET | P1 | TODO | — | — | Integration epic; child evidence required. |
| RET-001 | P1 | TODO | — | — | NIL/retention. |
| RET-002 | P1 | TODO | — | — | Portal. |
| RET-003 | P1 | TODO | — | — | Draft. |
| RET-004 | P1 | TODO | — | — | Cross-domain reconciliation. |
| SYS-POST | P1 | TODO | — | — | Integration epic; child evidence required. |
| POST-001 | P1 | IN_REVIEW | /root | pending | Verify controlled postseason stops through elimination or the title. |
| POST-002 | P1 | IN_REVIEW | — | [preflight](#dynasty-pace-and-history) | Tournaments/awards/history. |
| POST-003 | P1 | TODO | — | — | Durable offseason checkpoint. |
| POST-004 | P1 | TODO | — | — | Offseason decision integration. |
| POST-005 | P1 | TODO | — | — | Year rollover continuity. |
| SYS-SET | P1 | TODO | — | — | — |
| PAGE-001 | P1 | TODO | Home | [Poll updates](#home-poll-updates) | Weekly updates in review. Remaining Home/Inbox dependencies open. |
| PAGE-002 | P1 | IN_REVIEW | — | [preflight](#dynasty-pace-and-history) | Pregame/Gamecast/recap. |
| PAGE-003 | P1 | TODO | — | — | Team-page integration epic. |
| PAGE-003A | P1 | IN_REVIEW | /root | pending | Phone rotation editor and group controls in preflight. See [shared interface](#shared-phone-and-desktop-interface). |
| PAGE-003B | P1 | TODO | — | — | Strategy/Game Plan/Schemes. |
| PAGE-003C | P1 | TODO | — | — | Practice/Development. |
| PAGE-004 | P1 | IN_REVIEW | target activity | [activity](#recruiting-target-activity), [race](#dynasty-pace-and-history) | Recruiting. |
| PAGE-005 | P1 | TODO | — | — | Program-page integration epic. |
| PAGE-005A | P1 | TODO | — | — | Overview/Staff/Career. |
| PAGE-005B | P1 | TODO | — | — | Facilities/Finance. |
| PAGE-005C | P1 | TODO | — | — | NIL/Retention. |
| PAGE-005D | P1 | IN_REVIEW | /root | [Opponent links](#opponent-programs-from-games) | Personal Schedule. |
| PAGE-006 | P1 | TODO | — | — | League-page integration epic. |
| PAGE-006A | P1 | TODO | — | — | Overview/Scores. |
| PAGE-006B | P1 | IN_REVIEW | — | [Preflight](#rankings-and-bracketology) | Standings/Rankings. |
| PAGE-006C | P1 | IN_REVIEW | /root | [Scouting](#public-program-scouting) | Statistics/Programs. |
| PAGE-006D | P1 | IN_REVIEW | — | [Preflight](#rankings-and-bracketology) | Tournament. |
| PAGE-007 | P1 | IN_REVIEW | — | [preflight](#dynasty-pace-and-history) | History. |
| PAGE-008 | P1 | TODO | — | — | Setup/offseason/recovery integration epic. |
| PAGE-008A | P1 | TODO | — | — | New Dynasty/Settings. |
| PAGE-008B | P1 | TODO | — | — | Postseason/offseason decisions. |
| PAGE-008C | P1 | TODO | — | — | Backup/Recovery. |
| NFR-001 | P1 | TODO | — | — | Performance/loading isolation. |
| NFR-002 | P1 | TODO | — | — | Accessibility/resilient layout. |
| NFR-003 | P1 | TODO | — | — | Copy/failure states. |
| REL-001 | P1 | TODO | — | — | Inventory closure. |
| REL-002 | P1 | TODO | — | — | One-fingerprint automated release suite. |
| REL-003 | P1 | TODO | — | — | Two packaged seeded careers, Program and Coach control. |
| REL-004 | P1 | TODO | — | — | Full visible-control regression. |
| REL-005 | P1 | TODO | — | — | Independent visual craft review. |
| REL-006 | P1 | TODO | — | — | Package/performance/reload/recovery. |
| REL-007 | P1 | TODO | — | — | Shared T3 handoff. |

## Session log

### 2026-12-13 — Batch Android updates

- Delivery workflow only, based on be9354f. AGENTS.md, the Git workflow
  and verification workflow now group changes until Gavin asks for a phone
  update. Keep each outstanding touch flow with its PR for the combined run.
- Exercised the documented commands with disposable Git history on the Mac.
  First handoff, empty wave, two changes, a late merge, a stale writer,
  a second handoff and unrelated history behaved as expected. No game,
  APK, real delivery checkpoint, save or acceptance status changed.
- Next phone handoff should establish the local checkpoint from the actual
  delivered revision after testing the combined update and relaunch.

### 2026-12-12 — Rust verification and Windows backup checks

IN_REVIEW on `t3/investigate-rust-check-stall` from `f8e3ff9`. The earlier
[Linux run](https://github.com/gavinanelson/cbb-game/actions/runs/49064910891/job/150924986282)
failed reading an ignored Careers report. The
[Windows run](https://github.com/gavinanelson/cbb-game/actions/runs/49064910890/job/150924926915)
reported access denied on the pending backup. The Careers test uses the
versioned fixture from `63639c2`. The storage flush opens existing staging
files with write access. Both workflows align Cargo settings. PRs show
compilation separately and check storage recovery on Windows.

Independent preflight by `rust_check_review` on the working diff against
`f8e3ff9` reviewed the file handles, fixture blob `0cd9247d`, cache keys and
scope. Workflow policy, six focused Node tests, YAML and shell syntax, and
locked Cargo metadata selection for sim-soak and sim-storage passed.
Local macOS preflight passed actionlint, Rust formatting, all 19 storage
recovery tests and three Careers tests without generated evidence. The
release-only calibration remained opt-in. No game processes, ports or
acceptance runs. Next check Windows recovery and
Linux PR results, then main verification, package jobs and subsequent cache
restores. No product acceptance status changes.

### 2026-12-12 — Campus Dome application identity

IN_REVIEW on `t3/game-logo-options` from `d4203c3`. The main logo uses the
original drawing. The compact version covers navigation, the favicon and
platform icons through 64 px. The generator, desktop brand assets, Windows
packaging configuration, tests and brand and release docs changed. No
game-loop or page acceptance status changes.

Independent asset review on base `d4203c3`, brand manifest SHA-256
`04652ab31859492a57d9ae932fd194e7b9131aac25d9e0bafb53def0f33643d7`.
The reviewer made no edits or launches. `npm run brand:verify`, SVG checks,
scanline checks across nine PNGs and byte comparisons of all fourteen ICO
and ICNS images passed. First issue found in the packaging configuration
was Windows skipping resource edits, including the application icon.
Switched to `signExecutable: false` for unsigned icon embedding. Four brand
tests and six packaging configuration tests passed.

The initial macOS arm64 preflight used `apps/desktop/release/mac-arm64/cbb-dynasty.app`
after the native release build, desktop build and `builder:dir`. The app.asar
SHA-256 was `f18f733494d14035b976821697ac240c790ad5f02f2880e6414f7c30460e4918`.
The bundled ICNS and renderer SVG matched the source files. Under
`mac-queue game`, `node artifacts/design/check-dome.mjs` created a separate
Air Force coach save per run, reopened it after quitting and verified the
32 px mark on Home. Producer `dome-runtime-c18VFi` and independent reviewer
`dome-runtime-xDTTbw` under `artifacts/design/` each captured
`campus-resume.png` at 1280×800 with no recorded errors. Those runs predate
the request for a PNG renderer asset.

For the PNG revision, both navigation layouts and the favicon now use
`app-mark.png`. The new brand manifest SHA-256 is
`396b4816857d035b8e8c0110a23ce147fa3799d2cee5454c716dc12bfb9d3092`.
The 42 App and packaging tests and four brand tests passed. Rebuilt
app.asar SHA-256 `e6b6c104a784d29bc553fa0bb312cdc0864761dbcca01114c98134e8ce69da3c`
contains the compact 64 px PNG. The same harness checked the favicon URL,
PNG dimensions and 32 px rendering on create and relaunch in producer
`dome-runtime-GnmfYs` and independent `dome-runtime-lDqIZe`. Both runs
recorded empty fault logs. No remaining processes, ports or acceptance
runs. Next review the Windows packaging change and verify native Windows
and Linux appearance. The game-start verification priority remains unchanged.

### 2026-12-12 — Direct-control college game timing

IN_PROGRESS on t3/college-regulation-clock from 430c2b2. Scope is the optional
pregame 5-on-5 exhibition, its renderer, controls and timing. The earlier
score-target prototype and captures cannot verify this version. The saved
dynasty game loop remains separate and unverified. Next exercise both half
lengths, late clock rules and transitions on a disposable due-game profile.

Direct-control preflight review on base 3708a61, da09eaf45aea52ba
(game.ts). No reviewer edits, process, port or acceptance run. A 120 Hz
probe at /tmp/cbb-rvw.oy4myF/probe.cjs reproduced the first failure at a
172 ms shot-clock deadline. The 170 ms gather cleared the deadline but was
whistled. Next compare against the original clock within the frame and test
the same boundary at both horns.

Direct-control review follow-up on 3708a61, same probe and game.ts scope.
No reviewer edits or acceptance run. At 1,200 idle ticks after a controlled
tip, a backcourt violation gave the opponent a baseline restart and 30 seconds.
Next correct the frontcourt inbound and 20-second reset under Rule 2-11.6.d.6.
The 168/170/172 ms release boundaries now pass on both clocks.

Independent simulation handoff for direct control on 3708a61. No checkout
changes, running processes, ports or acceptance runs. Vitest ran 32 scrimmage
tests on 02dbad00fa86. The probe confirmed the 172 ms fix on 297a879b42c4.
The second script, /tmp/cbb-rvw.oy4myF/lastplay.cjs, then found an illegal
controlled field goal after an inbound with 0.243 seconds left. The frontcourt
restart correction is in the worktree. Next reject controlled attempts on
tap-only restarts, cover both cases and repeat the packaged route.

### 2026-12-12 — Direct-control timing preflight handoff

IN_REVIEW on origin/main 3708a61. The 3D exhibition is separate from the
canonical LOOP-002 through LOOP-005 paths. It cannot close their P0.
Game logic digest 0d4965610d54, Mac arm64 app.asar 71e59f4f820a5176151f1bc816219c9e6cb529cade7e1ea66b929ac64c18e0db,
apps/desktop/release/court-regulation. Local diagnostic files live in
artifacts/verification/court-timing-71e59f4f and /tmp/cbb-regulation.y4MlBU.
No acceptance manifest. No owned processes or ports remain.

- The regression suite now includes 20-second frontcourt restarts, the
  tap-only window and shot release timing within a simulation frame.
  The final focused run passed 56 tests. Two separate scripted game-model
  runs reached halftime and final at 2,400 and 1,200 game seconds. Earlier
  workspace, workflow, formatting, lint, types, verification and traceability
  checks passed in preflight. The 3D dependency required dependency checks.
  Electron, Vite and Zod pins and the transitive lock were updated. The root
  builder uses a patched tar override. The high audit gate cleared with 13
  moderate findings. The builder produced a local ad-hoc signed Mac app.
- On an isolated mode-instant due-game fixture, Home → Day 160 Willow Grove
  game preview → 5-on-5 scrimmage opened both lengths. Tipoff, pause,
  timeout, resume, camera changes, icon pass, shot, exit and full relaunch
  ran without reported page, console or request errors. The same pending
  game and 0–0 record returned. Season, results and checkpoint rows matched
  the seed. League memory and its SQLite sequence were initialized.
- Reviewed setup, possession and timeout images. Five sizes with four
  effective CSS sizes each covered setup, with controls scrolling at high
  magnification. Independent review reproduced model defects before the
  fixes. Next independently verify a full packaged game through halftime
  and final with a physical controller, actual zoom and motion settings.
  The complete official season-mode proofs remain outstanding.

PR #3 integration with 6704dd7, IN_REVIEW. Preserved both session histories
after the log conflict and checked the merged pregame markup and tests.
67 focused tests passed. The rebuilt Mac package in release/court-integrated
(app.asar 4655b0df9e19dba2c51ea002186825305feaefb6eb0742b0aeed494079fa966a)
opened the redesigned Day 160 Willow Grove game preview from an isolated
due-game save. Both lengths, pause, timeout, resume, passing, shooting, camera
and exit worked in preflight. Relaunch returned the pending matchup at 0–0.
Season, results and checkpoint rows matched the seed. No observed console,
page or request errors. Local artifacts/verification/court-timing-4655b0df
contains diagnostics only. Test processes and ports closed. Full-game,
controller and independent acceptance checks above remain outstanding.

### 2026-12-12 — Shorter development checks

- [PR #1](https://github.com/gavinanelson/cbb-game/pull/1) moves native
  packaging and full Linux verification to main and manual dispatch. The
  earlier [package runs](https://github.com/gavinanelson/cbb-game/actions/runs/49054542757)
  restarted on each push. PRs select changed Rust crates separately from the
  desktop build, TypeScript tests and Electron previews.
- The local PR commands took 37 seconds with installed dependencies, excluding
  the separate screenshot job. TypeScript, staging, verification and traceability
  tests passed. A simulated sim-models change selected only that package and
  passed Clippy and 10 tests. The traceability audit had 14 references to
  local-only outputs. Those paths remain documented as historical outputs.
  The audit reports zero errors, 41 warnings and zero verified requirements.
- Next, confirm hosted PR checks and the main package matrix after merge.
  No gameplay or acceptance status changed.

### 2026-12-12 — First hosted runner preflight

- Infrastructure follow-up for source 430c2b2. [Verification](https://github.com/gavinanelson/cbb-game/actions/runs/49053859324)
  stopped Electron fixture capture at Linux sandbox startup.
  [Packaging](https://github.com/gavinanelson/cbb-game/actions/runs/49053859203)
  failed on missing shared package builds for macOS and Linux and npm.cmd
  EINVAL on Windows. No game acceptance state changed.
- The runner branch prepares the Linux Electron helper, builds shared
  workspaces before desktop tests and launches npm through Node. Actionlint,
  workflow policy, toolchain checks, 112 verification tests, 472 TypeScript
  tests and both local previews passed.
- On e087a95, [hosted screenshot capture](https://github.com/gavinanelson/cbb-game/actions/runs/49054135208/job/150889963625)
  passed. [Windows](https://github.com/gavinanelson/cbb-game/actions/runs/49054135146/job/150889910456)
  passed toolchain validation and failed Prettier on both workflow files.
  A checkout with core.autocrlf=true reproduced both failures. After pinning
  detected text to LF, both passed and all 1,014 checkout files matched their
  Git blobs. [Windows on 8244fcb](https://github.com/gavinanelson/cbb-game/actions/runs/49054542757/job/150891377982)
  passed the formatting gate and exposed three Unix-only native loader path
  assertions. The test fixtures now use absolute paths for the host platform.
  All four resolution tests passed locally under both Node path implementations.
  The local suite passed 472 TypeScript and four staging tests. Hosted Windows
  verification remains pending. No production loader behavior changed.
### 2026-12-12 — Personal 2026–27 league

- User-directed work outside the 87-item certification registry takes priority
  in this isolated worktree at `430c2b2`. LOOP-003/004/005 belong to the
  concurrent gameplay checkout. Their diagnostic handoffs and ownership
  are unchanged. No historical package or acceptance runs exist here.
- REAL-01 (root, IN_REVIEW) owns data, creation, rosters and integration.
  REAL-02 (schedule, IN_REVIEW) owns regular-season fixtures and validation.
  REAL-03 (postseason, IN_REVIEW) owns postseason brackets and selection.
  Reproduce with a new 2026–27 dynasty, select Auburn, inspect roster, SEC
  and schedule, reopen from SQLite and exercise tournament progression.
  Existing saves keep their programs, players, schedules and rules.
- REAL-02 handoff, IN_REVIEW. Schedule table SHA-256 `e3ab7e2e…` on
  `430c2b2`. [Sources, exclusions and corrections](../crates/sim-world/data/schedule-2026.md).
  The TSV, season generator, Division I module and season validation model
  passed all six generator tests and 100 randomized calendar checks. The
  first Clippy failure in the separate roster loop was corrected by root.
  No ports, processes or acceptance runs. Next verify a result-dependent
  invitational and standings after restart.
- REAL-03 handoff, IN_REVIEW. Scope digest `b0c9ac6e8f5ac2fd8febf59a23650d97c7c9ace9e03ac3953d48db2a867d136d`
  on `430c2b2`. Changes in sim-postseason, sim-models tournament rules,
  season seeding, orchestration boundaries and postseason progress. The
  16 postseason tests, 4 focused Division I tests and Clippy passed.
  No running processes, ports or acceptance runs. No failed automated step.
  Next reproduce through a packaged dynasty. [Known limits](../crates/sim-postseason/2026-27.md)
  include estimated team sheets and some tournament dates, fixed seeds
  and processing conference tournaments after the regular season.
- REAL-01/02/03 independent review at preflight base `430c2b2`, no edits,
  sessions, ports or manifests. Nine focused binary tests passed. The audit
  verified unique school, athlete and event counts and sampled Big Ten and
  Auburn dates. Review found the Advance path skipped to day 364 and winless
  rankings sorted by ID. Next verify the new checkpoint, journal reload and
  published preseason polls on the integrated build.
- REAL-01/02/03 independent recheck of `0570f8b` and weekly poll changes.
  No writes, sessions, ports or acceptance runs. All 50 opening poll positions
  and vote totals matched the source. The 397 unique logos, SHA-256 digests,
  school names and IDs, and league keys matched across source and dist. The
  day-287 SQL handoff and pending dashboard were confirmed in source. A stale
  ready message still used the checkpoint day, now corrected to use the game
  date. Next verify the integrated package and its reopened schedule.
- REAL-01/02/03 integrated preflight, source `95d4ed5` on `bd70d75`.
  The [opening data](../crates/sim-world/data/division1-2026.md), native
  bindings and desktop now restore tournament games on the schedule, update
  weekly polls and render school and league logos on the exhibition court.
  The 475 TypeScript, four staging and 115 verification tests passed before
  court integration. Typecheck, lint, Clippy, three roster tests, three
  calendar tests, the SQLite Auburn season and archive test with supplied
  tournament wins, desktop build and fixture previews passed. The local
  arm64 release build used opt-level 1 without LTO, ad hoc signing and no
  notarization. SHA-256 for app.asar was
  `d0fec6c915f15875908bfcb9559e32e339e3dc040a72b2f78c3597c001c63384`
  and for the native module
  `dd754034abb24c36602851475b64408276860d48019f3e488f694345c750eb53`.
- Root packaged preflight on December 12, 2026, disposable profile
  `/tmp/cbb-real/auburn-fyfG6B`, log `/tmp/cbb-real/pack2.log`. Created
  Auburn through visible controls. All 397 logos decoded, SEC and Big 12
  returned 16 schools each, ACC and Big Ten 18 each. Checked roster,
  standings, Players Era, both Alabama dates and the exhibition tipoff.
  Returned to the matchup and completed day 163 vs SE Louisiana, event
  401920798, in Instant. Full quit and relaunch restored the 1–0 record,
  0–0 SEC and a single 119–48 final opening the same score. No observed
  renderer or request failures. Reviewed the picker, standings and 3D court.
- Independent Alabama preflight on that package, no source edits. Created
  Alabama, opened Team, League, SEC standings and Schedule, quit, reopened
  and compared all 15 names, 16 members and 30 scheduled pairings including
  January 30 vs Auburn and March 6 at Auburn. The SEC and Alabama logos
  decoded on both visits. The first text check failed on whitespace.
  Rechecking the saved accessibility tables resolved jersey-prefix warnings.
  No app errors or game progression in this run. Disposable evidence in
  `/tmp/cbb-bama-preflight-JCGG6b/`. No remaining owned sessions or ports.
  All runs are preflight, with no immutable acceptance IDs. Next reproduce
  a conditional invitational and March progression in the package, then
  verify all three modes, the full visual matrix and independent acceptance.
- REAL-01 half-court follow-up, IN_REVIEW. Source `7c59c67`, packaged
  app.asar SHA-256 `24f09dfdf8e7f289229f4fbee2a40b32c296a76217923a6a19f6da2720aef6b9`.
  The 3D court now draws the school mark at 18 feet directly on hardwood.
  Removed the backing disk and rings. Forty focused tests, typecheck,
  formatting, lint and packaging passed. Repeated the Auburn journey on
  seed 8675309, disposable profile `/tmp/cbb-real/auburn-gnxm3u`, log
  `/tmp/cbb-real/pack3.log`. Reviewed both camera angles from tipoff through
  moving past half court, with both SEC marks visible in Broadcast.
  The 119–48 Instant result reopened after a full restart. No observed
  renderer errors, failed requests, remaining game sessions or open ports.
  Preflight only. The prior Alabama review predates this visual change.


### 2026-12-12 — GitHub and T3 setup

- Infrastructure only. The initial private GitHub snapshot excludes concurrent
  gameplay edits, local profiles, outputs and acceptance runs. Historical links
  refer to the original checkout. No game task or certification state changed.
- [Delivery and screenshots](AGENT_GIT_WORKFLOW.md) describes PR ownership,
  review and merging. Clean install, typecheck, workflow policy, Actionlint,
  formatting, 472 TypeScript and 112 verification tests passed locally.
  Dashboard and Schedule fixture previews captured at 1680×909. No immutable
  acceptance run was started. The next game task remains LOOP-003.
- Existing npm audit results include 11 high and one critical finding.
  Dependency PRs must address the audit gate. Old verification snapshots were
  compressed locally with transparent filesystem compression and copy-on-write
  clones. All 1,473 inventoried file hashes matched afterward.

Append one entry per orchestration session. Do not overwrite prior entries.

### 2026-08-03 — workflow reset

- Acknowledged that prior green test/capture reports did not prove the user's
  actual game-launch flow or the requested visual quality.
- Established the root instructions, canonical backlog, verification loop, and
  mutable status ledger.
- Split oversized system and page epics into 87 checkpointed task IDs with an
  explicit acyclic dependency graph, priority, interruption state, immutable
  evidence attempts, and independent review.
- Reset implementation and release tasks to `TODO`; historical evidence may be
  reused only after it is tied to the current build/save and reproduced under
  the new evidence rules.
- Read-only repository audit confirmed that the preview story is API-only, the
  packaged proof is stale/partial, visual captures are synthetic rather than
  independently reviewed, browser saves are shared, and the production style
  stack contradicts its own documented radius/border rules.
- Next: FND-001, then FND-002 through FND-004 serially.

### 2026-08-03 — FND-001 support audit handoff

- Task/agent: `FND-001`, read-only support by `/root/fnd001_support`; no files
  changed and no T3 tab used. The root retained ledger ownership.
- Source/runtime: the repository still has no `HEAD` and all source is
  untracked. The support audit's path+NUL+bytes source digest was
  `70eb02b224465be5410540b1b4b001ec1685fbb1ea9422f38fd43132ce051940`
  over 900 files; this differs from both the root's documented-digest
  experiment and the concurrent operator run directory, so no digest is yet
  accepted as the canonical FND-001 fingerprint.
- Saves: the current preview source is
  `apps/desktop/.cbb-preview/cbb-dynasty-preview.sqlite`, SHA-256
  `8bca1807e5db4b53458c632ef79cd7fa26425a5ce85c3481b5a107174720a71b`,
  schema 20, Program control, season 2026/day 160. Its controlled day-160 game
  is final while `game_results` has zero rows, so it is not a clean due-game
  fixture. The preserved pre-playtest copy is SHA-256
  `299989d0be9a9cc9dc1b43e3804a0aebcbde44931fde4028af29e644755d5fb9`.
- Build/processes: the only packaged macOS app is a stale July 30 artifact
  (`app.asar` SHA-256
  `81b8e21ded1f860dafa36c1e74210897aa93f5ad03b02fa2a6b414c26320a97c`).
  A root-owned Vite process remains on port 5173 for current-source diagnosis;
  it is not acceptance evidence. Installed Node/npm are 26.0.0/11.12.1 rather
  than the pinned 24.18.0/11.16.0; use `mise exec` for clean gates.
- Reproduction state: the concurrent operator's first attempt under
  `artifacts/acceptance/FND-001/e1d47111292cbba5d1dd22b60b0800ba6289053e427926be9ccc69edb3b5d1a2/initial-reproduction-20260803T201911Z/`
  reached a `future-schema` startup failure, not the reported Play failure,
  and has no manifest yet. Preserve it as a failed diagnostic attempt.
- Next action: launch current renderer/native outputs against a copied schema-20
  database in one isolated profile per mode, then create a fresh uniquely named
  and hashed package for authoritative reproduction. Do not mutate the shared
  preview save or promote the stale package evidence.

### 2026-08-03 — FND-001 isolated current-source diagnostic

- Task/owner: `FND-001`; root performed a browser-only diagnostic while
  `/root/fnd001_runtime` continued the Electron operator run. No implementation
  file changed. T3 `preview_status` and `preview_open` both reported that no
  automation host was available; the in-app-browser fallback was also
  unavailable.
- Starting state: copied the current schema-20 preview save (source SHA-256
  `8bca1807e5db4b53458c632ef79cd7fa26425a5ce85c3481b5a107174720a71b`)
  to `/tmp/cbb-fnd001-preview.j49wk6/.cbb-preview/` and launched current Vite
  plus the current staged native addon from that temporary working directory
  on port 5174. The original source digest remained unchanged.
- Visible reproduction: Home loaded Silver Harbor at season 2026/day 160 with
  the Day-160 final and Day-165 Stone Falls game. Opening that exact preview
  allowed visible selection of Instant, Watch, and Live Coach, but every mode
  exposed the same disabled `Advance calendar to play` control. Returning Home
  and clicking the enabled `Advance / Next decision or game` control issued a
  real preview-native request that returned HTTP 400 with
  `validation-failed: The native simulation rejected this operation`, left the
  save on day 160, emitted a failed-resource console error, and showed no
  visible failure or recovery action.
- First failing step: advancing the copied reported save to the Day-165 due
  state. Therefore the exact `mode -> Play` step is not reachable from this
  save and this diagnostic does not certify the full reported flow.
- Route/visual findings: Game Plan and Practice/Development eventually rendered
  substantive saved-dynasty surfaces, so they were not permanently unavailable
  in this run. Their long framed loading states can resemble unavailable pages.
  Home also exposes two controls with the same exact-game accessible name for
  the Day-165 preview. These findings remain diagnostic until the formal
  inventory and visual tasks.
- Commands/processes: root used visible-control Playwright against the isolated
  dev server only after T3 and the in-app browser were explicitly unavailable.
  Root-owned Vite servers remained on ports 5173 (shared read-only diagnosis)
  and 5174 (isolated copied save) at handoff. No packaged acceptance claim was
  made.
- Exact next action: finish the independent Electron operator attempt, preserve
  every failed manifest, then build and hash one current-source package and
  repeat on per-mode isolated copies before independent review.

### 2026-08-03 — FND-001 Electron operator handoff

- Task/owner: `/root/fnd001_runtime` finished its bounded operator assignment
  and released all file/process ownership; root resumed `FND-001`. Only new
  immutable files under `artifacts/acceptance/FND-001/` were added.
- Fingerprints: operator source fingerprint
  `31ad0f871eab7de9820a6f098a8f9e53e9d62d572a3f58a2a014facc713a381a`;
  diagnostic unpackaged-build fingerprint
  `ab717a1339c3c759228cf127c8d260b1650755dadc459d7e7d98da22190e7f0e`;
  source-save SHA-256
  `8bca1807e5db4b53458c632ef79cd7fa26425a5ce85c3481b5a107174720a71b`.
- Canonical failed attempt:
  `artifacts/acceptance/FND-001/ab717a1339c3c759228cf127c8d260b1650755dadc459d7e7d98da22190e7f0e/fail-advance-before-play-20260803T203120Z/`.
  It contains the three isolated Electron user-data copies, visible-control
  traces, stable route/game screenshots, state snapshots, result JSON, and the
  operator script. Root must add/normalize `manifest.json`; screenshots remain
  implementer-reviewed and visually failing, not independently approved.
- Reproduction: the exact Day-165 Stone Falls preview opened and Instant,
  Watch, and Live Coach each selected through their visible card. In every
  isolated copy the primary remained disabled as `Advance calendar to play`.
  Returning Home and clicking enabled `Advance / Next decision or game` left
  the UI on day 160, left each copied database byte-identical, showed no visible
  error, and left the same disabled game action after reopening. The exact Play
  click was therefore unreachable.
- Failed historical attempts remain immutable under `e1d471…` (schema-20
  rejected by stale native), `760b9963…/retry-compatible-native…` (hydration/
  click-interception), `retry-visible-card…` (wrong advance locator), and
  `retry-global-advance…` (decisive run copied into the canonical directory).
- Processes: operator Electron PIDs 69843/69936/70042 on CDP ports
  51867/51881/51920 all exited with code 0. No operator process remains. Root
  Vite ports 5173 and 5174 remain separately tracked.
- Remaining failures: no matching fresh packaged app, no canonical manifest,
  no package SHA-256, no exact Play click, and no independent reviewer. The
  task remains `IN_PROGRESS`.
- Exact next action: normalize the failed manifest, produce a current-source
  package with the pinned toolchain, hash it, repeat the visible Advance and
  three-mode flow on isolated copies, then assign independent review.

### 2026-08-03 — FND-001 fresh packaged baseline handoff

- Task/owner/state: root completed the current-package operator pass and moved
  `FND-001` to `IN_REVIEW`; `/root/fnd001_review` is the assigned independent
  reviewer. No product implementation files changed.
- Build: `mise exec -- npm run package:dir` exited 0 using Node `v24.18.0`, npm
  `11.16.0`, Rust/Cargo `1.97.1`. Source SHA-256 is
  `e65e1d011fb539bd2408e632542644820466fbdd1f209819b2b7050224c897f6`;
  build fingerprint is
  `0de90cc778c3b18cf1606464905ef9bafd66f97fb8b9570b3d78cdf4eb81d0a2`.
  The frozen package is
  `apps/desktop/release/fnd001-0de90cc778c3b18c/cbb-dynasty.app`; its sorted
  directory digest is
  `551fef646753663acb3e7bd4ba159f21f5ce802a60a39f3975d6c57eaa9efd3d`,
  and deep strict code-sign verification passed. Component hashes and the
  exact fingerprint algorithm are in `fingerprint.json`.
- Evidence: canonical packaged run
  `artifacts/acceptance/FND-001/0de90cc778c3b18cf1606464905ef9bafd66f97fb8b9570b3d78cdf4eb81d0a2/packaged-baseline-retry-20260803T205425Z/manifest.json`.
  A preceding immutable harness setup failure is preserved at
  `packaged-baseline-20260803T205207Z/manifest.json`; it launched no app and
  makes no runtime claim.
- Reproduction: three fresh user-data profiles each received a copy of source
  save SHA-256
  `8bca1807e5db4b53458c632ef79cd7fa26425a5ce85c3481b5a107174720a71b`.
  Through visible controls, the operator opened the exact Day-165 Stone Falls
  preview and selected Instant, Watch, and Live Coach. In every mode, the
  visible enabled Home Advance control returned to ready without changing day
  160 or any database byte. The reopened mode retained disabled text
  `Advance calendar to play`; therefore the exact Play click and all downstream
  final/reconciliation/relaunch checks were unreachable.
- Diagnostics: all three packaged processes exited 0; no Electron process or
  CDP port remains. The renderer recorded zero console errors, page errors,
  failed requests, or error responses and displayed no failure/recovery state.
  Game Plan and Practice rendered substantive primary destinations.
- Visual review: root marked the 1440x900 representative Home, Gamecast, Game
  Plan, and Practice captures as failing the current direction because of
  nested rectangular containment, weak/inconsistent rounding and padding,
  competing hierarchy, and awkward compressed labels. This is not the pending
  independent review.
- Runtime constraints: T3 `preview_status`/`preview_open` and the in-app browser
  were explicitly unavailable. The packaged UI flow used Playwright over the
  packaged Electron CDP endpoint only after those failures; it made zero direct
  mutation calls. The original preview save remained byte-identical.
- Exact next action: independent reviewer reproduces the first failure on fresh
  isolated copies of this exact package/save and records `M`. Root then decides
  `PASS` versus reopening from the worklist criteria; `FND-002` remains gated
  until `FND-001` reaches `PASS`.

### 2026-08-03 — FND-001 independent review and root decision

- Reviewer: `/root/fnd001_review` independently reproduced the fresh packaged
  baseline and completed `R`, `V`, `C`, `F`, and universal `M`. Canonical review
  manifest:
  `artifacts/acceptance/FND-001/0de90cc778c3b18cf1606464905ef9bafd66f97fb8b9570b3d78cdf4eb81d0a2/independent-review-retry-20260803T210658Z/manifest.json`
  (manifest SHA-256
  `08ba0207772ccd8ec114d988dc056786a5175b3b0f1ee0cbdec890f9afca31e1`).
  The preceding setup-only failure is preserved at
  `independent-review-20260803T210411Z/manifest.json`; no app launched in that
  attempt.
- Independent reproduction: physical pointer input opened the exact Day-165
  Stone Falls preview and selected Instant, Watch, and Live Coach in fresh
  isolated profiles. Each visible enabled Home Advance action silently returned
  to ready on day 160; each copied database stayed byte-identical; reopening
  left `Advance calendar to play` disabled. The literal Play/start click was
  `NOT_RUN_UNREACHABLE` because this earlier P0 blocked it.
- Integrity/diagnostics: frozen package digest
  `551fef646753663acb3e7bd4ba159f21f5ce802a60a39f3975d6c57eaa9efd3d`
  and source-save digest
  `8bca1807e5db4b53458c632ef79cd7fa26425a5ce85c3481b5a107174720a71b`
  were unchanged; deep strict code-sign verification passed. All three runs
  recorded zero console errors, page errors, failed requests, and error
  responses. PIDs 19301/19653/19661 and CDP ports 55643/55731/55744 exited 0;
  no forced kill, listener, or packaged process remains.
- Manual visual review: product quality remains `FAIL`. The reviewer confirmed
  excessive nested rectangular containment, nearly square/inconsistent radii
  and padding, compressed Game Plan hierarchy, duplicate navigation/identity,
  competing global and route primary actions, and an unsatisfiable disabled
  Gamecast action. Game Plan and Practice/Development were substantive primary
  routes in this saved state.
- Root decision: `FND-001` is `PASS` because its scope is to freeze and capture
  the current broken truth, and a different agent reproduced the exact earliest
  blocking step and all consequences on the same fingerprint. This does not
  pass or close P0-GAME-START, prove a valid due-game start, or satisfy any
  final/reconciliation/relaunch gate. Those failures remain explicit inputs to
  FND-003/FND-004 and the later LOOP tasks.
- Dependency transition: `FND-002` is now the only dependency-ready canonical
  task and is `IN_PROGRESS` under `/root/fnd002_inventory`; no later task has
  started.

### 2026-08-03 — FND-002 pre-correction inventory handoff

- Owner/checkpoint: `/root/fnd002_inventory` produced and froze the first
  source inventory under source fingerprint
  `7586b25eb5ca4a7a33337a2087aa3af334b005e8a44dab72d49d8a8173093f63`
  (900 files; 11,975,353 bytes). Immutable manifest:
  `artifacts/acceptance/FND-002/7586b25eb5ca4a7a33337a2087aa3af334b005e8a44dab72d49d8a8173093f63/source-inventory-20260803T212216Z/manifest.json`.
- Coverage before correction: TypeScript AST extraction found 333 native
  interactive templates across 32 production TSX files. Semantic expansion
  produced 431 unique stable records: 28 routes, 2 redirect contracts, 10
  drawer/dialog/menu/unavailable surfaces, 62 dynamic instances, and 329
  retained action templates. It recorded 196 working, 186 partial, 29
  placeholder, 12 redundant, 4 unavailable, and 4 broken classifications plus
  9 duplicate action-tuple groups. Six initially line-bearing IDs were replaced
  with semantic IDs and all initially unmapped source components were resolved
  or assigned an explicit cross-route scope before freeze.
- First evidence failure: the authoritative UI documents still claimed 26
  current `RouteId` values, while production declares 28. Their supposedly
  exhaustive matrix omitted `league-overview` and contextual `program-detail`.
  The run is therefore `REVERIFY` with evidence currency
  `SUPERSEDED_PENDING_DOCUMENTATION_CORRECTION`; it is preserved and must not
  certify FND-002.
- Root correction: `docs/product-quality-standard.md` and
  `docs/page-purpose-ia.md` now state 28 routes; their exhaustive page-purpose
  and current-route migration matrices both include League Overview and the
  contextual Program dossier; source-aware return semantics are explicit; and
  Overview is included in the target League workspace. This required source
  change invalidates fingerprint `7586b25e…` by design.
- Exact next action: compute the corrected source fingerprint, regenerate the
  inventory into a new immutable run, compare the separate route-graph support
  audit, then move FND-002 to independent review. FND-003 remains gated.

### 2026-08-03 — FND-002 corrected route-graph support handoff

- Agent/scope: `/root/fnd002_routes` completed a static support-only audit of
  routes, redirects/aliases, contextual return state, navigation groups, and
  layered surfaces. It did not classify the owner’s full control inventory and
  cannot certify FND-002.
- Corrected-fingerprint evidence:
  `artifacts/acceptance/FND-002/741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a/route-graph-support-20260803T214342Z/manifest.json`
  (manifest SHA-256
  `350325bfbc3c4f595b31071f3ae9a3fe8b6042165a9200ae4e2d8060b9413b74`;
  route-graph SHA-256
  `b7f6715d85bc2f1d76639bdbe36c6059506eca52636db1239592548b8ffe39e9`).
  The attached source fingerprint is
  `741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a`;
  this later ledger-only handoff does not alter the route/inventory-owned scope.
- Coverage: production union, support graph, product-quality page-purpose
  matrix, and page-purpose migration inventory each contain 28 unique routes
  with zero missing/extra rows. The shell has 16 sidebar destinations, zero
  unconditional redirects, three same-surface/family aliases (`roster`,
  `schemes`, `leaderboards`), two contextual routes (`live-game`,
  `program-detail`), one lifecycle-only route (`new-dynasty`), and 14 layered
  modal/drawer/overlay paths plus one inline alertdialog and one popover.
- Exact-target risks for owner/reviewer cross-check: Inbox calendar and Game
  Plan Choose mode use plain `live-game` navigation and can lose exact/source
  context; stored preview relaunch does not reapply `previewGameId`; Rotation’s
  Open full profile targets generic Roster; filtered Recruiting selection can
  fall to the wrong prospect; Tournament games lack exact recap entry; and a
  `program-detail` return from `league-overview` is labeled as Standings.
- Limits/processes: this was static evidence only; no runtime process or port
  was opened. Overlay exit behavior and the full control classifications remain
  for the inventory owner and independent reviewer.
- Exact next action: owner incorporates these counts/risks into the corrected
  inventory manifest, then root assigns `/root/fnd002_review`. FND-003 remains
  gated until FND-002 is independently `PASS`.

### 2026-08-03 — FND-002 producer handoff

- Owner/state: `/root/fnd002_inventory` completed the corrected source
  inventory and released it for independent review. `FND-002` is `IN_REVIEW`;
  the producer cannot self-promote it.
- Current frozen manifest:
  `artifacts/acceptance/FND-002/741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a/source-inventory-current-20260803T214513Z/manifest.json`
  (SHA-256
  `e56c6db7f75a810b83ad0c771d84ab837e5ab8561a2ec9f6311922a22656a575`).
  Inventory SHA-256 is
  `106da2997a4020f3e554c4faaa8c9a396f9ac5daf3710baadaafbc9da3c7f1db`;
  fingerprint SHA-256 is
  `3f50c3768fc9a40a009e0561f16d469c5933fb1e99060d21d2e6535ec5a3931e`.
- Fingerprint/scope: acceptance source fingerprint
  `741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a`
  covers 900 files and 11,979,184 bytes after the authoritative route-doc
  corrections. Later changes to `docs/work-status.md` are ledger-only handoffs;
  the manifest records them and revalidated the unchanged 32-file renderer
  scope (1,228,458 bytes; SHA-256 prefix `1f27d278…01ca5d5`).
- Coverage: 431 unique stable records comprise 333 AST-extracted native
  templates, 28 routes, 62 expanded dynamic action instances, two failed
  redirect contracts with zero implemented unconditional redirects, and 10
  layered/unavailable surface records. Classification is 194 working, 188
  partial, 29 placeholder, 12 redundant, 4 unavailable, and 4 broken. The
  inventory records 156 disabled templates, 70 canonical entity targets, nine
  duplicate action-tuple groups, three same-family aliases, and zero unmapped
  source components or line-number-derived IDs.
- Route cross-check: all 28 source routes match both 28-row authoritative
  matrices. Eight exact-target/return risks from route support were merged;
  Inbox Calendar and Game Plan Choose mode were conservatively demoted to
  `partial` because their plain `live-game` navigation loses exact/source
  context.
- Validation/processes: every JSON file parsed, recorded hashes/counts/IDs and
  AST payload parity passed, and no runtime process or port was opened. Runtime
  reachability and visible-control exercise remain explicitly assigned to
  FND-006 rather than being inferred from static source.
- Remaining: independent inventory review; P0-GAME-START remains open from
  FND-001; later FND-006 must exercise controls and disabled transitions.
- Exact next action: `/root/fnd002_review` executes the frozen
  `review-checklist.md`, independently compares source/route samples and counts,
  and writes a separate immutable review run. FND-003 remains gated pending the
  root decision.

### 2026-08-03 — FND-002 failed independent review handoff

- Reviewer/result: `/root/fnd002_review` completed every required mechanical
  and manual trace and returned `FAIL / DOES_NOT_MEET_ACCEPTANCE`; zero manual
  traces remain. The immutable review is
  `artifacts/acceptance/FND-002/741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a/independent-review-20260803T215853Z/manifest.json`
  (SHA-256
  `9f83171fdf0b6e0b048ef88a10c6cda0bd569a708bba2b45e92e91a82ad59951`)
  with `review-report.json` SHA-256
  `8e24acc3b9738828d58d2e4513df9ee3ccc6781c376cb8827792240fda802dd7`.
- Mechanical results that remain valid: 431/431 unique records, 333 independent
  AST templates across 32 production TSX files, all 28 routes, 194/188/29/12/
  4/4 classification counts, 156 disabled templates, 70 canonical targets,
  nine producer-declared duplicate groups, both failed redirects, and all eight
  route-support risks. Artifact hashes, current renderer-scope hash, and route
  matrix parity matched. No field-schema failure or source-static/runtime-proof
  overstatement was found.
- Acceptance blocker `FND-002-REVIEW-001`: the inline identity-pack
  `role=alertdialog` at
  `apps/desktop/src/renderer/editor-pack-settings-view.tsx:409-445` lacks its own
  surface inventory record even though its Cancel/Confirm children are present.
- Acceptance blocker `FND-002-REVIEW-002`: duplicate-action tuple reporting and
  classifications are incomplete. Confirmed missing families include League
  Overview routes for Scores/Standings/Rankings/Statistics/Tournament/Programs,
  nested Strategy Game Plan/Playbook tabs versus header tabs, Program Overview
  continuation actions versus program header tabs, and My Team shell/header/
  `roster` alias. Concrete misclassifications include the Strategy inner tab as
  `partial` and League Overview `Compare all polls` as `working` rather than
  duplicate/redundant candidates.
- Processes/scope: reviewer opened no runtime process or port and changed only
  the new review evidence. P0-GAME-START remains open independently.
- Root transition: FND-002 returns to `IN_PROGRESS` under the producer for a
  new immutable retry; the failed producer/review runs remain unchanged. A
  different reviewer `/root/fnd002_review_retry` must review the repair.
  FND-003 remains dependency-gated.

### 2026-08-03 — FND-002 producer retry handoff

- Owner/state: `/root/fnd002_inventory` repaired only in a new immutable run;
  prior producer/support/review artifacts remain unchanged. FND-002 returns to
  `IN_REVIEW` for a different reviewer.
- Retry manifest:
  `artifacts/acceptance/FND-002/741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a/source-inventory-retry-20260803T221818Z/manifest.json`
  (SHA-256
  `c784638897d61d7228325a19b8caac8caf761334353ae342b2679a050ea6b4fa`).
  Inventory SHA-256 is
  `42d51ee767e5378ea8dd32e045a932fb3b23e88f460e329498e0cf30678c75d7`;
  fingerprint SHA-256 is
  `556eeece4ddff05a68bd979e6af74cd9088748189c1328aa22d8ae4e5362687f`;
  raw extraction SHA-256 is
  `130672055c50386e9d7f7735c897caaaefb18771c8c31f480b4952726f9b080c`.
- Repair `FND-002-REVIEW-001`: added
  `surface.settings.identity-pack-decision-alertdialog` with both openers,
  Cancel/Confirm children, lifecycle/outcomes, and exact anchors at lines
  388/396/409/413/429/436. The audit also records the legacy Rotation
  `role=region` player surface as
  `surface.rotation.persistent-player-inspector`, a placeholder persistent
  region explicitly not mislabeled as a modal.
- Repair `FND-002-REVIEW-002`: a mechanical route-navigation/co-visibility
  reconciliation now defines 23 duplicate groups with 94 unique resolved
  members. Every one of 450 records has a duplicate-audit disposition;
  confirmed noncanonical duplicates are `redundant`, prior classifications are
  preserved for audit, and six Back/Continue/Home-review workflow contexts keep
  a documented non-redundant rationale.
- Validation: 450 unique records; every group reference resolves; every group
  has at least two members plus simultaneous-visibility rationale; 333/333 raw
  AST parity; unchanged renderer hash; 28/28/28 route parity; zero unmapped;
  156 retained disabled templates; 71 canonical targets. Classification is
  now 149 working, 188 partial, 30 placeholder, 75 redundant, 4 unavailable,
  and 4 broken. No process or port was opened.
- Fingerprint: the retry remains attached to implementation/source fingerprint
  `741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a`;
  intervening changes are structured `docs/work-status.md` handoffs only and do
  not alter the declared renderer/route/inventory source scope.
- Exact next action: `/root/fnd002_review_retry` independently rechecks all 450
  records, the alertdialog/inspector surface contracts, all 23 groups/94
  members, the six retained-context rationales, exact-target fields, counts,
  hashes, and prior blocker closure. FND-003 remains gated pending root review.

### 2026-08-03 — FND-002 retry independent-review failure handoff

- Reviewer/verdict: the different reviewer `/root/fnd002_review_retry`
  completed every assigned trace and returned `FAIL`; zero manual checks remain.
  Root independently reproduced the acceptance blocker in the frozen retry
  inventory. FND-002 returns to `IN_PROGRESS` under the producer and FND-003
  remains dependency-gated.
- Immutable evidence:
  `artifacts/acceptance/FND-002/741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a/independent-review-retry-20260803T223326Z/manifest.json`
  (SHA-256
  `3fa24558639c95443a90336a9226c560c9c49a1e0317a1ac6803e6bc355f947b`)
  and adjacent `review-report.json` (SHA-256
  `a3547948dc1eb09d53fa503e7a89586b947ace510803f5cfe3c28cbe3b557360`).
- First failing check `FND-002-RETRY-REVIEW-001`: eight records retain
  `duplicateActionTupleGroup` references to four groups omitted from the retry
  registry—`duplicate.week-dashboard.exact-recent-result-recap`,
  `duplicate.week-dashboard.exact-next-game-preview`,
  `duplicate.player-dossier.close`, and
  `duplicate.prospect-dossier.close`—while all eight `duplicateAudit` objects
  say `not-applicable` with no group. Both dossier-close pairs also classify
  both members `redundant`, leaving no canonical owner. The report records all
  eight stable action IDs and source anchors.
- Passing checks retained as diagnostic evidence: every referenced artifact
  hash matched; renderer hash remained `1f27d…a5d5`; independent AST comparison
  was 333/333; route parity was 28/28/28; all 450 records and 533 anchors passed
  required-field checks; exact classification counts matched; all 156 disabled
  templates and 71 canonical targets were coherent; the alertdialog and
  inspector repairs passed; and the declared 23 groups/94 members plus six
  retained-context rationales were internally coherent. They do not override
  the failed exhaustive duplicate reconciliation.
- Commands/results: reviewer recomputed hashes, AST payload digest
  `baa7…bff9`, route/document parity, record schema/counts, disabled contracts,
  targets, surfaces, declared duplicate memberships, and a source-wide omitted
  group search. Root repeated the frozen-artifact query and obtained the same
  eight contradictory records. No runtime process, port, preview, product
  source, producer artifact, support artifact, or prior evidence was changed.
- Fingerprint: review remains attached to owned-scope fingerprint
  `741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a`;
  this handoff changes only the mutable ledger.
- Exact next action: create a new immutable producer run preserving the 23
  reviewed route groups and coherently restoring/reconciling the four omitted
  groups. Give each group one canonical owner, update all eight duplicate-audit
  objects and classifications consistently while preserving prior values, and
  rerun the exhaustive source search. The corrected floor is 27 groups/102
  unique members unless the new reconciliation finds more; then assign a third
  independent reviewer.

### 2026-08-03 — FND-002 producer reconciliation handoff

- Owner/state: `/root/fnd002_inventory` wrote only a new immutable evidence run;
  prior evidence, product source, saves, and the ledger were unchanged. Root
  verified the artifact hashes and spot-checked the new group totals and
  canonical owners. FND-002 is `IN_REVIEW`; the producer cannot self-certify.
- Manifest:
  `artifacts/acceptance/FND-002/741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a/source-inventory-reconcile-20260803T224527Z/manifest.json`
  (SHA-256
  `534aab9bccb0467672cdfcc5471093d4e32431080cbd76e1ab8fc13a9e3a68d9`).
  Adjacent inventory SHA-256 is
  `f89afd19b97d0bf856f2d05eac17c09c29e3557dad3ed076514a3757fc5d6001`;
  fingerprint SHA-256 is
  `e7848d5c78a933af07cc0fa0a6ebd565459ebdea9b83995cb0d03cd6db2a9332`;
  raw extraction SHA-256 is
  `bdb238e80963ccfd61404735be15d1552be9ae115c7a3013b98c35e6c08c3ec7`;
  and review-checklist SHA-256 is
  `7667ace5d3b8810595cacd999a62d192acadade46f30d77b8f1bdac8207e027b`.
- Reconciliation: all four omitted groups and eight named records now agree
  across legacy group reference, duplicate audit, classification, preserved
  prior classification, and group membership. The player-dossier header icon
  and explicit prospect-dossier header close are their respective canonical
  owners. A broader source search also added the co-visible demo-score recap
  close and recruiting-budget initialization pairs.
- Validation: 450 unique records/audits; 333/333 AST parity; 28/28/28 route
  parity; 156 disabled templates; 71 canonical targets; zero unmapped records;
  29 groups/106 unique non-overlapping members; exactly 29 canonical owners;
  zero dangling references, contradictory audits, or unresolved same-tuple
  candidates. Four other candidate sets are documented as non-co-visible. The
  prior 23 route groups and alertdialog/inspector surface repairs remain.
- Classification is now 151 working, 185 partial, 29 placeholder, 77 redundant,
  4 unavailable, and 4 broken. These are static current-truth classifications,
  not runtime proof that controls work; FND-006 remains responsible for visible
  control and disabled-lifecycle exercise.
- Fingerprint/processes: the reconciliation remains attached to owned-scope
  fingerprint
  `741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a`;
  later ledger-only handoffs do not change that scope. No process, port, or
  preview was opened and none remains running.
- Exact next action: `/root/fnd002_review_final` follows the immutable checklist,
  independently recomputes source/artifact/group consistency—including every
  legacy group reference and candidate set—and writes a separate review run.
  FND-003 remains dependency-gated until root accepts that review.

### 2026-08-03 — FND-002 final independent-review failure handoff

- Reviewer/verdict: `/root/fnd002_review_final` completed the full required
  reading, all mechanical checks, and manual source traces for both repaired
  surfaces, all 29 groups/106 members, all 14 candidate sets, every disabled
  contract, and every canonical target. It returned `FAIL`; zero reviewer
  traces remain. Root independently reproduced both source conditions. FND-002
  returns to `IN_PROGRESS`; FND-003 remains dependency-gated.
- Immutable evidence:
  `artifacts/acceptance/FND-002/741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a/independent-review-final-20260803T230635Z/manifest.json`
  (SHA-256
  `779e68e8cf955a3510661df07db32c1ec0b24f0bd67446cebebc765970f05be7`)
  and adjacent `review-report.json` (SHA-256
  `5d8e293c0452d9e18f3b9edd0fe9b9f46888dbd2f153b049832017e51bc9be7b`).
- First failing step `FND-002-FINAL-REVIEW-001`: manual group 6 trace
  showed that the Program and National History `Open standings` actions render
  in mutually exclusive perspective branches. The History route header exposes
  only History/Records, so neither action is co-visible with the claimed League
  standings canonical owner. They are neither simultaneous duplicates of that
  owner nor one another, but both were classified `redundant` in
  `duplicate.navigate.standings`.
- Additional blocker `FND-002-FINAL-REVIEW-002`: manual group 24 trace
  showed that the Home schedule-row template maps
  `recentSchedule.slice(0, 3)` and can open three different exact games. The
  timeline canonical renders only one final derived from the first two recent
  results. Only one dynamic instance can overlap, so classifying the entire
  three-row template `redundant` misclassifies valid exact-game actions.
- Passing checks retained as diagnostic evidence: all six producer hashes;
  unchanged renderer SHA-256
  `1f27d278ac00813327d7f68f93f32a57e10a9b938d8373208e8bc072301ca5d5`;
  333/333 independent AST parity; 450 unique records/533 valid anchors;
  28/28/28 route parity; exact classification counts; 156 retained disabled
  templates plus two expanded disabled Strategy instances; 71 valid canonical
  targets; both repaired surfaces; and self-consistent registry mechanics.
  The independent omission search found no additional omitted pair, but the two
  declared-group scope errors invalidate acceptance.
- Commands/processes: all hashes and JSON parsed; a separate TypeScript AST and
  source-scope traversal exited 0; manual 29-group review exited 1 on the two
  blockers. No runtime process, port, preview, product source, producer
  artifact, save, or prior evidence was changed. Current whole-source snapshot
  differs from the producer only through this mutable ledger; owned renderer,
  route, and matrix scope remains unchanged.
- Exact next action: create another immutable producer run. Remove both History
  actions from `duplicate.navigate.standings`, restore their truthful preserved
  classifications/reasons, and mark them non-duplicates unless a genuinely
  co-visible owner is proven. For the recent-result pair, represent the exact
  overlapping dynamic game instance separately—or otherwise scope the audit to
  that one instance—without making the full three-row template redundant.
  Regenerate every count, membership, audit, candidate search, and hash, then
  assign another different independent reviewer.

### 2026-08-03 — FND-002 dynamic-instance producer handoff

- Owner/state: `/root/fnd002_inventory` wrote another new immutable evidence
  run only. Product source, project documentation, saves, packages, and every
  prior run were unchanged. Root verified the final hashes and spot-checked the
  repaired source semantics. FND-002 returns to `IN_REVIEW`; the producer
  cannot self-certify.
- Manifest:
  `artifacts/acceptance/FND-002/741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a/source-inventory-dynamic-scope-20260803T231128Z/manifest.json`
  (final SHA-256
  `53f25357be247223bcb5d17c6e500870f7bc8dbfee9401055a5cf4425ef010b5`).
  Inventory SHA-256 is
  `9e4e1eee38e06b04376a8724d9a66d98b7a5144515a7d5cfa43cf25d1fa45a06`;
  raw extraction is
  `1899726ef06d822cf7ce731596f7c731de775587c07c2ea292a1d2cf1eba600d`;
  fingerprint is
  `6de2b56d1f1b603ea4b95a636bebd52bd68e3ab42e92ced9d098eda6420ffc30`;
  checklist is
  `9c0f6b55cecd0252739bea3b3efdd565ccdd3d986715d5101df77f9c2af7f256`;
  extractor is
  `1124fb995d3085a2e48b142c381c2c307293bae553f6884495080f04d2c621d3`;
  and generator is
  `9f9e4070009e3cbfbdc29d04165bb8b20af999781bd5d0d89580e2e4b814b541`.
- History repair: `duplicate.navigate.standings` now contains only the three
  source-proven co-visible League members. The Program and National History
  actions are `working`, ungrouped, preserve the prior failed classification
  and reason, and document their mutually exclusive perspectives plus the
  absence of the League header on History.
- Dynamic-instance repair: the raw `recentSchedule.slice(0, 3)` action template
  stays traceable as `partial` and is not itself treated as a separate duplicate
  control. It expands to stable latest-, second-latest-, and third-latest-final
  action instances. Only the latest-final instance—`recentSchedule[0]`—is
  redundant with the timeline final; the other exact games remain `partial`
  and ungrouped.
- Validation: 333 raw interactive templates; 453 unique records/453 audit
  dispositions; 82 expanded instances; 28/28/28 route parity; 29 groups/104
  unique members; exactly one canonical owner per group; zero dangling or
  contradictory audits; 14 candidate sets/zero unresolved; 156 retained
  disabled templates; 74 canonical targets; and zero unmapped records.
  Classification is 153 working, 188 partial, 29 placeholder, 75 redundant,
  4 unavailable, and 4 broken.
- Fingerprint/processes: evidence remains attached to owned-scope fingerprint
  `741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a`;
  subsequent ledger-only updates do not change renderer/route/inventory source.
  No process, port, or preview was opened and none remains.
- Exact next action: `/root/fnd002_review_dynamic` independently rechecks every
  artifact/source invariant and manually audits all 29 groups, with special
  attention to the three History/League members, the raw dynamic template and
  its three concrete instances, all 14 candidate sets, disabled contracts, and
  target expansion. FND-003 remains gated pending root acceptance.

### 2026-08-03 — FND-002 dynamic independent-review failure handoff

- Reviewer/verdict: `/root/fnd002_review_dynamic` completed the mandated reading,
  all mechanical checks, manual review of all 29 groups/104 members, all 14
  declared candidate sets, both repaired surfaces, all 82 expanded instances,
  all 74 declared canonical targets, and a fresh exact-handler search across
  333 raw templates. It returned `FAIL`; zero assigned traces remain. FND-002
  returns to `IN_PROGRESS`; FND-003 remains dependency-gated.
- Immutable evidence:
  `artifacts/acceptance/FND-002/741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a/independent-review-dynamic-20260803T233528Z/manifest.json`
  (SHA-256
  `8f10987bf985ba5fc96f6927c85faabe8426b11ce5bc65500501062f72e9ea64`)
  and adjacent `review-report.json` (SHA-256
  `036ace6a9663117df4b0cb87354ac171ac72c795d76c6f66c19de651d8e9cfb1`).
- First failure `FND-002-DYNAMIC-REVIEW-001`: the Careers `Refresh mock
  draft` source action invokes `onRefreshDraft`, but the inventory assigns a
  `facility-project / facilityId/projectId` target because “projection” matched
  an overbroad project heuristic. It must target the selected player/draft
  projection command subject or have no separate entity target.
- Full target audit: all 74 target objects were structurally nonempty, but only
  59 were semantically valid. The report names 15 exact action IDs and required
  dispositions spanning generic Inbox navigation/filter/pagination, multi-state
  calendar/game/offseason actions, draft refresh, dynasty control selection,
  a local coach-change clause field, job offers, facility category/project/
  maintenance actions, backup creation, and player-season selection. False
  targets must be removed; conditional/mutation targets must be scoped to the
  exact branch, selected object, command subject, or newly created receipt.
- Omitted relationship `FND-002-DYNAMIC-REVIEW-002`: Program Directory `Clear
  filters` and `Show all programs` are simultaneously visible in the zero-result
  state and invoke the same two-state reset, but both are marked working/
  not-applicable. They require one duplicate group, canonical owner, redundant
  member, and preserved prior classifications.
- Omitted relationship `FND-002-DYNAMIC-REVIEW-003`: Rotation lineup-player
  and shared-floor teammate controls can be co-visible and dispatch the same
  player ID. They require an explicit candidate set and either exact overlapping
  dynamic-instance grouping or a source-proven distinct-context rationale.
- Passing checks retained as diagnostic evidence: all producer hashes;
  unchanged renderer SHA-256
  `1f27d278ac00813327d7f68f93f32a57e10a9b938d8373208e8bc072301ca5d5`;
  333/333 AST parity; 28/28/28 routes; 453 unique records/539 valid anchors;
  exact classification counts; 156 retained plus five expanded disabled
  contracts; registry mechanics; both repaired surfaces; the corrected History
  standings scope; and the three exact recent-result instances. These passing
  portions do not override the semantic target and omission failures.
- Commands/processes: hashes/JSON, independent renderer/AST/route traversal,
  and inventory/group mechanics exited 0. Manual target review and a fresh
  40-family exact-handler search exited 1 with the failures above. No source,
  save, producer/prior artifact, ledger, process, port, or preview was changed
  by the reviewer; this handoff is the only subsequent ledger delta.
- Exact next action: create another immutable producer run that audits target
  semantics rather than nonempty shape, correcting all 15 report entries and
  recomputing the target count/lifecycle/classifications. Add the Program
  Directory reset duplicate and Rotation same-player candidate disposition,
  repeat the source-wide omitted-pair search, preserve every prior passing
  repair, and assign another different independent reviewer.

### 2026-08-03 — FND-002 semantic-target producer handoff

- Owner/state: `/root/fnd002_inventory` wrote only a new immutable evidence run;
  product source, docs, saves, packages, and all prior evidence remained
  unchanged. Root verified final hashes and spot-checked target-audit fields,
  branch instances, and the new Program/Careers/Rotation relationships.
  FND-002 is `IN_REVIEW`; producer evidence cannot self-certify.
- Manifest:
  `artifacts/acceptance/FND-002/741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a/source-inventory-semantic-targets-20260803T234142Z/manifest.json`
  (SHA-256
  `a87220171a3290a2f8a33d3d9620b78024260f2d87b5554376aac9dca1da53a9`).
  Inventory SHA-256 is
  `879b4b6cdc92788577a37b46cca35601d6309584ab8902f37aa300ce016b797e`;
  raw extraction is
  `712e50147d8c8a3a9fedf12de2dfb77d0eb1c76c4a23ff75c97b43c6b513a6a1`;
  fingerprint is
  `5e2069fc44f1ee860e4c99b520e7086e44ab06be550ee995308ef2b4a30f171a`;
  checklist is
  `9270d69c8dc29febdb0f212ff924377d08a345fa4fea1f5e495bd973d76418ba`;
  extractor is
  `1124fb995d3085a2e48b142c381c2c307293bae553f6884495080f04d2c621d3`;
  and generator is
  `3cd5bb70a139df14b09cf6c6f6390293aa61b333ce9c0183804572b158f5faaf`.
- Target repair: all 459 records now carry an explicit target-audit disposition.
  The 15 failed targets preserve their prior values/reasons and now use source-
  semantic null, exact stable entity, generated command/receipt subject, or
  branch-scoped identity. Full re-audit also cleared the premature New Dynasty
  target and replaced the generic confirmation target with its actual `subject`.
  The 69 retained targets use a declared 15-type vocabulary and explicit source
  rationale rather than lexical inference.
- Conditional controls: the two raw three-way calendar/game/offseason templates
  are un-targeted and expand into six mutually exclusive semantic instances.
  Only the two due-game branches carry exact `seasonId + gameId` targets; the
  four calendar/offseason command branches are not mislabeled as entities.
- Relationship repair: Program Directory reset is a one-owner duplicate group;
  Rotation same-player controls have an explicit retained-distinct-context
  candidate; and the broader normalized-handler scan added the co-visible
  Careers draft-refresh pair as a one-owner duplicate group with the exact
  selected-player/draft-projection command subject.
- Validation: 333 raw templates; 459 unique records/551 anchors; 88 expanded
  instances; 28/28/28 routes; 156 retained plus 11 expanded disabled actions;
  69 semantic targets; 31 groups/108 unique members; one canonical owner per
  group; 17 candidate sets; 40 normalized multi-member handler families/13
  same-surface pairs; zero unresolved, dangling, overlapping, or contradictory
  relationships. Classification is 153 working, 191 partial, 29 placeholder,
  77 redundant, 5 broken, and 4 unavailable.
- Fingerprint/processes: evidence remains attached to owned-scope fingerprint
  `741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a`;
  this ledger handoff does not alter renderer/route/inventory source. No process,
  port, or preview was opened and none remains.
- Exact next action: `/root/fnd002_review_semantic` follows the frozen checklist,
  independently audits every target and branch identity, all 31 groups/17
  candidates/40 handler families, every prior repaired surface/scope, and the
  mechanical source invariants. FND-003 remains gated pending root acceptance.

### 2026-08-03 — FND-002 semantic independent-review failure handoff

- Reviewer/verdict: `/root/fnd002_review_semantic` completed the mandated reading,
  all mechanical checks, all declared target/branch traces, every group and
  candidate review, and a full null-target exact-object scan. It returned
  `FAIL`; zero assigned checks remain. FND-002 returns to `IN_PROGRESS` and
  FND-003 remains dependency-gated.
- Canonical immutable evidence:
  `artifacts/acceptance/FND-002/741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a/independent-review-semantic-refreeze-20260804T002122Z/manifest.json`
  (SHA-256
  `90099fc50305f2306419f98361353587d415c2f8926913f090f8980c5adf662e`)
  and adjacent `review-report.json` (SHA-256
  `c3cc336945ab9df3b9d26c12a95281a0ab1320620679fdc1e4b2bc9956b32520`).
  The manifest embeds the report hash and records that this was a packaging-only
  refreeze with no substantive recheck or finding change.
- Evidence packaging audit: the reviewer first left an incomplete sibling report
  (SHA-256 `77782d1a…a45f`) and then wrote a complete run inside the producer
  directory (report `a9cab204…69e9`, manifest `eaa040a1…fcc2`). Both mistaken
  attempts are preserved, declared superseded in the canonical refreeze, and
  must not certify FND-002. No file was moved, deleted, or overwritten.
- First failure: League Scores final control
  `action.leaguescoresview.button.recapavailable-open-box-score-for-value-value-final-score.1`
  calls `onOpenGame(event.sourceId, event.seasonId)` and opens one exact game,
  but the inventory records a null/no-entity target. It requires
  `game / event.seasonId + event.sourceId`.
- Full false-negative audit: the report names 17 exact controls and identities:
  one program picker card; the League Scores recap; three Inbox event/source
  actions; three program dossier openers; two parent-bound latest-game actions;
  three selected-player Rotation minute controls; Development and two Economy
  player selects; and the exact next-agreement payment action. These require
  program, game, message-event/source, player, or agreement targets grounded in
  the handler/selected/parent-bound stable ID.
- Schema blocker: `surface.rotation.persistent-player-inspector` uses legacy
  `objectType` instead of the inventory target field `type`. Direct vocabulary
  accounting yields player 28 plus undefined 1; the producer's player 29 total
  depends on undocumented normalization. Normalize the record and validator.
- Passing checks retained: every producer hash; renderer SHA-256
  `1f27d278ac00813327d7f68f93f32a57e10a9b938d8373208e8bc072301ca5d5`;
  333/333 AST; 28 routes; 459 records/551 anchors; 88 instances; 156+11
  disabled actions; all 69 declared target identities and 17 revisions; six
  branch instances; 31 groups/108 members; 17 candidates; and 40 normalized
  handler families. Declared semantic accuracy does not prove omitted exact
  object actions were inventoried.
- Commands/processes: independent hashes, TS AST, route/inventory/group/candidate/
  handler-family checks, source target traces, and `jq` validation completed.
  No browser, runtime process, port, product source, save, ledger, producer
  file, or prior evidence was changed by the substantive reviewer; the canonical
  refreeze added only its two sibling JSON files.
- Exact next action: create another immutable producer run that adds all 17
  exact target identities, normalizes the inspector target schema, preserves
  prior values/audits, and adds a source-wide assertion over targetless controls
  whose handlers/values/parent callbacks carry exact stable IDs. Recompute the
  vocabulary/counts/hashes and assign another different independent reviewer.

### 2026-08-03 — FND-002 exact-target/null-scan producer handoff

- Owner/state: `/root/fnd002_inventory` wrote only a new immutable evidence run;
  product source, docs, saves, packages, and every prior/superseded evidence
  attempt remained unchanged. Root verified all final hashes and spot-checked
  the null registry, League Scores exact game repair, and inspector schema.
  FND-002 is `IN_REVIEW`; producer evidence cannot self-certify.
- Manifest:
  `artifacts/acceptance/FND-002/741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a/source-inventory-exact-null-scan-20260804T002510Z/manifest.json`
  (SHA-256
  `e3fa0c73c4aa13db7e956b5017afc6be25ce95488d55c3ded623ae4924174192`).
  Inventory SHA-256 is
  `2137a8ac941d28bfea3743c847c4c74b4b7012f55527f0d913e2e7db05231496`;
  raw extraction is
  `38ef1449a9c57febe60ef7e2cf2f1a3e1521fb521e8c73d628989e130f793f31`;
  fingerprint is
  `a104c858e9008bb45cfb34251dba102d2287aed056bcdd83a1095aa71a2ae028`;
  checklist is
  `bfaf1bcd500209497aa1975d249f2e1bf17d617793e4826600c853942f6cad79`;
  extractor is
  `1124fb995d3085a2e48b142c381c2c307293bae553f6884495080f04d2c621d3`;
  and generator is
  `b4e838319135901495e50e1c44f447b81f8091955619d7e807b87d50dcc834e9`.
- Reported-target repair: all 17 prior false negatives now preserve their null
  target/audit history and carry exact source-derived game, program, message,
  player, or agreement identities. The Rotation inspector preserves its legacy
  `objectType` object only as prior evidence and now uses canonical `type:
  player` with `selectedPlayer.id`.
- Exhaustive null audit: the strengthened scan promoted 25 additional exact
  object actions beyond the report, covering scheme, season, parent-bound due
  game, Development/Careers selected-player commands, agreement/form actions,
  archive season, rotation stints, and selected-prospect actions. Final target
  registry is 111 records with a 25-type source-semantic vocabulary.
- Every remaining null is explicit: all 348 null records have scan entries;
  76/76 signal-bearing candidates have source-reviewed dispositions and zero
  remain unresolved. Category totals are 271 no-identity source traces, 67
  local draft/filter/tab/view-state actions, four unscoped retry/init/reset or
  whole-workspace actions, two generic route/workspace actions, two raw
  multi-state templates, and two semantic dossier dismissals. Rotation Save is
  null because its visible trigger opens a display-text confirmation without a
  stable ID; Economy form submits are targeted because their handlers bind the
  selected player and generate agreement/deal IDs before staging.
- Preserved validation: 333 raw templates; 459 records/551 valid anchors; 88
  instances; 28/28/28 routes; 156 retained plus 11 expanded disabled actions;
  31 groups/108 unique members; 17 candidates; 40 normalized families/13
  same-surface pairs; zero unresolved/dangling/overlap/contradiction; unchanged
  renderer hash and exact classification counts.
- Fingerprint/processes: the run remains attached to owned-scope fingerprint
  `741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a`;
  this ledger-only handoff does not alter it. No process, port, or preview was
  opened and none remains.
- Exact next action: `/root/fnd002_review_exact_null` independently audits all
  111 exact targets and every one of 348 null dispositions, repeats the exact-
  object signal scan and all mechanical/group/candidate/surface checks, and
  writes a new sibling review run. FND-003 remains gated pending root acceptance.

### 2026-08-03 — FND-002 exact/null independent-review failure handoff

- Reviewer/verdict: `/root/fnd002_review_exact_null` completed the mandated
  reading, independently recomputed every mechanical invariant, source-traced
  all 111 declared targets and all 348 null dispositions, then rechecked every
  group/member/candidate/handler family, surface, route, disabled contract,
  History scope, and recent-result instance. It returned `FAIL`; zero assigned
  traces remain. FND-002 returns to `IN_PROGRESS`; FND-003 remains gated.
- Immutable evidence:
  `artifacts/acceptance/FND-002/741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a/independent-review-exact-null-20260804T011258Z/manifest.json`
  (SHA-256
  `25d6966765a0027d34f677286a8aad8d5c4b716252b9f9b3957dbb9d940e980d`)
  and adjacent `review-report.json` (SHA-256
  `7d2a3de379a2451562f3faa80b17dc1fd7fc7fd8dac8428f4926bc4c4231819b`).
- First failure `FND-002-EXACT-NULL-REVIEW-001`: Recovery `Verify selected`
  resolves `selectedBackup.backupId` and passes it to `verifySaveBackup`, but
  its inventory target is null. `Preview selected` has the same omission for
  `previewSaveRestore`.
- Twelve missed exact targets: the two Recovery selected-backup actions; Live
  Game selected-recap retry; Booster review and prepared submit command; three
  Strategy plan actions scoped by program/season/optional game; three identity-
  pack preview actions plus their alertdialog surface. Each exact action ID,
  source line, identity timing, and required target appears in the report.
- Four invalid/incorrect declared targets: shared command confirmation uses
  display-text `subject` and must be null; player dossier must use
  `identity.identityKey` rather than nonexistent `playerId`; the multi-player
  Rotation picker surface cannot claim singular `player.id` and should target
  the selected stint or remain null; and Pay current year mutates
  `agreement.id`, not `playerId`.
- Passing checks retained: all seven producer hashes plus prior canonical review
  hashes; unchanged renderer SHA-256
  `1f27d278ac00813327d7f68f93f32a57e10a9b938d8373208e8bc072301ca5d5`;
  333/333 AST; 459 records/551 anchors; 28 routes; exact classifications;
  156+11 disabled contracts; and source-semantic PASS for all 31 groups/108
  members, 17 candidates, 40 handler families/13 same-surface pairs, History,
  recent results, Economy proposal timing, Rotation Save opener, and market
  refresh. Exact target trace passed 107/111 declared targets; null trace passed
  336/348 records. Those passing subsets do not override the 16 failures.
- Commands/processes: hashes, independent TS AST, route/inventory/disabled/
  relationship scans, and complete manual source traces finished; both JSON
  files validate. The reviewer wrote only its two sibling evidence files and
  changed no producer/source/save/prior-evidence/ledger file. No process, port,
  or preview was opened and none remains.
- Exact next action: create a new immutable producer run correcting all 16 exact
  report entries with preserved prior target/audit history. Rerun the complete
  459-record exact/null scan and preserve the passing mechanics/relationships;
  then assign another different reviewer for complete target/null retrace.

### 2026-08-03 — FND-002 manual-target producer refreeze handoff

- Owner/state: `/root/fnd002_inventory` wrote only a new immutable evidence run.
  Product source, project docs, saves, packages, and every prior/superseded
  evidence run remained untouched. Root verified every final hash and compared
  all 16 corrected targets to the failed independent report. FND-002 is
  `IN_REVIEW`; the producer cannot self-certify.
- Manifest:
  `artifacts/acceptance/FND-002/741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a/source-inventory-manual-target-refreeze-20260804T011749Z/manifest.json`
  (SHA-256
  `aaed7bbf7f5ff1ddeecb822e4746cfb21daa99d6da66c6a1d34efc0fb1eecdf1`).
  Inventory SHA-256 is
  `4c38dde4e52f45f666fa87fd50629980b3873bd58e0f3f5e1d04e5a945966cd3`;
  raw extraction is
  `5de753d2d7268d5e2aca322eddfbd91d1ae1c842b91a7f9d469c3e4eda8e8db5`;
  fingerprint is
  `e0c90858d87fd330319d40c96e13c2ea121ccde80588d9bbf949bd27eb850233`;
  checklist is
  `5ca27cd5040d4e2d90bd1a7c79732398046da3eeecf10f5b2488e6c2340b1b3b`;
  extractor is
  `1124fb995d3085a2e48b142c381c2c307293bae553f6884495080f04d2c621d3`;
  and generator is
  `f9e1d081cbce57a342a7e3a2297ef3be784f5f4774527c043db46a66fef6ef54`.
- Repair closure: twelve previously null records now have source-exact backup,
  game, Booster command, game-plan scope, or editor-pack preview identities.
  The shared confirmation surface is null because `subject` is display text;
  the player dossier uses `identity.identityKey`; the Rotation picker targets
  its exact `selectedStint.item.id` while menuitems target players; and Pay
  current year targets `agreement.id`. Every changed record preserves its prior
  target, full audit/reason, and exact expected result.
- Final target/null registry: 122 exact targets and 337 nulls. The 16-record
  repair is a net +11 target delta; vocabulary adds backup, Booster request,
  editor-pack preview, game-plan scope, game, agreement, and rotation-stint
  identities while removing staged-command-subject. Null scan still resolves
  76/76 signal candidates with zero unresolved.
- Preserved validation: 333 raw templates; 459 records/551 anchors; 88 expanded
  instances; 28/28/28 routes; 156+11 disabled actions; exact classifications;
  31 groups/108 members; 17 candidate sets; 40 normalized families/13 pairs;
  zero unresolved/dangling/overlap/contradiction; unchanged renderer hash.
- Fingerprint/processes: the run remains attached to owned-scope fingerprint
  `741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a`;
  this ledger-only handoff does not alter it. No process, port, or preview was
  opened and none remains.
- Exact next action: `/root/fnd002_review_refreeze` independently retraces every
  one of the 122 exact targets and 337 nulls, verifies the 16 fixes/provenance,
  and repeats the full mechanical and relationship audit. FND-003 remains gated
  until root accepts that independent evidence.

### 2026-08-03 — FND-002 independent refreeze review failure handoff

- Reviewer/state: `/root/fnd002_review_refreeze` independently recomputed every
  mechanical invariant, retraced all 459 target/null records through parent
  bindings, verified the prior 16 corrections, and repeated the relationship
  audit. The immutable review verdict is `FAIL`; FND-002 returns to
  `IN_PROGRESS`, and FND-003 remains gated.
- Manifest:
  `artifacts/acceptance/FND-002/741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a/independent-review-refreeze-20260804T015551Z/manifest.json`
  (SHA-256
  `38d367ea16eb3ffd94cc826a6457e9268cb2ff755aab9961fdd3ebdf9d862fcc`).
  Review-report SHA-256 is
  `eb8bf4941d2ead855bbc2b2b0a359395d4d861d20a6d3321c35c7ee697aa469a`.
  Both files parse as JSON and the reviewer changed no source, producer run,
  prior evidence, save, package, or ledger file.
- Passing evidence: owned fingerprint, renderer/source/raw parity, 333 raw
  templates, 459 records, 551 anchors, 88 instances, 28/28/28 routes,
  classifications, 156+11 disabled actions, the prior 16 target repairs,
  31 duplicate groups/108 unique members, 17 candidate sets, and 40 normalized
  handler families/13 same-surface pairs all independently passed.
- First failure `FND-002-REFREEZE-001`: the History tab template at
  `postseason-history-view.tsx:2226` mixes current, archive, and transition
  selections. Its raw target must remain null; only an explicit archive branch
  may target `candidate.seasonId`, while current and transition remain null.
- Additional failure `FND-002-REFREEZE-002`: the Inbox feed template mixes
  Calendar, Rotation, League, and Latest-final branches. Its raw target remains
  null; explicit branch records are required, with only Latest final targeting
  the exact season plus `recentGame.gameId` supplied through the App binding.
- Additional failure `FND-002-REFREEZE-003`: Substitute, Change coverage,
  Change tempo, Next checkpoint, and Save/Sim to final are restricted to the
  current unpersisted Live Game session. Each must target the exact
  `live-game-session` identified by `sessionId`, with `snapshotDigest` retained
  in the complete handler trace.
- Additional failure `FND-002-REFREEZE-004`: the Live Game close/cancel control
  mixes recap navigation, persisted-session close, and active-session discard.
  Its raw record and shared generic confirmation remain null, while explicit
  recap, persisted close, active cancel, live-game discard dialog, and
  live-game confirm records must carry the branch-appropriate session target.
- Processes/first failing step: no process, port, or preview was opened and none
  remains. The first failing step was the manual source trace for
  `action.historyview.tab.value-value.2`; the reviewer completed all remaining
  assigned traces rather than stopping at the first defect.
- Exact next action: `/root/fnd002_inventory` writes a new immutable sibling
  producer run containing every enumerated History, Inbox, and Live Game branch
  repair, recomputes all counts and hashes, preserves prior audit/provenance and
  passing invariants, and returns it for a different independent reviewer.

### 2026-08-03 — FND-002 branch/session producer refreeze handoff

- Owner/state: `/root/fnd002_inventory` created only a new immutable evidence
  directory. Product source, docs/ledger, saves, packages, prior producer runs,
  and prior reviews were not edited. Root parsed every JSON artifact, verified
  all final digests, checked every enumerated branch/session record, and
  rechecked the prior failed-review hashes. FND-002 is `IN_REVIEW`; producer
  evidence cannot self-certify.
- Manifest:
  `artifacts/acceptance/FND-002/741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a/source-inventory-branch-session-refreeze-20260804T021049Z/manifest.json`
  (SHA-256
  `37193b04c8194ff0165a80a118fc6f851ee9cafe28489a1faa1da93301aef3b4`).
  Inventory SHA-256 is
  `f8694fb1c95dc65626c6bb7dcc33212f3c9ec081d0e3ecb57b0d8b2668641004`;
  raw extraction is
  `240a57bc1e1494b3f29ad99cbfac63d4036d596d48c07d7d26040113acbe2123`;
  validation report is
  `8f8d78c1f543c016951948e56ea929a2a7cb2527b65a9f9c22e376b1e51ff717`;
  fingerprint is
  `0c617d6eddd95b298dddcacadc8c482d4f6376a36048792fbde8b393227b817b`;
  checklist is
  `a83538bf7acf8d0ee47afef8d2a0c43b5b9d2d6f1438d83efcb2ddd74cc7195d`;
  extractor is
  `1124fb995d3085a2e48b142c381c2c307293bae553f6884495080f04d2c621d3`;
  and generator is
  `1510ba49db05b6e2bb49ce368258499d0a928667389e9194e0aa5b1b834a8f5e`.
- Repair closure: the raw History template is null and has current, archive,
  and transition instances; only archive targets `candidate.seasonId`. The raw
  Inbox template is null and has four feed instances; only Latest final targets
  the exact dashboard season plus `recentGame.gameId`. Five current-session
  Live Game controls target `liveGameRuntime.session.sessionId` and retain
  `snapshotDigest` in the handler trace. The raw close/cancel template and
  generic shared confirmation remain null; persisted close, active cancel,
  live-game discard surface, and live-game confirm target the exact session.
- Reconciled inventory: 333 raw templates; 471 unique records/609 source
  anchors; 99 action instances plus one new call-site dialog; 132 exact targets
  and 339 nulls; 79/79 signal-bearing nulls reviewed with zero unresolved;
  28/28/28 routes; classifications 153 working, 203 partial, 4 unavailable,
  29 placeholder, 77 redundant, and 5 broken; 156+15 disabled records.
- Relationship/source audit: 31 duplicate groups/108 unique members, 18
  same-tuple candidate sets with zero unresolved, and 40 normalized handler
  families/13 same-surface pairs with zero unresolved. The new eighteenth set
  explicitly distinguishes the History current and transition local-state
  branches; all prior target and relationship provenance is retained.
- Fingerprint/processes: acceptance fingerprint remains
  `741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a`;
  renderer SHA-256 remains
  `1f27d278ac00813327d7f68f93f32a57e10a9b938d8373208e8bc072301ca5d5`.
  The generator validation and final read-only digest checks exited 0. No
  process, port, or preview was opened and none remains.
- Exact next action: `/root/fnd002_review_branch_session` independently follows
  `review-checklist.md`, recomputes all mechanics and relationships, retraces
  all 471 target/null records through source and parent bindings, hard-checks
  all twelve branch/call-site expansions and five Live Game promotions, and
  writes only a new sibling review. FND-003 remains gated until root accepts a
  genuine independent PASS.

### 2026-08-03 — FND-002 independent branch/session PASS handoff

- Reviewer/result: `/root/fnd002_review_branch_session` independently completed
  the prescribed inventory, source, target/null, disabled-contract, and
  relationship audits. Root verified both final hashes, both JSON files, the
  explicit `PASS / MEETS_ACCEPTANCE` decision, the two-file-only write scope,
  and the corrected Pay-current-year stable ID. FND-002 is `PASS` as a static
  inventory gate only; it does not certify runtime behavior or close any P0/P1.
- Manifest:
  `artifacts/acceptance/FND-002/741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a/independent-review-branch-session-refreeze-20260804T024408Z/manifest.json`
  (SHA-256
  `a19e74098908c8ccd96283812c148e33f93fa94a04ee4395fd37e601318f64e0`).
  Review-report SHA-256 is
  `0279696fe700154299b7584a62f253696cee4a7db444e9a1f9d9e768e18c958f`.
  The accepted producer manifest and inventory remain respectively
  `37193b04c8194ff0165a80a118fc6f851ee9cafe28489a1faa1da93301aef3b4`
  and
  `f8694fb1c95dc65626c6bb7dcc33212f3c9ec081d0e3ecb57b0d8b2668641004`.
- Independent coverage: all 471 records reconciled through 1,040 current-source
  evidence anchors; 132/132 exact targets and 339/339 nulls passed; 79/79
  signal-bearing nulls had explicit dispositions; false positives and false
  negatives were zero. The reviewer independently reproduced 333/333 raw AST
  parity, 32 renderer TSX files/1,228,458 bytes, the renderer digest, and
  28/28/28 route parity.
- Repair/relationship result: all 22 latest History, Inbox, Live Game branch,
  call-site, and shared-null records passed direct source and parent/native
  tracing. The prior 16 repairs retained correct target and failed-history
  provenance. The final audits passed at 31 groups/108 unique members, 18
  candidate sets/zero unresolved, and 40 handler families/13 same-surface
  pairs/zero unresolved; disabled contracts passed at 156+15.
- Stable-ID clarification: the earlier failed review displayed the last repair
  as `action.nilretentionview.button.pay-current-year.1`. Current source and all
  accepted inventories consistently use
  `action.economyviewroute.button.pay-current-year.1`; root confirmed it targets
  `agreement / agreement.id` and preserves the prior `player / playerId` audit.
  This was a report-label correction, not an omitted or substituted control.
- Processes/files: the reviewer wrote only its new `review-report.json` and
  `manifest.json`; it edited no source, ledger, producer, prior evidence, save,
  or package. No process, port, browser, or preview was opened and none remains.
- Exact next action: FND-003 is dependency-ready and assigned to
  `/root/fnd003_canonical_saves` as the sole persistence/fixture integrator. It
  must create immutable deterministic authoritative saves and task recipes with
  real native persistence, provenance, versions, seeds, and digests. The saved
  dynasty Play P0 remains open and later requires FND-004/LOOP-001 runtime work.

### 2026-08-03 — FND-003 active-game persistence prerequisite handoff

- Audit/first failure: `/root/fnd003_canonical_saves` confirmed current native
  commands can generate every other required behavioral state, but
  `crates/sim-bindings/src/live_game.rs::start_session` stores non-final Watch
  and Live Coach sessions only in the process-static `SESSIONS` map. No SQLite
  live-session checkpoint exists. After process termination, an active session
  cannot be truthfully loaded or resumed, so an authoritative `active-game`
  save cannot yet satisfy FND-003.
- Ownership decision: this is an internal production prerequisite, not an
  external blocker. FND-003 remains `IN_PROGRESS`. The canonical worklist now
  explicitly assigns the minimum versioned live-session checkpoint persistence
  and native resume boundary to FND-003 because LOOP-007 is downstream of the
  serial truth gate. LOOP-007 retains visible UI quit/relaunch, retry,
  finalization, and exact-once acceptance.
- Shared-surface owner: `/root/fnd003_canonical_saves` remains the single named
  persistence integrator. No other agent may concurrently edit the save schema,
  migrations, live-session serialization, native command boundary, desktop
  client contract, fixture generator, or fixture package without a root
  handoff. The agent stopped before changing any of those production files.
- Required persistence slice: store a versioned, digest-verified non-final
  session checkpoint after start/advance/tactical command; load it through an
  explicit native resume boundary after a fresh utility process; preserve exact
  game/program/mode/session/snapshot identity and command history; remove it on
  cancel or successful close/finalization; migrate older saves safely; and prove
  stale digest, duplicate resume/finalize, corruption, and relaunch behavior.
- Existing fixture slice: the new `@cbb/test-fixtures` catalog currently defines
  nine save contracts and nine persisted task recipes. `quality/fixtures`
  remains metadata/pointers only. No production schema, migration, renderer,
  routing, or simulation file had been edited when this prerequisite was found.
- Processes/evidence: no process, port, browser, or preview was opened for the
  audit. No FND-003 acceptance run is frozen yet. The saved-dynasty Play P0
  remains open; checkpoint persistence does not by itself prove the visible
  Open Game -> mode -> Play flow.
- Exact next action: the named integrator designs and implements the minimal
  checkpoint schema/migration, sim-core serialization/restore contract, native
  resume command and desktop boundary, focused persistence/relaunch/idempotency
  tests, then returns to canonical save generation. Any broader App/routing or
  game-finalization redesign requires a new root handoff.

### 2026-08-03 — FND-003 current-season history read prerequisite handoff

- Audit/first failure: the developmental completed-game fixture persists an
  exact detailed result and passes fresh-process analytics, player statistics,
  record, standings, and schedule-final reads. However,
  `LoadPostseasonHistory` in `crates/sim-bindings/src/dynasty.rs` resolves a
  requested `seasonId` only from `history.archives`; the current season appears
  in the index but selecting its ID returns not-found. The fixture therefore
  cannot yet prove its exact final through the production History read boundary.
- Ownership decision: FND-003 remains `IN_PROGRESS`; this is another internal
  read prerequisite, not an external blocker. The worklist now gives FND-003
  the minimum read-only current-season history projection needed for
  completed-game validation. Broader history interactions, awards/records,
  archive behavior, routing, and presentation remain later system/page work.
- Authorized scope: the sole integrator may edit the dynasty native read
  projection and directly required contract/client tests or mechanical boundary
  consumers. It may not change HistoryView, App routing/state, archive write
  semantics, postseason simulation, or page presentation without a new root
  handoff. The agent stopped before editing this shared boundary.
- Required proof: requesting the exact current `seasonId` returns a strict
  `selectedSeason` detail containing the controlled program's exact scheduled
  and finalized games, including the completed-game fixture's game ID, scores,
  result, and persisted analytics link identity. Archived season behavior and
  omitted-season default behavior must remain backward compatible.
- Developmental fixture correction: the real final authority stores one row in
  `detailed_game_results` and finalizes the season schedule; legacy/general
  `game_results` remains zero. The catalog must describe that real authority
  rather than fabricate a legacy row. The immutable FND-001 reported-play copy
  also needs a separate migrated validation copy so its source SHA remains
  unchanged while day/control/schema invariants are proved.
- Processes/evidence: the six-save developmental generator run under `/tmp`
  passed and left no utility child running, but it is not acceptance evidence
  and will not be promoted. No FND-003 run is frozen yet. The visible Play P0
  remains open.
- Exact next action: implement and test only the current-season history read
  projection, complete the remaining fixture families and recipe executions,
  then regenerate all saves from a fresh no-overwrite output directory with
  migration, relaunch, determinism, and digest proof.

### 2026-08-04 — FND-003 nine-family developmental generation handoff

- Developmental run: `/tmp/cbb-fnd003-run-20260803-q/generation-result.json`
  reports `passed` for all nine required fixture families. This run is mutable
  `/tmp` diagnostic evidence, has no acceptance fingerprint, and must not be
  promoted or cited as FND-003 completion.
- Reproduced successes: the due-game source and its Instant, Watch, and Live
  Coach copies are byte-identical within this run; the active Live Coach
  session resumes with the same session/snapshot identity in two fresh utility
  children; the completed Instant game reloads through analytics, team/player
  statistics, record, standings, schedule-final, and exact current-season
  history reads; and the long-name/max-data save reopens after the test-owned
  stress shaper with 364 programs, 4,732 active players, and 1,547 prospects.
- Remaining acceptance defects: the corrupted/recovery fixture still lists a
  zero-byte `recovery-root` directory as a member instead of an independently
  hashed, deterministic, round-trip-validated recovery archive; the result has
  no executed before/action/relaunch witnesses for the nine catalog recipes;
  and no second fresh all-nine run or semantic comparison exists. Raw SQLite
  file hashes may differ because of persisted timestamps, so cross-run proof
  must distinguish immutable promoted-file SHA-256 from stable semantic IDs,
  authoritative digests, and declared invariants.
- Commands/processes: the developmental command was
  `npm run test:canonical-save-fixtures /tmp/cbb-fnd003-run-20260803-q`.
  Its Electron and utility children exited after the passed result; no fixture
  generator, stress-shaper, or CBB Electron process remained in the root audit.
- Ownership/status: `/root/fnd003_canonical_saves` remains the sole persistence
  and fixture integrator and FND-003 remains `IN_PROGRESS`. The saved-dynasty
  Play P0 remains open; none of this proves the visible Play flow.
- Exact next action: replace the recovery placeholder with a declared,
  deterministic archive and round-trip proof; execute every recipe through the
  real client boundary on an isolated canonical-save copy and verify after a
  fresh-process relaunch; generate a second fresh all-nine family; compare the
  semantic manifests; then freeze a no-overwrite producer run with P/A/F/M
  evidence for independent review.

### 2026-08-04 — FND-003 careers-window retry and recipe contract audit

- Preserved failed retry: `/tmp/cbb-fnd003-run-20260803-r/generation-result.json`
  rebuilt the first six fixture families and the original postseason lineage,
  then failed at `careers-window load root checkpoint` with native `not-found`.
  The built bundle called `loadOrchestration` before any checkpoint existed;
  current source corrects this local call to `initializeOrchestration`. No
  schema change or acceptance artifact was created, and all retry processes
  exited.
- Read-only recipe audit owner: `/root/fnd003_recipe_audit`. No files, saves,
  processes, ports, or evidence directories were changed by the auditor.
- Contract corrections: Game Plan exposes a guarded revision but no digest or
  checkpoint, and valid pace values are `deliberate`, `balanced`, and `fast`;
  Practice must choose a player who is both academically eligible and
  available; Development exposes no receipt count or enforced public due gate;
  Retention exposes player/history revisions rather than a digest or receipt;
  Portal is truthfully one or two actions depending on the observed transition;
  and a preserved-eligibility Draft declaration produces `testing`, not a
  generic `declared` state.
- Staff scope risk: the proposed Program-mode day-10 member starts with occupied
  head-coach assignments, no open offers, and no unemployed eligible coach.
  A public fire-then-employ sequence can prove a funded vacancy and replacement
  but does not by itself satisfy the required offer recipe. The auditor is
  tracing whether a real `CoachCareer` open offer can be produced and accepted
  through existing native clients without direct database shaping.
- Cross-domain risk: Programs persists exact orchestration boundary references.
  Initializing Programs before Recruiting, Economy, Development, and Careers
  can leave stale/null downstream references even when the global checkpoint
  contains every domain. Facility and Staff must therefore prove a current
  Programs authority after downstream initialization and exercise the guarded
  public mutation; checking table/ref presence alone is insufficient.
- Ownership/status: `/root/fnd003_canonical_saves` remains the sole integrator;
  FND-003 remains `IN_PROGRESS`; no later task is dependency-ready; and the
  saved-dynasty Play P0 remains open.
- Exact next action: align the generator/catalog with the public contract,
  initialize or synchronize Programs at the correct end of the authority
  chain, resolve the real staff-offer prerequisite, then run the nine isolated
  before/action/fresh-process recipe witnesses before recovery archive and
  two-run semantic promotion work.

### 2026-08-04 — FND-003 staff-offer prerequisite ownership decision

- Independent read-only conclusion: the production Programs client can accept
  a funded CoachCareer job offer but cannot create one. The domain's internal
  `CreateJobOffer` action is deliberately unavailable through durable Programs
  persistence because it needs atomic Economy, Careers, and multi-program
  authority. No production day/phase scheduler currently creates offers.
- Mode constraint: the Program-mode `careers-window` is immutable in that mode
  and cannot accept a CoachCareer offer. A staff-offer recipe therefore needs a
  separate CoachCareer member whose Careers authority is initialized in
  `coach-career` mode and whose control is configured last, after all dependent
  orchestration references exist.
- Root scope decision: FND-003 may add a test-owned Rust shaper that uses the
  real domain model and authoritative persistence APIs, never raw SQL, to
  prepare a coherent destination vacancy and funded open offer in that separate
  member. It must reseal all relevant digests/references and reopen through the
  production Programs, Economy, and Careers reads. The persisted recipe itself
  must use the real `accept-funded-job-offer` client action with exact guards,
  then prove vacancy resolution, Programs/dynasty-control movement, Economy
  state, idempotent replay, and relaunch equality.
- Post-action product gap: the current public acceptance transaction leaves
  Careers and Basketball coach/program assignment source-bound after Programs,
  Economy, and dynasty control move to the destination. FND-003 will record
  that exact divergence on the isolated recipe output; it will promote only
  the coherent pre-action offer member and will not describe the recipe output
  as a coherent completed carousel. Atomic cross-domain carousel movement
  remains STAFF-004/POST-004 production work.
- Non-claim: this prerequisite save cannot certify production offer generation,
  the visible Staff UI, or a complete carousel. STAFF-004 retains those flows.
  The fire-then-employ Program action may remain supplemental vacancy/hiring
  evidence but may not substitute for offer acceptance.
- Audit evidence/processes: `/root/fnd003_recipe_audit` completed read-only with
  no source/save/evidence edits and no process or port. Run `s` began while the
  generator source was still changing and is diagnostic-only regardless of its
  result; any candidate pair must freeze and hash the source/bundle first.
- Ownership/status: `/root/fnd003_canonical_saves` remains the sole integrator;
  FND-003 remains `IN_PROGRESS`; no downstream task is dependency-ready; and
  the saved-dynasty Play P0 remains open.
- Exact next action: regenerate Program-mode authority members with Programs
  configured last, implement and validate the separate coherent CoachCareer
  offer member, correct all recipe assertions to public contracts, and obtain a
  clean developmental nine-recipe run before archive/promotion work.

### 2026-08-04 — FND-003 source-frozen developmental run `t`

- Integrator handoff: Desktop TypeScript typecheck passed and the new
  test-owned `shape_canonical_coach_offer_fixture` Rust example builds. The
  generator now initializes Recruiting -> Economy -> Development -> Careers
  before configuring Programs/control, writes completed recipe witnesses
  incrementally, and separates the coherent CoachCareer offer prerequisite from
  the Program-mode careers window.
- Live diagnostic: `npm run test:canonical-save-fixtures
  /tmp/cbb-fnd003-run-20260804-t` was launched from a source-frozen bundle; the
  integrator reported unified execution session `8546`. No source edit is
  allowed during this run. Root confirmed the run began normally and no failure
  was recorded at the reported-play validation step.
- Staff witness contract: the isolated recipe accepts the exact open offer
  through Programs/Economy/checkpoint guards, replays the same request
  idempotently, and reloads in a fresh utility process. It records Programs,
  Economy, and dynasty control moving to the destination while Careers and
  Basketball remain source-bound under an explicit `knownProductGap` owned by
  STAFF-004/POST-004.
- Status: run `t` is developmental and cannot be promoted. The catalog,
  deterministic recovery archive, second fresh semantic comparison, immutable
  producer manifest, and independent review are still missing. FND-003 remains
  `IN_PROGRESS`; the saved-dynasty Play P0 remains open.
- Exact next action: let run `t` finish without source changes, preserve its
  first failure or complete nine-family/nine-recipe witnesses, then fix only
  the observed boundary before archive and promotion work.

### 2026-08-04 — FND-003 run `t` Programs replay-limit failure

- Immutable developmental failure: run `t` stopped at
  `recruiting-week configure control last` after the first five fixture-family
  witnesses. Native error was authoritative validation; all Electron/utility
  children exited and the failed run remains under
  `/tmp/cbb-fnd003-run-20260804-t/`.
- Isolated diagnosis: on the preserved post-Recruiting/Economy/Development/
  Careers, pre-Programs save, `initialize_production_programs` followed by
  `initialize_programs_with_orchestration` returns
  `InvalidProgramsState("Programs replay result exceeds the uncompressed
  payload limit")` at checkpoint sequence 7. Correct authority ordering is
  therefore blocked by the bounded Programs replay/projection encoder, not by
  stale references or an invalid domain order.
- Implementation constraint: `encode_replay` currently applies one 512 KiB
  uncompressed and 256 KiB stored limit to both the replay result and the full
  Programs projection. The integrator must measure which payload crosses the
  limit, choose a finite documented cap with meaningful full-world headroom,
  and add same-shape round-trip plus above-limit rejection tests. Unbounded
  decoding or silently restoring Programs-before-dependent-domains is not
  acceptable.
- Status/ownership: FND-003 remains `IN_PROGRESS` under the sole integrator; no
  acceptance fingerprint exists; no downstream task is dependency-ready; and
  the saved-dynasty Play P0 remains open.
- Exact next action: measure replay checkpoint and projection sizes on the
  preserved full-world authority, implement the smallest bounded encoder limit
  correction with regression tests, then rerun only the isolated configure
  boundary before another full generator run.

### 2026-08-04 — FND-003 compact Programs replay prerequisite closure

- Measurement/correction: the pre-Programs orchestration payload was 463,845
  bytes. Programs replay duplicated it into the bounded envelope. New Programs
  replay records now store compact checkpoint metadata and hydrate the exact
  payload from the immutable orchestration journal by sequence and digest,
  matching the established Careers persistence pattern. The existing 512 KiB
  uncompressed and 256 KiB stored safety bounds remain unchanged.
- Focused automated proof: `cargo test -p sim-world programs_replay_ --
  --test-threads=1` passed 3 tests, 0 failed, 91 filtered. Coverage includes
  compact/hydrated exact replay, missing or tampered journal failure, and legacy
  nonempty replay-payload compatibility. `npm run build:native:dev` also passed
  and staged the development addon.
- Isolated real-boundary proof: the preserved post-Recruiting/Economy/
  Development/Careers source was copied to
  `/tmp/cbb-fnd003-recruiting-t-public-configure.sqlite`. The staged native
  `configure-dynasty-control` command succeeded, and the exact same request
  replayed to configured Program control `prg_00000001` with Programs digest
  prefix `98195a`. A Rust diagnostic against the same source also passed at
  Programs revision 0. The temporary diagnostic source was removed.
- Processes/evidence: these are developmental checks, not an acceptance run.
  The focused test/native build processes exited; no acceptance fingerprint or
  manifest exists.
- Ownership/status: `/root/fnd003_canonical_saves` remains sole integrator;
  FND-003 remains `IN_PROGRESS`; no downstream task is dependency-ready; and
  the saved-dynasty Play P0 remains open.
- Exact next action: launch a current-source full developmental generator,
  preserve incremental recipe witnesses and the first failure, then finish the
  catalog, recovery archive, and two-run semantic promotion only after the
  nine-family/nine-recipe flow passes.

### 2026-08-04 — FND-003 run `u` staff-accept failure

- Developmental run: `/tmp/cbb-fnd003-run-20260804-u/generation-result.json`
  passed all nine fixture families on the corrected authority chain. Its
  `postseason-offseason` witness includes the same-lineage postseason/review
  members, the Program-mode day-10 careers window, and a separately seeded,
  coherent CoachCareer day-10 offer window with exact open offer, vacancy,
  downstream refs, and production-client reopen proof.
- Incremental recipe results: Strategy, Practice, and Development completed and
  are preserved in the run result. The first failure is
  `staff accept funded job offer`; the public boundary returned generic native
  failure before a Staff witness was committed. Later Facility, Finance,
  Retention, Portal, and Draft recipes were not run.
- Reproduction source: the failed transaction's unchanged isolated copy is
  `/tmp/cbb-fnd003-run-20260804-u/recipes/staff-vacancy-offer/result.sqlite`.
  The coherent canonical source member remains unmodified. All generator,
  Electron, and utility processes exited after the failure.
- Status: run `u` is diagnostic-only and cannot be promoted. FND-003 remains
  `IN_PROGRESS`; recovery still uses provisional packaging, the catalog and
  semantic comparison are unfinished, no acceptance fingerprint exists, no
  downstream task is dependency-ready, and the saved-dynasty Play P0 remains
  open.
- Exact next action: copy the isolated Staff recipe save again, call the same
  institutional action directly through SaveStore/Rust to expose the concrete
  `PersistenceError` and exact atomic step, then correct only that failure and
  rerun the remaining recipe sequence.

### 2026-08-04 — FND-003 run `v` second staff-accept failure

- Developmental run: `/tmp/cbb-fnd003-run-20260804-v/generation-result.json`
  completed all nine fixture families on a frozen source/bundle, including the
  separate CoachCareer offer member, native corruption scan/restore, and the
  long-name/max-data save. Strategy, Practice, and Development recipe
  witnesses also completed and were written incrementally.
- Pre-run prerequisite closure: the first Staff failure was traced to
  institutional receipt ordering. The transaction originally computed the
  checkpoint Programs digest while the transient institutional receipt was
  present, but persisted the projection after removing that receipt. Receipt
  removal now occurs before the checkpoint digest is computed. The focused
  regression `cargo test -p sim-world
  coach_career_acceptance_moves_programs_economy_and_dynasty_control_atomically
  -- --test-threads=1` passed 1 test, 0 failed in 69.19 seconds, including
  checkpoint/index revision and digest equality, replay, cancel, tamper, and
  reopen checks. `npm run build:native:dev` passed before the run.
- First failing step: `recipe:staff-vacancy-offer :: staff accept funded job
  offer` again returned `SimulationBoundaryError: Simulation engine could not
  complete the request`. The isolated recipe copy is
  `/tmp/cbb-fnd003-run-20260804-v/recipes/staff-vacancy-offer/result.sqlite`;
  the coherent canonical starting member remains unmodified. Facility,
  Finance, Retention, Portal, and Draft did not run.
- Evidence/processes: run `v` is preserved as diagnostic failure evidence and
  is not promotable. Its Node, Electron, utility, and stress-shaper processes
  exited. No acceptance fingerprint or immutable FND-003 manifest exists.
- Status/ownership: `/root/fnd003_canonical_saves` remains sole integrator and
  is diagnosing the second public-boundary failure on a copy. FND-003 remains
  `IN_PROGRESS`; no downstream task is dependency-ready; and the saved-dynasty
  Play P0 remains open.
- Exact next action: expose the second concrete post-commit/load error from the
  preserved Staff recipe copy, add the narrow regression and correction, then
  run the Staff recipe in isolation before another source-frozen full run.

### 2026-08-04 — FND-003 run `v` utility-context diagnostic handoff

- Reproduction split: the exact Staff acceptance request against a fresh copy
  of run `v` succeeds through the staged native binding directly, returns a
  9,275-byte response that passes `programsCommandResultSchema.safeParse`, and
  commits Programs revision 1. The same request through `ProgramsClient` and
  the real shared Electron utility process reproduces `native-failure` and
  leaves Programs revision 0 and dynasty control at the source program.
- Identical inputs: Programs revision 0/digest prefix `bb408a`, Programs refs
  prefix `de9bf7`, Economy revision 0/digest prefix `7746fd`, orchestration
  checkpoint prefix `52a1bb`, and the same request/action identifiers were
  used on both fresh copies. This rules out the persisted prerequisite,
  response schema, and raw response size; the defect is now isolated to the
  utility-process execution context or its error envelope.
- Temporary diagnostic scope: the integrator added
  `apps/desktop/src/main/staff-utility-diagnostic.ts`, a diagnostic bundle, and
  temporary unexpected-error detail in `utility-protocol.ts`. These are not
  candidate changes and must be deleted/reverted after the hidden utility
  exception is captured. The diagnostic Electron/utility process is currently
  waiting on its 60-second boundary timeout; no port is open.
- Status/next action: FND-003 remains `IN_PROGRESS` under the sole integrator.
  Capture the concrete utility exception, remove every diagnostic-only surface,
  add the narrow production regression/correction, and prove the Staff recipe
  alone before launching another full run. No downstream task is ready and the
  saved-dynasty Play P0 remains open.

### 2026-08-04 — FND-003 utility startup-race diagnostic handoff

- A fresh Programs-only diagnostic did not reach Staff acceptance: its first
  `load-programs` command stalled or lost delivery during UtilityProcess
  startup. Sampling showed all four libuv workers idle, so the native task was
  never enqueued. The Electron utility then exited after an NSXPC
  `ClientCallsAuxiliary: Connection interrupted` message without returning a
  JSON result.
- Scope distinction: this is a separate nondeterministic utility startup/port
  readiness race. It is not yet the run `v` Staff failure because run `v`
  successfully completed the preceding Programs, Economy, and Careers loads
  and reported the acceptance request identifier at its failing boundary.
- Diagnostic state: the integrator is adding only a temporary pre-fork/readiness
  delay to bypass the startup race and recapture the acceptance failure. No
  production readiness fix has been selected and no candidate freeze exists.
- Status/next action: FND-003 remains `IN_PROGRESS`; preserve both failure
  classes separately, obtain the exact acceptance-path fault after a confirmed
  ready utility, then decide the smallest tested production correction and
  delete all diagnostic-only changes. No downstream task is ready and the
  saved-dynasty Play P0 remains open.

### 2026-08-04 — FND-003 Programs port-readiness ownership decision

- Decisive trace: after an acknowledged-ready utility process, the warm
  Programs load logged parent connection, port attachment, native start, and
  native return. The following Staff acceptance logged parent connection and
  port attachment but never logged native start; all libuv workers were idle
  until the 60-second client timeout. The database remained at revision 0 and
  source control. The acceptance command was lost between the newly attached
  port and `handleWork`, not rejected by persistence/native code.
- Root scope decision: FND-003 owns the smallest explicit, gated Programs port
  readiness acknowledgement needed for its real-client recipes. The utility
  sends a typed ready acknowledgement only when Programs requests it, and the
  client posts the command exactly once only after that acknowledgement.
  Fixed sleeps, blind retries, and behavior changes for legacy clients are not
  acceptable. Broader shared-utility harness behavior remains FND-004.
- Required proof: client and utility ordering tests, timeout/exit cleanup,
  repeated fresh-process first-load and sequential Programs commands, and the
  real Staff acceptance against a fresh run-`v` copy. Every diagnostic source,
  log, bundle, and temporary catch modification must be removed before the
  candidate source is frozen. If initial `cbb:connect` delivery still fails,
  the integrator must stop rather than mask it because that requires a separate
  process-level readiness decision.
- Status/next action: `/root/fnd003_canonical_saves` remains the sole shared-
  boundary integrator and FND-003 remains `IN_PROGRESS`. Implement and prove
  the handshake in isolation, then continue the recovery archive/catalog and
  full two-run work only after Staff passes. No downstream task is ready and
  the saved-dynasty Play P0 remains open.

### 2026-08-04 — FND-003 scoped handshake proof and remaining connect loss

- Intended implementation: a gated Programs-only port readiness helper now
  attaches/starts the utility handler before sending a typed `cbb:ready`
  acknowledgement. Programs posts its command exactly once after the matching
  acknowledgement; legacy connections receive no unsolicited event.
- Automated proof: the targeted handshake suite passed 5/5 for zero pre-ready
  posts, one exact post after ready, timeout/exit-closed gates,
  attach-before-ack order, and legacy compatibility. Desktop typecheck and
  `cargo fmt --check` passed. A real integration exercise completed five of
  five fresh utility first-loads with one stable Programs digest and no sleeps
  or retries; its same-process Programs load also passed.
- Remaining failure: the following Staff acceptance still failed before native
  entry. One clean attempt returned generic `native-failure`; an instrumented
  attempt reached the 60-second Programs timeout. Both retained Programs
  revision 0 and source dynasty control. The instrumented unexpected native
  catch did not fire, so no persistence/native transition occurred. The
  current trace is not yet granular enough to distinguish loss of the parent
  connection event, readiness acknowledgement, or post-ack command.
- Cleanup: temporary Staff/handshake verification sources and bundles,
  diagnostic logging, and catch-text instrumentation were removed. The utility
  host was rebuilt clean; diagnostic-marker search is empty. Only the intended
  handshake, its five tests, the institutional correction/regression, replay
  correction/tests, and canonical fixture work remain. No generator run or
  acceptance freeze started.
- Status/next action: FND-003 remains `IN_PROGRESS` under the sole integrator.
  Capture one no-delay/no-retry end-to-end stage trace for the scoped handshake
  before selecting a wider process-level connection contract; a timing patch
  or partial handshake cannot clear the task. No downstream task is ready and
  the saved-dynasty Play P0 remains open.

### 2026-08-04 — FND-003 Staff dispatcher root cause and scope correction

- Decisive single-shot trace: utility spawn, client connect post, host listener
  readiness, host connect receipt, port attachment, ready post, client ready
  receipt, client command post, utility port receipt, and `handleWork` entry all
  occurred. Programs native start did not occur; the utility returned
  `native-failure` and the database remained at Programs revision 0/source
  control.
- Root cause: `isProgramsCommand` recognizes only `load-programs` and
  `submit-booster-request`. It omits the valid `apply-programs-action` and
  `apply-institutional-action` discriminators, so Staff acceptance falls
  through to `runDynastyCommand` before the Programs native boundary.
- Scope correction: the earlier port-loss inference is withdrawn. The scoped
  readiness handshake and its tests are diagnostic detour work and must be
  removed; ProgramsClient and utility-host return to their prior connection
  behavior. The canonical worklist now owns only complete Programs dispatcher
  coverage for the two missing valid command kinds, with routing regressions
  proving neither can fall through to Dynasty.
- Status/next action: `/root/fnd003_canonical_saves` remains sole integrator and
  FND-003 remains `IN_PROGRESS`. Remove all trace/single-shot/handshake files
  and logging, implement the discriminator correction, then prove the real
  Staff action, exact replay, and fresh-process reopen on a fresh copy before
  another generator run. No downstream task is ready and the saved-dynasty
  Play P0 remains open.

### 2026-08-04 — FND-003 Programs dispatcher correction handoff

- Implementation: the utility dispatcher now recognizes both
  `apply-programs-action` and `apply-institutional-action` as Programs commands.
  The temporary readiness handshake module/tests, stage logging, single-shot
  diagnostic, diagnostic bundles, and catch instrumentation were removed; the
  utility host was rebuilt clean.
- Focused automated proof: `npx vitest run
  src/main/utility-protocol.test.ts` passed 27/27. The two new discriminator
  cases each prove the Programs native boundary is called exactly once and the
  Dynasty boundary is called zero times. Desktop typecheck and the clean
  utility-host build passed.
- Status/next action: FND-003 remains `IN_PROGRESS` under the sole integrator.
  A fresh real ProgramsClient Staff proof is now running for accept, exact
  idempotent replay, and fresh-process reopen; no full generator or acceptance
  freeze has started. No downstream task is ready and the saved-dynasty Play P0
  remains open.

### 2026-08-04 — FND-003 isolated Staff recipe closure

- Real-client proof: the restored legacy ProgramsClient completed funded offer
  acceptance on a fresh copied prerequisite, exact idempotent replay, and a
  fresh-process reopen. Programs and Economy advanced to revision 1, controlled
  program moved to `prg_00000002`, orchestration advanced to sequence 8, and
  the exact offer became `accepted` for `prg_00000002`/`coa_00000001`.
- Persisted witness: `/tmp/cbb-fnd003-staff-verification.sqlite` contains
  Programs journal request `fnd003-recipe-staff-accept-offer`, Programs digest
  prefix `5dceee`, Economy digest prefix `543af9`, dynasty control
  `coach-career|prg_00000002`, and checkpoint prefix `7fed75`. Boundary
  Programs/Economy references exactly equal the stored projection/state
  revisions and digests. The proof output reports
  `idempotentReplayExact:true` and `freshProcessReopenExact:true`.
- Cleanup/automation: all temporary handshake, trace, and verification sources
  and bundles are removed and marker search is empty. The final dispatcher
  suite passed 27/27, desktop typecheck passed, and `cargo fmt --check` passed.
- Status/next action: FND-003 remains `IN_PROGRESS`; the isolated Staff blocker
  is closed but the recovery member is still a provisional directory witness,
  catalog member/recipe semantics are stale, and no two-run candidate evidence
  exists. Correct and round-trip the real recovery archive and catalog before
  freezing the next full generator. No downstream task is ready and the
  saved-dynasty Play P0 remains open.

### 2026-08-04 — FND-003 deterministic archive design handoff

- Selected format: `recovery-root.v1.tar.gz`, encoded as deterministic POSIX
  USTAR v1 plus Node gzip level 9. Entries are recursively code-unit sorted;
  only regular files/directories are allowed; uid/gid and mtime are zero;
  modes are normalized to 0644/0755; names/groups are empty; and the gzip OS
  byte is normalized. Two zero USTAR terminators close the archive.
- Decoder/validation contract: validate TAR checksums, entry bounds/types,
  duplicate paths, and path traversal before extraction. Extract to a fresh
  root, compare exact path/type/file bytes, then use the real recovery client
  for scan, preview, restore, and fresh Dynasty reopen. Other packaged file
  members use deterministic raw-byte gzip with exact gunzip equality; raw
  recipe working copies remain execution-only.
- Catalog contract: list the four postseason/offseason members, actual `.gz`
  output formats, the Staff recipe's known post-action cross-domain gap, and
  within-run byte equality for the three due-game mode copies. Cross-run
  certification is semantic only; it must not claim raw SQLite/archive byte
  equality because authoritative timestamps may differ.
- Status/next action: the sole integrator is implementing the archive module
  and tests, fixture packaging/round-trip, and catalog/type/test updates before
  the next source freeze. FND-003 remains `IN_PROGRESS`; no downstream task is
  ready and the saved-dynasty Play P0 remains open.

### 2026-08-04 — FND-003 archive/catalog implementation handoff

- Generator implementation: the corrupted recovery root is encoded as the
  declared deterministic USTAR+gzip archive, extracted to a fresh root,
  compared by exact path/type/file bytes, and exercised through public recovery
  scan, preview, restore, and fresh Dynasty reopen. Each other raw SQLite/bin
  fixture member is packaged as deterministic gzip and proved exact after
  gunzip. Result witnesses now record archive options, bytes, SHA-256, and the
  within-run-versus-cross-run determinism distinction.
- Catalog/runner: the catalog now declares the compression/archive contract,
  four postseason members, exact recovery names, Staff's diagnostic-only known
  gap, Draft's public `testing` state, and semantic-only cross-run comparison.
  The runner fingerprint now includes catalog, archive source, native loader,
  and native binding inputs.
- Focused results before final negative coverage: desktop typecheck passed;
  archive plus protocol tests passed 28/28; test-fixtures typecheck passed;
  catalog validation passed 4/4; and the test-fixtures build passed. The first
  archive round-trip test passed 1/1 before the latest strict-termination
  refinement.
- Status/next action: FND-003 remains `IN_PROGRESS`; add and pass negative
  decoder cases for checksum tamper, traversal, duplicate entry, unsupported
  type, and trailing nonzero data, then refreeze and launch the all-nine fixture
  and recipe run. No downstream task is ready and the saved-dynasty Play P0
  remains open.

### 2026-08-04 — FND-003 archive trust-boundary closure

- Strict decoder closure: after the required two USTAR end blocks, any nonzero
  trailing byte is rejected. Negative coverage now passes for a tampered header
  checksum, duplicate path, `../` traversal, unsupported entry type with a
  recomputed valid checksum, and trailing nonzero data. Positive raw-gzip and
  directory archive round trips remain covered.
- Focused result: `npm exec vitest -- run
  src/main/deterministic-fixture-archive.test.ts
  src/main/utility-protocol.test.ts` passed 32/32.
- Status/next action: FND-003 remains `IN_PROGRESS`; rerun the post-edit
  type/catalog/build gates, verify diagnostic cleanup, freeze every generator
  input hash, then launch one fresh all-nine fixture/all-nine recipe run without
  source edits. No downstream task is ready and the saved-dynasty Play P0
  remains open.

### 2026-08-04 — FND-003 freeze-gate DiskFull and temp cleanup

- Failure: the post-edit Programs replay regression could not create its SQLite
  test database because the volume had only 169 MiB free; all cases failed with
  `DiskFull`. This was an environment failure and is not a passing test result.
- Cleanup: obsolete temporary generation directories
  `/tmp/cbb-fnd003-run-20260803-{a,b,c,d,e,f,g,h,i,j,k,l,m,n,o,p,q,r}` were
  permanently removed, freeing the volume to 4.4 GiB. This temp deletion is not
  recoverable. Repository files, immutable acceptance artifacts, and all other
  temp paths were untouched. Runs `s`, `t`, `u`, and `v` remain present.
- Evidence caveat: diagnostic runs `q` and `r` were removed before root's
  narrower retention instruction arrived. Their structured ledger handoffs
  remain, but their raw temp directories are unavailable and may not be cited
  as evidence.
- Status/next action: FND-003 remains `IN_PROGRESS`; rerun every DiskFull-
  affected regression from a clean temporary database, then continue the
  source freeze only if the tests genuinely pass. No downstream task is ready
  and the saved-dynasty Play P0 remains open.

### 2026-08-04 — FND-003 post-clean candidate freeze gates

- Rust persistence regressions: Programs compact replay/hydration passed 3/3,
  including missing/tampered fail-closed and legacy nonempty compatibility.
  Institutional persistence passed 5/5 for facility, maintenance/tamper,
  fire/hire, carried salary, and Coach Career acceptance.
- Desktop/fixture gates: desktop and root typechecks passed; archive plus
  protocol tests passed 32/32; test-fixtures typecheck, validation 4/4, full
  tests 8/8, and build passed; `cargo fmt --check` passed; runner syntax passed;
  native development and canonical fixture builds passed. Diagnostic-source
  search found no FND-003 handshake/single-shot markers.
- Candidate input hashes pending immediate stability recheck: fixture source
  prefix `4e3f5d2c`, fixture bundle `77e116c2`, utility host `eae7209f`, archive
  source `9b311e96`, catalog `ad48d6cc`, stress shaper `f845a29f`, Coach offer
  shaper `4f8d2571`, native loader `0e53f116`, and native binding `153322e2`.
- Status/next action: FND-003 remains `IN_PROGRESS`; if every full hash is
  unchanged on immediate recheck, launch fresh run `w` without source edits and
  preserve the first failure or terminal result. No downstream task is ready
  and the saved-dynasty Play P0 remains open.

### 2026-08-04 — FND-003 frozen candidate run `w` launch

- Launch: source-frozen run `w` started at `2026-08-04T06:11:19.815Z` with
  output `/tmp/cbb-fnd003-run-20260804-w`. The live generator session/process
  identifier reported by the integrator is `81664`.
- Frozen fingerprints: fixture source `4e3f5d2c8596…`, fixture bundle
  `77e116c229f…`, catalog `ad48d6cc606c…`, archive source `9b311e961d01…`,
  utility host `eae7209f3972…`, native loader `0e53f1162917…`, native binding
  `153322e27f20…`, stress shaper `f845a29f9e3e…`, and Coach offer shaper
  `4f8d25714eca…`. Runner-context hashes exactly matched the prelaunch freeze.
- Initial state: `new-dynasty` and the exact copied
  `reported-play-failure` members are written; due/active/completed generation
  is advancing. `generation-result.status=failed` with no failure object is the
  generator's documented in-progress placeholder, not a terminal result.
- Status/next action: FND-003 remains `IN_PROGRESS`; make no source edits,
  monitor incremental fixture/recipe witnesses, and preserve the first real
  failure or terminal result. No downstream task is ready and the saved-dynasty
  Play P0 remains open.

### 2026-08-04 — FND-003 run `w` catalog-audit failure

- Terminal generator result: run `w` exited 0 with `status=passed`, all nine
  fixture families, all nine recipe witnesses, 16 packaged members, exact
  decode for every package, four postseason members, a round-tripped recovery
  archive, byte-identical within-run due-game mode copies, and the declared
  semantic-only cross-run policy.
- Acceptance failure: the post-run catalog audit found that Development is
  declared as an independent recipe starting from
  `recruiting-week/primary.sqlite`, but the generator actually used
  `recipes/practice/result.sqlite`. Thus Development depended on a prior
  mutation and the first catalog step was false despite the terminal generator
  pass. Run `w` is immutable diagnostic failure evidence and cannot certify
  FND-003.
- Persisted output: `/tmp/cbb-fnd003-run-20260804-w` remains unchanged. Its
  generation result contains 9/9 families and recipes; its runner context holds
  the frozen input hashes recorded above. No run `x` or comparison was started.
- Status/next action: FND-003 remains `IN_PROGRESS` under the sole integrator.
  Change only the Development recipe to copy the recruiting-week primary and
  select a valid available, academically eligible player from that independent
  authority; add the source-member assertion, rerun focused gates, rebuild,
  and refreeze before a fresh full run. No downstream task is ready and the
  saved-dynasty Play P0 remains open.

### 2026-08-04 — FND-003 Development source-contract correction

- Generator correction: Development now copies exactly
  `recruiting-week/primary.sqlite`, selects an available and academically
  eligible player from that independent authority, and witnesses both
  prerequisites. Before packaging, it asserts starting member, source SHA
  before/after, and source immutability against the recruiting fixture.
- Machine-readable audit: all nine catalog recipes now declare
  `startingMember`. The runner compares every catalog fixture output filename
  and every recipe starting witness/source SHA to the generated fixture/package
  witnesses, so a source-contract mismatch fails the run.
- Post-edit gates: desktop typecheck passed; archive plus protocol tests passed
  32/32; test-fixtures typecheck, catalog validation 4/4, and build passed;
  runner syntax and `cargo fmt --check` passed.
- Rebuilt candidate hash prefixes: runner `002c15e2`, fixture source
  `2255e523`, fixture bundle `bf4645d9`, and catalog `a7f31202`; utility host,
  archive source, shapers, native loader, and binding remain unchanged.
- Status/next action: FND-003 remains `IN_PROGRESS`; after immediate hash
  stability recheck, launch fresh run `x` with no source edits and preserve its
  terminal result. No downstream task is ready and the saved-dynasty Play P0
  remains open.

### 2026-08-04 — FND-003 corrected candidate run `x` launch

- Launch: run `x` started at `2026-08-04T06:17:05.977Z` with output
  `/tmp/cbb-fnd003-run-20260804-x` and reported session/process identifier
  `62784`. No generator input may change during the run.
- Frozen hash prefixes: runner/catalog audit `002c15e2f60e`, fixture source
  `2255e523`, bundle `bf4645d9`, catalog `a7f31202`, archive source
  `9b311e96`, utility host `eae7209f`, native loader/binding
  `0e53f116`/`153322e2`, and stress/offer shapers
  `f845a29f`/`4f8d2571`.
- Status/next action: FND-003 remains `IN_PROGRESS`; monitor the immutable run
  through its internal catalog-to-witness audit and preserve the first failure
  or terminal result. No downstream task is ready and the saved-dynasty Play P0
  remains open.

### 2026-08-04 — FND-003 corrected run `x` terminal pass pending comparison

- Terminal result: run `x` exited 0 with frozen hashes unchanged, all nine
  fixture families, all nine recipes, 16 packaged members, and exact decode
  16/16. The runner's post-audit passed every catalog fixture filename and all
  nine recipe starting-member/source-SHA/immutability checks.
- Key witnesses: due-game primary/Instant/Watch/Live Coach packages are
  byte-identical within the run; recovery archive extraction and public
  scan/preview/restore/fresh reopen passed; Development's exact recruiting
  source SHA matched before, after, and package source; Staff acceptance/replay/
  reopen passed with the Careers/Basketball diagnostic-only gap; Draft remained
  `testing` and preserved the roster player.
- Runtime report: `runner-result.json` and `generation-result.json` are under
  `/tmp/cbb-fnd003-run-20260804-x`. One benign Electron
  connection-interrupted stderr line was captured; the process exited 0 and no
  generation failure was recorded.
- Disk cleanup: superseded diagnostic temp runs
  `/tmp/cbb-fnd003-run-20260804-{s,t,u,v}` were permanently removed to prevent
  another DiskFull failure. The deletion is not recoverable. Failed run `w`,
  corrected run `x`, repository files, and immutable acceptance artifacts were
  preserved; 3.4 GiB became available.
- Status/next action: FND-003 remains `IN_PROGRESS`; run `x` is the first
  corrected candidate and cannot pass alone. Launch a second same-fingerprint
  run and produce a machine-readable semantic comparison that excludes raw
  cross-run database/archive bytes and wall-clock identifiers. No downstream
  task is ready and the saved-dynasty Play P0 remains open.

### 2026-08-04 — FND-003 semantic-repeat run `y` launch

- Launch: run `y` started at `/tmp/cbb-fnd003-run-20260804-y` with reported
  session/process identifier `26291`, immediately after a full hash stability
  recheck. No candidate source edit occurred.
- Fingerprint equality: all ten inputs exactly match run `x`, including runner
  `002c15e2…`, fixture source `2255e523…`, bundle `bf4645d9…`, catalog
  `a7f31202…`, archive source `9b311e96…`, utility host `eae7209f…`, native
  loader/binding `0e53f116…`/`153322e2…`, and shapers
  `f845a29f…`/`4f8d2571…`.
- Status/next action: FND-003 remains `IN_PROGRESS`; preserve run `y` terminal
  output, then compare only the declared semantic whitelist against run `x`
  and write mismatch paths/count without adding raw byte or timestamp fields.
  No downstream task is ready and the saved-dynasty Play P0 remains open.

### 2026-08-04 — FND-003 run `y` pass and comparison-v1 projection defect

- Terminal result: run `y` exited 0 on the exact run-`x` fingerprint with all
  nine fixtures, all nine recipes, 16 exact-decoding packages, and a passing
  catalog/source audit.
- Comparison v1: `/tmp/cbb-fnd003-run-20260804-y/
  semantic-comparison-x-y.json` compared 1,825 paths and reported four
  mismatches. One is `immutableSourceDigest`, confirmed to be the prohibited
  raw due-game SQLite SHA; the other three are OS utility process identifiers.
  Every actual selected domain/public/archive/relaunch path matched.
- Evidence handling: comparison v1 is preserved unchanged as diagnostic output
  with reported SHA prefix `d0ee6133`; it is not a passing semantic result.
  Raw database/package/archive identities and operational process IDs are both
  outside the declared cross-run semantic contract.
- Status/next action: FND-003 remains `IN_PROGRESS`; emit a new versioned
  comparison that explicitly excludes these four non-semantic fields, retain
  the v1 failure, and require zero mismatches across the remaining whitelist.
  No downstream task is ready and the saved-dynasty Play P0 remains open.

### 2026-08-04 — FND-003 authoritative semantic comparison v3

- Comparison v2 passed 1,821 paths with zero mismatches but root audit found it
  still compared `$.fixtures[7].invariants.fallbackBackupId` despite declaring
  backup IDs excluded. V2 remains immutable diagnostic output at SHA prefix
  `5de03875` and is superseded.
- Authoritative v3:
  `/tmp/cbb-fnd003-run-20260804-y/
  semantic-comparison-x-y-semantic-v3.json`, SHA-256
  `861c181bc068d596e0cd9dec1423a34aadd26d2143cc1334b8396c4bbe46df33`,
  compares 1,820 recorded semantic paths with zero mismatches. Beyond v2, it
  excludes only the exact fallback backup ID. The boolean
  `userOriginalBytes=false` remains correctly compared.
- Evidence chain: v1 (`d0ee6133…`) preserves the four-mismatch projection, v2
  preserves the one contract-inconsistent pass, and v3 is the only
  authoritative cross-run comparison. None was overwritten.
- Status/next action: FND-003 remains `IN_PROGRESS`; promote the 16 run-`x`
  packaged members without overwrite, validate the shared golden manifest,
  and freeze immutable producer evidence before independent review. No
  downstream task is ready and the saved-dynasty Play P0 remains open.

### 2026-08-04 — FND-003 producer freeze handoff to independent review

- State/ownership: root audited the completed sole-integrator handoff and moved
  FND-003 from `IN_PROGRESS` to `IN_REVIEW`. The producer is
  `/root/fnd003_canonical_saves`; root will assign a different reviewer. No
  downstream task has started.
- Frozen fingerprint: combined generation fingerprint
  `4c5b743e1872e09b36764c0307500fe9e63297a6d99bc2a9b692a9f650802c3d`.
  Runs `x` and `y` each passed nine fixtures, nine task recipes, 16 exact
  package decodes, public recovery scan/preview/restore/reopen, and recipe
  before/action/fresh-process relaunch checks on that fingerprint.
- Golden package: 16 catalog gzip members are promoted under
  `packages/test-fixtures/golden/v1`; its manifest SHA-256 is
  `541f092b6eb943bf773e86930cd21d57fb2ad04c4e2a25c1e3f057bc03e61163`.
  Promotion used exclusive no-overwrite copies. No raw generator SQLite or
  recipe working copy was promoted.
- Producer evidence: immutable manifest
  `artifacts/acceptance/FND-003/4c5b743e1872e09b36764c0307500fe9e63297a6d99bc2a9b692a9f650802c3d/
  producer-x-y-20260804t064356z/manifest.json`, SHA-256
  `254fe1bf5442f4a583a395d7f751e92619c20fd31b1577f3fa0eda313cb6ec34`.
  It preserves the failing v1 projection (`d0ee6133…`), superseded v2
  (`5de03875…`), and authoritative v3 (`861c181b…`, 1,820 paths, zero
  mismatches). Producer package gates report typecheck, build, golden verify,
  seven validation tests, and the final 14-test full suite passing. The
  immutable `commands.json` predates that final golden test addition and
  records the earlier 11-test full-suite pass; independent review must record
  the current exact test count rather than alter producer evidence.
- Runtime/process state: no canonical-fixture, Electron, or utility-host
  process remains. Existing Serveo/Cloudflare forwarding processes are
  unrelated prior workspace state and were not changed. No FND-003 port is
  owned or required.
- Open failures: the canonical Staff accepted-offer recipe proves exact
  Programs/Economy/control replay but Careers and Basketball still point at
  the source program; this remains STAFF-004/POST-004 work. FND-003 does not
  claim that gap closed. The saved-dynasty Play P0 also remains open.
- Exact next action: a different agent must verify all registered producer and
  golden hashes; load decompressed copies of every golden member via public
  clients; reproduce recovery and all nine mutation/relaunch recipes without
  mutating golden inputs; audit the v3 exclusion contract and retained prior
  failures; run the current package gates; then emit an immutable independent
  review manifest under the same fingerprint. Root alone decides the ledger.

### 2026-08-04 — FND-003 independent-review assignment and scratch cleanup

- Reviewer: `/root/fnd003_independent_review` is assigned the full read-only
  package, native/public-client, persistence/relaunch, archive recovery,
  semantic-comparison, and current-gate reproduction. Only a new immutable
  review directory under the frozen fingerprint is writable for evidence;
  source, golden inputs, producer evidence, and ledger are out of scope.
- Disk safety: the completed `w`, `x`, and `y` runner results identified three
  disposable generator scratch roots of 567 MiB each. Root permanently removed
  only `/private/var/folders/ty/4gtshgnj5452rntj36wbmskw0000gn/T/
  cbb-fnd003-canonical-6WvvdO`, `.../cbb-fnd003-canonical-qwzZMS`, and
  `.../cbb-fnd003-canonical-gJ06Or`; all three paths are now absent. The
  complete `/tmp/cbb-fnd003-run-20260804-{w,x,y}` outputs, promoted golden
  package, and immutable producer evidence remain. Free space rose from 1.7
  GiB to 3.4 GiB. This cleanup is permanent and not recoverable from trash.
- Status/next action: FND-003 remains `IN_REVIEW`; wait for the independent
  manifest, audit its fingerprint and registered files, and accept or reopen
  based on its exact first failure. FND-004 remains dependency-blocked, while
  the saved-dynasty Play P0 and STAFF-004/POST-004 gap remain open.

### 2026-08-04 — FND-003 independent review attempt `070159z` harness-input failure

- Attempt: `/root/fnd003_independent_review` created a review-only adapter and
  evidence run at `artifacts/acceptance/FND-003/
  4c5b743e1872e09b36764c0307500fe9e63297a6d99bc2a9b692a9f650802c3d/
  independent-review-20260804t070159z`. Product source, golden inputs, producer
  evidence, existing runs, and persistence inputs were not edited.
- Reproduction state: the attempt decoded all 16 golden members and completed
  seven public-client fixture loads through the due-game and active-game
  members. Recovery and all nine recipes had not started.
- First failing step: the review adapter called completed-game
  `LiveGameClient.getAnalytics` without the required numeric
  `playByPlayOffset` and `playByPlayLimit`. Zod rejected both `undefined`
  values. This is a reviewer-harness input defect, not a product/fixture
  acceptance failure, and the failed output remains immutable.
- Process/disk state: the attempt exited and no Electron, utility-host, or
  review adapter process remains. Its first-failure temp root is preserved at
  683 MiB as required; free space is 2.6 GiB.
- Exact next action: seal `070159z` with a failed immutable manifest and file
  hashes, then create a new timestamped retry with both required analytics
  pagination fields. Continue sequential public fixture loads, recovery, and
  every recipe/relaunch check without overwriting this attempt. FND-003 stays
  `IN_REVIEW`; FND-004, the Play P0, and STAFF-004/POST-004 remain unchanged.

### 2026-08-04 — FND-003 independent review retry `070955z` wrapper-property failure

- Attempt/evidence: the reviewer sealed a second immutable failed run at
  `artifacts/acceptance/FND-003/
  4c5b743e1872e09b36764c0307500fe9e63297a6d99bc2a9b692a9f650802c3d/
  independent-review-retry-20260804t070955z`, including its own `manifest.json`.
  No prior attempt, product source, golden input, or producer evidence changed.
- Reproduction state: all 16 members decoded and eight public-client fixture
  loads completed. Recovery and the nine recipes had not started.
- First failing step: the review adapter treated the full
  `RecruitingCommandResult` as its contained board and asserted
  `result.recruiting`. The strict public result keys are `contractVersion`,
  `requestId`, `status`, `idempotentReplay`, `board`, and optional `blocker`;
  producer code also reads `.board`. The observed undefined property is another
  reviewer assertion defect, not a fixture or public-boundary failure.
- Process/disk cleanup: the run exited with no Electron, utility-host, or
  adapter process remaining. After the immutable evidence was sealed, root
  permanently removed only its verified 764 MiB scratch root
  `/tmp/cbb-fnd003-independent-review-retry-20260804t070955z`; the review run
  files remain. The first `070159z` failure root stays preserved, and free
  space rose to 3.2 GiB. The removed scratch copy is not recoverable from trash.
- Exact next action: use a new immutable retry, record result keys/status,
  assert `.board` for both recruiting-week and long-name loads, then continue
  recovery and all recipes/relaunch checks. FND-003 remains `IN_REVIEW` and no
  downstream task starts; Play P0 and STAFF-004/POST-004 remain open.

### 2026-08-04 — FND-003 independent review retry2 `071403z` request-ID failure

- Attempt/evidence: the reviewer sealed immutable retry2 at
  `artifacts/acceptance/FND-003/
  4c5b743e1872e09b36764c0307500fe9e63297a6d99bc2a9b692a9f650802c3d/
  independent-review-retry2-20260804t071403z`, including its failed manifest.
  It changed no product source, golden input, producer evidence, or prior run.
- Reproduction state: the adapter decoded all 16 golden members and completed
  ten public-client fixture loads. Recovery and all nine recipes still had not
  started.
- First failing step: the review-only Careers load built `requestId` by
  concatenating a catalog member filename containing periods. The public schema
  correctly rejected it against `^[a-z0-9][a-z0-9_-]*$`; the adjacent Programs
  load had the same latent adapter construction. This is a reviewer-input
  defect, not a golden or production-boundary failure.
- Process/disk cleanup: the attempt exited with no Electron, utility-host, or
  adapter process. After its manifest was sealed, root permanently removed
  only `/tmp/cbb-fnd003-independent-review-retry2-20260804t071403z` (792 MiB).
  Its evidence remains, the original `070159z` failure root remains preserved,
  and free space rose to 3.3 GiB. The removed copy is not recoverable from
  trash.
- Exact next action: before a new immutable retry, audit every literal and
  dynamic review request ID against the public regex, sanitize both postseason
  Careers/Programs IDs, and preflight remaining request schemas. Then continue
  through recovery and all recipe/relaunch checks. FND-003 stays `IN_REVIEW`;
  FND-004, Play P0, and STAFF-004/POST-004 remain unchanged.

### 2026-08-04 — FND-003 independent review retry3 `071634z` applicability failure

- Attempt/evidence: retry3 is sealed immutably at
  `artifacts/acceptance/FND-003/
  4c5b743e1872e09b36764c0307500fe9e63297a6d99bc2a9b692a9f650802c3d/
  independent-review-retry3-20260804t071634z`. Before launch, the reviewer
  confirmed 23 literal plus 18 dynamic request IDs match the public regex and
  preflighted the remaining request/result shapes.
- Reproduction state: all 16 golden members decoded and ten public-client loads
  passed through new/due/active/completed/recruiting plus the postseason-game
  Dynasty summary. Recovery and recipes had not started.
- First failing step: the review adapter required `CareersClient.load` for
  every `postseason-offseason` member. `postseason-game.sqlite` correctly
  returned public `not-found` because it is a game-stop member; the catalog and
  producer assign Careers authority only to applicable offseason/career/offer
  members. This is a reviewer applicability defect, not a product or fixture
  failure. The next adapter must assert documented member-specific boundaries,
  not catch and ignore errors.
- Process/disk cleanup: Electron and utility processes exited. After sealing
  retry3, root permanently removed only its verified 792 MiB scratch root
  `/tmp/cbb-fnd003-independent-review-retry3-20260804t071634z`; evidence and the
  original `070159z` failure root remain. Free space returned to 3.3 GiB; the
  removed copy is not recoverable from trash.
- Exact next action: in a new immutable run, retain postseason-game as an exact
  Dynasty/game public load and load Careers/Programs only for catalog-backed
  relevant members. Preflight all member-specific expectations, then run
  stress, recovery, and all nine recipe/relaunch flows. FND-003 remains
  `IN_REVIEW`; FND-004, Play P0, and STAFF-004/POST-004 remain unchanged.

### 2026-08-04 — FND-003 independent review retry4 `071923z` projection failure

- Attempt/evidence: retry4 is sealed under the frozen fingerprint at
  `artifacts/acceptance/FND-003/
  4c5b743e1872e09b36764c0307500fe9e63297a6d99bc2a9b692a9f650802c3d/
  independent-review-retry4-20260804t071923z`. It retained member-specific
  public-client expectations and changed no production or golden input.
- Reproduction state: all 16 members decoded and ten public loads passed.
  Exact postseason-game observations were day 364, phase `seasonArchive`,
  controlled program `prg_00000001`, and a validation-copy source SHA matching
  its immutable member. Recovery and recipes had not started.
- First failing step: the reviewer expected catalog game `gam_20260004` at
  `WeekDashboard.nextGame`, which was undefined. Producer construction captured
  this member from `AdvanceCalendarResult.stoppedFor=postseason-game` and its
  `pendingPostseasonGame`, before finalization; the weekly dashboard was the
  wrong projection. This is a review assertion defect, not a fixture failure.
- Process/disk cleanup: every review Electron/utility process exited. After the
  manifest was sealed, root permanently removed only the verified 792 MiB
  scratch root `/tmp/cbb-fnd003-independent-review-retry4-20260804t071923z`.
  Evidence and the original `070159z` failure root remain; free space returned
  to 3.3 GiB. The removed copy is not recoverable from trash.
- Exact next action: on a separately isolated copy, reproduce the exact
  `advanceCalendar` postseason stop and pending/blocked game ID, then load that
  game through `LiveGameClient.loadGamePlan`; do not mutate the copy used for
  source-identity proof. Continue remaining members, recovery, and all recipes
  in a new immutable run. FND-003 stays `IN_REVIEW`; downstream work and open
  P0/Staff gaps remain unchanged.

### 2026-08-04 — FND-003 independent review retry5 `072240z` postseason plan defect

- Attempt/evidence: retry5 is sealed immutably at
  `artifacts/acceptance/FND-003/
  4c5b743e1872e09b36764c0307500fe9e63297a6d99bc2a9b692a9f650802c3d/
  independent-review-retry5-20260804t072240z`. It used separate source-identity
  and disposable stop-boundary copies.
- Passing scope: `DynastyClient.advanceCalendar` reproduced the documented
  `postseason-game` stop and exact pending/blocked game `gam_20260004` on the
  disposable copy. This satisfies the FND-003 catalog stop projection; the
  producer contract uses Live start/finish/close rather than game-plan reads.
- First failing step/new defect: a schema-valid
  `LiveGameClient.loadGamePlan(programId=prg_00000001,
  gameId=gam_20260004)` then returned public `validation-failed`. This read is
  outside FND-003 acceptance and therefore does not invalidate the canonical
  member, but it is a real public-boundary defect for later Strategy/
  postseason/game-loop work and must remain in evidence. It is not dismissed
  as a harness-only failure.
- Process/disk cleanup: all review processes exited. After the retry5 manifest
  was sealed, root permanently removed only its verified scratch root
  `/tmp/cbb-fnd003-independent-review-retry5-20260804t072240z`; the immutable
  run and original `070159z` failure root remain. Free space returned to 3.3
  GiB; the removed copy is not recoverable from trash.
- Exact next action: in a new immutable run, validate the documented game
  boundary on a disposable copy with `LiveGameClient.startSession(mode=instant)`,
  assert the exact game ID, and close/cancel cleanly without changing the
  source-identity copy. Preserve retry5 as an out-of-scope defect, then continue
  remaining members, recovery, and all recipes. FND-003 remains `IN_REVIEW`;
  FND-004, Play P0, and STAFF-004/POST-004 remain open.

### 2026-08-04 — FND-003 independent review retry6 `072526z` recovery-digest assertion

- Attempt/evidence: retry6 is sealed at `artifacts/acceptance/FND-003/
  4c5b743e1872e09b36764c0307500fe9e63297a6d99bc2a9b692a9f650802c3d/
  independent-review-retry6-20260804t072526z` without changing source, golden
  inputs, producer evidence, or prior runs.
- Passing scope: it independently decoded all 16 members and completed all 18
  member-specific public loads across the nine fixture families, including the
  exact postseason stop/start/finish/close flow, all five offseason management
  authorities, career and coach-offer windows, and long-name/max-data
  invariants. Recovery public scan, preview, restore, and fresh Dynasty reopen
  all executed. No recipe had started.
- First failing step: the adapter compared the recovery command's backup/
  restore authoritative digest `7696a29a…` with the reopened Dynasty summary
  digest `466ccbf2…`. Producer invariants intentionally record these as two
  separate identities: preview/restore equals the backup digest, while the
  reopened summary equals the original created-summary digest. The operations
  passed; this final cross-type equality was a reviewer assertion defect, not a
  product failure. Retry5's separate postseason game-plan defect remains real
  and preserved.
- Process/disk cleanup: every review process exited. After sealing retry6, root
  permanently removed only its verified scratch root
  `/tmp/cbb-fnd003-independent-review-retry6-20260804t072526z`; immutable
  evidence and the original `070159z` failure root remain. Free space returned
  to 3.3 GiB; the removed copy is not recoverable from trash.
- Exact next action: compare preview/restore and fresh-summary digests to their
  matching frozen invariants in a new immutable run, then proceed directly to
  all nine public-client recipe before/action/relaunch flows. FND-003 remains
  `IN_REVIEW`; FND-004 and the open P0/Staff gaps remain unchanged.

### 2026-08-04 — FND-003 independent PASS and FND-004 dependency release

- Root adjudication: FND-003 is `PASS` at combined fingerprint
  `4c5b743e1872e09b36764c0307500fe9e63297a6d99bc2a9b692a9f650802c3d`.
  Producer evidence is `producer-x-y-20260804t064356z/manifest.json`, SHA-256
  `254fe1bf5442f4a583a395d7f751e92619c20fd31b1577f3fa0eda313cb6ec34`.
  Independent certification is
  `independent-review-certification-20260804t073648z/manifest.json`, SHA-256
  `1c06d699536e2078ea305361421baf5c2f6af3c7d5f7957b193562365fa27a67`.
- Root audit: all ten certification evidence files match registered bytes and
  hashes and are byte-identical to passing runtime retry7; all ten live
  generation inputs still match the producer/golden fingerprint. The reviewer
  is different from the producer. The corrected certification records 53 raw
  TS/Vitest executions (21 fixture-suite executions plus 32 desktop), 39
  distinct logical test definitions, 15 selected Rust tests, 16 current-build
  commands, 16 exact golden decodes, 18 public fixture/member loads, recovery
  restore/reopen, and all nine immutable-source recipe/relaunch flows.
- Preserved evidence chain: failed review attempts `070159z`, `070955z`, and
  retries 2–6 remain immutable. Retry7 runtime evidence remains valid but its
  original manifest is superseded only as certification authority because a
  prose field said 56 tests; the corrected certification copies the same ten
  evidence files byte-for-byte and records the exact 53-count arithmetic.
- Open defects: FND-003 does not certify the visible saved-dynasty Play flow;
  P0-GAME-START remains open. STAFF-004/POST-004 remains open because Careers
  and Basketball stay source-program-bound after an accepted offer even though
  Programs, Economy, and dynasty control replay exactly. Retry5 also preserves
  a real out-of-scope defect: schema-valid `LiveGameClient.loadGamePlan` for
  exact pending postseason game `gam_20260004` returned `validation-failed`.
  Carry it into Strategy/postseason/game-loop ownership.
- Process/port state: no FND-003 Electron, utility-host, canonical runner,
  review adapter, or owned port remains. Unrelated pre-existing Serveo and
  Cloudflare forwarding processes were not changed.
- Permanent cleanup after root audit: root removed only the verified temporary
  directories `/tmp/cbb-fnd003-run-20260804-{w,x,y}`,
  `/tmp/cbb-fnd003-independent-review-20260804t070159z`, and
  `/tmp/cbb-fnd003-independent-review-retry7-20260804t072802z`. Repository
  evidence/golden inputs were untouched. The removed scratch/output copies are
  not recoverable from trash; free space rose from 1.7 GiB to 6.3 GiB.
- Dependency transition: FND-004 is now the sole dependency-ready task and is
  `IN_PROGRESS` under `/root/fnd004_real_interaction_harness`; independent
  review remains pending. It must first make the current broken visible Play
  path fail in a reproducible fresh packaged wrapper before any behavior fix.
  FND-005/FND-006 and later implementation tasks remain dependency-blocked.

### 2026-08-04 — FND-004 source audit and bounded ownership

- Agent/task: `/root/fnd004_real_interaction_harness`, sole FND-004 harness and
  package-script integrator. Required documents and the complete in-app browser
  skill were read before browser or source work. No source was edited during
  this checkpoint.
- Existing-surface findings: `run-browser-preview-story-smoke.mjs` is an
  HTTP/native API-only, intentionally non-destructive story. The packaged story
  defaults to stale `release/mac-arm64`, searches global Playwright, and uses
  direct `window.cbb` API mutations for most of its journey. First-run/dev-shell
  scripts use development or fixture hooks. FND-001's visible operator provides
  locator/CDP reference only; it hard-codes the old package/save, searches
  global Playwright, and lacks a single fresh-build/relaunch contract. Root
  `package:dir` remains the documented two-command stale-package footgun.
- Bounded owned files: root `package.json` and mechanical `package-lock.json`
  for one `test:fnd004:packaged-play` wrapper and a pinned repository-local
  `playwright-core`; new `tools/verification/fnd004-packaged-play-harness.mjs`
  and its Node unit test; and machine-readable
  `quality/scenarios/fnd004-packaged-play.json`. Renderer, App, native behavior,
  desktop package scripts, and Electron builder configuration remain out of
  scope. The wrapper will give the existing builder a unique per-run output
  directory so the default release path cannot be reused.
- Browser state: T3 `preview_status` followed by `preview_open` explicitly
  reported no automation host. Under the browser instructions this permits the
  repository-local packaged-Electron CDP fallback. T3/dev evidence cannot
  substitute for the packaged run; the unavailable shared handoff must remain
  explicit in the evidence rather than silently omitted.
- Process/port state: no CBB Electron process is running. Unrelated existing
  Serveo/Cloudflare processes and ports are preserved and out of scope.
- Exact next action: implement and unit-test only the bounded wrapper/scenario;
  build a uniquely named package; stage isolated golden due-game copies through
  the real application persistence path; then drive Home/Schedule -> exact Open
  Game -> Instant/Watch/Live Coach -> visible Play, capture the expected current
  failure and diagnostics, quit/relaunch, and preserve the first immutable
  producer run. Do not repair behavior. FND-004 remains `IN_PROGRESS` and no
  downstream task starts.

### 2026-08-04 — FND-004 pre-launch harness implementation

- Changed files: only the accepted `package.json`, mechanical
  `package-lock.json`, `quality/scenarios/fnd004-packaged-play.json`,
  `tools/verification/fnd004-packaged-play-harness.mjs`, and
  `tools/verification/fnd004-packaged-play-harness.test.mjs`. No renderer,
  App, native/game behavior, desktop package script, builder configuration, or
  ledger file was changed by the integrator.
- Reproducibility: root now exposes one
  `npm run test:fnd004:packaged-play` command and pins repository-local
  `playwright-core@1.62.1`. It downloads/selects no browser and attaches over
  CDP only to the freshly built packaged Electron executable. The wrapper uses
  a unique `release/fnd004-<source-prefix>-<run-id>` output, verifies package
  tree/component/code-signing fingerprints, and cannot reuse the stale default
  application.
- Interaction/persistence contract: each mode decodes its isolated immutable
  golden due-game member into a separate real profile, drives visible Home,
  exact Open Game, experience radio, and Start/Play controls only, captures
  DOM/ARIA/screenshots plus console/page/network diagnostics, stores raw
  before/after persistence snapshots, fully quits, relaunches, and inspects the
  visible/persisted result. Direct app/native API calls do not satisfy any
  asserted flow.
- Pre-launch gates: both new files pass `node --check`; Node unit tests pass
  6/6; Prettier check passes; focused oxlint reports zero findings; and the
  pinned local dependency resolves. No CBB Electron/package process remained at
  the checkpoint. T3's explicit no-automation-host result and untouched
  unrelated Serveo/Cloudflare processes will be recorded in acceptance.
- Exact next action: run the one-command fresh package reproduction without
  behavior repair. Preserve the first immutable result, package/save hashes,
  exact first visible failure for Instant/Watch/Live Coach, relaunch state, and
  all process/error output. FND-004 remains `IN_PROGRESS`; no downstream task
  starts.

### 2026-08-04 — FND-004 first packaged run harness-prerequisite failure

- Immutable run: `artifacts/acceptance/FND-004/
  f96a4d453f86e84b887538a03168aaacf79ccba54d580dd6ebe36718b52e0765/
  producer-20260804t080319199z/manifest.json`, SHA-256
  `6482f75af3dc4233d8aaa35818335ca232766982ee7ef7900bbbc94d5710d2bf`,
  with 50 registered evidence files. Fresh package path was
  `apps/desktop/release/fnd004-52834051cf18011b-
  producer-20260804t080319199z/mac-arm64/cbb-dynasty.app`, package tree SHA-256
  `253c2d03078567706d9944843690854c26bc1535c6cca860fc60b0b5b596b630`,
  and evidence fingerprint `f96a4d453f86e84b887538a03168aaacf79ccba54d580dd6ebe36718b52e0765`.
- Reproduction state: all three isolated mode profiles began from common
  decoded source database SHA prefix `d4e717…`, opened visible Home and the
  exact Day 160 Willow Grove game preview, and fully quit/relaunched. Each
  profile's post-attempt database changed from its source and remained
  byte-stable across relaunch. All owned Electron processes and CDP ports
  closed; unrelated forwarding remained untouched.
- First failure/classification: Instant, Watch, and Live Coach all failed before
  Start/Play because the harness clicked the narrow radio input while the
  visible card icon intercepted pointer events. The run is correctly sealed as
  `PREREQUISITE_OR_HARNESS_FAILURE`; it does not reproduce the required Play
  step and cannot pass FND-004.
- Bounded correction: only the owned harness and unit test changed after the
  run. Mode selection now clicks the actual visible label/card containing the
  radio, then inspects and asserts that its associated enabled radio becomes
  checked. It does not force-click or bypass obstruction. The result-level
  first-failure predicate was also corrected. Post-edit `node --check`, Node
  tests 6/6, Prettier, and focused oxlint all pass.
- Exact next action: preserve the first run unchanged and complete a new unique
  package/evidence run from the corrected harness. It must reach and click
  Start/Play in every mode before it may classify the current product failure.
  FND-004 remains `IN_PROGRESS`; P0-GAME-START and downstream dependencies stay
  open.

### 2026-08-04 — FND-004 generated due-game positive control

- Immutable run: `artifacts/acceptance/FND-004/
  bfb77b25f960cac14227f3c0c06655f77b5fbe304eca923b8ed186c428896f21/
  producer-20260804t081353416z/manifest.json`, SHA-256
  `037ae37f59dfb52da3c825c522567b7be029016ea786dcfcea3dcaaebf3463ff`,
  with 77 registered evidence files. Fresh package tree SHA-256 is
  `253c2d03078567706d9944843690854c26bc1535c6cca860fc60b0b5b596b630`,
  package/save fingerprint is `bfb77b25…`, and the unique application is under
  `apps/desktop/release/fnd004-88754c689c551d57-
  producer-20260804t081353416z/mac-arm64/cbb-dynasty.app`.
- Result: all three generated regular-due-game mode copies reached the exact
  Day 160 Willow Grove preview, visibly selected the assigned mode, clicked an
  enabled/unobscured Start control, and produced a real session. Instant exposed
  a completed saved 53–47 final; Watch and Live Coach exposed ready/in-progress
  session surfaces. Diagnostics were clean and each persisted database was
  byte-stable across the full quit/relaunch check. All owned processes/ports
  closed.
- Scope decision: this is a valid packaged positive control and proves the
  corrected locator can start the generated fixture. It cannot close or
  reproduce P0-GAME-START because the user report belongs to the separate real
  saved-dynasty fixture. The harness correctly treats these sessions as
  unexpected success under its initial failure-only scenario and remains
  `FAIL`; its sealed top-level `firstFailure` was null despite per-mode
  `UNEXPECTED_PRODUCT_SUCCESS`, so the next result aggregation must also fix
  that metadata defect.
- Exact next action: extend the owned scenario/harness to use the immutable
  `reported-play-failure/primary.sqlite.gz` copied from FND-001 as the
  three-mode defect target and keep one generated due-game run as a positive
  control. For the reported save, record the exact earliest visible failure and
  its reason even if Start/Play is disabled or unreachable; do not require an
  enabled click when the product blocks earlier. Preserve both prior runs and
  run a new unique package/evidence fingerprint. FND-004 stays `IN_PROGRESS`,
  the Play P0 stays open, and no downstream task starts.

### 2026-08-04 — FND-004 reported-save target/control contract

- Scenario/harness update: scenario v2 and the owned harness/test now assign
  separate decoded copies of `reported-play-failure/primary.sqlite.gz` to
  Instant, Watch, and Live Coach. Its compressed SHA prefix is `50225f…` and
  decoded save SHA prefix is `8bca180…`. One independent
  `regular-season-due-game/mode-instant.sqlite.gz` profile remains a generated
  positive control.
- Target acceptance: a reported-save mode is
  `CAUGHT_REPORTED_PLAY_FAILURE` only if no scoreboard/session starts, the
  harness captures a concrete visible reason at the exact earliest gate—exact
  game opener, visible mode card/associated radio, Start/Play including a valid
  disabled or unreachable state, or post-click failure—and the full quit/
  relaunch inspection completes. Missing/silent reason is
  `DEFECT_TARGET_FAILURE_NOT_PROVED`; an actual target session is
  `DEFECT_TARGET_UNEXPECTEDLY_STARTED`.
- Control acceptance: the isolated generated profile is
  `POSITIVE_CONTROL_STARTED` only after visible Start Instant is reached and
  clicked, a real scoreboard/session appears, and relaunch is inspected. It
  cannot satisfy or mask any reported-save target.
- Gates/state: both scripts pass `node --check`; Node unit tests pass 7/7;
  Prettier, focused oxlint, and local `playwright-core@1.62.1` resolution pass.
  No behavior surface changed and no owned process/port remained before launch.
- Exact next action: create a new unique package/evidence run, exercise all
  four isolated profiles, preserve exact visible/persistence/diagnostic state,
  and seal its first terminal result without behavior repair. FND-004 remains
  `IN_PROGRESS`; P0-GAME-START and downstream dependencies remain open.

### 2026-08-04 — FND-004 target run `082235968z` rejected readiness false positive

- Immutable run: `artifacts/acceptance/FND-004/
  cac2e308364fd829368cebcf60a6f7d1dd19618408797f204d501c7bbdfa95f5/
  producer-20260804t082235968z/manifest.json`, SHA-256
  `0f4f0bc7680b95e7a88cedd08f53bdabf4f771af7c1d4c8ec9e35defb9cede29`,
  with 87 registered evidence files. Its package tree remains the recorded
  `253c2d…`; the separate generated control started successfully.
- First failure: readiness matched incidental sidebar text `Create your
  dynasty` while the target view still visibly showed `Loading save`,
  `Loading dynasty control`, and `Loading your dynasty…`. The first target
  capture/candidate inventory therefore ran before hydration. Later body text
  showed Silver Harbor fully loaded, and relaunch could open its preview.
- Root decision: the run's emitted harness `PASS` and captured `Loading save`
  reason are invalid for acceptance. This is a harness-readiness false positive,
  not proof of P0-GAME-START. The immutable failure remains historical and may
  not certify FND-004.
- Bounded correction: readiness now requires all visible loading markers to be
  absent and an exact `Dynasty saved` or load-error state before Home
  interaction. Incidental `Create your dynasty` text was removed from readiness;
  target failure reasons query only visible status, alert, and launch surfaces.
  Both syntax checks, Node tests 7/7, Prettier, and focused oxlint pass. No owned
  process/port remained after terminal cleanup.
- Exact next action: run a new unique package/evidence attempt against all three
  reported-save targets plus the isolated generated control. Preserve this run
  unchanged and require post-hydration visible evidence. FND-004 remains
  `IN_PROGRESS`; the Play P0 and downstream dependencies remain open.

### 2026-08-04 — FND-004 valid target/control runtime pending self-contained A

- Valid producer runtime: `artifacts/acceptance/FND-004/
  9e085ef6ddf5fa12db67037453bd6d32a269c637710376da033cf5ef5271daa2/
  producer-20260804t082754968z/manifest.json`, SHA-256
  `fdc86725d1bdd898e989a0333af76a0e8548063fe7db19974e26a20522d44e77`,
  with 96 registered evidence files. Source/build/evidence fingerprints are
  `a45eb6a8…` / `54fd23a3…` / `9e085ef6…`; package tree SHA-256 is
  `253c2d03078567706d9944843690854c26bc1535c6cca860fc60b0b5b596b630`.
- Target result: after exact hydration, each reported-save mode opened enabled
  `Open Day 165 Stone Falls game preview`, visibly selected its assigned card,
  and confirmed the associated radio. At Play, Start/Play count was zero. The
  visible preview said day 165 is scheduled and the calendar must advance
  before a playable mode, exposed `Advance calendar to play`, and reported the
  selected session mode. All three classify
  `CAUGHT_REPORTED_PLAY_FAILURE`, reproduce after full relaunch, retain clean
  diagnostics, and have identical after/relaunch database hashes.
- Control result: the separately isolated generated due-game profile reaches
  and clicks visible Start Instant, exposes a real scoreboard/session, survives
  relaunch, and classifies `POSITIVE_CONTROL_STARTED`. It does not mask target
  failures. All owned processes and CDP ports closed.
- Evidence gap: the run's self-contained A registry retains release build,
  application build, unique package build, and code-sign verification, but the
  7/7 harness contract tests ran outside the one wrapper and were not captured
  in the immutable command registry. The runtime is valid, but this run alone
  cannot be final FND-004 producer certification.
- Exact next action: make the single wrapper execute and retain
  `01-test-harness-contract` before build, rerun post-edit syntax/unit/format/
  lint gates, then produce one final fresh package/fingerprint/run with the same
  target/control acceptance and a complete self-contained A record. Preserve
  this runtime unchanged. FND-004 remains `IN_PROGRESS`; the Play P0 and all
  downstream dependencies remain open.

### 2026-08-04 — FND-004 final producer handoff to independent review

- Producer/owner: `/root/fnd004_real_interaction_harness`. Immutable final run:
  `artifacts/acceptance/FND-004/
  5feddd0f7a3cd39625be167b049e6982c9d98d8988f930af05197287c2dbd7ef/
  producer-20260804t083112489z/manifest.json`, manifest SHA-256
  `c3515f0036f79c89fe563da722b9e6c5a64de30357a205b91a255c4fedec81cb`.
  Root audit verified all 98 registered files, 709,489,274 registered bytes,
  and zero size or SHA-256 mismatches.
- Fingerprints: source `3dc3e4631778efd4eeab6a1d67eea90ae8f07d30ba2d94d36951fe0aff0909cf`;
  build `46aa75b3ff3edbb20185e50d87c33106019b8acfd9d8a7b1f19aba7dc92e9a88`;
  package/save evidence
  `5feddd0f7a3cd39625be167b049e6982c9d98d8988f930af05197287c2dbd7ef`.
  The fresh authoritative package is
  `apps/desktop/release/fnd004-3dc3e4631778efd4-producer-20260804t083112489z/
  mac-arm64/cbb-dynasty.app`; package-tree SHA-256 is
  `253c2d03078567706d9944843690854c26bc1535c6cca860fc60b0b5b596b630`.
  The run records FND-003 generation fingerprint `4c5b743e…` and stages a
  separate decoded copy of the immutable `reported-play-failure/primary`
  golden source for each target mode.
- Reported-save target: after exact Silver Harbor hydration, Instant, Watch,
  and Live Coach each open enabled `Open Day 165 Stone Falls game preview`,
  visibly select the assigned mode, and assert the associated radio. The Play
  step renders zero Start/Play controls and instead shows
  `Day 165 · Away. Review the matchup now; advance the calendar before choosing
  a playable mode.`, `Advance calendar to play`, and
  `Game preview — Choose a mode below when the matchup is playable`. Every
  target classifies `CAUGHT_REPORTED_PLAY_FAILURE`, reproduces after full
  process quit/relaunch, and retains identical after/relaunch database hashes.
- Positive control: a separately isolated generated
  `regular-season-due-game/mode-instant` copy reaches a visible enabled and
  unobscured Start Instant control, clicks it through the real packaged UI,
  exposes the complete scoreboard/session, classifies
  `POSITIVE_CONTROL_STARTED`, and remains stable across full relaunch. It does
  not overwrite or reinterpret the three reported-save results.
- Automated/diagnostic evidence captured by the one wrapper: Node contract
  tests 7/7; native release build, application build, unique packaging, and
  code-sign verification all exit zero. All four cases record zero console
  errors, page errors, failed requests, or crashes. All eight owned CDP ports
  and owned processes closed; unrelated user forwarding processes were not
  touched. Harness verdict is `PASS`; `productFlowVerdict` is `FAIL`.
- Changed scope is exactly root `package.json`, mechanical `package-lock.json`,
  `quality/scenarios/fnd004-packaged-play.json`,
  `tools/verification/fnd004-packaged-play-harness.mjs`, and
  `tools/verification/fnd004-packaged-play-harness.test.mjs`. No renderer,
  native product behavior, shared routing, desktop-builder configuration,
  golden source, or persistence schema changed.
- State: FND-004 advances to `IN_REVIEW`, not `PASS`. P0-GAME-START remains
  open because the authoritative harness reproduced the user-observed failure.
  FND-005/FND-006 and all behavior repair remain dependency-blocked.
- Exact next action: a different agent must audit this manifest and unchanged
  source, rerun the same single packaged command into a new immutable package
  and evidence run, reproduce the three target failures plus the separate
  positive control and full relaunch checks, then issue the independent FND-004
  recommendation. Only the harness prerequisite is eligible to pass; the
  product Play path is not.

### 2026-08-04 — FND-004 obsolete-run storage reclamation

- Root rechecked that no packaged FND-004 application, CDP port, or owned
  verification process remained active. The immutable manifests and registered
  evidence for every attempt remain under `artifacts/acceptance/FND-004/`.
- To make room for the independent fresh package, root permanently removed only
  four superseded 316 MiB package directories for runs `080319199z`,
  `081353416z`, `082235968z`, and `082754968z`, plus the five producer scratch
  directories under the exact task-prefixed system temporary path. These
  generated package/scratch copies are not recoverable; their immutable
  registered evidence was retained.
- The authoritative final producer package
  `apps/desktop/release/fnd004-3dc3e4631778efd4-producer-20260804t083112489z`
  remains intact. No golden save, source file, evidence directory, unrelated
  user process, or unrelated release output was removed. Free workspace rose
  from approximately 1.2 GiB to 3.8 GiB.

### 2026-08-04 — FND-004 independent PASS and Phase 0 concurrency release

- Independent reviewer: `/root/fnd004_independent_review`. Certification:
  `artifacts/acceptance/FND-004/
  1ef95fd0d10c1e5c7a9eb7d385519889e779f2b1ffcb89cdd76a4c76c3312af9/
  independent-review-certification-20260804t084632z/manifest.json`, SHA-256
  `d5fd3ae42e85c24e6101db1ad8472a4f6197deae1623ca3a37915dc31cdc038c`.
  It references the fresh immutable tool run sibling
  `producer-20260804t084308717z/manifest.json`, SHA-256
  `e602a523f8d5f762e64a377d0d79257998d7824dc64a42e3bfa3d5804558ef00`.
- T3 precedence was retried independently; both `preview_status` and
  `preview_open` explicitly reported no automation host for the current
  environment. The reviewer therefore used the permitted repository-local
  Playwright Core 1.62.1 CDP connection to a fresh packaged Electron build,
  with no global browser, bridge shortcut, or direct state injection.
- Independent run fingerprints: source `c9b1d2f4…`, build `992888db…`, and
  evidence/package-save `1ef95fd0…`. The only producer/reviewer source inventory
  byte change was root-owned `docs/work-status.md` after the producer handoff;
  no paths were added/removed, no harness/scenario/product source changed, and
  the fresh package recomputed byte-identically to tree SHA-256
  `253c2d03078567706d9944843690854c26bc1535c6cca860fc60b0b5b596b630`
  with 603 entries and 330,854,199 file/link bytes.
- Root integrity audit independently confirmed both manifest hashes, rehashed
  all 98 registered review files / 709,489,282 bytes with zero size or digest
  mismatches, and recomputed the fresh package tree to the same 603-entry
  digest. The one wrapper retained 7/7 contract tests plus successful native,
  app, unique-package, and code-sign gates. Root also confirmed all eight CDP
  ports closed and no owned packaged process remained.
- Real-runtime result: all three independently isolated Silver Harbor copies
  fully hydrate, open exact Day 165 Stone Falls, visibly select their assigned
  Instant/Watch/Live Coach radio, and render zero Start/Play controls with the
  exact advance-calendar reason/status. Each reproduces after full quit/relaunch
  with equal after/relaunch database hashes. The separate generated due-game
  control clicks enabled/unobscured Start Instant, reaches the complete Pine
  Grove 53–47 scoreboard, and persists across relaunch. Diagnostics contain
  zero console, page, network/HTTP, or crash failures.
- Adjudication: FND-004 is `PASS` for its harness prerequisite only. The product
  flow still fails at Play and P0-GAME-START remains OPEN. This does not certify
  the project or any gameplay repair.
- Dependency transition: per the canonical worklist, FND-005 and FND-006 are
  now the only concurrent dependency-ready tasks. Root assigned FND-005 sole
  integration ownership of machine-readable registry/state/schema/validator,
  shared quality registry structures, and root package/lock surfaces. FND-006
  owns only its dedicated visible-control audit/scenario/harness/evidence and
  may not edit product or FND-005/shared integration surfaces without handoff.
  Both are `IN_PROGRESS`; each still requires immutable producer evidence and
  independent review before `PASS`.
- Post-audit storage: root permanently removed only the reviewer's exact
  generated scratch directory
  `/private/var/folders/ty/4gtshgnj5452rntj36wbmskw0000gn/T/
  cbb-fnd004-producer-20260804t084308717z-dq9bcb` after all registered hashes,
  process state, and package contents were audited. The scratch copy is not
  recoverable. Both authoritative producer/reviewer packages and all immutable
  acceptance evidence remain intact; free workspace is approximately 2.8 GiB.

### 2026-08-04 — FND-006 accepted-inventory audit and diagnostic ownership

- Owner: `/root/fnd006_control_audit`. Required project reading and the full
  in-app browser skill are complete. The accepted FND-002 producer is
  `artifacts/acceptance/FND-002/741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a/
  source-inventory-branch-session-refreeze-20260804T021049Z/manifest.json`,
  reported manifest SHA prefix `37193b04…`; its accepted `inventory.json` SHA
  prefix is `f8694fb1…`.
- Reproduced static boundary: exactly 471 stable records, 132 exact targets,
  16 primary-navigation routes/actions, 156 retained plus 15 expanded disabled
  records, and 31 duplicate groups / 108 duplicate members. Every enabled or
  disabled runtime transition is still explicitly pending FND-006. Six shipped
  source controls are tagged `unreachable-preview-component`; the runtime audit
  must distinguish genuinely non-rendered source from controls visible to a
  player rather than silently counting either class as exercised.
- T3 precedence was followed: `preview_status` and then `preview_open` both
  explicitly reported no automation host. Repository-local CDP control of the
  packaged Electron application is therefore permitted. No application,
  browser process, port, or evidence run has started at this boundary.
- Changed scope so far is only
  `quality/scenarios/fnd006-primary-route-control-audit.json` and
  `tools/verification/fnd006-primary-route-control-audit.test.mjs`; no shared
  package, registry, product, persistence, FND-004, golden, or ledger file was
  changed by the agent. No fingerprint or immutable run exists yet.
- Exact next action: implement and contract-test a diagnostic primary-route
  sweep against the preserved fingerprinted FND-004 package, map visible
  controls back to accepted action IDs, and seal the first immutable diagnostic
  result without racing FND-005's shared-source edits. FND-006 remains
  `IN_PROGRESS`; zero runtime controls have yet been certified.

### 2026-08-04 — FND-006 pre-launch diagnostic harness failure

- Attempt ID `20260804T090631091z` failed before application launch or evidence
  creation because the dedicated harness tried to create a run directory before
  its fingerprint parent existed (`ENOENT`). This is a harness prerequisite
  failure, not a product/control result.
- No package, user-data profile, process, port, save copy, or evidence directory
  was opened or created. No immutable manifest exists and no fingerprint was
  assigned for the failed attempt.
- The agent corrected only
  `tools/verification/fnd006-primary-route-control-audit.mjs` so the fingerprint
  parent is created first. Current FND-006 changed scope is the dedicated
  scenario, this harness, and its dedicated contract test; shared/package/
  registry/product/persistence/FND-004/golden surfaces remain untouched.
- Post-fix `node --check`, Prettier, and all 6/6 dedicated Node contract tests
  pass. Exact next action: rerun the preserved-package diagnostic and seal its
  first real product/control result. FND-006 remains `IN_PROGRESS`; runtime
  coverage is still zero.

### 2026-08-04 — FND-006 primary-route diagnostic rejected classifier result

- Immutable diagnostic preserved at
  `artifacts/acceptance/FND-006/
  0a124ab09d9b569f951971136df905ee78bc9a53aeab2096a5479e26758c54ad/
  diagnostic-20260804T090651825z/manifest.json`, SHA-256
  `5271beeee4aca7cc912c32ebb0f68177e486bf6a0fc4e6c8b665815f535fd749`.
  The manifest registers 68 sibling evidence files (69 files including the
  manifest) and approximately 80 MiB. Build/evidence fingerprints are
  `cab20ef8…` / `0a124ab0…`; it deliberately reuses the preserved independent
  FND-004 package and is not final fresh-build evidence.
- Valid diagnostic observations: the harness exercised all 16 primary
  navigation controls, completed a full relaunch, recorded zero console/page/
  network failures, and closed both owned CDP ports/processes. It emitted a
  complete 471-ID map: 16 exercised, 59 observed enabled but unexercised, three
  observed disabled, 377 not observed, plus route-surface classifications.
- Rejected conclusion: the run reports Game Plan as a primary unavailable
  route, but root/agent inspection shows the page is substantive. The route
  classifier matched the unrelated roster metric label `UNAVAILABLE 0` in body
  text. Therefore the run's first failure and Game Plan unavailable verdict are
  a harness false positive and cannot certify a product failure or FND-006.
- Useful unresolved runtime leads remain diagnostic only: Game Plan `Reset
  changes` / `Save game plan` and Rotation `Undo` / `Reset` were disabled
  without an aria/title/description reason, while Recruiting `Advance
  recruiting week` exposed `Enable recruiting budget to continue`. No disabled
  prerequisite transition, canonical target, duplicate group, or full-control
  coverage has passed.
- Changed scope remains the three dedicated FND-006 scenario/harness/test files.
  Work root is
  `/private/var/folders/ty/4gtshgnj5452rntj36wbmskw0000gn/T/
  cbb-fnd006-diagnostic-20260804T090651825z-Z6nDS7`; no owned process or port
  remains. Exact next action: tighten the route classifier, align the package
  tree digest algorithm with FND-004, rerun against the preserved package, and
  preserve this failed run unchanged. FND-006 remains `IN_PROGRESS`.

### 2026-08-04 — FND-005 registry/schema/sample checkpoint

- Owner `/root/fnd005_registry_validator` extracted exactly 87 canonical tasks
  into `quality/work-items.json`; the validator reports an acyclic graph and
  exact FND-005 dependencies FND-001 through FND-004. Current generated
  `quality/orchestration-state.json` records four PASS, two IN_PROGRESS, and 81
  TODO tasks. The accepted 471 FND-002 records were migrated without semantic
  edits into `quality/interaction-inventory.json`.
- Changed/new owned scope at this boundary: `quality/work-items.json`,
  `quality/orchestration-state.json`, `quality/evidence-ledger.json`,
  `quality/interaction-inventory.json`,
  `quality/scenarios/fnd005-registry-validation.json`; five schemas under
  `quality/schemas/`; one accepted plus eight rejected samples and their index
  under `quality/samples/evidence/`; `tools/quality/bootstrap-registry.mjs`,
  `tools/quality/cli.mjs`, and the dedicated common/fingerprint/reason-codes/
  status/validator library modules under `tools/quality/lib/`.
- No root package/lock/README, product, persistence, FND-004, FND-006, golden,
  or ledger file was changed by the agent. No immutable producer run or source
  fingerprint exists yet.
- Current gates: all syntax checks pass. The sample validator passes 9/9: one
  complete accepted manifest and eight deliberate rejections with exact reason
  codes. The first full CLI retrovalidation correctly failed during tool
  development because the FND-002 legacy evidence parser inferred evidence code
  `R` from the phrase `Reviewed inventory`, and FND-001/FND-004 use different
  package-tree digest algorithms. The parser and both explicit package-digest
  algorithms are now corrected; this was not a sealed acceptance run.
- Exact next action: rerun full FND-001–004 retrovalidation, finish dedicated
  tests/README/root scripts, and issue an explicit stable source-freeze handoff
  before FND-006 creates final package evidence. Until then FND-006 remains
  pre-freeze. FND-005 stays `IN_PROGRESS`.

### 2026-08-04 — FND-006 corrected primary-route partial failure

- Immutable diagnostic:
  `artifacts/acceptance/FND-006/
  c3bb7eefc919d098436c59e4469a86d419b12ea4e3d8546cf203e44b95ffd74a/
  diagnostic-20260804T091119026z/manifest.json`, SHA-256
  `025fed804c4140dd7861ddf4b3dda39adb0017afd04d1d670b8e71ce4b79b1e4`.
  Root rehashed all 68 registered files / 84,206,622 bytes with zero size,
  digest, or path mismatches. The diagnostic correctly recomputes the reused
  FND-004 package tree as `253c2d03…`; it is not a fresh source-freeze build and
  records no source fingerprint, so it cannot be final FND-006 evidence.
- Real-runtime result: all 16 primary navigation actions were exercised; all 16
  destinations rendered substantive, non-loading, non-unavailable, non-inert
  surfaces. Full relaunch passed with the completed-game source SHA
  `a24a12d0…`; the manifest's after and relaunch database SHA is
  `995b4587…` for both. Console, page, and network failures are zero; both owned
  CDP ports/processes closed.
- Complete diagnostic map retains all 471 accepted action IDs: 16 exercised,
  16 route surfaces observed, 59 observed enabled but unexercised, one disabled
  with a visible reason, two disabled missing reasons, and 377 not observed on
  the completed-game fixture. No canonical target, disabled lifecycle, or
  duplicate group is certified yet.
- First genuine product/control failure is Rotation `Undo`
  (`action.rotationmanagementworkspace.button.undo.1`): it is disabled when
  history is empty, but the visible DOM/ARIA exposes no reason. Rotation `Reset`
  has the same observed defect. Recruiting `Advance recruiting week` is the
  positive reason control and visibly states `Enable recruiting budget to
  continue`.
- Verdict is `FAIL` / immutable partial diagnostic failure; FND-006 stays
  `IN_PROGRESS`. Changed source remains only the three dedicated FND-006 files.
  Work root is
  `/private/var/folders/ty/4gtshgnj5452rntj36wbmskw0000gn/T/
  cbb-fnd006-diagnostic-20260804T091119026z-wFOrUs`; no owned process/port
  remains. Exact next action: on an isolated copy, prove the visible edit ->
  enabled -> successful Undo/Reset transition, then expand fixture lanes,
  enabled actions, exact targets, disabled lifecycles, and duplicates. Final
  fresh package evidence still waits for FND-005's explicit source freeze.

### 2026-08-04 — FND-006 intermediate-run reconciliation and scratch cleanup

- Two immutable retries between the rejected classifier run and the accepted
  partial diagnostic remain preserved. Run `090905134z` is
  `artifacts/acceptance/FND-006/
  d0b52750f4899c877b442e0592062d04d4d462b9f4a8e2792631f95d691f3509/
  diagnostic-20260804T090905134z/manifest.json`, SHA-256
  `4438725c62c05294c77da2d91b2e79e694f37fce661ec5c6245fb3c6ce25f9fe`;
  it has 68 registered siblings / 69 files including the manifest. It is
  superseded because its package-tree digest used locale-dependent ordering
  while labeling the FND-004 sorted-path algorithm, and its route-result links
  omitted the `routes/` prefix and do not resolve from the run root.
- Run `091012806z` is `artifacts/acceptance/FND-006/
  d000e7ed9af2c235249ddf5c28f874019a9d6863355ed492a40819bfe7f875c0/
  diagnostic-20260804T091012806z/manifest.json`, SHA-256
  `2b126a8c1775776605a1db17b99d7b3d08c3eec57cb42afb4f947c61982138c5`;
  it also has 68 registered siblings / 69 files including the manifest. It
  corrects the package digest to `253c2d03…`, but is superseded solely because
  the same route/first-failure relative references still omit `routes/`.
  Run `091119026z` follows both repairs and passed root referential/hash audit.
- The owner's earlier message-level `e88ffbca…` after/relaunch digest was a
  transcription/copy-forward error. The accepted latest manifest and root audit
  are authoritative: after and relaunch are both exactly
  `995b458764fd05ef52496f26eb72fbb8fb37bf04b7a0e062d692be1fcd9a7da5`.
- After all four immutable diagnostic runs were sealed and the latest registry
  audited, the agent permanently removed only the exact task-prefixed temporary
  roots for `090651825z-Z6nDS7`, `090905134z-p8VOsa`,
  `091012806z-KS8h0K`, and `091119026z-wFOrUs` (approximately 34 MiB each).
  These scratch copies are not recoverable. All immutable evidence, packaged
  applications, golden inputs, source, and unrelated processes remain; free
  space was approximately 2.5 GiB.
- Exact next action: expand only the bounded Rotation Undo/Reset disabled
  lifecycle. FND-005 must not declare a source freeze until FND-006 explicitly
  completes that source edit boundary. FND-006 remains `IN_PROGRESS`.

### 2026-08-04 — FND-005 green validation pending shared source freeze

- Full `npm run quality:validate` is green across the 87-task registry/state,
  four hash-pinned accepted legacy ledger entries, the semantically identical
  471-record FND-002 migration, FND-003 fixture pointer, FND-004 no-shortcut
  scenario, one accepted plus ten exact-reason rejected schema-v2 samples, and
  retrovalidation of FND-001 through FND-004.
- `npm run test:fnd005:quality` passes eight of eight dedicated Node tests plus
  the full validator. Syntax, focused oxlint, and Prettier gates also pass. Root
  `package.json` now exposes `quality:fingerprint`, `quality:validate`,
  `quality:samples`, `quality:retrovalidate`, `quality:status`,
  `quality:resume`, and `test:fnd005:quality`; `package-lock.json` is unchanged
  because no dependency was added. `quality/README.md` now documents authority,
  commands, the three identities, PASS rejection rules, and immutable legacy
  handling.
- Runtime status reports exactly 87 tasks as four PASS, two IN_PROGRESS, and 81
  TODO. Resume selects both FND-005 and FND-006 as active audits. LOOP-001
  remains correctly dependency-blocked by FND-005; no later task is released.
- No FND-005 source/test failure remains at this boundary, but no immutable
  producer run or source fingerprint is sealed. FND-006 still owns one bounded
  dedicated source edit, so FND-005 is correctly deferring the whole-tree
  evidence fingerprint. This is an unfinished internal coordination boundary,
  not a `BLOCKED` task state.
- Exact next action: after FND-006 explicitly declares its dedicated source
  `FROZEN`, rerun final FND-005 gates, compute the whole-tree three-identity
  fingerprint, emit immutable producer evidence, validate the resulting
  `IN_REVIEW` manifest, and hand off for independent review. FND-005 remains
  `IN_PROGRESS`.

### 2026-08-04 — FND-006 Rotation lifecycle proof and dedicated source freeze

- Dedicated FND-006 source is now explicitly `FROZEN` for FND-005. Exact files
  and SHA prefixes: `quality/scenarios/fnd006-primary-route-control-audit.json`
  `e6191a7d…`; `tools/verification/fnd006-primary-route-control-audit.mjs`
  `cb2c3510…`; and its dedicated Node test `d6c4b892…`. No shared registry,
  package/lock, product, persistence, FND-004, golden, or agent-owned ledger
  source changed. Syntax, six of six contract tests, Prettier, and focused
  oxlint pass.
- Immutable preserved-package runtime:
  `artifacts/acceptance/FND-006/
  e2a914649d59e7f0893e22ee510a369a4ea41e3be896fb2a6c99ee12271ca1f6/
  diagnostic-20260804T091846810z/manifest.json`, SHA-256
  `94b2614d894fc8e9992caa8db5fd7f0626f206c721a4079e48ceeab80f56cf0a`.
  Root independently rehashed all 81 registered siblings / 85,003,001 bytes
  with zero mismatches. The manifest plus siblings total 82 files and all 60
  route/lifecycle capture references resolve. It reuses package tree
  `253c2d03…`; final fresh-build evidence remains outstanding.
- Runtime proof: both Rotation controls begin disabled without a visible or
  accessible reason. Through visible controls, the harness decreases Ari's
  minutes, proves values changed and Undo enabled, clicks Undo, and proves exact
  previous/saved minutes restored before the control disables again. It repeats
  the visible prerequisite with Reset, clicks Reset, and proves the same exact
  restoration/disable transition. Both disabled lifecycles pass their
  prerequisite -> enabled -> successful-action sequence; both still fail the
  required initial visible-reason contract.
- Primary routes remain 16/16 exercised and substantive with no inert,
  unavailable, or loading destination. Coverage is now two
  `EXERCISED_DISABLED_LIFECYCLE_REASON_MISSING`, 16 enabled actions exercised,
  16 route surfaces, 59 observed enabled/unexercised, one disabled reason-only,
  and 377 not observed. Canonical targets, duplicate groups, remaining disabled
  lifecycles, broad leaf actions, fresh build, and independent M are open.
- Persistence/diagnostics: completed-game source `a24a12d0…`; after/relaunch
  database SHA exactly `3f1632d3969521bfa6adfa8c4821bfb9e696b587e7aff63d17cb1593aa4f651f`;
  console/page/network failures zero; relaunch inspected; both owned ports and
  processes closed. Verdict remains immutable partial `FAIL`, with Undo's
  missing reason the first product/control failure.
- The exact 34 MiB temporary root
  `cbb-fnd006-diagnostic-20260804T091846810z-MHuegc` was moved with
  `/usr/bin/trash` after evidence audit, so it is recoverable from Trash and is
  absent from the system temporary directory. Immutable evidence, packages,
  goldens, and source remain untouched.
- Exact next action: FND-005 may now seal its whole-tree producer fingerprint.
  FND-006 remains `IN_PROGRESS` and must expand the other fixture lanes,
  enabled/disabled leaf controls, 132 exact targets, and 31 duplicate groups
  before any final source-freeze package or review handoff.

### 2026-08-04 — FND-006 producer visual addendum and freeze hold

- The FND-006 producer manually inspected sealed full-page 1280x800 Rotation
  screenshots 04 and 17 through 20. The initial image visibly shows Undo,
  Reset, and Save rotation disabled with no nearby prerequisite explanation.
  Both prerequisite images show 200/200 -> 7 players, Ari 40 -> 39, a green
  edit notice, and Undo/Reset/Save enabled. The post-Undo image returns to six
  players / Ari 40 with `Undid change...`; the post-Reset image returns to the
  saved rotation with `Restored the saved rotation plan.` This agrees with the
  DOM/persistence lifecycle witness and preserves the missing-initial-reason
  failure. It is producer V only and cannot satisfy independent M.
- Root accepted the dedicated FND-006 source freeze and instructed the owner to
  make no source/config/documentation edits or final/fingerprinted package runs
  until FND-005 seals its producer evidence. FND-006 acknowledged and is limited
  to read-only next-lane analysis. No new source or evidence run was created by
  this addendum.

### 2026-08-04 — FND-005 source freeze and immutable producer launch

- FND-005 accepted the three frozen FND-006 source SHAs and reran its focused
  gate: eight of eight tests plus repository, sample, and retrovalidation remain
  green. It added the owned `evidence:fnd005` wrapper, which preserves every
  attempt and records unit/validator/sample/retro/status/resume/format/lint/type
  commands, exact changed-file hashes, process/port state, and open product
  failures. The wrapper emits only an `IN_REVIEW` producer manifest and cannot
  self-promote PASS.
- The whole-tree FND-005 source freeze is now declared. Its immutable producer
  run is active; no further source edits are planned unless the run exposes a
  concrete harness/validator defect. FND-005 remains `IN_PROGRESS` until the
  run is sealed and root audits its handoff.

### 2026-08-04 — FND-005 first immutable attempt rejected toolchain fingerprint

- Preserved attempt:
  `artifacts/acceptance/FND-005/
  ccbe1848dacca1506f7d0c30dac0885b4b8df4d1932e0e78d87646b21af1eff6/
  producer-20260804t092142445z/manifest.json`, SHA-256
  `6e0c220d092bf60ec51610953e890c9d0de4bb582b23e70c538d7448573b8977`.
  It records source/build/evidence fingerprints `88973bb1…` / `47b9139f…` /
  `ccbe1848…` and no remaining process or port.
- All nine retained commands exit zero: eight Node tests; repository, sample,
  and retrovalidation; status; resume; Prettier; focused oxlint; and repository
  typecheck. Its produced schema-v2 manifest is structurally self-valid and
  conservatively says `IN_REVIEW`, but root rejects the attempt for acceptance.
- First evidence failure: the F record used ambient Node `v26.0.0` and npm
  `11.12.1`, not the repository-pinned Node `24.18.0` and npm `11.16.0`.
  Successful functional commands do not override an invalid toolchain/build
  fingerprint. The run remains immutable and cannot support FND-005 review.
- No source changed after this attempt and FND-006 remains frozen. Exact next
  action: rerun the same wrapper through pinned mise, audit the new manifest,
  toolchain, file registry, process state, samples, and retrovalidation, and use
  only that retry for an `IN_REVIEW` recommendation. FND-005 stays
  `IN_PROGRESS`.

### 2026-08-04 — FND-005 pinned retry rejected as source-stale

- Preserved pinned retry:
  `artifacts/acceptance/FND-005/
  1548a0c228f67ca730d4c1b7007615e66f868ddf8ad0ed419a69dda6e9d43b50/
  producer-20260804t092213537z/manifest.json`, SHA-256
  `2a7a53cdaa3bad89dcae07cefe58042f0de930866dcc243a3bdce8aa77e961ca`.
  It records source/build/evidence fingerprints `88973bb1…` / `6f18f203…` /
  `1548a0c2…`, correct Node `24.18.0` / npm `11.16.0`, unchanged
  `tools/quality` package tree `7a59aeb0…`, nine zero-exit gates, and no
  remaining owned process or port.
- Root rejects this structurally valid `IN_REVIEW` manifest as historical:
  required FND-006 and first-attempt handoffs changed `docs/work-status.md`
  after the source fingerprint was sampled. Immediate recomputation reported
  source `184d0e1d…` versus manifest `88973bb1…`, with the same 971 source paths
  but 3,334 additional ledger bytes. A correct toolchain does not override a
  stale source identity.
- This handoff and the read-only FND-006 finding below are the final ledger
  writes before retry three. Root now freezes every source/config/documentation
  file for the final approximately six-second pinned wrapper run. The retry must
  sample after this entry, immediately recompute before handoff, and remain
  immutable. FND-005 stays `IN_PROGRESS`.

### 2026-08-04 — FND-006 read-only disabled-control reconciliation

- Read-only review of the frozen latest runtime found 12 unique visible disabled
  controls, while inventory matching produced only three mapped coverage
  entries. Nine exposed no visible or accessible reason: Game Plan `Reset
  changes` / `Save game plan`; Rotation `Increase Ari A. Alden minutes`, Undo,
  Reset, and `Save rotation`; Settings `Preview selected`, `Restore latest
  backup`, and `Verify selected`.
- Positive reason controls: Recruiting `Advance recruiting week` visibly says
  `Enable recruiting budget to continue`; two Staff disabled elements expose
  the valid reload/authority reason. Rotation Undo/Reset lifecycle transitions
  are already proven, but the other seven missing-reason controls remain
  unprobed.
- Matcher limitation: `Save game plan` and `Save rotation` were falsely mapped
  to primary-shell action IDs because their labels contain route names;
  `Increase` is ambiguous across two accepted templates; Game Plan and Settings
  controls are unmapped. Therefore the immutable partial run remains valid, but
  its two mapped missing-reason count understates the 12-control observed
  product boundary. The next released lane must bind these exact controls before
  broad enabled-action coverage.
- No source, evidence, process, port, or package changed during this read-only
  reconciliation. FND-006 remains frozen and `IN_PROGRESS` while FND-005 seals
  retry three.

### 2026-08-04 — FND-006 read-only matcher and next-lane addendum

- Four `NO_ACCESSIBLE_NAME` matcher results are harness extraction false
  negatives, not demonstrated accessibility defects. The sealed ARIA snapshots
  correctly name Recruiting `Search prospects`, Staff `Reason entered into
  program history`, Statistics `Search player or program`, and Leaderboards
  `Find program or conference`; the DOM extractor omitted native `<label>`
  naming. Future matching must use Playwright accessibility names/label
  resolution.
- After release, lane order is: explicitly bind/probe the nine disabled/no-reason
  controls; exercise pure navigation/tab shortcuts among the 59 observed
  enabled actions; run overlay/canonical exact-object lanes; prove Recruiting
  onboarding/advance/relaunch on an isolated clone; prove Settings backup/
  preview/verify/restore on an isolated clone; then adjudicate all 31 duplicate
  groups. The 132 canonical target records span multiple fixture states; only
  three were observed in the primary sweep, so one current-save loop cannot
  certify them.
- This was read-only analysis. No source, configuration, document, package,
  process, port, or evidence run changed.

### 2026-08-04 — FND-005 sealed producer handoff to independent review

- Sealed producer:
  `artifacts/acceptance/FND-005/
  e63749e73d92a6bab5c5226a028bc8d01a7b88f54834c36059c7de9fc3800d83/
  producer-20260804t092355806z/manifest.json`, SHA-256
  `559f816a3f3db03c2f7a55912209b3973a134897639f5ad2e020ad2a5fa811bc`.
  It records source/build/evidence identities
  `e43855bd983ec4ab287e5601b890efafba2eecc09c3f5bfb961d26a64c9397e6` /
  `a6c9184cbda84d10d97a3b215d24bfac19153edc76d6dc45cf23f11e8db21902` /
  `e63749e73d92a6bab5c5226a028bc8d01a7b88f54834c36059c7de9fc3800d83`,
  plus `tools/quality` tree SHA `7a59aeb0…` under pinned Node 24.18.0,
  npm 11.16.0, and Rust/Cargo 1.97.1.
- Root immediately recomputed all three identities exactly, received
  `QEV_ACCEPTED` from schema-v2 validation, rehashed all 22 evidence references
  / 21 unique files / 66,602 bytes with zero conflicts or mismatches, and
  rehashed all 34 delivered files / 3,107,475 bytes with zero byte or SHA
  drift. No owned process or port remains.
- All nine retained commands exit zero: eight of eight tests, repository
  validation, one accepted plus ten exact-reason rejected samples,
  FND-001–004 retrovalidation, status, resume, Prettier, focused oxlint, and
  repository typecheck. The four legacy dependency attestations are hash-pinned;
  no prior manifest was rewritten. Package lock, product, FND-004, FND-006,
  persistence, and golden inputs were not edited by the producer.
- Another pinned historical attempt remains at
  `artifacts/acceptance/FND-005/
  337831bed1335aabfcfe5d52549e93584f08259d1e0612ba032efc21416d9159/
  producer-20260804t092336255z/manifest.json`, SHA-256
  `4bca158d2f74096054bae069624b3ff760b20ad73e3a690b52eb198d522bb781`.
  Its nine gates and pinned toolchain pass, but source `184d0e1d…` was stale
  after the last required ledger append; it cannot support review.
- Root synchronized the human ledger and machine orchestration state to
  `IN_REVIEW` and assigned `/root/fnd005_independent_review`. That root-owned
  state/handoff update is the only post-producer source delta and must be
  distinguished from the unchanged 34-file implementation during the review.
  FND-005 is not PASS. Independent M must rerun commands, audit schemas/reason
  codes, test malicious/edge manifests, verify legacy adapters and current
  hashes, and issue a new immutable certification.
- Open product failures are unchanged: P0-GAME-START, STAFF-004/POST-004 source
  binding, and postseason `loadGamePlan`. FND-006 remains `IN_PROGRESS`; later
  implementation tasks may not pass before FND-005 independent acceptance.

### 2026-08-04 — FND-005 independent FAIL and implementation reopen

- Independent certification:
  `artifacts/acceptance/FND-005/
  49df1ed21e144d2dd0baa2d9ecccc8bc7f3d79748a32c867ba3f4e08a6169859/
  independent-review-20260804t093541z/manifest.json`, SHA-256
  `f791f9b645a3d8bdc95ec8f900c3f918e221455be1491c784e2cf08e5d24bf00`.
  Its fresh pinned tool run is sibling
  `producer-20260804t093339012z/manifest.json`, SHA-256
  `d9c2bdf05ff5f19e7fef052ba5063ff1eaf435bccae18a19a3af825ce9f8b4cf`.
  Root independently confirmed both hashes, received `QEV_ACCEPTED` for the
  FAIL certification, and rehashed all nine registered files / 108,153 bytes
  with zero byte or digest mismatch. No owned process/port remains and unrelated
  user tunnels were preserved.
- Producer integrity passed: the sealed producer retains 22 references / 21
  unique files / 66,602 bytes; 33 delivered implementation files remain exact,
  with only root's authorized orchestration-state transition plus
  `docs/work-status.md` changing after producer seal.
- Blocking automation failure: the fresh pinned wrapper has seven of eight Node
  tests because `status.test.mjs` hard-codes FND-005 as `IN_PROGRESS`; the
  actual required state was `IN_REVIEW`. The other eight wrapper commands pass.
- Schema failure: direct compilation shows four delivered schemas/targets pass,
  but `interaction-inventory.schema.json` rejects all 118 accepted records whose
  `route` is null. Repository validation never applies the JSON schemas, so it
  incorrectly remains green despite that delivered incompatibility.
- Strict-manifest failures: duplicate/conflicting dependency references,
  contradictory no-shortcut claims, PASS manifests with failed commands,
  self-consistent but non-current source identities, and out-of-repository file
  packages were incorrectly accepted. An unsupported package digest algorithm
  threw `EISDIR` rather than returning a stable reason-coded rejection. Negative
  controls for traversal evidence paths, conflicting evidence hashes,
  self-review, missing dependencies, and explicit stale/scope invalidation did
  reject correctly.
- Evidence-ledger failures: unknown digest algorithms ending in
  `tree-sha256`, omitted required dependency chains, and out-of-repository file
  packages were incorrectly accepted. Tampered legacy hashes and duplicate
  ledger IDs rejected correctly. The 87/87 worklist graph, 16 P0 mapping, zero
  cycles, seven legal states, and five resume-precedence cases passed.
- Adjudication: FND-005 returns to `IN_PROGRESS`; its prior evidence is
  `HISTORICAL`, not accepted. No ledger entry is created and no later task is
  released. Exact repair is to make lifecycle tests state-independent, apply
  every delivered schema with the legitimate null-route contract, add stable
  strict-manifest current/path/shortcut/command/dependency/algorithm checks, and
  add equivalent ledger algorithm/path/dependency validation plus all negative
  regressions. Then rerun a pinned producer and assign a new reviewer.
- FND-006 remains source-frozen/read-only through this repair/re-review boundary.
  P0-GAME-START, STAFF-004/POST-004 binding, postseason `loadGamePlan`, and all
  incomplete FND-006 coverage remain open.

### 2026-08-04 — FND-005 validator/schema repair checkpoint

- The implementation owner reproduced the independent FAIL and confirmed the
  live happy-path tests were green only because FND-005 returned to
  `IN_PROGRESS`; no acceptance finding was disputed or waived.
- Mid-repair changed scope is root `package.json` / `package-lock.json`,
  `quality/schemas/interaction-inventory.schema.json`,
  `tools/quality/lib/reason-codes.mjs`, and
  `tools/quality/lib/validator.mjs`. Ajv 8.20.0 is now a direct pinned dependency
  so repository validation can compile and apply all five committed
  draft-2020-12 schemas. The inventory `route` contract explicitly accepts a
  nonempty string or null, matching the 118 legitimate null records.
- Validator work in progress includes canonical-relative plus realpath
  containment, exact manifest/ledger digest enums, and exact evidence-ledger
  dependency-chain comparison. Stable reason-code design is:
  `QEV_SCHEMA_VALIDATION_FAILED` for schema engine/target failures;
  `QEV_DEPENDENCY_MANIFEST_CONFLICT` for duplicate/extra dependency references;
  existing `QEV_DEPENDENCY_MANIFEST_MISSING` for a weakened/missing chain;
  `QEV_MANIFEST_PATH_INVALID` for out-of-root paths; existing
  `QEV_PACKAGE_DIGEST_MISSING` for unsupported manifest digest kinds; and
  `QEV_EVIDENCE_LEDGER_INVALID` for unsupported ledger digest kinds.
- No new attack tests/samples or meaningful pass count exists at this boundary;
  no immutable run/fingerprint was created. FND-006 and product/persistence
  surfaces remain untouched and frozen. Exact next action: finish currentness,
  shortcut, command, schema, path, algorithm, and dependency checks; add every
  independent attack as a negative regression; then run focused gates. FND-005
  remains `IN_PROGRESS/HISTORICAL`.

### 2026-08-04 — FND-005 lifecycle/strict-manifest implementation boundary

- The owner added a state-independent status lifecycle regression by allowing
  `getStatus` to consume injected registry/state/ledger inputs and exercising
  both FND-005 `IN_PROGRESS` and `IN_REVIEW`; the test no longer hard-codes the
  live mutable state. Cumulative owned scope now also includes
  `tools/quality/lib/status.mjs` and `status.test.mjs` alongside the prior
  package/schema/reason-code/validator edits.
- Manifest hardening is implemented for exact dependency cardinality, approved
  input-mode allowlisting, failed commands under PASS/IN_REVIEW, current source
  mismatch plus staleness, canonical/realpath containment, exact package/
  output/fixture/scenario digests, and stable caught validation failures.
  Repository validation now compiles/applies all five committed schemas.
- This remains an unverified implementation boundary: no six-manifest/
  three-ledger committed attack samples or direct temporary-root path tests have
  been added, and the focused behavioral suite has not rerun after these edits.
  Only a direct syntax check has passed. Exact next action: add all nine
  adversarial regressions plus symlink/traversal/absolute/duplicate-normalization
  path cases, run the focused suite, and fix every false accept/throw before any
  full gate or evidence run. FND-005 remains `IN_PROGRESS/HISTORICAL`.

### 2026-08-04 — FND-005 adversarial repair green checkpoint

- All nine independent attacks now reject without throws. Manifest cases and
  stable reasons: duplicate dependency ->
  `QEV_DEPENDENCY_MANIFEST_CONFLICT`; direct input mode ->
  `QEV_DIRECT_MUTATION_SHORTCUT`; failed command ->
  `QEV_ACCEPTANCE_FAILED`; unsupported digest ->
  `QEV_PACKAGE_DIGEST_MISSING`; self-consistent noncurrent source ->
  `QEV_FINGERPRINT_MISMATCH` plus `QEV_EVIDENCE_STALE`; outside package ->
  `QEV_MANIFEST_PATH_INVALID`.
- Ledger cases and stable reasons: unsupported digest ->
  `QEV_EVIDENCE_LEDGER_INVALID`; weakened dependency chain ->
  `QEV_DEPENDENCY_MANIFEST_MISSING`; outside package ->
  `QEV_MANIFEST_PATH_INVALID`. Existing negative controls remain green.
- Nine committed attack descriptors now live under
  `quality/samples/adversarial/`. Tests cover both status lifecycle states, all
  five applied schemas across 471 records / 118 legitimate null routes,
  temporary-root traversal, absolute paths, normalization, symlink escape, and
  duplicate evidence paths. The focused suite passes 13/13.
- Full `quality:validate`, samples, retrovalidation, status JSON, Prettier,
  focused oxlint, and repository typecheck all exit zero. No remaining false
  accept or throw is observed at this boundary. No immutable run/fingerprint
  exists yet; historical FAIL evidence remains unchanged.
- This entry is the final root/source write before the repair producer. Exact
  next action: compute a post-entry frozen source identity, run the fresh pinned
  immutable wrapper, immediately recompute all identities, strictly validate
  that exact manifest, and report its complete changed-file/hash/process
  handoff. FND-005 remains `IN_PROGRESS` until root audit.

### 2026-08-04 — FND-005 repaired producer handoff to new review

- Repaired producer:
  `artifacts/acceptance/FND-005/
  a3ffb2f5aeda038591f97b04499b5ce20d0b68ec1ef96f010dd336d26cec01d4/
  producer-20260804t100133000z/manifest.json`, SHA-256
  `bfa4cb3b97a314573e1b2c57f2a10e8b047c129ad6174a0a8bfc9c62d7547435`.
  Source/build/evidence identities are
  `ef43f7a4443d86121dfb00af491ccbef0206a7d3e9a7f43305d8c6edd9a33ed0` /
  `cdfac879c40e870d55efb7c901a254be7ac9d824e2c5124ba2f4a21ed5aaeb9e` /
  `a3ffb2f5aeda038591f97b04499b5ce20d0b68ec1ef96f010dd336d26cec01d4`;
  `tools/quality` tree SHA is `a96fc7f8…` under the pinned toolchain.
- Root immediately recomputed all three identities exactly, received
  `QEV_ACCEPTED` for the exact manifest, rehashed all 45 delivered files /
  3,422,729 bytes with zero size or SHA drift, and rehashed all 22 evidence
  references / 21 unique files / 86,405 bytes with zero conflict or mismatch.
  No owned quality/evidence process or port remains.
- All nine producer commands exit zero. Retained automation passes 13/13 tests,
  applies all five schemas to the delivered targets, validates 471 inventory
  records including 118 null routes, and confirms all nine independent attacks
  reject without throws. Samples contain the original accepted/negative corpus
  plus nine attack descriptors (19 total rejected cases); FND-001–004
  retrovalidation, status, resume, Prettier, oxlint, and typecheck pass.
- Repair-specific scope includes the direct pinned Ajv dependency and lockfile,
  README/scenario/schema updates, the adversarial sample index/descriptors, the
  evidence wrapper, and reason-code/status/validator implementations/tests. No
  FND-006, product, persistence, FND-004, or golden file changed. All historical
  producer attempts and the prior independent FAIL remain immutable.
- Root synchronized human and machine state to `IN_REVIEW` and assigned a new
  reviewer `/root/fnd005_repair_independent_review`. This root-only state/ledger
  update is the sole post-producer source delta the reviewer must isolate.
  FND-005 is not PASS; the new reviewer must rerun the pinned wrapper, compile
  every schema, replay all nine attacks plus independent path/duplicate/current
  probes, audit package/lock and all hashes, and issue a new immutable decision.
- FND-006 remains frozen/read-only until this review seals. P0-GAME-START,
  STAFF-004/POST-004, postseason `loadGamePlan`, and incomplete control coverage
  remain open; no later implementation task is released.

### 2026-08-04 — FND-005 second independent FAIL and narrow reopen

- Authoritative second-review certification:
  `artifacts/acceptance/FND-005/
  534bd46d140d40a99a5af58fe5811e95bb027f208285eac23ecb54de8481a42a/
  independent-review-20260804t103010z/manifest.json`, SHA-256
  `607766c7dd3c4982ff63d073ce1d6fa3a9292e7a0cdeb91f9ab166390d71fb4e`.
  Fresh pinned tool run is sibling `producer-20260804t101323690z/manifest.json`,
  SHA-256
  `7259876960a70f1209e1bf0dc1d558b077e56d5d5194ae98f22a27889ecea192`.
- Root strict-validation returns `QEV_ACCEPTED` for the FAIL certificate and
  independently rehashes its explicit inventory: 11 registered files / 109,343
  bytes / zero mismatch. The standalone process audit records zero owned
  quality/evidence processes and zero listeners. The producer and repaired
  package/lock/source/hash audits pass.
- Independent result: 46 of 47 attacks pass with zero throws. The remaining
  acceptance-blocking false accept is a self-consistent PASS manifest whose
  `uiActionTrace` claims `non-ui-command` with zero shortcuts while
  `fingerprintInputs.environment.inputMode` declares `direct-native-command`.
  The validator allowlists only the action-trace mode and returns
  `QEV_ACCEPTED`, so contradictory no-shortcut semantics remain possible.
- Earlier sealing attempts remain immutable: `101603z` SHA `18ec8bd0…` had
  correct evidence hashes but no explicit size inventory; `102715z` SHA
  `49d71a86…` is strict-invalid because its reseal script changed scalar
  `evidenceCurrency` into an object; `102852z` SHA `99597936…` is strict-valid
  but its chained process audit falsely captured its own parent shell. The final
  `103010z` run resolves inventory and process-audit ambiguity and is
  authoritative.
- FND-005 returns to `IN_PROGRESS/HISTORICAL`; no accepted evidence-ledger entry
  is created and later tasks remain blocked. Exact repair: cross-check the
  fingerprint environment input mode against the UI action trace, reject any
  direct/native mismatch with `QEV_DIRECT_MUTATION_SHORTCUT`, add both committed
  and fresh-temp regressions, rerun all 47 attacks and pinned producer gates,
  then assign another different reviewer.
- FND-006 remains frozen/read-only. P0-GAME-START, STAFF-004/POST-004,
  postseason `loadGamePlan`, and incomplete control coverage remain open.

### 2026-08-04 — FND-005 input-mode reconciliation green checkpoint

- Compatibility is now explicit execution-class equality, not raw string
  equality. `non-ui-command` aliases only itself. Packaged-visible-control
  aliases are `packaged-visible-control`, `CDP physical pointer events at
  visible element coordinates`, `cdp-physical-pointer-to-visible-electron-controls`,
  and `playwright-visible-control-over-packaged-electron-cdp`. Browser/dev
  diagnostic aliases are `browser-dev-diagnostic`, `visible-controls`,
  `keyboard-visible-controls`, `t3-visible-controls`, and
  `playwright-visible-control-over-electron-cdp`.
- Fingerprint environment and action trace must resolve to the same class.
  Unknown/direct modes, cross-class claims, any nonzero directMutation,
  directState, directNativeCommand, or shortcut count, and contradictory shared
  counts reject with `QEV_DIRECT_MUTATION_SHORTCUT`. Canonical evidence
  fingerprint recomputation remains deterministic and does not waive this
  semantic contract.
- Changed owned scope: `quality/README.md`, the FND-005 scenario, evidence
  manifest schema, adversarial sample index plus new
  `manifest-contradictory-environment-input-mode.json`, the FND-005 evidence
  wrapper, and validator implementation/test. No machine state, FND-006,
  product, persistence, FND-004, or golden file changed.
- Results: committed attacks 10/10; expanded historical matrix plus reverse
  cross-class and environment direct-count probes 49/49; fresh temporary
  self-consistent contradiction trio 3/3; focused suite 16/16. All five schemas,
  repository validation, samples, retrovalidation, status, formatting, and
  typecheck pass. Oxlint found one unused test import; it has been removed and
  only the oxlint rerun remains at this boundary. No behavioral failure is
  currently observed and no immutable producer run exists yet.
- This is the final ledger write before the next source freeze. Exact next
  action: rerun oxlint, then run the pinned immutable producer, immediately
  recompute and strict-validate identities/manifest, rehash all delivered and
  evidence files, and recommend `IN_REVIEW` only. FND-005 remains
  `IN_PROGRESS/HISTORICAL` until root audit.

### 2026-08-04 — FND-005 third producer handoff to third review

- Third producer:
  `artifacts/acceptance/FND-005/
  dcb204849a9fe320a9d40a80223bba8406e24970ab612c55744c949e8ca83171/
  producer-20260804t104013091z/manifest.json`, SHA-256
  `93d3303a7496c56b51f479b2e5eaf9cae8af509ccf3a50afc82e3dfbb506ee8c`.
  Source/build/evidence identities are
  `cb9da794014b05c11d377c2b85914dac056dfd15a41bf9058e08ae92ef2241d2` /
  `6cfbf9ed8bff0cb2ef31746e6d3d33cbffb0b6a74a64e84ca7196820641ac781` /
  `dcb204849a9fe320a9d40a80223bba8406e24970ab612c55744c949e8ca83171`;
  `tools/quality` tree SHA is `95e7ce43…` under the pinned toolchain.
- Root immediately recomputed every identity exactly, strict-validates the
  manifest as `QEV_ACCEPTED`, rehashes all 46 delivered files / 3,446,338 bytes
  and all 22 evidence references / 98,771 bytes with zero mismatch, and confirms
  all nine commands exit zero with no owned process/listener.
- Retained evidence passes 16/16 tests, 10/10 committed attacks, 49/49 expanded
  historical/new probes, and all three fresh self-consistent contradiction
  cases: environment-direct/trace-non-ui,
  environment-non-ui/trace-direct, and environment-direct-count/trace-zero.
  Samples now contain 20 rejected cases; all five schemas, FND-001–004
  retrovalidation, status/resume, Prettier, oxlint, and typecheck pass.
- Repair changes are limited to FND-005 README/scenario/evidence schema,
  adversarial sample index/descriptor, evidence wrapper, and validator/test.
  FND-006, product, persistence, FND-004, and golden inputs remain untouched;
  every earlier producer/review/sealing attempt remains immutable.
- Root synchronized machine/human state to `IN_REVIEW` and assigned
  `/root/fnd005_final_independent_review`, distinct from the implementer and both
  prior reviewers. The reviewer must isolate this root-only state/ledger delta,
  rerun the pinned wrapper in actual `IN_REVIEW`, independently rebuild the
  execution-class compatibility matrix, replay the 49+3 attacks with fresh
  cases, audit all hashes/package-lock/process state, and issue a new immutable
  decision. FND-005 is not PASS until then.
- FND-006 remains frozen/read-only. All product P0/gap reports remain open and
  no later implementation task is released.

### 2026-08-04 — FND-005 third independent PASS and FND-006 release

- Independent certification:
  `artifacts/acceptance/FND-005/
  318caf0c0795c07076399fde03ae8a4cb10c945aed9966d578edd7f822b40cd5/
  independent-review-20260804t105857z/manifest.json`, SHA-256
  `6efdf75b03710f78bd5e71599f71821fbdfbc33d22383a0d07fa21e94764ddd9`.
  Fresh pinned tool run is sibling `producer-20260804t105051936z/manifest.json`,
  SHA-256
  `bcce00ab34bf3152ab0b99f3a33bbb61a348ce27886deb3676df931dac57c987`.
- Root strict-validation returns `QEV_ACCEPTED`, independently rehashes all 29
  certificate files / 217,207 bytes with zero size/SHA mismatch, and confirms
  the standalone process audit has zero FND-005-owned process or listener while
  preserving unrelated user forwarding and Codex kernels.
- Producer/current audit passes: 46 delivered files and 22 evidence references
  remain exact except root's authorized orchestration-state transition;
  `tools/quality` remains `95e7ce43…`; Ajv 8.20.0 is directly pinned and lockfile
  resolution is consistent. The fresh wrapper has nine zero-exit commands and
  16/16 tests under the pinned toolchain.
- Execution-class M passes independently: 42/42 same-class alias pairs accept,
  all 58 ordered cross-class pairs reject, and all 75 negative mode/count/
  mismatch cases reject without throws. Six recomputed fresh controls include
  two alias-positive cases plus direct/trace reverse, direct-count, and unknown
  cases, all with the expected `QEV_DIRECT_MUTATION_SHORTCUT` boundary.
- All five schemas, 471 inventory records / 118 null routes, the exact 87-task
  graph / 16 P0s / zero cycles, seven states/resume precedence, path/symlink/
  normalization/duplicate checks, strict manifest/ledger attacks, legacy
  histories, package-lock, samples, and FND-001–004 retrovalidation pass.
- Reviewer-only assembly failures `105209z`, `105605z`, and `105742z` remain
  immutable and are classified respectively as wrong registry identity field,
  duplicate Ajv schema compilation, and overbroad process matching. They did
  not change source or acceptance findings; corrected `105857z` is authoritative.
- Root adjudication: FND-005 is `PASS` for the machine-readable orchestration/
  evidence prerequisite only. `fnd005-current-acceptance` is added to the
  machine evidence ledger and human/machine state is synchronized to PASS.
  Product behavior is not certified.
- Dependency transition: FND-006 is released from its source freeze and remains
  the active Phase 0 task. Its existing partial FAIL evidence, missing-reason
  controls, unexercised actions, canonical targets, duplicates, fresh package,
  and independent M remain open. P0-GAME-START, STAFF-004/POST-004, and
  postseason `loadGamePlan` remain open; the project remains `IN_PROGRESS`.

### 2026-08-04 — LOOP-001 dependency release and diagnosis ownership

- FND-003, FND-004, and FND-005 are now `PASS`, so LOOP-001 is dependency-ready.
  Root moves LOOP-001 from `TODO` to `IN_PROGRESS`. The collaboration service
  refused both a new child and reactivation of a completed child while the
  delegated FND-006 matcher lane is live, so root owns the read-only LOOP-001
  diagnosis rather than delaying the P0. Independent LOOP-001 review remains
  pending and must use a different agent once a slot opens.
- This first assignment is diagnosis-only. It must reproduce the exact reported
  `Open Game -> Instant / Watch / Live Coach -> Play` failure in the packaged
  application through visible controls, compare it with the isolated due-game
  control, and identify the first failing state-transition, readiness, request,
  or persistence boundary before any product behavior changes.
- Allowed writes are immutable LOOP-001 diagnostic artifacts and a structured
  handoff to root. Product, routing, persistence, global style, package/lock,
  FND-004, FND-006, machine state, and this ledger remain root-owned or read-only.
  The reported Play failure remains open P0 evidence, not a waived condition.

### 2026-08-04 — FND-006 exact-name matcher diagnostic and visual correction

- Immutable diagnostic:
  `artifacts/acceptance/FND-006/
  6b2a5454e65f8e8e5ab0e168a786e40d6b1e8f5bccb8dc512b64eb026b5e08e3/
  diagnostic-20260804T111344691z/manifest.json`, SHA-256
  `1d793ef9bd785614f3b69d4e66b257a24bf07655b603d4559ca0ca42af69c452`.
  Producer/root hash audit covers 81 registered files / 82 files including the
  manifest / 85,164,032 bytes with zero registered size, hash, or path mismatch;
  all 60 capture references resolve.
- Dedicated scenario/harness/test hashes are `9c54ddde…` / `41226679…` /
  `aa1c8742…`. Prettier, Node syntax, focused oxlint, and 9/9 tests pass. The run
  honestly reuses package tree `253c2d03…`; it is partial diagnostic evidence,
  not a fresh-package or final acceptance claim.
- All 16 primary routes remain exercised with no inert, unavailable, or loading
  destination. Exact native accessible-name binding now finds Game Plan
  Reset/Save; Rotation Increase/Undo/Reset/Save; and Settings Preview/Restore/
  Verify without the prior global-shell leakage or fuzzy route-name collisions.
  Coverage is 471 exact IDs: 16 exercised enabled, two disabled lifecycle
  observations, seven other observed disabled, one reason-only, 63 observed
  enabled but unexercised, 16 route surfaces, and 366 `NOT_OBSERVED`.
- Producer manual V and the matcher-child scope audit correct one classification:
  Settings Preview/Verify have the owning-work-surface prerequisite `No backups
  yet` plus `Create the first restore point…`; Restore shows `Select a restore
  point` / `None available`. Those three are reason-bearing controls whose region
  text the matcher must capture, not confirmed missing-reason product defects.
  The currently observed missing-reason set is six controls: Game Plan Reset/
  Save and Rotation Increase/Undo/Reset/Save. The first real failure remains
  Rotation Undo disabled without a visible/access reason.
- Rotation save changed from `a24a12d0…` to `2c915ca3…`, and after/relaunch are
  identical. Console/page/network diagnostics are zero; packaged PIDs 49676 and
  50058 exited zero, ports 55207/55288 are closed with zero listeners, and the
  34 MiB scratch directory moved to Trash while evidence/package/goldens remain.
- FND-006 remains `IN_PROGRESS`. Exact next action is to scope owning-region
  reason capture and prove the seven remaining Game Plan, Rotation, and Settings
  prerequisite -> enabled -> successful action -> persistence lifecycles on
  isolated clones before producing a fresh current-tree package run.
- Root strict-validator audit deliberately rejects this partial legacy manifest:
  it is schemaVersion 1, lacks required schema-v2 dependencies/commands/
  screenshots/review/scope/retry fields, and declares stale source/toolchain
  identities. It is preserved only as a diagnostic handoff; it cannot become a
  current evidence-ledger entry or certify FND-006. The next acceptance package
  must strict-validate `QEV_ACCEPTED` with FND-002/FND-004 dependencies.

### 2026-08-04 — FND-006 scoped-binding retry and schema-v2 boundary

- Immutable superseding diagnostic:
  `artifacts/acceptance/FND-006/
  adebb9dd46ea4e5f579b9697a12d6b8bb57b9e742f3c8efa23bbbe3252de1e9b/
  diagnostic-20260804T111945817z/manifest.json`, SHA-256
  `acdb7419d81610716012ba475bea4c99a20d5935613922351d0d22ba718fc251`.
  It registers 82 of 83 files with zero producer hash/size errors, proves all 13
  scoped Playwright bindings resolve exactly once, and maps four native-label
  aliases. Console/page/network diagnostics are zero; after/relaunch save SHA is
  `a38581b9…`; PIDs exited and ports 55796/55882 have zero listeners.
- Its Settings Restore reason classification is superseded: the harness compares
  `Restore target` case-sensitively against visible `RESTORE TARGET`. The next
  edit must case-normalize owning-region reason checks before the Settings
  lifecycle. Root's strict validator also rejects this run as expected with the
  same schema-v1/missing-v2/stale-identity boundary; it remains diagnostic only.
- Exact next producer action is case-normalized reason capture, strict schema-v2
  manifest/QEV contract using current accepted FND-002 and current fresh FND-004
  dependencies, then the seven remaining lifecycle probes. FND-006 remains
  `IN_PROGRESS`; no acceptance state changed.

### 2026-08-04 — LOOP-001 current-package boundary diagnosis

- Fresh source-frozen FND-004 package/run:
  `artifacts/acceptance/FND-004/
  43c97f756b0ad6c7865c3292c5cec0c35513669619648667c68312312282c52b/
  producer-20260804t111128830z/manifest.json`. Source/build/package identities are
  `e72f0460…` / `f8d22fbd…` / `253c2d03…`. Its unchanged defect branch again
  opens the day-165 game from day 160 and reports no Start/Play control, while
  the due-game Instant control starts successfully.
- Root then used only visible packaged controls on isolated copies of immutable
  reported fixture SHA `8bca1807…`. Preserved attempt `111408000z` exposed an
  old-operator assumption: current Home Advance actually persisted day 160 ->
  165 and auto-navigated to the ready game, but the operator incorrectly searched
  Home for another opener. Preserved attempt `111715000z` corrected that and
  passed Instant, then stopped before Watch on `ENOSPC`.
- Disk recovery permanently removed exactly eight generated task-owned scratch
  SQLite/backup files from those two attempts; their result JSON, screenshots,
  operators, and hashes remain. They were isolated clones regenerable from the
  immutable source, not user saves or golden inputs. `cargo clean` separately
  removed only the generated/rebuildable Rust target cache and recovered 46 GiB
  of filesystem capacity (76 GiB logical cache entries reported by Cargo).
- Corrected diagnostic `111930000z` passes session start in all three modes on
  the same build. In each clone, the future preview first shows disabled
  `Advance calendar to play`; visible `Return to Home -> Advance` persists day
  165, auto-opens Stone Falls stopped at tipoff, and yields enabled Start Instant,
  Start Watch, or Start Live coach. Each click enters a real game session.
  After-save SHAs are respectively `2b972d60…`, `236f1fe1…`, and `01ed3dfa…`.
  Console/page/network counts are zero; PIDs exit zero, ports 55901/55912/55920
  are closed, and no owned process remains.
- Diagnosis:
  `artifacts/acceptance/LOOP-001/
  f8d22fbd83afafca512c274968ed53756096f5414c0aae816f13d5b587f5fb98/
  diagnostic-20260804t111930000z/diagnosis.json`, SHA-256
  `f962f9a8b2e5ce502e48e22ba844e38172163281e7c5c32805fada9a3776555f`.
  Runtime precedes source tracing. The exact direct path is blocked at calendar
  readiness/preview affordance before any start request; mode selection and the
  actual start/session-render boundaries pass after the declared prerequisite.
  FND-004's defect-target branch currently classifies that future-game state as
  a Play defect because it never exercises the visible advance prerequisite.
- LOOP-001 and P0-GAME-START remain `IN_PROGRESS`/open. The run proves start, not
  all-mode completion/finalization/downstream persistence, and FND-006 changed
  dedicated harness source after this package was built. Exact next action is a
  current-source replay after FND-006 freezes, a strict schema-v2 evidence package,
  and independent review by a different agent. No product behavior was changed.

### 2026-08-04 — FND-006 first strict schema-v2 runtime checkpoint

- Current immutable manifest:
  `artifacts/acceptance/FND-006/
  5863ace7719684e097637c958a29a12d6b677031de318213431de29bba42ad52/
  diagnostic-20260804T112943614z/manifest.json`, SHA-256
  `42e2191a05310b6c2eb2bbbb797da76fa287da39042ea09e8d91cf9715375dfe`.
  Producer and root independently run the strict validator with exit zero and
  `QEV_ACCEPTED`; root recomputes exact current source SHA `407fe91c…`.
- Source/build/evidence/package identities are `407fe91c…` / `29b1ea0f…` /
  `5863ace7…` / `253c2d03…`. The manifest is schema v2, `CURRENT`, and `FAIL`;
  dependencies exactly bind accepted FND-002 `a19e7409…` and FND-004
  `d5fd3ae4…`. It contains 84 files / about 83 MiB and uses the declared
  Node/npm/rustc/cargo/darwin-arm64 toolchain.
- Runtime acceptance passes all 16 primary destinations and all 13 exact scoped
  bindings. Settings Verify/Preview/Restore now correctly expose their visible
  prerequisites. Two Rotation controls—Undo and Reset—remain disabled without
  a visible/access reason, while both prerequisite -> enabled -> successful
  interaction -> persistence lifecycles pass. The save changes `a24a12d0…` to
  `8a6ec040…`, and relaunch remains exactly `8a6ec040…`.
- Console/page/network diagnostics are zero. PIDs 57166/57483 exit zero without
  force, ports 56781/56858 are closed, and root confirms zero listener/process
  remains. Scratch moved recoverably to the named Trash item; user forwarding,
  packages, evidence, and golden inputs remain intact.
- FND-006 remains `IN_PROGRESS`. Open scope is explicit: isolated Game Plan
  Reset/Save, Rotation Increase/Save, and Settings Verify/Preview/Restore
  lifecycles; 77 observed enabled controls; 132 canonical target proofs; 31
  duplicate-group adjudications; a unique current-source package; and independent
  M. The three dedicated FND-006 files stay frozen while root seals the bounded
  LOOP-001 current-source replay.

### 2026-08-04 — FND-006 post-seal missing-reason undercount

- Root/producer read-only audit addendum:
  `artifacts/acceptance/FND-006/
  5863ace7719684e097637c958a29a12d6b677031de318213431de29bba42ad52/
  diagnostic-20260804T112943614z/root-audit-addendum.json`, SHA-256
  `b4bfdcf12454e407f81ac4fb02f4757259f6fe5f3f68ba904f1b56f7b180f619`.
- Raw `runtime-controls.json` correctly contains six disabled controls with null
  reasons: Game Plan Reset/Save and Rotation Increase/Undo/Reset/Save. The sealed
  manifest/coverage summary reports only two because its aggregation accepts
  `REASON_MISSING` but omits enum `OBSERVED_DISABLED_MISSING_REASON` used by four
  rows. The three Settings reasons remain correctly classified.
- The sealed manifest remains structurally/hash/dependency/source/command valid,
  but cannot certify the disabled-reason product criterion. It stays immutable
  partial FAIL evidence. Exact next action after the LOOP freeze is a predicate
  contract repair and new immutable rerun; no finding is waived.

### 2026-08-04 — LOOP-001 strict producer moves to independent review

- Current producer:
  `artifacts/acceptance/LOOP-001/
  9b04ba9fefd63ca9117e9b737de2975b50c2ea81e36e3218a33d6f241196ea29/
  producer-20260804t113209000z/manifest.json`, SHA-256
  `0c1c69515b4929726fc1ad0ea364d108345c41527d904fda68d2612a75eafb84`.
  Root strict-validation returns exit zero / `QEV_ACCEPTED` at seal.
- Source/build/evidence/package identities are `0677b735…` / `474fa301…` /
  `9b04ba9f…` / `253c2d03…`. Dependencies exactly bind current accepted FND-003,
  FND-004, and FND-005. The package run uses the immutable reported fixture plus
  the accepted FND-004 due-game control on the same package tree.
- All three current-source cases pass visible `Open game preview -> select mode ->
  Return Home -> Advance -> automatic exact-game navigation -> Start`. Initial
  future-game controls are disabled `Advance calendar to play` with no start
  request. After the prerequisite, Start Instant/Watch/Live coach are enabled
  and each enters a real session. Console/page/network counts are zero; PIDs
  58315/58375/58704 exit zero and ports 57102/57109/57186 are closed.
- Producer diagnosis is `IN_REVIEW`: the earliest direct-path boundary is calendar
  readiness/future-game preview affordance, while the actual start request and
  initial session render pass. FND-004's defect branch stops before the visible
  Advance prerequisite and therefore classifies a declared not-due state as the
  Play defect on this build. No product code changed.
- Root assigns `/root/fnd005_final_independent_review`, distinct from the LOOP
  producer, for same-fingerprint reproduction and M. The root-only status/ledger
  transition intentionally changes the source identity after producer seal; the
  reviewer must isolate that delta and produce fresh current evidence. LOOP-001
  cannot PASS until then, and P0-GAME-START plus LOOP-002–005 remain open.

### 2026-08-04 — FND-006 corrected predicate checkpoint and declared invalidation

- Corrected immutable checkpoint:
  `artifacts/acceptance/FND-006/
  572c6c6d768df4cd3b27b0cfa97637ca3d6b7fff9b8dea0ac9a373064372487d/
  diagnostic-20260804T120630790z/manifest.json`, SHA-256
  `93c63d5c4010d1fd5c9a41a4c1f2134e13170d357c8d7693ec68eaf7b43c292b`.
  Producer active plain Node 26 validation exits zero with `QEV_ACCEPTED`.
  Source/build/evidence/package identities at seal are `62942701…` /
  `77bc7f85…` / `572c6c6d…` / `253c2d03…`; the run contains 84 files / about
  83 MiB.
- The dedicated harness predicate now counts both `REASON_MISSING` and
  `OBSERVED_DISABLED_MISSING_REASON`; its regression contract, formatting, and
  syntax checks pass, including 11/11 focused tests. Runtime truthfully reports
  all six missing-reason controls, with Game Plan Reset as the first failure.
  Navigation is 16/16, scoped bindings are 13/13, both Rotation functional
  lifecycles pass, and console/page/network totals are zero.
- Save persistence changes `a24a12d0…` to `4b36dabf…` and relaunch matches
  `4b36dabf…`. PIDs 73911/74007 exit zero, ports 60442/60449 are closed, and no
  owned runtime remains. Scratch was moved recoverably to
  `~/.Trash/cbb-fnd006-diagnostic-20260804T120630790z-u1JNZH`.
- Exact corrected files at seal are the harness `e2537538…`, test `35172076…`,
  and unchanged scenario `4d888e01…`. Immediately before root's pause arrived,
  the owner added the five declared isolated lifecycle lanes to the scenario
  only; its current SHA is `bab67dd0…` and the resulting pre-ledger source was
  `d9c3bbb2…`. No runtime launched after that edit. This is an explicit dependent
  invalidation: the checkpoint remains immutable historical FAIL evidence and
  FND-006 stays `IN_PROGRESS`.

### 2026-08-04 — LOOP-001 first independent PASS invalidated before promotion

- First independent candidate:
  `artifacts/acceptance/LOOP-001/
  57ee2a44d0c63f58e0f492b557dae6b8ff22ad3e78c462a95a38e9b0ed5d0f61/
  independent-review-20260804t120208z/manifest.json`, SHA-256
  `c98ef3757bcfadf1da5e00346b0aaf7a797a60b3cc71545258942990f34e946d`.
  At seal, reviewer and root active plain-Node-26 validation both returned
  `QEV_ACCEPTED`; all 16 declared evidence refs and four screenshots rehash
  exactly, and all four owned CDP ports are closed.
- Independent visible-control replay passed the reported fixture in Instant,
  Watch, and Live Coach plus the immutable FND-004 due-game Instant control.
  Each reported case showed the future-game readiness prerequisite, advanced
  through Home, auto-opened exact Stone Falls, enabled Start, and entered a real
  session. Console/page/request/HTTP errors remained zero. The diagnosis is
  bounded to readiness versus start-request classification; it does not prove
  completion/finalization or close P0-GAME-START.
- The earlier Node-24 certificate attempt remains non-authoritative at
  `artifacts/acceptance/LOOP-001/
  b16f4530022c7619d3d6c6c9305a2c812e86b03cc26e9871b7260a4c525f109a/
  independent-review-20260804t114750z/manifest.json`, SHA-256 `2bb0b7c8…`, due
  `QEV_FINGERPRINT_MISMATCH`. The accepted Node-26 candidate also became stale
  before root promotion when FND-006 changed its dedicated harness/test/scenario;
  current read-only validation correctly returns `QEV_FINGERPRINT_MISMATCH` and
  `QEV_EVIDENCE_STALE`.
- The Instant final right-side `OFFICIAL RESULT / FINAL SAVED TO SCHEDULE`
  control-stack overlap remains an open downstream visual defect. Exact next
  action is a narrow independent audit/reissue on the now-frozen source. LOOP-001
  remains `IN_REVIEW`; LOOP-002–005 and the product P0 remain open.

### 2026-08-04 — LOOP-001 current-source independent recertification PASS

- Authoritative independent recertification:
  `artifacts/acceptance/LOOP-001/
  e72a19b8f3b66987e0d30b91791f4eb80f6ebe521c13a68fef70e17584806b27/
  independent-review-recert-20260804t121110z/manifest.json`, SHA-256
  `5cc493a0fb39fc3e0c50101d080ac3baf4fd197d0426c47f23b453c0d1f9ea92`.
  Reviewer and root active plain-Node-26 strict validation both return exit zero /
  `QEV_ACCEPTED`. Root rehashes all 18 evidence refs and four approved screenshot
  refs with zero mismatches.
- Current source/build/evidence/package identities are `f661a1aa…` /
  `66de3d59…` / `e72a19b8…` / `253c2d03…`. The 982-file source inventory is
  unchanged. The exact +6,862-byte delta from the first Node-26 review is five
  declared paths: the FND-006 dedicated scenario/harness/test (+2,859 bytes)
  and root-owned work-status/orchestration state (+4,003 bytes). No product,
  persistence, LOOP operator, package, golden, registry, or accepted dependency
  drift exists; focused FND-006 checks and 11/11 tests pass.
- Producer 10/10 refs, prior review 20/20 refs, current review 22/22 refs, and
  48/48 byte-identical runtime reuse files match. Instant reaches the real 85–75
  final, Watch and Live Coach reach real READY sessions, the due-game control
  reaches the real 53–47 final, and all console/page/request/HTTP error totals
  remain zero. PIDs 64678/64735/64767/65449 are absent and ports
  58688/58703/58712/58890 are closed.
- Ledger entry `loop001-current-acceptance` records bounded `PASS`. The first
  observed boundary is future-game calendar readiness before any start request;
  the actual start transition works after the visible prerequisite. This does
  **not** close P0-GAME-START or certify completion/finalization. LOOP-002–005
  remain required, and the Instant `OFFICIAL RESULT / FINAL SAVED TO SCHEDULE`
  overlap stays open. LOOP-002 is now dependency-ready.

### 2026-08-04 — LOOP-002 dependency release and bounded ownership

- Accepted `loop001-current-acceptance` satisfies LOOP-002's only dependency.
  Root moves LOOP-002 from `TODO` to `IN_PROGRESS` and remains the sole integrator
  for `App.tsx`, shared routing, pregame launch state, persistence, and any product
  behavior change.
- Initial delegated scope is read-only: map the current Home and Schedule exact-game
  routes, mode selection, readiness reasons, visible Play/Start contract, and the
  narrowest acceptance-backed change boundary. It may create immutable diagnostic
  artifacts only after a root handoff and may not edit product, package, fixtures,
  quality registry/state, or this ledger.
- FND-006 is simultaneously released only on its dedicated scenario/harness/test
  lane. Its next checkpoint must fingerprint the post-ledger source before runtime;
  the two tasks do not share edit ownership. P0-GAME-START remains open.

### 2026-08-04 — FND-006 five-lane checkpoint and locator-only failures

- Immutable checkpoint:
  `artifacts/acceptance/FND-006/
  96235faadfba4a239fbd6078a308f53add4d116a46c9fc302c931d12b4ccaeb3/
  diagnostic-20260804T122610972z/manifest.json`, SHA-256
  `63c15c3611fe96a6cc418ac4915f77303c7ddcaf31d6fd932be0f358a1a949b2`.
  Producer and root active plain-Node-26 strict validation return exit zero /
  `QEV_ACCEPTED`. Source/build/evidence/package identities at seal are
  `0c228453…` / `d030bfd0…` / `96235faa…` / `253c2d03…`; the run contains
  121 files / about 276 MiB and binds accepted FND-002/FND-004 evidence.
- Rotation Increase passes `40 -> 39 -> 40` with relaunch at 40. Rotation Save
  passes 39 minutes committed through the safe dialog with relaunch at 39. With
  the prior Undo/Reset proof, four Rotation functional lifecycles now pass.
- Game Plan Reset and Save each stop only because Playwright clicks the physical
  radio input while the visible wrapping `Fast` span intercepts it. Settings
  creates backup 1 and Verify succeeds, then the strict unscoped locator sees two
  legitimate `Verified now` nodes. These are harness-locator failures and support
  no product-failure conclusion. Navigation remains 16/16, bindings 13/13, the
  six missing-reason controls remain truthful, and console/page/request totals
  are zero.
- Scenario/harness/test SHAs are `bab67dd0…` / `eb7eef90…` / `35172076…`.
  All 12 Electron PIDs exit zero; ports 62351, 62359, 62374, 62487, 62493,
  62598, 62603, 62679, 62694, 62701, 62708, and 62726 are closed. Scratch moved
  recoverably to `~/.Trash/cbb-fnd006-diagnostic-20260804T122610972z-lbL1LE`.
- Exact next patch is bounded to clicking the visible Fast ancestor label without
  force and scoping `Verified now` to `Available restore points`; rerun the five
  lanes immutably. FND-006 remains `IN_PROGRESS`.

### 2026-08-04 — LOOP-002 read-only exact-launch contract audit

- `/root/loop002_contract_audit` completed a no-write/no-process source and
  accepted-evidence audit. Home `WeekDashboardView` and Schedule `GamesList`
  both pass each visible row's exact `gameId` into `openUpcomingGame`, which
  stores the preview destination and opens the live-game workspace.
- Three contract defects are now isolated. First, an explicit preview ID that no
  longer resolves silently falls back to `dashboard.nextGame`, violating exact
  object routing. Second, renderer Start checks selected ID against the dashboard
  due ID but sends only `{programId, mode}`; the strict contract and Rust
  `StartRequest` omit `gameId`, so native code independently chooses minimum
  `(day, gameId)`. Third, disabled readiness is inferred through optional
  `dueGameId` and broad/button copy rather than one adjacent, accessible reason;
  selecting a later game while another is due therefore says `Advance calendar`
  even though advancing is blocked by the earlier game.
- The narrow implementation boundary is atomic: require exact `gameId` through
  contracts/preload/main/Rust, validate that exact scheduled controlled-program
  game is the canonical due game, pass the selected ID from App, stop unresolved
  fallback, and introduce one pure readiness resolver consumed by the launch
  surface and Pregame Funnel. Completion, finalization, full-schedule redesign,
  statistics, relaunch, and Back restoration remain outside LOOP-002.
- Required acceptance matrix covers Home and Schedule future/due cases, all three
  modes on isolated saves, another-game-due, stale destination, and native
  wrong/future/final/unrelated rejection with zero session mutation. Required
  evidence remains R/A/C/M/F. No runtime proof exists yet, so LOOP-002 remains
  `IN_PROGRESS`; root is sole shared-surface integrator and must not edit during
  the next FND-006 evidence window.

### 2026-08-04 — FND-006 Game Plan/Rotation PASS and Settings branch retry

- Immutable retry:
  `artifacts/acceptance/FND-006/
  954784fa139e80bd945288a3c5c0a50248b91d6210781ba00eacb8546bf90641/
  diagnostic-20260804T123227039z/manifest.json`, SHA-256
  `e33262c87485bbb45c7e54d9e8db644ff1e66d1115360f4cd9d4473a8fedb2b1`.
  Producer and root active plain-Node-26 strict validation return exit zero /
  `QEV_ACCEPTED`. Source/build/evidence/package identities are `e5986484…` /
  `ed83efae…` / `954784fa…` / `253c2d03…`; the run contains 127 files / about
  276 MiB.
- Game Plan Reset passes Deliberate plus relaunch; Game Plan Save passes Fast plus
  relaunch. Rotation Increase and Save both repeat their prior PASS. Together with
  the accepted checkpoint's Rotation Undo/Reset, six functional lifecycle actions
  now pass.
- Settings creates backup 1, Verify succeeds, and Preview is visibly clicked. The
  harness then expects only the valid `already matches` branch, while the product
  returns the other documented valid branch: `Restore preview for backup 1 is
  ready. No data was changed.` It stops before Restore. This is a harness branch
  omission, not a product conclusion; console/page/request totals remain zero.
- Scenario/harness/test SHAs are `bab67dd0…` / `6ddcc3a3…` / `35172076…`.
  All 12 owned PIDs exit zero; ports 63003, 63020, 63025, 63059, 63111, 63123,
  63129, 63149, 63157, 63223, 63248, and 63340 are closed. Scratch moved
  recoverably to `~/.Trash/cbb-fnd006-diagnostic-20260804T123227039z-tcnGaY`.
- Exact next patch accepts either documented preview branch while retaining the
  `Read-only preview complete` and identical-tree-hash assertions, then proves
  save Fast -> safe Restore dialog -> Deliberate -> relaunch. FND-006 remains
  `IN_PROGRESS`.

### 2026-08-04 — FND-006 preview-state matcher invalidation

- Immutable preview retry:
  `artifacts/acceptance/FND-006/
  4209eadd4f6fdced00c276820c062eb0197d2549e24e4ab9809a9b5184ad904f/
  diagnostic-20260804T123722905z/manifest.json`, SHA-256
  `f392e38e3272ce77fc1ed21f8c609b67a434b5f0cf6170c9a23861cae39db020`.
  Producer plain-Node-26 validation passed at seal with source/build/evidence/
  package `c03f10d9…` / `07d86052…` / `4209eadd…` / `253c2d03…`.
- Game Plan Reset/Save and Rotation Increase/Save remain PASS. Settings Create,
  Verify, and the Preview click pass; the harness again times out only while
  matching a source-branch notice before Restore. Console/page/request totals
  are zero. All 12 PIDs exit zero and ports 63532, 63548, 63555, 63561, 63617,
  63646, 63653, 63662, 63670, 63676, 63733, and 63849 are closed. Scratch moved
  recoverably to `~/.Trash/cbb-fnd006-diagnostic-20260804T123722905z-Bg6ZI2`.
- Immediately after handoff, the owner applied only the announced matcher patch:
  require `Read-only preview complete`, capture surrounding text diagnostically,
  and retain identical-tree-hash proof. Harness SHA changed `b986fab4…` to
  `a635978c…`; scenario/test remain `bab67dd0…` / `35172076…`. No runtime launched.
  Root therefore correctly observes `QEV_FINGERPRINT_MISMATCH` /
  `QEV_EVIDENCE_STALE`; the manifest is immutable historical evidence, not the
  current checkpoint.
- The declared pre-ledger post-seal source is `b25884e4…`. Exact next action is a
  new immutable run on the combined post-ledger source, then safe Restore ->
  Deliberate -> relaunch. FND-006 remains `IN_PROGRESS`.

### 2026-08-04 — FND-006 candidate real Settings Preview failure

- Current immutable diagnostic:
  `artifacts/acceptance/FND-006/
  cb2930194d0c870e7fe4c94ee6230f6c2633f74a2bb3d0dbb33ff9aefd515647/
  diagnostic-20260804T124253342z/manifest.json`, SHA-256
  `48824d8af046dff083466820b280aa113fa58778018ee3546bb139300694237d`.
  Producer and root active plain-Node-26 strict validation return exit zero /
  `QEV_ACCEPTED`. Source/build/evidence/package identities are `1a572ac8…` /
  `ae29a131…` / `cb293019…` / `253c2d03…`; the run contains 127 files / about
  276 MiB.
- Game Plan Reset/Save and Rotation Increase/Save remain PASS. Settings Create
  and Verify pass and the visible Preview control is clicked. With the harness
  now gated only on the unambiguous `Read-only preview complete` state, that
  state never renders within 60 seconds; Restore/relaunch are not reached. This
  is a candidate product Settings Preview failure rather than a locator/message
  branch failure. Console/page/request totals remain zero.
- Scenario/harness/test SHAs are `bab67dd0…` / `a635978c…` / `35172076…`.
  All 12 owned PIDs exit zero and ports 64051, 64134, 64140, 64149, 64156,
  64166, 64177, 64236, 64263, 64277, 64284, and 64387 are closed. Scratch moved
  recoverably to `~/.Trash/cbb-fnd006-diagnostic-20260804T124253342z-Tp3frL`.
- Exact next diagnostic races the documented success state against visible
  fallback `A restore preview could not be prepared for backup 1.` and captures
  the owning region/body text immediately. It may not bypass the failed preview
  or force Restore. FND-006 remains `IN_PROGRESS`.

### 2026-08-04 — FND-006 Settings Preview product failure confirmed

- Current immutable diagnostic:
  `artifacts/acceptance/FND-006/
  35d0ae0fe1f9a73a667d50cc51751f592ade7a63882fb6bab623c13d6f432a65/
  diagnostic-20260804T124817335z/manifest.json`, SHA-256
  `7905a487248dde1d644c5eeb88c8904eeb0c734ea683cae193c0be914486b641`.
  Producer and root active plain-Node-26 strict validation return exit zero /
  `QEV_ACCEPTED`. Source/build/evidence/package identities are `fa37d6bf…` /
  `789f9a09…` / `35d0ae0f…` / `253c2d03…`; the run contains 127 files / about
  276 MiB and binds current accepted FND-002/FND-004 dependencies.
- The Settings lane creates backup 1 and enables all three controls. Verify passes
  with visible `Verified now`. Preview is visible, enabled, and clicked. The
  outcome race records `visible-preview-failure`, and the main workspace renders
  `Action not completed — A restore preview could not be prepared for backup 1.`
  Restore is not bypassed or reached. Immediate main/owning-region text is stored
  in `isolated-lifecycle-results.json`.
- The active save/backup tree remains byte-identical across the failed read-only
  preview boundary (`be0d0f64…`), so the safety invariant holds. Console, page,
  request, response, and crash arrays are empty. Game Plan Reset/Save and Rotation
  Increase/Save remain PASS in the same run.
- Scenario/harness/test SHAs are `bab67dd0…` / `6d3720cb…` / `35172076…`.
  All 12 PIDs exit zero and ports 64647, 64665, 64671, 64680, 64724, 64754,
  64770, 64779, 64791, 64797, 64854, and 64879 are closed. Scratch moved
  recoverably to `~/.Trash/cbb-fnd006-diagnostic-20260804T124817335z-J5IgU8`.
- This is now a product defect requiring root integration ownership, not another
  permissive harness matcher. FND-006 stays `IN_PROGRESS`; its source and broader
  control sweep pause while root traces the recovery preview boundary. After a
  fix, Preview -> safe Restore -> Deliberate -> relaunch must rerun on a rebuilt
  current package with independent review.

### 2026-08-04 — Settings Preview native boundary diagnosis

- `/root/settings_preview_diagnosis` completed a no-write/no-runtime audit of the
  immutable `7905a487…` run and the renderer -> preload -> main -> utility ->
  native -> storage path. Backup identity, application/database paths, request
  schema, catalog lookup, interrupted cleanup, and harness location are ruled out:
  Create/List/Scan/Verify all use the same root and Verify passes backup 1.
- The first failing boundary is native `StorageCommand::PreviewSaveRestore` using
  mutation-oriented `StorageCoordinator::preview_restore()`. That API requires a
  closed, sidecar-free target before creating a `RestorePlan`. If a managed lease
  remains it returns `save-open`; otherwise the captured zero-byte WAL plus SHM
  pair guarantees `restore-blocked`. Utility/main/preload preserve the stable code,
  but renderer `recoveryErrorMessage()` deliberately discards it and shows the
  evidenced generic fallback.
- The safe fix must not relax mutation `preview_restore()` or delete arbitrary
  sidecars. Read-only Preview gets a separate projection that verifies the backup,
  reads the current SQLite/WAL authority, compares authoritative rather than
  physical file digests, remains byte-for-byte non-mutating, and fails closed on
  future schema. Missing/corrupt targets remain recoverable preview cases.
- Confirmed Restore becomes one atomic coordinator session holding an exclusive
  managed lease continuously across cleanup, plan creation, source/target CAS,
  staging, rollback, and final verification. It may remove only the exact app-owned
  regular-file quiescent pair: zero-byte WAL plus SHM. A non-empty/live WAL,
  symlink/foreign sidecar, competing lease, future schema, or pending recovery
  artifact remains blocked. This preserves the existing live-future-WAL, open
  target, CAS, and rollback protections.
- Renderer follow-up should translate stable `save-open`, `restore-blocked`,
  `future-schema`, and `backup-invalid` codes into safe actionable copy instead of
  discarding all boundary errors, while confirmation remains explicit. Root is the
  sole product/persistence integrator. FND-006 remains paused/read-only until the
  rebuilt package is ready for the exact Preview -> Restore -> Deliberate ->
  relaunch rerun.

### 2026-08-04 — FND-006 Settings Preview storage fix reaches package review

- Root implemented the bounded storage correction in
  `crates/sim-storage/src/storage.rs`, `crates/sim-storage/src/lib.rs`,
  `crates/sim-storage/tests/storage_recovery.rs`, and
  `crates/sim-bindings/src/backup.rs`. Read-only Preview verifies an isolated
  main/WAL snapshot, fingerprints the real main/WAL/SHM files before and after,
  removes its exact app-owned temporary artifacts on every return path, compares
  authoritative digests, and fails closed if the source changes or contains a
  future schema. It no longer opens or rewrites the live target SHM.
- Confirmed Restore now verifies and executes under one continuous exclusive
  coordinator lease. It removes only an exact regular-file zero-byte WAL plus SHM
  pair; non-empty WAL, missing/mismatched/foreign sidecars, competing leases,
  future schema, pending cleanup, CAS change, and rollback guards remain strict.
  The older mutation `preview_restore()` and plan/execute APIs retain their
  sidecar-free precondition.
- Focused evidence is green: `cargo test -p sim-storage --test storage_recovery`
  passes 19/19 and `cargo test -p sim-bindings backup::tests` passes 9/9. The
  exact binding regression proves database, zero-byte WAL, and 32-KiB SHM bytes
  are identical across visible Preview, then the confirmed restore removes only
  the quiescent pair. Live non-empty WAL authority and future-schema rejection
  remain covered.
- Broad native implementation evidence is also green on this source:
  `cargo test -p sim-storage` passes 19/19; `cargo test -p sim-bindings` passes
  72, fails 0, and reports one explicitly ignored season-scale test after
  2,129.87 seconds. `cargo fmt --check`, strict no-dependency Clippy for all
  `sim-storage` targets, and strict no-dependency Clippy for the production
  `sim-bindings` library pass. Workspace/dependency-wide Clippy remains red on
  pre-existing `filter(...).next()` in `sim-postseason/src/archive.rs:873`; the
  all-target binding lint also finds pre-existing `array.iter().next()` in
  `sim-bindings/src/dynasty.rs:6995`. Neither unrelated domain was edited.
- Current implementation SHAs are storage `5cde5030…`, storage export
  `0fa7adb1…`, recovery tests `47df5675…`, and native backup boundary
  `cd2b4db2…`. This is implementation evidence only. FND-006 remains
  `IN_PROGRESS`; exact next action is a fresh packaged build followed by the
  unchanged Preview -> Restore -> Deliberate -> relaunch scenario and an
  independent review on one fingerprint. No current evidence ledger entry is
  accepted yet.

### 2026-08-04 — FND-006 fresh-package cold-route preflight failure

- `npm run package:dir` completed successfully from the frozen storage fix and
  produced `apps/desktop/release/mac-arm64/cbb-dynasty.app` with newly compiled
  release native code, rebuilt renderer/electron assets, and verified package
  inputs. The unchanged FND-006 harness then made two isolated attempts under
  evidence fingerprint `c7c5f72b…`: `diagnostic-20260804T141716948z` and
  `diagnostic-20260804T141906576z`.
- Both attempts fail before Settings at the exact Recruiting explicit-binding
  preflight. The harness waits a fixed 900 ms, the legitimate cold route still
  renders `Loading recruiting`, and `Search prospects` count is zero. A
  read-only diagnosis on the second scratch records count zero at 0.9 and 3.0
  seconds, then count one at 10.0 seconds. Console, page, and request failures
  are zero; all attempt processes and ports exited/closed.
- The two incomplete attempt directories are preserved and were not overwritten.
  No manifest was sealed because the producer assertion occurs before its
  finalization path; this is an evidence-harness defect, not acceptance evidence
  and not a Settings result. Root authorizes only a dedicated-harness semantic
  readiness wait for the real Recruiting loading state to resolve to populated
  content or an explicit error, while retaining the exact binding assertion and
  bounded timeout. No product, package, scenario acceptance, registry, or
  persistence change is authorized. After focused harness tests, rerun the same
  package and record both preserved preflight attempts in the resulting manifest.
  FND-006 remains `IN_PROGRESS`.

### 2026-08-04 — FND-006 storage lifecycle succeeds; evidence witnesses remain incomplete

- Current immutable diagnostic:
  `artifacts/acceptance/FND-006/
  3bd28c8921929aa8e92588077a028573eca0a6da21843f18d0710be438136a74/
  diagnostic-20260804T142439924z/manifest.json`, SHA-256
  `c5d9084076cb3245e656f1142284f6413ee940a4698481c5514115a96c809412`.
  Producer and root active plain-Node-26 strict validation return exit zero /
  `QEV_ACCEPTED`. Source/build/evidence/package identities are `336f2f15…` /
  `fef60b54…` / `3bd28c89…` / `bcd59769…`; the current run contains 127 files /
  about 276 MiB. Package path is
  `apps/desktop/release/mac-arm64/cbb-dynasty.app` (603 entries,
  330,870,631 bytes).
- The bounded Recruiting readiness repair changes only the dedicated harness and
  focused test (SHAs `1cf268f9…` / `8da711bc…`); the scenario remains unchanged
  at `bab67dd0…`. Node syntax, 12/12 focused tests, Prettier, and oxlint pass.
  Recruiting's exact binding now passes. The primary route sweep still captures
  Settings during a legitimate cold `loading` state after the generic 900-ms
  delay, so route acceptance remains FAIL until the same semantic readiness rule
  is applied to the route capture.
- The isolated Settings lifecycle proves the storage correction itself. Create
  and Verify pass. Preview renders `Read-only preview complete` and `This restore
  point already matches the active save.` The entire six-entry save/backup tree
  remains byte-identical across Preview (`6e78663b…` before and after), including
  the zero-byte WAL and 32-KiB SHM. The player visibly saves Fast, opens the safe
  restore confirmation, and first chooses the default-focused `Keep current save`.
- The second confirmation performs the real Restore: the post-operation database
  changes to `3ff115ce…`, the live WAL and SHM are removed, and the final tree has
  only the main database plus backup/catalog files. A complete process quit and
  relaunch retains the identical `3ff115ce…` database and visibly loads exact
  Deliberate tempo. This closes the original Settings Preview/Restore product
  defect on the bounded lane but does not complete FND-006.
- The lane times out waiting for the incidental exact toast `Backup 1 restored.
  The dynasty was reloaded.` before it captures the already-proved post-restore
  Deliberate state in the same process. Consequently `restored`,
  `afterRestoreGamePlan`, and `transitionSucceeded` remain unset/false even though
  the restore and relaunch witnesses are exact. The scenario's actual expected
  result is visible Deliberate replacement plus relaunch persistence, not that
  one toast string. Root authorizes a bounded semantic completion witness that
  waits for the restored route to become ready and asserts Deliberate in the
  current process, while still recording any success/warning notice and failing
  explicit restore errors. It may not use database mutation as a substitute for
  the visible assertion.
- Console, page, failed-request, error-response, and crash arrays are empty. All
  12 processes exit zero; ports 57410, 57479, 57490, 57502, 57532, 57553, 57568,
  57632, 57647, 57656, 57686, and 57838 are closed. Current and both prior
  preflight scratch roots moved recoverably to Trash; immutable artifact
  directories remain. FND-006 stays `IN_PROGRESS`: eight disabled controls lack
  reasons, 77 enabled actions remain unexercised, and 132 canonical targets plus
  31 duplicate groups still require adjudication and independent review.

### 2026-08-04 — FND-006 primary routes pass; Settings classifier fails strict ordering

- Latest immutable diagnostic:
  `artifacts/acceptance/FND-006/
  97e180e583cacb07ef8a1d134c1ff73a577ca375f9c653303e75d3499f55838e/
  diagnostic-20260804T144045332z/manifest.json`, SHA-256
  `fa0bebfdf93eee1bfc550140bf6a2424cb0e2729daa2ff9e150c47cc939725e8`.
  Producer and root active plain-Node-26 strict validation return exit zero /
  `QEV_ACCEPTED`. Source/build/evidence/package identities are `e2ce28ee…` /
  `fb567b18…` / `97e180e…` / unchanged `bcd59769…`.
- The semantic route wait now proves all 16 visible primary routes and all 13
  explicit bindings. Disabled-reason findings improve from eight to six because
  Settings backup controls are no longer misclassified while loading. Broad
  acceptance remains red: six disabled reasons, 77 enabled actions, 132 exact
  targets, and 31 duplicate groups still require work.
- The isolated Settings lane stops before Create completes because the new
  readiness classifier tests a transiently enabled `Create backup` control before
  testing explicit loading text. At 398 ms the page still visibly says `Loading
  backups and recovery status`, `Checking save integrity`, and `Loading your
  available restore points`; the classifier incorrectly returns `POPULATED`, then
  the exact backup-created notice times out. No Restore is attempted in this run.
- This is a strict harness ordering defect. Root authorizes only reordering the
  bounded classifier so explicit error/unavailable and explicit loading states
  take precedence; `POPULATED` requires the accepted control and absence of
  legitimate loading text. Scenario, product, package, timeout, exact control,
  and lifecycle expectations remain unchanged. Console/page/network/crash arrays
  are empty and all owned processes/ports are clean. FND-006 remains
  `IN_PROGRESS`.

### 2026-08-04 — FND-006 isolated Settings catalog failure confirmed

- Current immutable diagnostic:
  `artifacts/acceptance/FND-006/
  1c0a01181837483f76c27e6752167f62ce4c21f3558546e6d034548a56f2b7f1/
  diagnostic-20260804T144659220z/manifest.json`, SHA-256
  `9d226d8c493239da74a8d729601e40d367e788a28668f61a10216ff93799f431`.
  Producer and root active plain-Node-26 strict validation return exit zero /
  `QEV_ACCEPTED`. Source/build/evidence/package identities are `5a09d4d0…` /
  `70ef79e5…` / `1c0a0118…` / unchanged `bcd59769…`.
- The strict readiness classifier now behaves as specified. The main sweep proves
  all 16/16 primary destinations and 13/13 explicit bindings; its Settings route
  becomes healthy/populated at 1,382 ms. In the isolated Settings profile,
  readiness instead reaches `EXPLICIT_ERROR` at 516 ms with visible `Action not
  completed — The backup list could not be loaded.` The transiently visible and
  enabled Create control no longer overrides the error classification.
- This run does not reach Preview or Restore. Clicking Create after the already
  recorded route failure produces no `Backup N was created and is ready` notice
  and no backup. Console, page, failed-request, error-response, and crash arrays
  remain empty, so the failure is inside the renderer -> utility/native catalog
  boundary rather than browser/network transport. All owned processes and ports
  are clean.
- This is now a product/runtime diagnosis, not another readiness matcher change.
  Root pauses the FND-006 producer and assigns a no-write trace of
  `listSaveBackups` plus `scanSaveRecovery` under the isolated profile, including
  application/save root creation, copied fixture sidecars, utility serialization,
  native stable error code, and any first-launch race. No retry is authorized
  until the first failing boundary and bounded fix/test plan are recorded.
  FND-006 remains `IN_PROGRESS`.
- Pause audit confirms no owned packaged process remains. Ports 59740, 59802,
  59813, 59852, 59864, 59924, 59933, 59948, 59962, 59994, 60006, and 60155
  are closed. The exact failed scratch and its preceding classifier scratch are
  intentionally preserved, not trashed, at
  `/private/var/folders/ty/4gtshgnj5452rntj36wbmskw0000gn/T/
  cbb-fnd006-diagnostic-20260804T144659220z-EdKCTn` and sibling
  `cbb-fnd006-diagnostic-20260804T144045332z-iZxNoX` for the read-only product
  diagnosis.

### 2026-08-04 — FND-006 isolated Settings `save-open` diagnosis

- `/root/settings_preview_diagnosis` completed the no-source-write trace against
  the exact current package and preserved profiles. The empty backups directory
  and absent `backup-catalog.json` are valid; `BackupCatalog::load()` returns the
  default catalog on `NotFound`. The isolated harness copies only the decoded
  main SQLite fixture, not fixture WAL/SHM members. Runtime sidecars are removed
  on clean process exit.
- Exact first failure is `scanSaveRecovery`, not `listSaveBackups`. A disposable
  same-package probe records List fulfilled, Scan rejected after 534 ms with
  stable `SimulationBoundaryError` code `save-open`, `retryable: true`, and safe
  message `Close the active save before restoring a backup`. Immediate Create
  rejects with the same code and creates no backup.
- The internal path is `loadCatalogData()` concurrent List/Scan -> native
  `scan_recovery()` -> `plan_restore_cleanup()` -> `ensure_target_not_open()` ->
  `StorageError::RestoreTargetOpen` -> stable `save-open`. Create reaches the same
  gate through `ensure_clean()`. Utility/main/preload preserve the error envelope;
  renderer currently discards it and shows the misleading generic backup-list
  fallback.
- Main Settings opens fifteenth, after hydration leases settle. The isolated lane
  opens immediately after dashboard readiness while roster, programs, league,
  postseason, operations, statistics, economy, and sometimes league-memory
  commands still hold process-wide shared `DatabaseLease`s. Message ports and
  N-API tasks are independent; neither request-ID tracking nor the renderer
  operation gate globally serializes those native commands. Startup recovery scan
  already finishes before window creation and is not the overlap.
- A second disposable probe retries only retryable `save-open` every 250 ms:
  attempts at 459 and 713 ms reject safely, Scan succeeds at 1,603 ms with valid
  primary status, and immediate Create then writes backup 1 plus its catalog.
  This supports a bounded product retry and rules out rerun-only acceptance,
  corrupt catalog, copied WAL/SHM, operation-lock try failure, utility exit,
  browser/network error, or weakening storage lease safety.
- Root's narrow integration is a bounded backoff only when code is `save-open`
  and the envelope is retryable, applied to initial/manual recovery scan and
  Create before mutation begins. Retry must honor the current operation ticket
  and unmount/stale invalidation; exhausted attempts show safe actionable copy.
  No arbitrary retry, lease removal, global utility serialization, or harness-only
  delay is allowed. Native lease tests and renderer fake-timer tests must cover
  success after lease release, no mutation while blocked, non-retryable errors,
  retry cap, cancellation, and detail redaction.
- No repository file changed during diagnosis. Disposable probe roots
  `cbb-fnd006-codeprobe-lIAnMX` and `cbb-fnd006-retryprobe-pqo1pG` remain in the
  system temporary directory; ports 61315, 61376, and 61484 are closed and no
  probe process remains. FND-006 stays `IN_PROGRESS`; after root implementation
  and focused gates, build a fresh package and repeat multiple cold isolated
  Settings lifecycles before broader coverage and independent review.

### 2026-08-04 — FND-006 bounded `save-open` retry implementation

- Root implemented the recovery-specific bounded backoff in
  `apps/desktop/src/renderer/recovery-settings-view.tsx` with focused renderer
  tests and one native lease regression in `crates/sim-bindings/src/backup.rs`.
  Only a frozen boundary object with code `save-open` and
  `envelope.retryable === true` receives 250/500/1,000-ms retries. Other errors
  fail immediately, the fourth safe rejection exhausts the cap, and a stale or
  unmounted operation ticket prevents another API attempt.
- Initial/manual catalog scans, pre-mutation Create, catalog refresh after Create,
  and catalog refresh after confirmed Restore use the bounded helper. Each retry
  generates a fresh request ID. The existing operation gate remains the authority
  for UI serialization and stale-result suppression. Exhaustion shows safe
  actionable copy: `Save activity is still finishing. Wait a moment, then try
  again.` Arbitrary renderer/native/filesystem details remain redacted.
- Storage safety is unchanged. The new native test holds a real shared
  `DatabaseLease`, proves List succeeds, Scan and Create return `save-open`, the
  database bytes and empty backup directory remain unchanged, then drops the
  lease and proves Scan valid plus Create backup 1. The complete native backup
  boundary suite passes 10/10 in 438.59 seconds.
- Focused gates pass: desktop renderer/electron typecheck, 15/15 recovery tests,
  Prettier, focused oxlint with warnings denied, Rust formatting, and the new
  native lease test. An accidental full desktop invocation passes 366/367; its
  only failure is the pre-existing `renderer-entry-source.test.ts` expectation
  that `resumeLiveGameSession` be present in the browser preview bridge, outside
  this recovery change. It remains an unrelated open gate and was not edited.
- Current SHAs are renderer `75fd899a…`, renderer tests `4b4a602b…`, native
  boundary/test `b6cafa7c…`, and unchanged FND-006 harness `6124cf0a…`.
  FND-006 remains `IN_PROGRESS`; this is implementation evidence only. Exact
  next action is a fresh package build from this source, then multiple cold
  isolated Settings lifecycles on the new package before any broader audit or
  independent review.

### 2026-08-04 — FND-006 cold run proves retry; exposes post-restore stale strategy state

- Fresh package `apps/desktop/release/mac-arm64/cbb-dynasty.app` built successfully
  from the bounded retry source. Current immutable diagnostic:
  `artifacts/acceptance/FND-006/
  bb103f1e348c0ea0534e00e5a6b4b73418a81773ce8910e92c18745729b97fb1/
  diagnostic-20260804T153025579z/manifest.json`, SHA-256
  `a7e1d890bbd47b3a1496604c7f613d24f5fee23a96a58b7ad9d0bf6498fde9cb`.
  Producer and root active Node-26 strict validation return exit zero /
  `QEV_ACCEPTED`. Source/build/evidence/package identities are `35b94f9a…` /
  `58c233ba…` / `bb103f1e…` / `4b56c5ea…`; the package has 603 entries and
  330,871,401 bytes.
- The product retry closes its assigned first-launch race on this cold profile.
  Settings becomes populated at 1,880 ms. Create backup 1, Verify, read-only
  Preview with a byte-identical tree, visible Fast mutation, return to populated
  Settings at 1,409 ms, safe default-focused Keep current confirmation, and the
  second confirmed Restore all succeed. No restore error appears.
- A real current-process consistency defect remains. Visible Game Plan navigation
  after Restore is clicked and non-inert, but `[data-save-state=clean]` never
  appears within 60 seconds, so current-process Deliberate is not captured. Its
  `afterRestoreNavigation.afterDigest` is `187117ab…`, exactly the same as the
  pre-restore saved-Fast Game Plan digest in `returnToSettings.beforeDigest`.
  This proves stale renderer strategy state, not a slow locator.
- The database itself is correctly restored. After Restore and after a complete
  process quit/relaunch, database SHA is identical `eea02092…`; relaunch visibly
  loads exact clean Deliberate. Thus native persistence is correct while the
  current process fails to invalidate/rehydrate Game Plan state after replacement.
- All 16/16 primary routes, 13/13 explicit bindings, and the other four isolated
  lifecycle lanes pass. Browser console/page/network/crash arrays are empty and
  all 12 processes exit zero with ports closed. One process stderr records a
  `MaxListenersExceededWarning` for 11 `exit` listeners on `ForkUtilityProcess`;
  this is an additional runtime diagnostic, not counted as a browser-console
  failure, and remains open for ownership.
- The first cold run failed, so the instructed second run was not started. The
  127-file / about 277-MiB artifact is immutable. Scenario/harness/test remain
  `bab67dd0…` / `6124cf0a…` / `16fd1b9…`. No owned process remains; the exact
  scratch is preserved at
  `/private/var/folders/ty/4gtshgnj5452rntj36wbmskw0000gn/T/
  cbb-fnd006-diagnostic-20260804T153025579z-YmYLCw` for diagnosis.
- Root pauses FND-006 and assigns a read-only trace of restore completion through
  `hydrateDynasty`, route/effect dependencies, and `gamePlanRuntime` invalidation.
  No rerun is authorized until the stale state boundary and narrow fix/test plan
  are recorded. FND-006 remains `IN_PROGRESS`; broad inventory and independent
  review are still outstanding.

### 2026-08-04 — FND-006 post-restore renderer invalidation diagnosis

- `/root/settings_preview_diagnosis` inspected the current manifest and preserved
  scratch without writes or new runtime. Native restore and callback settlement
  are ruled out: the dialog closes only after native Restore plus
  `onRestoreComplete()`/catalog refresh settle, database bytes are correct, and
  relaunch loads the restored authority.
- Exact stale boundary is App cache invalidation. `confirmLatestRestore()` calls
  only generic `hydrateDynasty()`. That refreshes `dynastyRuntime` but never resets
  `gamePlanRuntime`, which still holds saved Fast. While hydration runs the route
  remains Settings, so the strategy load effect is inactive. Returning to Game
  Plan compares only program ID, season ID, and game ID; all are unchanged across
  this backup replacement, so the freshness guard suppresses
  `loadAuthoritativeGamePlan()` and renders the cached Fast state indefinitely.
- The bounded fix is replacement-specific: advance a Game Plan generation token
  and reset authoritative Game Plan runtime before restore hydration; ignore late
  pre-restore load/save completions; preserve `gamePlanScope` as a UI preference;
  after refreshed dashboard IDs arrive, ordinary route entry performs the next
  authoritative load. A direct loader from the old closure, removal of the
  freshness guard, extra delay, native restore change, or full window reload are
  rejected.
- Code audit identifies other whole-save cache risks not independently reproduced
  by this run: merge-style `dynastyRuntime` hydration can retain absent/rejected
  supporting fields; league-memory cache/pending results lack a replacement
  generation and restored revisions may move backward; analytics requests and
  completed live-game/preview source state can survive. Root records these as
  follow-up invalidation scope and will not silently claim them fixed by the
  Game Plan reproduction.
- The `MaxListenersExceededWarning` is non-causal but real: concurrent clients add
  per-request `once("exit")` listeners to one shared utility child. It requires
  centralized exit notification in a separate bounded task, not
  `setMaxListeners`. No listener leak caused an exit, rejection, or crash here.
- Required focused proof: unchanged identity still forces a second Game Plan load;
  refreshed identity uses refreshed IDs; late pre-restore load/save cannot
  repopulate stale authority; then a fresh package must prove current-process
  clean Deliberate and identical relaunch persistence. FND-006 remains
  `IN_PROGRESS`.

### 2026-08-04 — FND-006 Game Plan replacement invalidation implementation

- Root implemented the reproduced replacement-specific cache correction in
  `apps/desktop/src/renderer/App.tsx`. Restore completion now advances a Game
  Plan authority generation and resets only the authoritative Game Plan runtime
  to `idle` before dynasty hydration. The season-vs-matchup UI preference is
  preserved, and ordinary route entry performs the next authoritative load even
  when restored program, season, and game IDs are unchanged.
- Game Plan load, save, and clear completions capture the active generation and
  discard both success and failure results after a save replacement. Scope
  changes also advance the generation, preventing an older scope load from
  repopulating the current workspace. No delay, native restore change, window
  reload, or removal of the identity freshness guard was added.
- Focused implementation gates pass: `App.test.tsx` 28/28, Recovery/Settings
  neighbors 16/16, renderer and Electron typechecks, Prettier, and focused
  oxlint. The new unit contract proves a pending generation becomes stale after
  replacement and that the replacement state contains neither cached Game Plan
  authority nor a draft. Current SHAs are App `13b99ed4…` and App test
  `8489f9d4…`.
- This is implementation evidence only. The other unreproduced whole-save cache
  risks and the utility-process listener warning remain explicitly open.
  FND-006 stays `IN_PROGRESS`; exact next action is to build a fresh packaged app
  from this recorded source and run two cold isolated Settings lifecycles, then
  proceed to the broader inventory and independent review only if both pass.

### 2026-08-04 — FND-006 replacement-invalidation package frozen

- `npm run package:dir` passed from the recorded replacement-invalidation
  source after native release staging, production renderer/electron builds,
  package-input verification, signing, and repository quality validation.
  The frozen app is `apps/desktop/release/mac-arm64/cbb-dynasty.app`, tree SHA-256
  `d39540e76cb40d7cc85ab2cee9bf774c4139bc52108b6515bdf70e92c78e489d`,
  603 entries, and 330,871,807 bytes.
- Scenario, producer, and focused producer test remain unchanged at `bab67dd0…`,
  `6124cf0a…`, and `16fd1b9…`. Source and package are now frozen for the next
  evidence window. FND-006 stays `IN_PROGRESS`; exact next action is the first
  cold isolated Settings lifecycle on this package, followed by a second cold
  run only if the first passes.

### 2026-08-04 — FND-006 replacement lifecycle passes two cold producer runs

- `/root/fnd006_control_audit` completed two independent cold executions on the
  frozen package tree `d39540e7…`, source/build/evidence fingerprints
  `1a92ee07…` / `6bca6ab7…` / `8e59d285…`. The immutable manifests are
  `artifacts/acceptance/FND-006/8e59d285ae58ee567af9f486f02beeec7f639fa6e8fe3bbc5618510bb46a2072/
  diagnostic-20260804T155215643z/manifest.json` (SHA-256 `a8b9ea4c…`) and sibling
  `diagnostic-20260804T155547998z/manifest.json` (SHA-256 `ab9f6d1d…`). Producer
  and root strict Node-26 validation return exit zero / `QEV_ACCEPTED` for both.
- Both executions prove the exact replacement lifecycle: Settings reaches
  populated state; backup 1 Create and Verify pass; Preview is read-only and the
  save tree remains byte-identical; Fast is saved; Restore becomes enabled; the
  default-focused Keep current action preserves Fast; confirmed Restore reports
  `COMPLETED`; the same process immediately shows exact clean Deliberate; full
  quit/relaunch shows exact clean Deliberate with the same restored database SHA.
  The former 60-second stale Game Plan failure is not reproduced on either run.
- Each execution passes 16/16 primary routes, 13/13 explicit bindings, and all
  nine scoped lifecycle actions. Across both runs all 24 owned app processes exit
  zero without force, all 24 CDP ports close, and console/page/failed-request/
  error-response/crash findings are empty. Each Settings process still emits the
  separate non-fatal `MaxListenersExceededWarning`; no utility exit or request
  failure accompanies it. Successful scratch roots were moved recoverably to
  Trash; immutable evidence remains in the repository.
- These are producer runs, not independent acceptance, and both manifests
  correctly remain overall `FAIL`: six disabled controls still lack accepted
  reasons, 77 observed enabled actions remain unexercised, 351 inventory actions
  remain unobserved, and 132 canonical targets plus 31 duplicate groups lack
  final runtime adjudication. The first broad failure is
  `action.strategycommanddeck.button.reset-changes.1` at
  `disabled-control-visible-reason`.
- FND-006 remains `IN_PROGRESS`, not `PASS`. Exact next action is independent
  reproduction of the repaired lifecycle on this same frozen package, followed
  by bounded continuation of the remaining control/reason/canonical-target/
  duplicate-group adjudication.

### 2026-08-04 — FND-006 independent lifecycle review and source invalidation

- `/root/settings_preview_diagnosis` independently hash-checked both producer
  runs and reproduced the complete Settings replacement lifecycle through the
  same visible packaged controls on exact package tree `d39540e7…`. T3
  `preview_status` and `preview_open` both reported no automation host, so the
  packaged Electron application remained authoritative.
- Independent diagnostic
  `artifacts/acceptance/FND-006/9b7658deb0bbff108cebb88698707b7b07b1a658bf3e5261dbfb8f1409257b11/
  diagnostic-20260804T161253742z/manifest.json` (SHA-256 `425826bd…`) proves
  Settings populated in 2,064 ms; Create, Verify, read-only Preview, Fast save,
  safe-default Keep current, confirmed Restore, immediate same-process clean
  Deliberate, and full-relaunch clean Deliberate. Restored/relaunch databases
  are byte-identical at SHA-256 `be87b16d…`; all diagnostic arrays are empty;
  all 12 processes exit zero and all 12 ports close.
- The immutable independent-review manifest is
  `artifacts/acceptance/FND-006/bba68613ba01b67238e6673f322ab0500202c466ce64e690cb8dd18d6e9199cf/
  independent-review-20260804T161847Z/manifest.json` (SHA-256 `35c152c7…`). Its
  lifecycle verdict is PASS, but it is intentionally `HISTORICAL` and overall
  FAIL/IN_PROGRESS. Node-26 validation correctly reports
  `QEV_SCOPE_INVALIDATED`, `QEV_EVIDENCE_STALE`, and
  `QEV_FINGERPRINT_MISMATCH`, with no schema, path, package, or evidence-hash
  defect.
- Invalidation is real: after the independent runtime, external production/test
  changes appeared in App, Live Game, contracts, native live-game, and strict
  utility/fixture call sites. Neither root nor the reviewer authored, absorbed,
  reverted, rebuilt, or certified them. The tested package remains exact, so the
  lifecycle proof is retained as historical and cannot certify current source.
  The separate non-fatal utility `MaxListenersExceededWarning` remains open.
- FND-006 stays `IN_PROGRESS`. Updated orchestration policy now explicitly
  pauses exhaustive control adjudication while a dependency-ready P0 game-mode
  slice remains unproved. Resume the six missing disabled reasons and remaining
  inventory only after the P0 launch/completion slice is certified on a new
  fingerprint.

### 2026-08-04 — FND-006 six disabled-reason controls traced and paused

- `/root/fnd006_control_audit` traced all six execution-2 failures without
  launching the app or changing any file. All are valid transient predicates
  with already proved enablement and final interactions; the shared defect is
  missing control-associated explanation. Every runtime record has
  `disabledReason`, `ariaDescription`, `describedText`, and `title` unset.
- The two Game Plan controls are Reset changes and Save game plan in
  `game-plan-schemes-view.tsx`. The four Rotation controls are Undo, Reset, Save
  rotation, and the selected player's max-bound Increase in
  `rotation-management-workspace.tsx`. Nearby status or issue copy exists in
  several states but is not tied to the exact control with `aria-describedby`.
- The later implementation can remain two non-overlapping local waves: Game Plan
  source/test and Rotation source/a focused colocated test. No App, routing,
  persistence, shared command primitive, CSS, producer, or evidence change is
  required. Exact clean/saving/invalid/max-bound reasons plus visible
  transition-to-enabled and successful final interaction must be reverified on
  the eventual new package.
- Per the updated P0 priority, this wave is recorded but not started. FND-006
  remains `IN_PROGRESS`; its broad evidence is historical after the external
  exact-game source changes.

### 2026-08-04 — LOOP-002 interrupted external implementation audit opened

- After the FND-006 independent runtime, unowned external edits appeared in the
  exact file family identified by the prior LOOP-002 contract audit: App and
  Live Game renderer/test files, required start request contracts/tests, native
  live-game, and strict utility/canonical fixture/lifecycle/protocol call sites.
  Current source visibly adds required `gameId`, an exact selected-game resolver,
  no fallback for an unresolved explicit selection, an adjacent
  `aria-describedby` launch reason, and native due-game identity rejection.
- Root preserves these edits as interrupted work and retains sole LOOP-002
  integration ownership. No author or completed handoff is known; no current
  package or runtime evidence exists. LOOP-002 remains `IN_PROGRESS`.
- Exact next action is a read-only completeness audit followed by focused
  renderer, contract, strict utility-boundary, and native preflight tests. Only
  after the implementation is coherent and preflight green may root freeze one
  package and open LOOP-002 certification. The saved-dynasty Play P0 remains
  open.

### 2026-08-04 — LOOP-002 interrupted implementation gaps reproduced in audit

- `/root/loop002_contract_audit` completed a read-only audit while root ran
  focused preflight. The external slice is directionally coherent but incomplete.
  Required request `gameId`, exact renderer selection/no fallback, native due-ID
  comparison, and the adjacent described launch reason are present. Root's
  current focused results pass: contracts 26/26, renderer/main utility/lifecycle
  69/69, desktop renderer/electron typecheck, formatting, and the existing native
  resume/mismatch test 1/1 in 64.78 seconds.
- First concrete omitted call sites are
  `crates/sim-bindings/src/dynasty.rs` tests
  `explicit_current_season_history_projects_exact_controlled_schedule` and
  `terminal_advance_archives_postseason_and_reopens_in_year_two`; both still send
  start requests without newly required `gameId` and will fail at strict
  deserialization when run.
- The main utility result boundary checks request ID, mode, and controlled
  program but not returned `session.game.gameId === request.gameId`; add the
  equality guard plus a spoofed-result regression. `PregameFunnel` still uses
  unconditional calendar-gate copy that contradicts future-game state, so it
  must consume the same launch resolution or exact derived state. A connected
  ready `LiveGameSkeletonView` also needs to disable and explain Start when its
  handler is absent.
- Renderer gaps still require future/no-blocker, no-selection, integrated
  helper-to-view, and connected handlerless tests. Certification additionally
  needs visible Home and Schedule entry plus exact selected request/session
  identity; current evidence does not prove Schedule.
- Root explicitly resumes the interrupted slice as sole integrator. LOOP-002
  remains `IN_PROGRESS`; exact next action is the bounded repair above, followed
  by the complete focused preflight matrix and one disposable packaged runtime
  lane before any source freeze or acceptance manifest.

### 2026-08-04 — LOOP-002 exact-game contract focused preflight green

- Root completed the bounded repair as sole shared-file integrator. The main
  utility result boundary now rejects a returned session whose game ID differs
  from the requested exact game, with matching/spoofed regressions. The Live Game
  launch control cannot render enabled without its real start handler and always
  owns an adjacent described reason when unavailable. Pregame Funnel receives the
  same exact launch blocker, so scheduled and competing-due states no longer
  claim they are already at the calendar gate.
- Renderer contract coverage now includes due selection, later selection while
  another game is due, stale selection, future selection without a blocker, no
  selection, adjacent `aria-describedby`, handlerless connected state, and
  funnel consistency. No new decorative container, status color, or visual
  primitive was introduced.
- Native preflight proves later scheduled and unrelated requested IDs both return
  stable conflict and leave no live checkpoint, then the exact due ID starts.
  The two omitted dynasty call sites now carry exact regular-season and pending
  postseason IDs. Focused native results: mismatch/resume 1/1 in 32.78 s;
  current-season history 1/1 in 153.35 s; postseason/year-two 1/1 in 1,484.78 s.
- Remaining focused gates pass: contracts 26/26; App, Live Game, Pregame Funnel,
  utility protocol, and lifecycle 77/77; renderer/electron typecheck; Prettier,
  cargo fmt, and focused oxlint. Current root-repair SHAs are App `61c1272c…`,
  Live Game `3d4d8b99…`, Pregame Funnel `835868a3…`, utility protocol
  `6a6a1cf9…`, native live-game `32cd1cab…`, and dynasty `f203e3e0…`.
- LOOP-002 remains `IN_PROGRESS`; unit/native results do not certify user-visible
  Home/Schedule behavior. A bounded agent owns only new LOOP-002 scenario/harness
  files. Exact next action is review its contract tests, then build one disposable
  package and run the full Home/Schedule preflight matrix without creating an
  acceptance manifest.

### 2026-08-04 — LOOP-002 dedicated pregame harness handed off for root review

- `/root/loop002_contract_audit` added only the dedicated scenario, packaged
  Electron harness, and harness contract test. Their SHA-256 values are scenario
  `33451111…`, harness `74154e3c…`, and test `c1071eb7…`. The agent reports Node
  syntax, Prettier, focused Oxlint, and 10/10 harness contract tests passing. It
  launched no app or package, wrote no acceptance artifact, and left no owned
  process or debugging port.
- The packaged runtime matrix has five reachable visible-control cases: Home
  Instant, Schedule Watch, Home Live Coach, a future Home selection with an exact
  adjacent prerequisite, and a later Schedule selection while another matchup is
  due. Started cases require exact equality among the selected schedule-row ID,
  visible Start-button request ID, and returned scoreboard/session ID. Blocked
  cases require zero Start clicks, no session, and associated actionable copy.
- Stale-selection/no-fallback is explicitly A+M rather than packaged R. The
  destination is session-scoped and cannot honestly survive a full Electron quit;
  the harness neither injects browser storage nor mutates a live save. Its proof
  must be fingerprint-bound to the App contract tests and manual source review.
- Root added the minimal non-visual observability contract: the visible Start
  control exposes its selected `data-game-id`, and the live scoreboard exposes the
  returned session `data-game-id`. The focused Live Game test passes 12/12; the
  broader App/Live Game/Pregame Funnel/utility/lifecycle slice passes 77/77,
  contracts pass 55/55, desktop typecheck passes, and the touched TypeScript is
  formatted. This supersedes the prior abbreviated TypeScript hashes.
- LOOP-002 remains `IN_PROGRESS`. Exact next action is root review and independent
  execution of the harness contract suite, then one disposable packaged preflight
  in scratch. No certification directory or acceptance manifest may be created
  until that preflight is green.

### 2026-08-04 — LOOP-002 implementation moved to review after bounded packaged preflight

- Root independently reviewed the dedicated harness contract and reproduced its
  10/10 contract tests; syntax, Prettier, and focused Oxlint pass. The current
  scenario/harness hashes are `33451111…` and `ab398f3c…`.
- Current-source focused gates pass: contracts 26/26; App, Live Game, Pregame
  Funnel, utility protocol, and desktop lifecycle 77/77; contracts and desktop
  typecheck; and the 87-task quality validator. Earlier same-source native gates
  remain green, including exact due-ID start and wrong/future-ID rejection.
- One disposable release package was built and then reused unchanged for every
  harness correction. No acceptance directory or immutable retry manifest was
  created. The final bounded run at
  `apps/desktop/artifacts/verification/packaged-story-journey.json` (SHA-256
  `59761517…`) passed exact game `gam_00000002` from both Home and Schedule,
  Instant Start, final `77–47`, return to Schedule, and a full process relaunch
  with the same final and persisted database (`76887aee…`). App ASAR is
  `47b1cec9…`; native addon is `e3364211…`; code signature validation passed.
- This is preflight, not acceptance. Final non-visual observability source edits
  postdate the package, so the run is diagnostic rather than fingerprint-current
  certification. LOOP-002 moves to `IN_REVIEW`, not `PASS`. Exact next action is
  one frozen current-source build, the five reachable exact-game cases through
  the dedicated producer harness, and independent reproduction on that identical
  package. LOOP-003–LOOP-005 and the user-observed P0 remain open.

### 2026-08-04 — LOOP-002 dedicated disposable matrix PASS_CANDIDATE

- Root review found and repaired two harness-only defects before certification:
  failed CDP startup now terminates its owned process group and waits for port
  closure, and CLI option parsing now accepts its declared digest-bearing
  `--package-sha256` option. The first invocation stopped on that parser defect
  before Electron, a profile, a port, a result, or acceptance creation. Node
  syntax, Prettier, Oxlint, and the expanded 11/11 harness contracts pass.
- A separate disposable package under
  `/tmp/cbb-loop002-preflight-AqSdkXnh/package-output/mac-arm64/cbb-dynasty.app`
  hashes `3f6e9d2d…` across 270 files / 330,875,101 bytes. T3
  `preview_status` and `preview_open` again reported no automation host, so the
  packaged Electron/CDP lane remained authoritative.
- Scratch result
  `/tmp/cbb-loop002-preflight-AqSdkXnh/loop002-preflight-20260804t173236852z/
  preflight-summary.json` hashes `9a366095…` and reports `PASS_CANDIDATE` with
  release status `IN_PROGRESS`. Home Instant, Schedule Watch, and Home Live Coach
  each clicked Start exactly once and matched selected/request/session ID
  `gam_00000001`. Future Stone Falls and later Cedar Bend were visibly disabled
  with adjacent described exact reasons, zero clicks, and no session. The stale
  contract accepted its fingerprint-bound A+M proof.
- Every runtime case recorded zero console errors, page errors, failed requests,
  HTTP errors, and renderer crashes. All five Electron processes exited zero
  without force; ports 60405, 60500, 60513, 60572, and 60593 closed; no owned
  process remains. Chromium network/GPU shutdown lines remain preserved in stderr
  but did not surface as runtime C failures.
- Representative started and blocked screenshots were manually reviewed. The
  already-known Instant final right-side overlap is still visible and remains an
  open downstream visual defect; this run does not satisfy a visual release gate.
  LOOP-002 remains `IN_REVIEW`, not `PASS`.
- Exact next action is to make certification write a strict schema-v2 manifest
  plus immutable supporting files, run the one permitted broad suite, freeze the
  resulting source, build one content-addressed repository package, and run
  producer plus independent reviewer against those exact bytes.

### 2026-08-04 — LOOP-002 schema-v2 certification boundary handed off

- `/root/loop002_contract_audit` changed only the dedicated scenario, harness,
  and contract test. Current SHA-256 values are scenario `ebef0a6a…`, harness
  `eaadf95a…`, and test `821f64bd…`. Prettier, Node syntax, focused Oxlint, and
  12/12 harness tests pass. No Electron process, package, acceptance artifact, or
  debugging port was created.
- Certification now requires a repository-contained package, canonical
  `treeDigest` and `computeFingerprints`, and an immutable run path under the
  evidence fingerprint. It writes six supporting JSON files with exclusive
  creation, registers exact run-relative R/A/C/M/F hashes, carries the current
  LOOP-001 ledger dependency, exact LOOP-002 registry scope, package/output
  identity, zero-shortcut claims, and the documented non-P save placeholders.
- Synthetic producer and independent-review bundles both pass the real manifest
  validator with current-source override; every registered supporting file
  rehashes. The producer remains `IN_REVIEW` with no reviewer. Only a distinct
  reviewer run may produce `PASS`. The prior schema-v1 custom result and
  build-fingerprint directory layout are now explicit regression failures.
- LOOP-002 stays `IN_REVIEW`. Exact next action is root inspection and independent
  repetition of these contracts, followed by the one broad workspace/native gate.
  If green, root records it before freezing and building the single certification
  package.

### 2026-08-04 — LOOP-002 broad certification gate failed; returned to preflight

- The unpinned shell first refused the gate at `env:check` because it exposed
  Node 26.0.0/npm 11.12.1. No later step ran. Root selected the installed
  repository-pinned Node 24.18.0/npm 11.16.0 toolchain and started the one broad
  pass with `mise exec -- npm run verify`.
- The pinned pass is preserved in
  [the preflight broad-gate report](../artifacts/verification/loop002-broad-gate-20260804T185411Z.json).
  Environment, typecheck, and build passed. Lint, format, verification contracts,
  desktop tests, Rust, native-boundary, and utility-process failed. This is not
  an acceptance run; no certification package or acceptance manifest exists.
- Exact first failure clusters are: the `filter_next` Clippy error in postseason;
  deterministic application-brand/program-mark and native-boundary contract
  drift; Prettier drift; missing `resumeLiveGameSession` preview-bridge coverage;
  eight legacy `sim-world` migration failures around schema-history and the
  `live_game_session_checkpoint` table; native schema 21 versus stale expected
  20; and an Instant/Watch utility integration checkpoint conflict.
- The 54-minute Rust pass also separates the P0 implementation from the gate
  failures: exact live-game/dynasty lanes passed Instant/Watch digest equality,
  Live Coach validation, persisted Watch resume, controlled two-cycle
  reconciliation, current-season history, and the year-two transition.
- LOOP-002 returns from `IN_REVIEW` to `IN_PROGRESS`. Root will integrate three
  non-overlapping focused repair waves: persistence/migrations, deterministic
  generated artifacts and formatting, and desktop preview/utility boundary.
  Shared App/live-game launch integration remains root-owned. Only after focused
  green evidence may root decide whether to reopen the broad certification gate.

### 2026-08-04 — LOOP-002 deterministic/generated repair wave handed off

- `/root/fnd006_control_audit` changed only its assigned surfaces. The postseason
  Clippy failure is a mechanical `.filter(...).next()` to `.find(...)` repair
  (`archive.rs` SHA `3a899d49…`). The generated Linux 1024 icon is restored at
  exactly 26,156 bytes/SHA `fa5704ea…`, matching the unchanged manifest. The
  program-mark runtime test now expects the authoritative existing digest
  `9f33b823…`; all 364 assets and the unchanged generator/catalog agree.
- The agent formatted exactly 21 approved non-reserved paths. Focused
  `sim-postseason` Clippy passes; deterministic brand/program-mark tests pass
  5/5; `brand:verify` and `verify:program-marks` pass; and focused Prettier is
  green. No package, acceptance artifact, Electron process, or port was created.
- Its only remaining canonical format failure was the deliberately excluded
  utility integration fixture. That file belongs to the separate desktop wave
  and was subsequently formatted there. This handoff does not certify LOOP-002.

### 2026-08-04 — LOOP-002 desktop preview/utility repair wave handed off

- `/root/loop002_contract_audit` changed only
  `apps/desktop/dev-native-bridge.ts` (SHA `cb684e25…`) and
  `apps/desktop/src/main/utility-integration-fixture.ts` (SHA `b4d1804d…`). The
  dev bridge now maps the already-public `resumeLiveGameSession` method.
- The utility fixture no longer starts three same-game sessions concurrently
  against the intentional schema-21 singleton checkpoint. It completes/cancels
  Watch, runs Instant from the same unchanged exact game for digest comparison,
  and starts cleanup only on the next genuinely due exact game. The production
  CAS/checkpoint contract was not weakened. A masked fixture assertion now uses
  the authoritative Recruiting page limit of 20 rather than stale 50.
- Pinned focused results pass: renderer-entry 3/3; browser-preview plus entry
  6/6; Oxlint; Prettier on both owned files; and the full desktop utility-process
  integration including every later domain lane. Generated preflight bundles
  only were produced; all owned Electron PIDs exited and no port/process remains.
  LOOP-002 remains `IN_PROGRESS` pending the migration wave and root integration.

### 2026-08-04 — LOOP-002 persistence/native-boundary repair wave handed off

- `/root/settings_preview_diagnosis` reproduced the original migration subset at
  8 failures/6 passes. Six legacy downgrade fixtures retained schema-migration
  row 21 and its checkpoint table; the v14 fixture retained the table and caused
  a non-idempotent migration conflict; and the interrupted-v6 fixture dropped it
  twice. The native-boundary helper separately hard-coded schema 20.
- The seven assigned files now remove both schema-21 fixture state elements when
  constructing older saves, keep one v6 drop, require
  `live_game_session_checkpoint` for schema-21 backup verification, and expect
  migrations 1 through 21 at the native boundary. MIGRATION_21 itself remains
  untouched and fail-closed. A new negative Rust regression rejects a schema-21
  backup missing the checkpoint table, and a native test rejects schema 20.
- Final focused results: all 14 migration-matching `sim-world` tests pass in
  120.00s; the new missing-checkpoint-table regression passes; Rust format check
  passes; native-boundary unit tests pass 3/3; and `test:native-boundary` passes
  with SQLite close/reopen/WAL at schema 21 and migrations 1 through 21. No
  package, acceptance artifact, process, or port remains.
- All three repair waves are now handed off. LOOP-002 remains `IN_PROGRESS` while
  root reviews their exact changes, independently reruns the focused failed
  classes, and decides whether the broad certification gate may be reopened.

### 2026-08-04 — LOOP-002 root-integrated repair preflight green

- Root reviewed every semantic repair and independently reran the failed classes
  together under Node 24.18.0/npm 11.16.0/rustc 1.97.1. Canonical format passes;
  verification contracts pass 54/54; desktop tests pass 373/373 plus four native
  staging checks; the migration subset passes 14/14 in 113.95s; native boundary
  passes at WAL/schema 21/migrations 1 through 21; and the full utility process
  passes every domain lane including exact Instant/Watch equality and next-game
  cleanup.
- Full lint initially exposed one additional masked test-only Clippy issue in
  `crates/sim-bindings/src/dynasty.rs`: `.iter().next()` on an array. Root changed
  it mechanically to `.first()`; current file SHA is `e62c131c…`. Full workspace
  Clippy with `-D warnings` then passes. Three pre-existing non-failing Oxlint
  warnings remain recorded in the command output.
- No process or port remains. This focused result is development preflight only;
  it creates no acceptance manifest and does not move LOOP-002 to `IN_REVIEW` or
  `PASS`. Because every failed category is now narrowly green on the integrated
  source, root reopens one fresh broad-gate window. A red result returns to
  preflight; only a green result permits source freeze and the one certification
  package.

### 2026-08-04 — LOOP-002 reopened broad certification gate PASS

- The repaired integrated source passed the one reopened gate under the exact
  pinned toolchain. The immutable preflight summary is
  [here](../artifacts/verification/loop002-broad-gate-20260804T201600Z.json).
  All ten verifier steps pass: environment, lint, canonical format, typecheck,
  build, verification contracts, TypeScript tests, the Rust workspace,
  native-boundary smoke, and utility-process integration.
- Verification contracts pass 54/54. Contracts pass 55/55, data packs 31/31,
  desktop 373/373, and native staging 4/4. `sim-bindings` passes 73/73 with one
  intentional ignore; the year-two archive/reopen case passes in 2170.94s.
  `sim-world` passes 91/91 with four intentional ignores, including all eight
  formerly failing migrations and the new schema-21 backup regression.
- Native SQLite close/reopen passes at WAL/schema 21/migrations 1 through 21.
  The utility integration passes exact Instant/Watch equality, Instant
  persistence/reload, next-game cleanup, and every subsequent domain lane. No
  process or debugging port remains.
- This is still preflight, not acceptance. LOOP-002 returns to `IN_REVIEW`, not
  `PASS`. Root must now validate the recorded ledger, freeze source, build one
  fresh uniquely named repository-contained package, and reuse those exact bytes
  for producer and independent reviewer. Any source change after freeze ends the
  certification window.

### 2026-08-04 — LOOP-002 exact-game launch independently certified

- Root froze source fingerprint
  `d35b5888167c64b2f9db65172c4bb3498a2cfbf03416135486fe8c239d27b2d7`
  after the green broad gate and built exactly one uniquely named certification
  package. Its build fingerprint is `12ef8f0a…`; the package tree digest is
  `a0b393c8…`; and the evidence fingerprint is `a56d1acf…`.
- The strict schema-v2 producer manifest is
  [here](../artifacts/acceptance/LOOP-002/a56d1acfecbb7ec560ed140986b9197a7fd382ea513b3d6883b481f3de883d15/producer-certification-20260804t203200000z/manifest.json)
  with SHA-256 `b8b5b29f…`. Root revalidated it as `QEV_ACCEPTED`.
- Independent reviewer `/root/loop002_independent_review` reused the exact same
  package and fingerprints. Its PASS manifest is
  [here](../artifacts/acceptance/LOOP-002/a56d1acfecbb7ec560ed140986b9197a7fd382ea513b3d6883b481f3de883d15/independent-review-certification-20260804t203918051z/manifest.json)
  with SHA-256 `ba9ed7a3…`; root revalidated it as `QEV_ACCEPTED`.
- Through visible packaged controls, the reviewer reproduced Home Instant,
  Schedule Watch, and Home Live Coach starts. Each selected, requested, and
  returned `gam_00000001`, with exactly one Start click. Future and blocked
  selections showed their exact adjacent reasons and issued zero starts; the
  stale-selection A+M proof rejected fallback and preserved a working return
  path.
- Diagnostics recorded zero console, page, request, HTTP-response, or crash
  failures. All five Electron processes exited normally, their debugging ports
  closed, and no owned process or port remains. T3 preview status/open both
  reported that no automation host was available, so packaged Electron is the
  authoritative runtime surface for this run.
- LOOP-002 moves to `PASS` with evidence ledger entry
  `loop002-current-acceptance`. This is deliberately start-only: LOOP-003,
  LOOP-004, and LOOP-005 still must prove completion and persistence, and
  LOOP-006 still must prove atomic finalization. The broader P0 remains open.

### 2026-08-04 — LOOP-003 through LOOP-005 bounded audit wave opened

- With LOOP-002 independently `PASS`, Instant, Watch, and Live Coach are now
  dependency-ready. Root marked all three `IN_PROGRESS` before delegation.
- `/root/loop003_audit`, `/root/loop004_audit`, and `/root/loop005_audit` each
  own one read-only mode audit. They may inspect current source, tests, and
  historical evidence and run focused non-mutating checks, but may not edit
  source, status, shared routing, persistence, native finalization, or create
  acceptance artifacts.
- Root remains the sole integrator for shared `App.tsx`, global styles,
  persistence schema, calendar orchestration, and game finalization. The exact
  next action is to record all three structured handoffs, separate shared from
  mode-local defects, and assign a non-overlapping implementation wave.

### 2026-08-04 — LOOP-003 Instant read-only audit handed off

- `/root/loop003_audit` changed no files or artifacts. It inspected the current
  renderer, client/protocol, navigation, utility fixture, contracts, and native
  live-game boundary on source fingerprint `54134dac…`.
- First failing visible boundary: `Start Instant` returns an exact completed but
  unpersisted session, then requires a separate `Save final` click. Before that
  mutation the UI already says `Official result / Final saved to schedule`, even
  though no persisted analytics recap exists. This fails LOOP-003's stricter
  one-Play simulation/persistence/recap contract and is an honesty defect.
- Exact recap restoration is also incomplete: the finish path renders returned
  exact analytics in memory but does not rewrite the stored game destination
  from preview to recap. There is no synchronous single-flight guard; rapid
  repeated Start or Finish calls receive distinct request IDs, so a conflicting
  loser can overwrite the successful UI even though native persistence rejects
  a duplicate final.
- Focused renderer/protocol/navigation tests pass 48/48, and the exact native
  Instant/Watch digest test passes 1/1. These prove useful lower boundaries but
  do not prove the canonical visible flow. No process or port remains.
- Root now owns the bounded repair: one visible Instant Start must start, finish,
  persist, hydrate, store the exact recap destination, and show that recap under
  one synchronous action guard. The shared view must distinguish simulated
  unpersisted state from a saved final. Dedicated repeated-activation and
  before/after/relaunch harness proof is required before certification.

### 2026-08-04 — LOOP-004 Watch read-only audit handed off

- `/root/loop004_audit` changed no files or artifacts. Focused renderer and
  contract tests pass 13/13; native persisted-Watch restart/finalization passes
  1/1 in 34.01s. No owned process or port remains.
- Source wiring carries the exact Watch session and snapshot through four-batch
  segment reveals, native sim-to-final, atomic detailed-game persistence,
  dynasty hydration, and in-memory recap. No duplicate final path was found.
- First failing visible boundary is the first frame after Start: current evidence
  contains no visible `Reveal next segment`, state change, `Sim to final`, recap,
  or relaunch proof. That frame also renders Substitute, Change coverage, and
  Change tempo permanently disabled in Watch with no adjacent reason. Historical
  Watch captures show Home and the historical resolver used direct API calls, so
  they cannot satisfy R/P/V.
- The shared render-only busy state is not a synchronous single-flight guard.
  Rapid advance/finish calls can send distinct requests with the same snapshot;
  native CAS prevents duplicate persistence, but a later conflict can overwrite
  successful UI state.
- Root owns the mode-local view repair and shared action guard. A dedicated
  Watch scenario/harness must prove two visible monotonic segment advances,
  rapid activation safety, visible sim-to-final, exact recap/box score,
  Schedule final, full quit/relaunch persistence, diagnostics, and the required
  visual matrix before certification.

### 2026-08-04 — LOOP-005 Live Coach read-only audit handed off

- `/root/loop005_audit` changed no files or artifacts. Renderer/protocol tests
  pass 41/41; focused core Live Coach branch tests pass 2/2; focused native
  validation/resume tests pass 2/2. No owned process or port remains.
- The implementation exposes `Next checkpoint`, enables coaching decisions only
  at `awaitingCommand`, sends exact session/snapshot commands, renders returned
  lineup/strategy, and has deterministic core proof that a halftime command
  preserves revealed history while changing the future branch. Utility proof
  also reaches final persistence.
- The first unproved boundary is immediately after certified READY: no current
  visible-control run clicks Next checkpoint, observes the disabled-to-enabled
  transition, applies a tactic, captures its visible before/after state, compares
  subsequent play with an otherwise identical baseline, finishes, persists, or
  relaunches. R/P/C/V/F/M remain absent beyond Start.
- No shared product edit is assumed for this mode beyond the root-owned action
  guard. A dedicated two-clone baseline/tactical scenario and harness must prove
  checkpoint readiness, visible tactic change, unchanged revealed prefix,
  changed subsequent branch, exact final/recap, full relaunch persistence,
  diagnostics, and the required visual matrix before certification.

### 2026-08-04 — LOOP-003 dedicated harness implementation handed off

- `/root/loop003_audit` created only the new LOOP-003 scenario, packaged harness,
  and harness contract test. Their SHA-256 values are `89b3768a…`, `d9cce8c5…`,
  and `00e5b01c…` respectively.
- Focused harness contracts pass 12/12; Node syntax, JSON, Prettier, and the
  stopped-process golden logical witness also pass. No package, Electron app,
  acceptance run, or broad gate was started, and no process or port remains.
- The harness is fail-closed around one visible Instant activation, exact
  selected/request/session/analytics/scoreboard/stored-recap identity,
  start=finish=1, rapid-repeat rejection, no later error overwrite, result and
  record +1 exactly, full quit/relaunch persistence, Schedule-to-exact-recap,
  diagnostics, shortcuts, and process teardown.
- This is task-level implementation support, not runtime evidence. Root must
  inspect the three files against the integrated product attributes, rerun the
  contracts, and obtain a disposable packaged PASS_CANDIDATE before LOOP-003 can
  move to `IN_REVIEW`.

### 2026-08-04 — LOOP-005 dedicated harness implementation handed off

- `/root/loop005_audit` created only the new LOOP-005 scenario, packaged harness,
  and harness contract test. Their SHA-256 values are `cce22b64…`, `05b4d178…`,
  and `ad9ffde9…` respectively.
- Focused harness contracts pass 10/10; Node syntax, JSON, Oxlint, and Prettier
  checks pass. No package/app, acceptance artifact, or broad gate was started,
  and no owned process or port remains.
- The harness uses two isolated clones of the same due-game save and visible
  controls to compare an untouched baseline with a tactical branch. It requires
  exact checkpoint equivalence, disabled-to-enabled coaching controls, exact
  session/snapshot command witnesses, visible tempo change, immutable revealed
  prefix, changed later non-command play, exact final/box reconciliation,
  Schedule final, full quit/relaunch persistence, clean diagnostics, teardown,
  and the required viewport/zoom/state hooks.
- This is development preflight support only. Root must inspect the harness
  against the integrated observability attributes and run it on a fresh
  disposable package. LOOP-005 still has no task-level R/P/V/C/M evidence and
  remains `IN_PROGRESS`.

### 2026-08-04 — LOOP-004 dedicated harness implementation handed off

- `/root/loop004_audit` created only the new LOOP-004 scenario, packaged harness,
  and harness contract test. Their SHA-256 values are `2b55edde…`, `fd0fbe2e…`,
  and `096736a3…` respectively.
- Focused harness contracts, including reserved schema-v2 AJV validation, pass
  12/12. Node syntax, Oxlint, Prettier, and the focused diff check pass. No
  package/app, acceptance artifact, broad gate, process, or port was created.
- The harness requires exact Home/Schedule/Start/session/final/reopen/relaunch
  identity; normal and rapid visible segment activation with the same single
  possession-batch delta; monotonic clock/score/possession/log state; no Watch
  coaching controls; visible sim/save/final/box score; stopped-process
  before/after/relaunch persistence; diagnostics; teardown; and 80 required
  viewport/zoom/state captures with non-self review hooks.
- This is development preflight support only. Root must inspect the harness
  against the integrated Watch controls and action guard, rerun focused checks,
  and execute a disposable full-matrix packaged preflight before certification.
  LOOP-004 remains `IN_PROGRESS`.

### 2026-08-04 — LOOP-003 through LOOP-005 root integration focused green

- Root integrated one shared live-game action gate plus the mode-state repair.
  One visible Instant Start now starts, auto-finishes, atomically persists,
  stores the exact recap destination before hydration, and renders the exact
  returned recap. Watch no longer renders inapplicable coaching controls.
  Unpersisted simulated finals no longer claim to be official saved results.
- Start, advance, tactic, finish, and close mutations use one synchronous gate,
  so a second rapid activation never reaches a concurrent boundary call. The
  authoritative root now exposes assertion-only request counts, exact session
  and analytics game IDs, stored recap identity, session/snapshot, command count,
  and revealed-event count. Harness clicks still use accessible visible names.
- Shared file SHA-256 values are: `App.tsx` `e7dbdb2e…`,
  `live-game-view.tsx` `10ae93a7…`, its test `962d7bf4…`, action gate
  `cb385d35…`, and its test `5398e636…`.
- Root reviewed and reran all three task-local harness suites: 34/34 pass. The
  combined renderer/action-gate/App/utility slice passes 74/74. Desktop
  typecheck, focused lint, format, and canonical registry validation pass; the
  registry remains `QEV_ACCEPTED`. No process or port remains.
- This is integrated development preflight, not R/P/V evidence. All three tasks
  remain `IN_PROGRESS`. Root's exact next action is one fresh disposable package
  reused by the Instant, Watch, and Live Coach preflight harnesses. Certification
  cannot begin until those real-runtime results and required manual visuals are
  reviewed.

### 2026-08-04 — LOOP-003/004/005 shared mode-view repair handed off

- `/root/mode_view_impl` changed only
  `apps/desktop/src/renderer/live-game-view.tsx` (SHA-256 `10ae93a7…`) and
  `apps/desktop/src/renderer/live-game-view.test.tsx` (`962d7bf4…`). Root
  confirmed the reported hashes and preserved the existing App action-gate API.
- Saved/result presentation now derives only from authoritative analytics or
  `session.persisted`; misleading success message text cannot label an
  unpersisted Instant result as saved. Watch keeps Substitute, Change coverage,
  and Change tempo visibly disabled with one adjacent described reason naming
  the working Cancel -> Live Coach -> Start path. Live Coach decision controls
  retain their checkpoint transition, and busy runtime disables all six live
  mutations with one `aria-busy`/status signal.
- Producer-focused checks pass: Live Game plus command-state tests 21/21,
  desktop typecheck, focused Oxlint, and Prettier. All commands exited; no owned
  process, port, package, acceptance artifact, or broad gate remains.
- This is a structured implementation handoff, not acceptance. LOOP-003,
  LOOP-004, and LOOP-005 remain `IN_PROGRESS`. Exact next action is root review
  with the App integrator and combined disposable harness, followed only by the
  smallest packaged completion/relaunch preflight on the integrated source.

### 2026-08-04 — LOOP-003/004/005 shared App orchestration repair handed off

- `/root/mode_app_integrator` preserved the external App baseline and changed
  only `apps/desktop/src/renderer/App.tsx` (SHA-256 `19e95dd4…`) and
  `apps/desktop/src/renderer/App.test.tsx` (`822ce940…`). Root confirmed both
  reported hashes; no concurrent App writer remained during the final patch.
- The tested coordinator requires exact start/session/final analytics identity,
  awaits Instant finish and atomic persistence, publishes the exact recap,
  performs authoritative hydration, and closes the live session only after
  hydration succeeds. One synchronous ref gate spans Instant Start through that
  sequence; Watch and Live Coach retain the same guarded advance, command, and
  finalization boundaries.
- Producer-focused checks pass: App tests 36/36, desktop renderer and Electron
  typecheck, focused Oxlint, and Prettier. An initial local typing defect was
  corrected before the final green rerun. All commands exited; no process, port,
  package, runtime artifact, acceptance artifact, or broad gate remains.
- This is a structured implementation handoff, not acceptance. LOOP-003,
  LOOP-004, and LOOP-005 remain `IN_PROGRESS`. Exact next action is root review
  with the mode-view bytes and combined harness contracts, then one disposable
  integrated completion/relaunch preflight before any certification decision.

### 2026-08-04 — LOOP-003/004/005 combined disposable coordinator handed off

- `/root/loop_completion_harness` added only the combined scenario
  `quality/scenarios/loop003-005-combined-completion-preflight.json` (SHA-256
  `53332884…`), coordinator
  `tools/verification/loop003-005-packaged-completion-preflight.mjs`
  (`f3d876c1…`), and contract test (`88241077…`). Root confirmed the hashes and
  independently reproduced 13/13 contract tests.
- The coordinator accepts one supplied package/digest and schedules isolated
  Instant, Watch, and Live Coach lanes concurrently. It fail-closes package
  build/copy churn, identity drift, direct shortcuts, missing downstream season
  witnesses, rapid duplicate mutations, Watch monotonicity/sim-to-final gaps,
  unmatched Live Coach baseline/tactical branches, dirty diagnostics, incomplete
  teardown, and automated screenshots impersonating manual V/M acceptance.
- Producer checks pass: 13/13 contract tests, Node syntax, JSON parsing, focused
  Oxlint, and Prettier. No Electron/package run, acceptance artifact, process, or
  port was created.
- This is development preflight support, not acceptance. LOOP-003, LOOP-004,
  and LOOP-005 remain `IN_PROGRESS`. First internal dependency is a normalized
  `combinedCompletionContract` emitted by each existing per-mode harness. Exact
  next action is that bounded adapter plus per-mode contract reruns before one
  integrated package is considered.

### 2026-08-04 — Thermal-pressure pause during combined harness adapter

- Host A reported macOS critical thermal pressure. Root immediately stopped
  launching checks and interrupted `/root/loop_completion_harness`; no cbb-game
  test, build, package, Electron, Rust, child-agent process, or debugging port
  remains. Unrelated services were not touched.
- The interrupted agent had partial unreviewed edits in the existing LOOP-003,
  LOOP-004, and LOOP-005 harness/test files to emit the normalized
  `combinedCompletionContract`. No runtime, package, or acceptance artifact was
  created by that adapter turn, and its post-edit contract matrix was not yet
  reported. Preserve these bytes for resume; do not infer green status.
- LOOP-003, LOOP-004, and LOOP-005 remain `IN_PROGRESS` under root ownership.
  Exact next action after sustained nominal thermal pressure is one
  low-concurrency review of the partial harness adapter followed by its focused
  contract tests. Do not resume parallel work or package/runtime lanes during
  the cooldown.

### 2026-08-04 — LOOP-003/004/005 shared disposable package prepared

- Root built once and preserved one disposable package for the three isolated
  completion preflights:
  `apps/desktop/release/loop345-670d8348db9d8bfd-preflight-20260804T213000Z/mac-arm64/cbb-dynasty.app`.
  Its task-harness package digest is
  `07b515f26ac65f3e15855db2d329b9c34be24109508fdb24dabb9143f6f22a41`
  (603 entries, 330,877,825 bytes). The generic registry tree algorithm reports
  `dc4df23afd3f1c5f38236983f1dfde2a42c8d97bfae2d6f7da7a003fc9a289d2`
  (593 entries, 331,892,538 bytes); those algorithms are not interchangeable.
- Build, release-native input, brand, and program-mark checks passed. The
  integrated source registry fingerprint is `670d8348…` (997 files), while the
  per-mode harness's independently declared algorithm reports `47890756…`.
  Both algorithms and their scopes are retained rather than equated.
- The first LOOP-003 and LOOP-004 operator calls supplied the generic `dc4d…`
  digest to a harness requiring `07b5…`. Both failed closed before Electron,
  created no product-runtime evidence, and left no process or port.

### 2026-08-04 — LOOP-003 disposable packaged preflight candidate

- LOOP-003 completed a disposable packaged `PASS_CANDIDATE` at
  `/tmp/cbb-loop003-preflight.vCtiUp/loop003-preflight-20260804t213146671z/preflight-summary.json`.
  This is mutable preflight output, not an acceptance artifact.
- Home one-play, Schedule one-play, and Home rapid-repeat each preserved exact
  selected/request/session/analytics/scoreboard identity `gam_00000001`.
  Start and finish request counts were exactly one, the exact stored recap was
  `recap:ssn_00002026:gam_00000001`, no separate Save final or late error
  appeared, and the final plus box score were official.
- Result count and controlled-record games each advanced by exactly one. The
  post-game save digest equaled the full-relaunch digest; Schedule and relaunch
  reopened the same recap. Diagnostics were empty, both launches exited zero
  without forcing, and all ports closed.
- LOOP-003 stays `IN_PROGRESS`. Its exact next action is to retain this task-level
  candidate while LOOP-004 and LOOP-005 complete on the same disposable package,
  then freeze shared source before the once-per-window broad certification gate.

### 2026-08-04 — LOOP-004 packaged preflight harness failure and repair

- After the pre-launch digest mismatch was corrected, LOOP-004 stopped before
  Electron because the harness called `goldenManifest.files.map` while the
  canonical manifest exposes `members` addressed by `relativePath`. This was a
  verification-harness defect, not Watch product evidence.
- `/root/loop004_audit` changed only the LOOP-004 harness and test. The repaired
  harness SHA-256 is `73491703…`; the test is `40ebaafc…`; the scenario remains
  `2b55edde…`. It now indexes unique canonical members and verifies the exact
  gzip decode and hashes for
  `regular-season-due-game/mode-watch.sqlite.gz`.
- Agent checks pass: Node syntax, Prettier, Oxlint, focused diff, and 13/13
  contracts against the real manifest. No Electron/package launch, acceptance
  artifact, process, or port was created by the repair.
- LOOP-004 remains `IN_PROGRESS`. Root must independently reproduce the 13-test
  contract and rerun the full visual-matrix Watch preflight from a new scratch
  root on the preserved `07b5…` package.

### 2026-08-04 — LOOP-005 packaged preflight locator failure

- LOOP-005 launched both baseline and tactical branches from
  `/tmp/cbb-loop005-preflight.qIp59u`. The run failed before the first required
  game action: after Home -> Schedule -> Home, an unscoped exact accessible-name
  locator matched two buttons and asserted `2 !== 1` in `homeDueGame`.
- The immutable failed summary is
  `/tmp/cbb-loop005-preflight.qIp59u/loop005-preflight-20260804t213447369z/loop005-preflight-summary.json`.
  Both Electron branches exited zero without force, diagnostics were empty, and
  all ports closed. WAL-derived file-tree changes from this failed run are not
  persistence evidence.
- `/root/loop005_audit` owns a bounded task-local locator repair and regression.
  LOOP-005 remains `IN_PROGRESS`; root will independently rerun its contracts and
  use a new scratch root on the same disposable package after handoff.

### 2026-08-04 — LOOP-005 scoped Home re-entry repair handed off

- `/root/loop005_audit` changed only the LOOP-005 task-local scenario, harness,
  and contract test. Their SHA-256 values are `a4dbe475…`, `e2ade294…`, and
  `4b045741…`; no product source, package, acceptance artifact, or shared state
  was mutated.
- Home -> Schedule -> Home now scopes the exact action lookup to
  `.next-game-panel__actions`. The regression rejects page-wide lookup, proves
  the exact scope/role/name/options calls, rejects an empty accessible name, and
  ties the helper to `homeDueGame`.
- Producer checks pass: Node syntax, 11/11 focused contracts, Prettier, focused
  Oxlint, JSON parsing, and whitespace validation. No process or port remains.
- This is a harness handoff, not product evidence. LOOP-005 remains
  `IN_PROGRESS`; root must inspect and independently reproduce the contract,
  then rerun Live Coach from a new scratch root on the preserved package.

### 2026-12-12 — Saved game work resumed

- Audited FND-006 and LOOP-003–005, the prior LOOP-002 certification and the
  independent Settings lifecycle failure. FND-006 returns to TODO under the
  explicit game-loop priority. Its prior diagnostic links remain in this log.
- Initial source e036931f…, preserved preflight package 07b515f2…, Node
  24.18.0/npm 11.16.0. No Git commits exist. All 50 mode harness contracts
  passed. Disposable output under /tmp/cbb-resume.5a9S2l. Instant Home,
  Schedule and rapid repeat each saved one 53–47 result across relaunch.
  The combined evaluator failed on missing observations. Root owns product
  integration, Instant and shared runtime verification. Watch and Live Coach
  assignments cover their individual scripts, scenarios and tests only.

### 2026-12-12 — Design priority and baseline

- Explicit redesign request takes priority over resuming the LOOP-003–005
  combined witness. Preserve the prior scratch work and harness diagnostics.
  The last isolated Instant lane in /tmp/cbb-resume.5a9S2l was a candidate.
  Watch and Live Coach still require integrated downstream checks. No new
  certification is claimed. Recheck every mode on the redesigned build.
- UX-001/002, base 430c2b2, Node 24.18.0, npm 11.16.0. Read LOOP-002 review
  a56d1acf… in the original checkout. npm ci and npm run pr:screenshots passed.
  Local output/redo/before holds the saved Pine Grove route survey using the
  prior gamecast-20261213T0205 package and a fresh mode-instant copy. Home,
  Start Instant, 53–47 final and relaunch reproduced. This is preflight only.
- Reviewed navigation and initial captures across the seven workspaces.
  The 16-link rail clips, toolbar duplicates tabs, buttons lose contrast,
  Home repeats the same record and date, and stacked headers, solid metric
  boxes and outlines displace rosters, schedule and league data. Recruiting
  was still loading during the first survey. The baseline imports 30 CSS
  files directly from main.tsx and sets competing 2/2/4px radius scales.
  Implement the UX-003–006 design together for development under the user's
  priority. Dependent acceptance remains queued until prerequisite reviews.

### Android offline port — 2026-12-12

- IN_REVIEW, PR #7 Rust checks on 0a062b9. Reproduced the Careers reader
  failure with no local calibration report. The test now embeds the documented
  v2 baseline from `crates/sim-soak/tests/fixtures/careers-balance-v2.json`.
  The reader and all tamper checks passed with the generated report absent.
  Rustfmt and strict Clippy passed. All eight default sim-soak tests passed,
  with the four existing opt-in runs skipped.
  See `output/mobile/careers-before7.log` and `output/mobile/careers-fixed7.log`.
  No runtime or APK change. Next verify the new head in CI.
- IN_REVIEW, mobile lineup and recruiting after d155512. a0b8161 added
  ranked season statistics, role groups, position-compatible swaps and
  searchable, progressively loaded recruiting lists. Integrated bcb6774
  in 0ff7ee1. Android 15 ARM64 emulator, airplane mode, isolated Auburn,
  Day 177. Signed preflight 2422fd6f at 390 and 340 logical pixels.
  Swapped Kimble (12) and Pettiford (39), saved all 200 minutes and
  reopened with Kimble starting. Searched a class of 2,018 recruits on
  the earlier dace620d candidate, added No. 123 Trey Warren and set
  a week 26 visit. After update, spent five points and scouted him to
  84% confidence, requested the reviewed $93,900 offer and checked the
  same player after restart. The offer still looked actionable.
- dd5ec9f exposes saved offer and commitment ownership, splits Offers from
  Commits, and switches the phone palette and native bars to black. APK
  63217e6fcae93cf628712c03758f83dd334dc3802c191312867c780b6bc2ef61.
  The offer test covered application, replay, rollback and commitment.
  Rustfmt, focused lint, sim-bindings Clippy, 367 renderer tests and both
  TypeScript checks passed. See output/mobile/{offer9,black9}.log.
  Confirmed the same rotation, week 26 visit, five points, 84% confidence
  and Offer sent for Warren. Advanced to Rutgers and played Instant
  offline. One 65–66 loss and the 3–3 record survived a process restart.
  Reviewed output/mobile/Black-{Roster,Ranking,Profile,Minutes,Targets,
  Narrow,Recruit,Class,Final}.png. Each capture measured RGB 0/0/0 as
  the dominant color in the status bar, header, workspace and system
  navigation bar. Android still displayed a white launch screen.
- IN_REVIEW, signed 0.9.0 code 10, with an explicit Android splash color,
  SHA-256 a34cdc6aa6f4cc6fa0f82fc2436069f96e2e8e8cc65b9d6bbeaa7a7fb368845f.
  Only the resource table and signatures differ from 63217e6f. The
  owner-only Drive file matches this digest. Installed over the previous
  emulator build. Black cold launch verified, Day 178 and Rutgers result
  retained. Ranked by OVR and PTS, checked the saved starters and bench,
  opened Warren in Offers and spent five more points. The full class
  remained loaded. Reopened the exact report at ten points after restart.
  Reviewed output/mobile/{Launch-Final9,Restart-Final9,Roster-Depth,
  Roster-Overall,Roster-Season,Roster-Minutes,Recruit-Targets,Recruit-Class,
  Recruit-Report-Final}.png. Black background and bars verified. No fatal
  exception or console error in the filtered log. Picker export9.sqlite
  passed integrity and foreign key checks and retained all five prior game
  digests plus the new result. Emulator closed. Development preflight only,
  no acceptance manifest. Next independently reproduce update, lineup swap,
  offer, game and export on hardware. The full visual matrix remains open.

- IN_REVIEW, /root owns the Android host, renderer adaptation and shared
  command boundary. Independent review pending. User priority is offline
  continuation of a Mac dynasty. Base 6704dd7. No change to the 87 desktop
  gates. LOOP-003/004/005 remain interrupted on the combined contract described
  above. The LOOP-002 historical review fingerprint does not cover Android.

- Independent preflight phone_review (bd70d75 plus Android changes, no
  processes, ports, files changed or evidence runs). Static inspection of
  MainActivity, renderer and live_game.rs identified stranded copies after
  repeated imports and a start conflict after a Watch/Live Coach process kill.
  Added a profile list, import verification, and checked Android resume.
  Reproduce in airplane mode with a copied dynasty, force-stop after a Watch
  segment, reopen the same game and check the checkpoint before finalizing.
  Desktop LOOP-003/004/005 remain outside this mobile preflight.

- Mobile preflight on bd70d75, disposable output/mobile, no acceptance
  manifest. Reviewed phone Home, Team, Schedule, Recruiting and mode picker
  at 390×812 with the local Rust simulation. Day 160 → 165 Instant ended
  Stone Falls 85–75 Silver Harbor and showed 1–1 after reload. Touch
  scrimmage reached tipoff and pause. The 1680×909 Electron Dashboard
  and Schedule fixture previews passed. TypeScript, 44 focused tests and
  two SQLite transfer tests passed. The Android 15 emulator created a new
  offline dynasty but rejected both schema 20 and 21 imports on APK
  439fdcdeea4ae9467aa20e5a6b1658536e017c199ab3521ea88084315b4f2e38.
  Both files passed desktop storage verification and summary loading.
  Isolate Android verification before repeating the round trip. The first
  Mac probe used a mismatched Home selector. A semantic snapshot showed
  Silver Harbor, Day 165, 1–1 before the locator timed out.

- IN_REVIEW, mobile host and phone renderer on d4203c3. Rebased onto the
  merged Division I data and court work, combined both sets of imports
  and made local logo assets available to the offline host. Earlier phone
  import failures were resolved by canonicalizing the Android storage path
  before invoking the no-follow database verifier. Both input files verified
  on the desktop. No live desktop save was replaced.
- Development preflight only, Android 15 arm64 emulator at 390×812 CSS,
  airplane mode with Wi-Fi off. APK 0.2 SHA-256
  66b8a02212b0d00b43d2ab040311201817b14587196950d6ac5b3e63b27bcd6b.
  Created Akron through the picker, verified artwork and roster. Imported
  the isolated schema 20 Silver Harbor save, Day 160 → Stone Falls, selected
  Instant and confirmed 85–75, box score, full process restart, Day 165,
  1–1 and one schedule result. See local output/mobile/akron-home.png,
  akron-team.png, silver-boxscore.png, silver-reopen.png and silver-schedule.png.
  No fatal exception or renderer console error observed in logcat.
- Exported the Day 165 copy through Android Documents. Desktop automation
  timed out on the packaged inspector, so attached to that same isolated
  process via its Chromium debugging port. Verified Day 165 and 1–1 with
  the packaged desktop app.asar 24f09dfd above. Clicked Advance, quit on
  Day 170 and ran transfer.py snapshot on the profile. Reimported the file
  on Android and saw Silver Bay, Day 170, 1–1. See output/mobile/mac-170.png
  and return170.png. This proves manual snapshot exchange in preflight,
  without automatic sync. Watch resumed at 18:48 after force-stop and
  reopening the matchup. The event list was initially empty after resume.
- Checked the separate season simulation work in isolation. Reconciled
  four overlapping files in a scratch integration and passed the renderer
  type check plus 48 focused tests. After its own Division I rebase,
  git merge-tree with 3651526 had no content conflicts with this mobile
  change once the status entries were separated. No unpublished season
  code was included in the Android build.
- Renderer and Electron type checks, 92 focused tests, TS lint with
  existing warnings, rustfmt, two Python transfer tests and signature
  verification passed. No immutable acceptance runs. Still missing
  physical-device checks, full Watch and Live Coach, independent reproduction
  and the complete visual and persistence matrix. Next test Watch and
  Live Coach completion and relaunch on the latest signed APK.
- IN_REVIEW, user-reported Android navigation, scrolling, outlines, type
  and system-bar regressions. Version 0.4 upgraded the installed 0.2 app on
  the isolated Android 15 arm64 emulator, retained Silver Harbor Day 170,
  and resumed Watch at 18:48. Revealed another segment to 17:50, switched
  to Lineups and used Sim to final. The 70–53 box score and 2–1 record
  persisted across a full process restart. Android Back dismissed the
  player sheet. See output/mobile/v4-resume.png, v4-plays.png, v4-final.png
  and v4-restart.png. Preflight only. The earlier event list was empty on
  resume, and the launch label could show a different mode until restoration.
- Version 0.5 created a separate fresh Auburn dynasty with the visible
  school picker. Checked the 17-player roster and school artwork, scrolled
  through the bench, and saved one minute from Tahaad Pettiford to Kevin
  Overton. The old desktop panels were still clipping parts of Game Plan
  and Save & Recovery. Switching profiles restored gray Android system
  bars until cold launch. Corrected the window theme and profile launch,
  used a native tempo picker and stacked recovery controls in 0.6.
- Source 492877c, 143 focused tests in 15 files, both desktop type checks
  and lint (existing warnings) passed. Resolved three live-game overlaps.
  A scratch combined renderer on b1eb61a passed type checking and 83 tests.
  Git merge-tree remained clean on 492877c. No other checkout was changed.
- Signed 0.6 (8d2f8fbbe10e77a2654a3fdc3ffd32be88452c4d38065bf361b9fb95f695a791)
  switched Auburn to Akron and back without restoring the gray bars.
  All 397 bundled school and conference PNGs matched desktop. Akron advanced
  to a 61–40 loss to Louisiana via Instant in airplane mode. Auburn after a
  saved rotation stalled on Day 0. The Schedule error was absent from Home.
  A disposable native diagnostic on an exported copy (fail-aub.sqlite)
  reproduced ProgramsDigestMismatch. Programs still referenced the prior
  Basketball revision.
- 0.7 source 98cec85 updates the Programs witness, journal and checkpoint
  in the rotation transaction. Calendar advance can recognize the earlier
  stale reference only by reproducing the original generated rotation and
  checking its full digest. The exported copy reached days 120, 160 and
  163 in native preflight (output/mobile/diag.log). The focused sim-world
  rotation_save_rebinds regression, including SQLite rollback and reopen,
  passed. Home shows calendar failures and continues across advancing
  phase boundaries for the same fixture. Both type checks, 143 tests and
  lint with existing warnings passed. Git merge-tree with the separate
  season branch at 547e150 reported no conflicts.
- Signed 0.7 (ec58dec0a68b05a19f8833202641e03ff95d1b507cfb851d1527481ed5f393a1)
  updated 0.6 in airplane mode, retained the edited roster, advanced from
  Day 0 to 163 with one tap and ran Instant against SE Louisiana. Auburn
  won 91–53. Full restart showed the W, a 1–0 record and App State next.
  See output/mobile/Auburn-{Home,Roster,Finances,Final,Restart}.png. A new
  edit after the game caused a second validation failure. The Programs
  state reference had advanced but its supplemental clock observation
  had not. A native replay of the exported copy reached Day 168 after
  updating the existing observation during writes and using the validated
  Programs index before checking the advanced clock (output/mobile/diag7.log).
- IN_REVIEW, mobile postgame exploration. 97055e0 adds a phone scoreboard,
  sortable table with fixed player names, shooting splits and team totals,
  plus a shot chart with team, player, period, outcome and zone selection.
  The displayed clock comes from the full stored play log rather than the
  small play feed page. No stored game is rewritten. The 91–53 save has
  138 attempts and 696 play entries. All 138 sequence IDs matched clocks.
  The focused 146 renderer tests and type checks passed. No Git content
  conflicts with 547e150 on a4aabab. The two branches remain separate.
- Android 0.8 preflight, c143d884: update retained the earlier rotation
  and the 91–53 result. App State opened on Day 168, Instant ended 46–53.
  A new rotation edit succeeded and Advance reached Day 172. Using Back
  after a recap could leave the previous final covering the new matchup.
  Box score checks included both teams, sorting PTS, FT% and +/−, and
  keeping names in place. Auburn had 6/9 FT, Pettiford 4/4. Isolated
  three second-half misses on the chart. See output/mobile/total8.png,
  Auburn-Sorted-FT.png and second-half.png.
- 2741bb8 preflight (0d09ec65) added season and game profiles. The same
  save beat Arizona 70–65 in Instant. Roster → Pettiford showed 12.7 PPG,
  4.7 RPG and 1.0 APG in three games. Back returned through the selected
  game to the season line, then to the roster. After the recap Back and
  Advance opened West Virginia on Day 176. Removed a duplicate OVR label
  and a fade on minutes. Rebuilt 0.8 on 8737de0, signed APK SHA256
  0ce81df60f53c6565f4e7ddd4af86f004e9014263319b2e2c31ede7d2cf6482c.
  Focused checks passed, including 157 tests in 16 renderer files, both
  desktop type checks, archived shot timing and post-rotation checkpoint
  validation after reopen (output/mobile/reg8.log). Git merge-tree with
  d4203c3 and the separate pending season change at 547e150 was clean.
- IN_REVIEW, signed 0.8 on Android 15 arm64, airplane mode and Wi-Fi off.
  Opened Auburn's roster, the Pettiford profile, the Arizona performance,
  and the saved Arizona game. Sorted by points and reviewed the team shot
  chart. West Virginia Instant ended 62–82. Back and Advance selected UNLV,
  Day 177. Force-stop and restart showed 2–2, the 62–82 final and UNLV.
  Also inspected the four-game profile at 340 logical pixels. No fatal or
  console errors in the filtered Android log. Local development captures
  in output/mobile include Player-Profile.png, Player-Performance.png,
  Box-Score.png, Shot-Chart.png, WV-final.png, Wv-relaunch.png and
  narrow-profile8.png. Signed package digest verified again on the private
  download. Emulator closed. No certification manifests. Independent
  reproduction, physical device checks, full visual matrix, Watch and
  Live Coach completion remain open. Next reproduce rotation → Advance →
  exact matchup → completion → cold restart independently on this package.
- IN_REVIEW, PR #7 dependency audit on 55c3ca7. Cargo audit 0.22.2 found
  the same eight vulnerabilities and 15 warnings on the base lockfile.
  a06213d updates the SQLite, JSON and compression bindings and retains
  Zstandard 1.5.7 for the saved replay codecs. No audit exceptions or
  schema changes. The repaired lockfile has zero findings against RustSec
  9af89d8d. See output/mobile/audit-main.json and audit-validated.json.
  Workspace Clippy (all features and targets, warnings denied), rustfmt,
  and the three rotation, rollback and archived analytics tests passed
  (output/mobile/audit-clippy.log, audit-tests.log). Integrated a57aeee
  at e466cb1 with no conflicts. Both desktop type checks and 157 focused
  renderer tests passed. Android 0.8.1 uses version code 9 for an in-place
  update. Earlier APK evidence remains specific to its original fingerprint.
  The Android cross-build required an explicit callback type for the
  optional SQLite backup progress handler in crates/sim-bindings/src/android.rs.
  Signed arm64 APK SHA-256
  55789189f35007567abedd731f713a5151d2c41327e8425e1ffa5b8bd9e73260
  matches the owner-only download. Android 15 emulator preflight in airplane
  mode retained Auburn Day 177 (2–2) across the 0.8 → 0.8.1 update. Instant
  vs UNLV produced a 74–67 win. A cold restart retained the final, 3–2
  record and next opponent Rutgers. Export through the Android picker passed
  SQLite integrity and foreign key checks with five detailed results, the
  original game analytics digest and the same controlled program. See
  output/mobile/{build81b.log,home81.png,final81.png,restart81.png,export81.sqlite}.
  Emulator closed. No certification manifest. CI rerun pending. Next
  independently reproduce the offline update, game and export on hardware.

### 2026-12-12 — Design implementation and review handoff

- UX-001–006, renderer revision ac2a629 atop 3708a61. Shared navigation and
  calendar, setup, personal dashboard, game preview, schedule and season
  tables changed together. Retired duplicate navigation and styling.
  Updated the fixture interactions and downstream Schedule and Statistics
  locators. Independent scope is a saved-game spot check and design review.
  None of these rows certify a prerequisite or the entire route catalog.
- Preflight on macOS arm64. Build, typecheck, lint (six warnings), formatting,
  ci:check, test:ts, test:verification and pr:screenshots succeeded before
  integrating the CI-only upstream changes. Disposable captures in
  output/redo/screens use the real renderer with a copied Pine Grove save.
  The first pass in output/redo/survey had native window height limits and
  cropped zoom captures. Use screens for the renderer viewport checks.
  Verify the packaged path independently and record the first failing step.

- Independent preflight /root/design_review, UX-001–006, no tracked edits.
  Package apps/desktop/release/mac-arm64/cbb-dynasty.app, SHA-256
  fa717681c77b4d5ac5e12a28690480f384537f74f880cc29868f863e87bf2ce1
  (historical). node output/redo/review.mjs independent play 1440 900 1
  and node output/redo/future.mjs independentFuture play 1280 800 1 exited 0.
  Output and logs under output/redo/{independent,independentFuture} and
  adjacent .log files. No console, page or request faults. gam_00000001
  produced Pine Grove 53–47 Willow Grove, 1–0 and one matching final and box
  after forced shutdown. Clean exit unproved. Processes exited, ports 60196
  and 60197 released. First defect at Home → Day 165 Cedar Bend away →
  Game Plan, which mixed Cedar Bend with the Day 160 Willow Grove target.
  Root to fix identity and repeat. In /tmp/cbb-redesign-SXpBYF, Watch
  required forced cleanup and both Live Coach branches retained possession
  and lost the team indicator on reopening, despite matching scores. Correct
  the final display and repeat all three lanes on one new package.

- Second candidate beafd11, macOS arm64, Node 24.18.0, npm 11.16.0.
  apps/desktop/release/redesign/mac-arm64/cbb-dynasty.app SHA-256
  2a62fd3107d31cabf48feb1ad02e031aabea68f83f2602086335bd672195a773.
  Post-build formatting only collapsed one JSX ternary. The app now uses
  the next scheduled game for strategy, clarifies the link on later dates,
  drops possession from finals and keeps program identity on saved recaps.
  Record Book now wraps its leader heading above the three statistics
  instead of cutting off the last leader at 1440×900 and 200% zoom.
- npm run test:ts (473 tests plus four staging checks), typecheck, lint:ts
  (six warnings), format:ts:check, ci:check, desktop build, builder:dir and
  pr:screenshots passed. npm run test:verification passed 115 tests after
  rebasing. Earlier Game Plan fixture passed keyboard, dirty state and
  focus checks. Dev survey output/redo/screens covered 26 route/state
  captures at five viewports and four zoom settings. Its final reload wait
  expired at 6.5 seconds. Focused output/redo/release repeated Home, Records,
  Game Plan, Schedule, preview, final and relaunch at all 20 combinations,
  with no measured shell overflow or reported page, console or request
  failures. The Record Book retest fits at 720 effective pixels. This is
  sampled visual review of viewport captures, not full-length manual review
  of every state, dialog, input method, reduced motion or max-data case.
- UX-001–006, independent recheck by /root/design_review on beafd11,
  verified digest 2a62fd31… above, no tracked edits. From output/redo,
  node futurecheck.mjs recheckFuture play 1280 800 1 and node reviewcheck.mjs
  recheckVerified play 1440 900 1 returned 0. Captures and adjacent logs
  recheckFuture and recheckVerified. Corrected a scratch assertion that had
  been checking the scoreboard after leaving it. No remaining failure in
  the two repeated journeys. Day 165 Cedar Bend → Next game plan now opens
  Willow Grove at home Day 160. Instant gam_00000001, both processes exited
  0, reopened 53–47 with “Your team”, no possession, one Schedule final.
  Ports 60196–60198 released. Broader acceptance remains outstanding.

- LOOP-003/004/005 development checks only. On the second package,
  tools/verification/loop003-005-packaged-completion-preflight.mjs produced
  /tmp/cbb-redesign-he71md/loop003-005-preflight-20261213t022644281z/
  combined-preflight-summary.json. All child runs returned 0. Instant
  reported PASS_CANDIDATE, Watch candidate.passed was true, and both Live
  Coach branches reopened matching finals (53–47 baseline and 77–75 with
  the tempo change). The combined evaluation remains PREFLIGHT_FAIL.
  Only liveCoach had contractMissing. Its individual summary exports
  branches and lacks the combinedCompletionContract or completionContract
  object required by completionContractFromSummary. No acceptance manifests
  created. The preflight did not exercise Gavin’s personal save. All local
  sessions for this task have exited. Next game-loop work is LOOP-005
  reporting with observed rapid activation and the same identity, persistence
  and downstream requirements, then rerun the combined preflight. Next design
  work is independent UX-001 and UX-002 review of the remaining route states.
  Do not promote the UI or game-loop proofs from this development run.

- PR #2 fixture follow-up, UX-002/006. The Linux Electron job on 8aad981
  measured the hover fill of Review game plan as a permanent background.
  Moving the fixture pointer onto that control reproduced the same RGB
  value and assertion locally. Resetting the virtual pointer to the empty
  corner after viewport emulation passed with the forced hover and again
  with the temporary probe removed. mac-queue game -- npm run pr:screenshots
  passed for Dashboard and Schedule. Reviewed both 1680×909 fixture images.
  No renderer or assertion changes. Local capture processes exited. The
  packaged gameplay and visual acceptance gaps above remain open.

### 2026-12-12 — Season simulation integration

**Scope and dependency audit.** Resumed the interrupted LOOP-003–005
development runs and added the missing Live Coach observations to the
combined completion check. Integrated the new shell, 3D exhibition and
Division I calendar through d4203c3. The original LOOP-002 launch package
predates these changes. It needs revalidation first. Season and postseason
work is development preflight only. No acceptance manifests were created.

**Independent handoffs.** /root/integration_review changed no repository
files. All commands below used mac-queue game and isolated profiles. No
owned processes or ports remain from these runs.

- LOOP-004/005, package
  `4717c051403f8f166a477bcc6c49611f0d3a4794e1d71130bde6737c2feedf0f`.
  Static review identified a lost live session after viewing an old recap.
  The shared lease allowed the recap. Node Watch probes Qd1osz and ISRFBA
  reproduced the failure on return. Silver Harbor day 165, reveal a Watch
  segment, open the Timber Junction final, return Home. Resume disappeared
  and Start Watch hit a checkpoint conflict. The renderer now retains the
  session and revealed plays while browsing other games.
- Same package, LOOP-009A/009 and POST-001, fresh/redo.mjs run o1PJIB5R.
  Initial setup waited for Home on an empty profile. After recognizing
  Create a dynasty, Fern Falls seed 8675309 reached 7–25. All 32 IDs,
  digests and player points matched. Reopened 2027 at 0–0 with 31 games.
  Reviewed setup and confirmation at 1440×868. This predates Division I.
  Stale local queue tickets prevented startup in the first combined run
  20261213t030453127z. Ended the affected owned launchers and retried.
- LOOP-004, package
  `f24409af115eceb7f37ad4853a9cc7e9a962ec438b1be8d175549c2ba0323f39`,
  verify.mjs HrTC5a. Silver Harbor 3D tipoff, pause and return preserved
  the record. After opening the older box, Resume restored Watch at 19:00
  with the same session, digest and plays. Stone Falls won 85–75. After
  relaunch gam_00000355 appeared once at 1–1. No renderer errors.
- Root on f24409af, 2GFaDc and frost.2LHDKD. All three reported-save modes
  returned the same final after relaunch. Both interactive modes resumed
  after opening an older box. Frost Harbor restored its Watch checkpoint,
  won 79–57 and reopened the archived box in 2027. Fresh Auburn run 8e3gPg
  reached 29–9 and reopened its 2027 win but History sorted an imported
  regular-season ID after March. Grouped tournament games last, recovered
  round dates and added a comparison of the whole sequence to Schedule.

**Integrated preflight.** Mac arm64 app
`df08a5b32567df256cb9d6ad9b40d2eba1fdb49ddb2541158130d5ec80fa731d`.
Only test typing, an unused Rust mutability annotation and ledger edits
postdate packaging. No acceptance credit transfers between builds.

- LOOP-003–005 combined run 20261213t031626263z completed all three modes,
  downstream standings, statistics, history and relaunch with no failed
  comparisons. Reported-save xdBaRH separately confirmed one 85–75 result
  for gam_00000355 in each mode, 1–1 and identical box lines after restart.
  Watch and Live Coach also retained the active plays across a prior recap.
- LOOP-009A/009 and POST-001, Q88OSu. Created Auburn via the UI at seed
  8675309, paused and restarted at 1–0, finished 29–9, reopened the
  season review, started 2027, won the opener and restarted at 1–0.
  All 38 archived game IDs matched Schedule in order. The Miami box,
  player lines, point and minute totals and archive digests reconciled.
- T3 browser at 1280×800, separate Silver Harbor profile. Started Sim season,
  paused after three games, returned to day 180 at 2–2 and opened Schedule.
  No console or request failures. Closed the tab and port 5187.
- LOOP-004 independent /root/integration_review recheck, verify.mjs 6r35re
  on df08a5b3. 3D tipoff and pause, Watch, previous recap, resume with
  identical digest, plays and session ID, finish 85–75, relaunch at 1–1
  and one final. Screenshots reviewed. No failed game action, errors, source
  edits or open ports/processes. Optional independent Auburn rerun stopped
  in the queue before launch. Archive order still needs independent review.
- LOOP-009A/009 and POST-001, vJqnb9. Silver Harbor resumed from Schedule
  and finished 27–10, then 31–7. Restarted 2028 at 0–0. The 37 and 38
  archived games matched Schedule in order, with matching box scores,
  player points, minutes and result digests. Local disposable reports are
  under `artifacts/verification/season-integration-df08a5b3/`.
- Local checks include the desktop build, CI policy, format, lint,
  typecheck, 525 Vitest, four staging, 118 verification and nine
  traceability tests, Rust format, Clippy and native regressions. Reviewed
  both fixture previews and the Auburn confirmation, review and reopened
  tournament recap. The registry check reports 22 missing historical
  evidence files in this checkout. Existing evidence is not replaced.
- Next reverify LOOP-002 on one frozen package, then repeat all three
  completion lanes and the dependency-ordered season checks independently.
  The full visual matrix and formal product acceptance remain open.
- LOOP-009A/009, POST-001 independent rerun by /root/integration_review,
  df08a5b3, 2Cm3bs via season-simulation-preflight.mjs --division-one.
  After the queue cleared, all 38 Auburn IDs matched with six tournament
  games last. The 76–84 Miami box and 2027 opener matched on restart.
  Reviewed 13 screenshots. No source edits, processes or ports left.
  First discrepancy was the Miami recap showing Neville Arena despite a
  neutral schedule. Fix the recap venue and replay. See the local
  independent-handoff.json beside the development reports.
- LOOP-009A/009, POST-001 and LOOP-004 follow-up, Mac arm64 package
  `728b89fced9683aa7e265fcb0e0aebbd339bf02fa0096373b8e77596b6cf6d4f`.
  Updated live_game.rs to display the scheduled neutral venue without
  changing checkpoint identity. Added the venue check to
  season-simulation-preflight.mjs. Clippy and native Watch restart passed.
  Run 0aIPzv (--division-one) repeated the Auburn flow, 29–9, 2027 at
  1–0 after restart, all 38 IDs, Miami 76–84 and Neutral court on both
  recaps. Reviewed the new confirmation, review and archived final.
  Local reports in `artifacts/verification/season-integration-728b89fc/`.
- Independent /root/integration_review, LOOP-004, LOOP-009A/009 and
  POST-001 on 728b89fc. verify.mjs vPgq4X repeated 3D, Watch, older
  recap, resume with identical plays and digest, one 85–75 final after
  restart at 1–1. court.mjs M42cDa reopened a copy of 2Cm3bs. All 38 IDs,
  Neutral court on the Miami recap and box, score and all 32 player rows
  matched. Original save unchanged. No failed steps, diagnostics, source
  edits, open processes or ports. See independent-handoff.json in the same
  directory. Independent fresh seasons on the frozen package remain open.
- LOOP-009A/009 and POST-001, SiOEa7 on 728b89fc via
  season-simulation-preflight.mjs --second-season. Silver Harbor repeated
  27–10 and 31–7, restarted at 0–0 in 2028 and reopened both archives.
  All 75 games reconciled. See silver-harbor.json alongside auburn.json.
  Next, freeze a certification build and reverify LOOP-002 before the
  three mode and season acceptance runs. These runs are preflight only.
- LOOP-009A/009 and POST-001 integration with #6. On 547e150 the Rust
  PR job exhausted 25 minutes during recruiting after both dynasty
  rollover tests succeeded. CI now optimizes Cargo's test profile at
  level 1 with unchanged assertions, test selection and deadlines.
  Workflow policy, nine scope/branding/policy tests and 85 focused desktop
  tests succeeded. Reviewed both refreshed fixture views. Mac arm64
  `70de991f1989e1ece6e3fe65ad5c1340f6da13012cf1c5842746a40722fc3fc5`,
  run 2RJhyP (--division-one), matched 728b89fc for the 29–9 finish,
  38 game IDs and digests, Miami neutral recap, opener and restart at 1–0.
  See `artifacts/verification/season-integration-70de991f/auburn.json`.
  The source change still needs current-head CI and frozen-build review.

### 2026-12-12 · Flexible rotation plan (SYS-ROT, PAGE-003A)

Explicit coaching-system request on a57aeee. LOOP-003/004/005 remain
interrupted at combined mode completion and relaunch. This work changes
substitutions and invalidates prior game-output comparisons. No P0 closure.
Root integrates the optional saved coaching plan, contracts, App and bindings.
Separate work is bounded to the simulator and Rotation editor.

- Development handoff · SYS-ROT / PAGE-003A, a57aeee + working changes,
  no frozen fingerprint, package, immutable run, port or open game. sim-core
  detailed.rs and detailed/rotation.rs implement target, group and eligibility
  scoring. Early seeded simulation checks separated pairing and coverage.
  Rotation editor and projection are wired to optional coaching. Native dev
  build pending, first unproved step is saving via Electron then relaunching.
  Root owns bindings, models, results, live controls, integration and evidence.
- SYS-ROT simulator handoff · a57aeee + working diff in
  crates/sim-core/src/detailed.rs, detailed/rotation.rs and detailed/tests/rotation.rs.
  31 cargo tests, strict Clippy, rustfmt and whitespace passed (local log
  output/rotation/core-suite.log). Emergency out-of-position substitution if
  coverage exhausted, error below five eligible players. No lingering child
  processes or ports. Root's first Electron preflight reached a closed utility
  channel before roster load. Diagnose launch path, rebuild after final engine
  changes, exercise three modes and relaunch. No certification run.
- PAGE-003A editor handoff · a57aeee + renderer rotation-management-workspace
  TSX/CSS, rotation-plan and tests, rotation-projection typing and visual-capture-fixture.
  Renderer and Electron typechecks, 56 focused tests passed (output/rotation/editor-tests.log).
  Optional capture source tests failed 6/18 on both base and branch starting at a stale
  My Team assertion (editor-fixture-before.log, editor-fixture.log). No open child
  processes or ports. Root preflight run-instant-DoJSqa used the canonical Day 160
  save via Electron, changed SF and minutes, saved a group, reopened it, played
  Instant to a 52–38 final and reopened Season results with 40:00 accounted for.
  No acceptance run. Rebuild after final contrast/name and engine changes.
- SYS-ROT / PAGE-003A read-only review on bcb6774 + working changes.
  The reviewer inspected the engine, persistence, group results and Live Coach
  selection. No code, tests, acceptance runs, processes or ports from this
  review. First risks were losing unaffected preferences during eligibility
  repair and a generic checkpoint error. Address both, then repeat all three
  modes independently on the combined season and rotation package.
- SYS-ROT / PAGE-003A independent packaged preflight on bcb6774 + staged
  changes before the projection row fix. SHA256 of app.asar
  baf69883f30fd2500a81f08a935f24eb15844815fce14cd23ba8568cdd9fedf7.
  The reviewer ran output/rotation/trial.cjs through mac-queue game on three
  fresh copies of the Day 160 game. Under output/rotation, run-instant-SWunxU
  and run-watch-PKXjSn matched at 52–38 with 24:36 together. In
  run-live-coach-37b63C the selected substitute played on the next possession,
  55–31 final and 28:02 together. One final, 40:00 of lineup data, season
  record, no console, page or request errors in each. First preflight failures
  were the Compare locator and looking for manual commands among automatic
  events. Fixed in the disposable harness and checked the recorded command
  plus next possession. No reviewer source changes, open processes or ports.
  The reviewer found a position label error when two players switched slots.
  Root changed the projected rows to distinguish positions. Repackage and
  verify the updated renderer. No formal acceptance manifest.
- Integrated origin/main bcb6774. Kept the season change's Live Coach
  eligibility check alongside the exact selected player IDs. The selectors
  now sit above Sub. A paused game explains the save restriction and a
  departure preserves valid assignments and groups where coverage allows.
  The current control inventory is in docs/page-purpose-ia.md under Rotation.
- Root packaged preflight on the combined source. The unsigned Apple Silicon
  package is at apps/desktop/release/mac-arm64/cbb-dynasty.app. SHA256 for
  output/rotation/candidate-files.sha256 is
  300dea426680732d120d30ac2cf74612cd01a46e8acdd4227a374b0d831ecefc.
  Ran trial.cjs in each game slot on isolated regular-season-due-game saves
  (2026 Day 160, gam_00000001). Under output/rotation, run-instant-owmAZ5,
  run-watch-3qdY1w, run-live-coach-dS19Vn contain plan.json, report.json,
  screenshots and verified.json. Edited SF, targets and a high-priority
  anchor group, committed, quit and reopened. Played through each mode,
  opened the box score, quit, reopened and checked the results against the
  saved game, schedule, standings, exact opening five and group time.
  Instant and Watch matched 52–38, Live Coach 55–31 with the requested swap
  in the next possession. All three reconciled 40:00. No console, request
  or page failures. PG/SG projection verified at 28/12. Exercised unbalanced
  entry, keyboard, undo/reset, group editing, pairs and five-player splits.
  Reviewed responsive screenshots at five sizes and equivalent scaled widths.
  These do not certify actual zoom or all visual, accessibility and error states.
- Preflight checks passed for 536 Vitest cases, 4 staging tests, 119 verification
  tests, 9 traceability tests, 31 sim-core tests, the binding round trip and
  departure repair, formatting, lint and strict Clippy for affected crates.
  Desktop typecheck caught an extra prop on My Team. Removed it and rechecked
  renderer and main. Six pre-existing optional fixture source failures remain
  as above. Both focused Electron fixture captures passed. No formal PASS,
  acceptance manifests or release claim. Next verify the remaining route
  states and frozen game-loop evidence before closing SYS-ROT or PAGE-003A.
- SYS-ROT / PAGE-003A final independent preflight. No source edits, open
  processes or ports. On app.asar SHA256
  7b0d04643ac27eccff01b7b53f3655309c16851445415a3212b0b4aa41fc16ab,
  mac-queue game with the same trial.cjs and new profiles produced
  run-instant-2CRQ1O, run-watch-2un0Fa and run-live-coach-IZCi6l. Each
  verified.json matched its producer byte for byte. Confirmed projected
  positions, saved preferences and the manual change. The closed incoming
  selector can elide the word “fouls” at 1280×800 while showing the name
  and count. No blocking failure. Next run the remaining visual states and
  complete independent frozen-build certification. These local development
  runs do not replace acceptance manifests.
- SYS-ROT / PAGE-003A PR #8 CI follow-up on 50a2ae6. Reproduced the
  Rust failure in careers_soak.rs when the ignored local calibration output
  was absent. Generated a versioned reader fixture via sim-careers-soak in
  release mode. The three-season primary/replay digest matches the documented
  Careers baseline. The test now embeds that sample and always changes the
  digest in its tamper case. No runtime or package changes. With no report
  under artifacts/verification, cargo test --locked -p sim-soak passed all
  eight default tests with four existing extended tests ignored. Strict
  crate Clippy and workspace formatting passed. The local logs are under
  output/rotation in careers-before.log, careers-generate.log,
  careers-after.log, careers-clippy.log and soak-after.log. No processes or
  ports remain from this correction. Next check the updated PR head.
- SYS-ROT / PAGE-003A PR #8 base refresh. Merged f8e3ff9 into the rotation
  branch. No native mobile target exists in this checkout. Used packaged
  Electron with Chromium touch emulation at 390×812 and 340×812, isolated
  Day 160 copies and the production save bridge. The initial pass found
  narrow minute buttons and hidden deltas. Increased the button targets,
  restored the per-player change and corrected the single-group confirmation.
  app.asar SHA256 45efcc5dc6569ad41d992ad87ae51738472c5d1f9707d21961439b38d86d7e82.
  The mac-queue game phone.cjs runs touch-390-ZANJ8U and touch-340-XTe1J5
  under output/rotation exercised minute edits, groups, projected positions,
  save confirmation and a complete quit/reopen. Buttons measured 90×44 and
  74×44 CSS pixels. Both workspaces fit their containers. Selects and name
  entry used automation. On-screen keyboard occlusion, native pickers, system
  bars and mobile behavior remain unverified. No mobile acceptance credit.
  On desktop, typecheck, 447 tests and packaging passed. Repeated the three
  packaged modes in run-instant-zRX35e, run-watch-QNL5a3 and
  run-live-coach-AMjaUk with the same verified scores, substitutions and
  40-minute totals. The new head requires fresh CI.
- SYS-ROT / PAGE-003A independent phone-width preflight on the same
  45efcc5d package. No source edits, open processes or ports. Separate
  mac-queue game phone.cjs runs touch-390-oM6QNE and touch-340-fS6xDM
  produced identical saved plans, visible changed minutes, confirmed
  group priorities, clean logs and no horizontal overflow. The 44-pixel
  height applies to the step buttons. Number fields and selects visually
  remain more compact. Next verify touch on a mobile runtime when available.
- SYS-ROT / PAGE-003A PR #8 Android integration, IN_REVIEW. Merged b08d026
  and f36da8d. App, Rotation, Live Coach and phone controls now share the
  explicit starters, target minutes and group plan. The Careers reader uses
  main's baseline and digest test. Preflight APK dd1f8b9b (before the later
  storage merge) on an isolated Android 15 ARM64 emulator in airplane mode,
  port 5678, now closed. Imported the Day 160 Instant copy in the system
  picker, swapped Gavin and Hollis and used Undo, transferred one minute
  from Gavin to Kellan, then selected Jonah and Kellan for Second unit,
  High, Keep at least one on. Confirmed the plan after a full stop. Reviewed
  390 and 340 dp layouts. Instant finished 70–47. After another cold launch
  Home showed 1–0, one final, and Day 165 next. Both played 15:12 together,
  one played 24:48 and neither played 0:00. No matching error lines in
  filtered logcat. Local preflight captures in output/rotation/android.
  The efficiency table lost the split labels when scrolled. Pin its first
  column and repeat on the rebuilt package. This is not a release gate.
- SYS-ROT / PAGE-003A mobile independent verification, IN_REVIEW.
  No tracked reviewer edits. APK 0d607856 on 0947a1b, Android 15 ARM64
  emulator 5684 offline. Fresh isolated Day 160 import via file picker.
  Used mac-queue game with output/rotation/review-native/run.sh and phone.py
  to edit targets and save Duo at High priority. Force-stop and cold start
  restored both members, priority, Gavin 27, Kellan 25 and 200 total.
  No failed step. See local review-native/restored.png, restored-group.png,
  relaunch.log and applog.txt under output/rotation. Graphics and keyboard
  warnings only. Reviewer did not run Instant or Results. Wrapper exited 0,
  emulator closed. Recheck Results after the phone-only CSS change.
- Same source, packaged macOS Electron app.asar edc44acc. Three separate
  mac-queue game trial.cjs runs under output/rotation on isolated Day 160
  copies. run-instant-SL59Qr and run-watch-AOL0JN ended 52–38.
  run-live-coach-qE0JKt ended 55–31 with the exact requested sub on the
  next possession. Each verified.json has the saved plan totals and game
  result after restart. One final per game and 40:00 of combinations.
  No reported console, page or request failures. All processes closed.
  Typecheck and 462 renderer tests passed. Careers reader tests 3 passed,
  1 release-only run ignored. No release certification claimed.
- SYS-ROT / PAGE-003A follow-up on 7b84a94, IN_REVIEW. The global table
  theme made sticky labels transparent on 0947a1b. Updated phone Results
  only. Installed APK c4e3c53a over the existing isolated emulator dynasty.
  Reopened the saved plan, group and Day 160 score, then swiped between
  possessions and efficiency at 390 and 340 dp. Labels stayed opaque,
  with three metrics visible at each end. See output/rotation/android/
  minutes-{plan,groups,results,efficiency}.png, results340.png and
  efficiency340.png. No matching logcat errors. Emulator 5678 closed.
  Next run PR checks on the integrated head. Physical device, independent
  review of the last table styling, and full packaged acceptance including
  the reported P0 on a real user save remain open.

### Recruiting workflow development · base bcb6774 · 2c26

- REC-003 offer handoff. sim-economy engine, production and rollover test,
  sim-world recruiting_ai, sim-bindings recruiting offer and sign commands.
  Pending funds, release and competing settlement implemented. Scoped rustfmt
  and git diff --check succeeded. First unverified step is the integrated Rust
  run including production_rollover, then an isolated offer and withdrawal.
- REC-004 calendar handoff. sim-world persistence, sim-bindings dynasty and
  recruiting weekly callback. Funded calendar decisions and manual clock
  synchronization implemented. Scoped rustfmt and git diff --check succeeded.
  First unverified step is the integrated calendar and manual replay tests.
- Both handoffs are development only, with no package, run ID, open port,
  remaining child process or independent runtime evidence. Shared Cargo
  queue pending. No acceptance claim.
- REC-001–003 pitch and fit handoff on bcb6774. sim-recruiting
  src/{ai,engine,fixtures,lib,models,production,fit}.rs and tests/coaching.rs.
  New basketball cycles use calendar-based dates, saved legacy cycles retain
  their existing decision weeks. Scoped rustfmt and git diff --check
  succeeded. First unverified step is tests/coaching and integrated
  courtship resolution. No process, port, package, run ID or manifest.
- REC-001–004 independent source review on bcb6774 with working edits.
  No files changed or processes, ports, test runs or manifests. First
  defect found was lost intermediate decisions on multi-week calendar
  advances. Also flagged existing ledger initialization, year-eight funding,
  competing role promises, recommendations for closed recruits and missing
  legacy vacancy records. Correct these and reproduce signing after relaunch.
- REC-003 budget follow-up on bcb6774. sim-economy production rollover
  and tests/production_rollover.rs now extend the budget through the
  incoming class, including legacy horizon exhaustion. No separate test,
  process, port or run ID. Verify the 13-rollover test in the build slot.
- REC-001–004 and PAGE-004 producer preflight on bcb6774 with working
  changes. The first packaged run used app.asar SHA-256
  `08ff1450f7ec2e2d6a155c257929462c5e6e50b6a9b93189aae3fda9e7076974`.
  The scratch Coach locator failed on the first attempt and was changed to
  the accessible combobox. In `output/recruiting/check-OKyfRw`, Auburn added
  and scouted Rashad Grant, pitched, booked, canceled and completed a visit,
  withdrew and reissued a $98,000 offer, signed in week 5 and enrolled in
  week 6. The 2027 contract, player ID, role, 30–36 minutes, recruiting
  revision 20 and economy revision 9 matched on restart. Both launches
  closed with no open ports or diagnostics. The week-one selection could
  be offscreen. Adjust list scrolling, editor visibility, labels and
  laptop rating visibility, then repeat on the refreshed package.
- Build checks on this revision passed for 62 sim-recruiting and sim-economy
  tests, 10 sim-bindings and sim-world recruiting tests, rustfmt, strict
  Clippy and device previews at 1024×768, 1280×800 and 1680×909. The
  release-only two-season soak was ignored. These are development results,
  with no immutable acceptance run or product certification.
- Independent REC-001–004 preflight on the same 08ff1450 package used
  `output/recruiting/reviewer-08ff/{resumed-report.json,continued-log.txt,reopened-enrolled.png}`
  at 1440×900. No tracked edits. The first script stopped at a Coach label
  locator. The corrected continued.mjs exited 0 using the same Auburn
  profile (seed 10180438473488310001). Scouting survived a restart. The
  reviewer pitched playing time, completed a week 2 visit, checked that
  $999,999,999 was blocked and reserved $101,000 for Malik Lawson
  (ply_r60ad47f1226721d7). The 2027 starter agreement for 28–37 minutes
  and one visit survived enrollment and relaunch, with unchanged digests
  at revisions 16/7. All three launches exited 0, ports 53346, 53593 and
  53725 closed, no diagnostics. The mixed fill in the selected prospect
  row was corrected in the renderer. Recheck the updated package separately.
- Independent follow-up for 08ff1450 also flagged the reversible offer
  confirmation's irreversible label. Recruiting now identifies offer review
  explicitly. The week advance retains the shared irreversible warning.
  Exact saved terms are in the same run's exact-seed-and-deal.json.
- SYS-REC, REC-001–004 and PAGE-004 moved to IN_REVIEW. Refreshed macOS
  arm64 app.asar SHA-256
  `c96c865d81eb760446824430c153f7957f1e34aa4ee6211a7ceedd99f6fa7e6d`.
  The full desktop run initially flagged theme ordering and obsolete
  structural selectors. Restored theme ordering and updated layout tests.
  Typecheck, 529 Vitest cases, 123 verification and native staging tests,
  desktop build and packaging passed. TypeScript lint reported six
  pre-existing warnings outside the changes. The three fixture previews
  passed again. No native changes since the 72 focused Rust cases.
- Producer preflight `output/recruiting/check-adziJl` repeated the entire
  Grant journey on the refreshed package, verified the selected row stayed
  visible all six weeks and confirmed one active guarantee, identical
  recruiting and economy digests and identical dossier after app restart.
  Screens reviewed at 1280×720, 1280×800, 1440×900, 1680×1050 and 1920×1080.
  In `output/recruiting/calendar-vePJ7y`, the visible calendar Advance
  moved a copy of this isolated save from day 42 to day 120. The week
  6–17 recap retained decisions and the 2027 class retained Grant through
  another relaunch. All four processes exited 0 and ports closed. No
  console messages, page errors, network failures or crashes.
- No immutable acceptance manifest. Next for recruiting is the frozen-build
  acceptance flow including the outstanding zoom and state matrix, an
  in-season high school signing through rollover and independent reproduction.
  The shared game-loop backlog remains separate.
- Independent REC-001–004 and PAGE-004 preflight repeated on c96c865d
  using mac-queue game and the reviewer-c96c run.mjs. First queue timeout
  cleared before retry. No tracked edits. In the fresh Auburn save (seed
  10180438473488310001), Malik Lawson signed in week 5 and enrolled in
  week 6 with one $101,000 contract. Recruiting and finance digests matched
  after restart. Selection and Review offer were rechecked. Both launches
  exited cleanly, ports 54917 and 55001 closed, no runtime errors. See
  `output/recruiting/reviewer-c96c/{report.json,selected.png,terms.png,reopened-enrolled.png}`.
  This confirms the preflight fixes. Formal acceptance remains outstanding.

### Android recruiting update

- First attempt. Independent read-only review on the merged candidate
  32a9a30f (0.10.0) inspected recruiting-view, phone-recruiting, the
  dossier, native-methods, Android bridge, JNI, signing windows, calendar
  cutoff, offer handling and test coverage. No reviewer edits, commands
  executing the app, evidence runs, processes or ports. Reproduced on
  the producer's isolated code-10 Auburn save at day 178. First failure
  after installing with adb install -r was the missing active $93,900
  guarantee in Offers. All targets displayed expired windows despite
  2,018 open races and a scheduled W26 visit. Preflight screenshots
  in output/mobile/{prior-offer,first-profile,old-empty2}.png.
  Closed emulator-5588. Next preserve the liability, resume unresolved
  old cycles and verify a pitch, visit and restart on the updated APK.
- Independent phone preflight on e80e054f (Android 0.11.0 code 12).
  No tracked edits or builds. Ran mac-queue game -- bash
  output/mobile/check2/emu.sh on offline emulator-5594. Upgraded 0.9.0,
  retained Auburn 3–3 on day 178, the Rutgers result and Warren's
  $93,900 2026 guarantee, 10 points and W26 visit. First failure was
  low-contrast Pitch text at both 390 and 340 wide. Scouted Darius
  Price and pitched playing time with the head coach. Paid 15 attention
  points and moved from #8 to #4. Changed $97,000 to $87,000 and sent
  a starter offer for 24–34 minutes. Relaunch showed $87,000 reserved.
  Withdrawal restored $3,908,750 available. Second restart showed only
  Warren. No fatal, console, ANR or panic matches. Emulator exited 0,
  ports 5594/5595 closed. Local preflight evidence under
  output/mobile/check2/{upgradedWarren,alternate,scout,pitch,pitched,
  custom,review,narrowOffers,withdrawn,restart2,narrowWarren}.png and
  diagnostics.txt. No acceptance manifest.
- Producer ran the same upgrade offline on emulator-5588. Warren's
  10-point pitch, day 178 to 183, W26 visit completion, export and restart
  succeeded. Verified SQLite integrity and foreign keys, one unchanged
  guarantee, saved pitch and completed visit in output/mobile/upgrade-check.txt.
  Logcat included WebView first-paint timing diagnostics. No app crash.
  Closed the emulator. First Review showed zero movement because prior
  standings were absent. Next verify contrast and capture the opening
  standings before the first action on the old phone save.
- IN_REVIEW. SYS-REC, REC-001–004 and PAGE-004 Android 0.11.0 code 12,
  SHA-256 6bb590b7ca709a59c3cd9071d4d21cb5f7f12a4a242c22e756450245cfb5aa8b.
  Source 64a9c7e, identical tree c9c35b5 including the Android squash on
  main. Five coaching tests passed, including the old JUCO race, restored
  visit, opening score and fixed deadline. Rustfmt, TypeScript checks and
  signed ARM64 packaging passed. On Android 15 offline at 390×812, used
  mac-queue game -- bash output/mobile/emu-final.sh on a fresh isolated
  copy of code 10. Installed with adb install -r. Sent the ten-point
  assistant pitch to Warren, advanced to day 183, searched Review with
  the software keyboard, dismissed it with Back and confirmed the visit.
  Review gained 81 points, matching the exported 5,436 → 5,517 scores.
  SQLite integrity and foreign keys passed. One unchanged $93,900
  guarantee, saved pitch, and one completed visit survived. Relaunch
  showed Visited. Found #1090 outside the first page, added him and
  revealed three priorities for five points. Pitch text was readable.
  See output/mobile/Phone-{Trey,Visit,Completed,Return,Scout}.png,
  final-check.txt and errors.log. WebView logged missing cache directories
  during startup. No application exception. Emulator-5588 exited 0.
- Independent review used the same signed package offline at 340×812
  with mac-queue game -- bash output/mobile/check3/emu.sh. No tracked edits
  or first failing step. Upgraded code 10 in place and scouted Darius Price.
  Head coach pitch improved standing from #8 to #4. Sent the edited
  $87,000 starter offer for 24–34 minutes and relaunched. Confirmed #2,
  $3,821,750 available, Warren's separate guarantee and a readable Pitch
  action. Advanced to day 183, returned to Review and verified 100 points
  available, +1,044 for Price, standing #3 and an actionable Warren visit.
  See output/mobile/check3/{pitched,confirm,restartOffers,reviewPrice,
  warren26}.png and diagnostics.txt. No fatal, console, ANR or panic
  matches. Exited 0, ports 5594–5595 closed. No acceptance run IDs or
  manifests for development preflight. Next run physical-device and
  full visual checks, then certify signing through rollover independently
  on a frozen build. The separate game-loop blockers remain open.

### Android recruiting decision flow

SYS-REC, REC-001 through REC-004, PAGE-004. Development preflight on
Android 15, offline ARM64, 0.12.0 (13), SHA-256
`59e27cddbbbea2469518f456150f0a1c3f96a4cdbd00b925463e91962be35bd5`.
The phone recruiting view, decision editors, shared dossier, styles and
tests changed. The Android version advanced from 0.11.0 (12).

- Producer ran `mac-queue game -- bash output/mobile/design/emu.sh` at
  390 CSS pixels over 0.11.0. Auburn day 183 retained 95 points. Price's
  recommendation progressed from Scout to Pitch, Make offer and Schedule
  visit. The slider reached $109,100. Cancel kept the draft. Sent $87,000
  for 25–33 minutes using touch controls and verified the reservation.
  See output/mobile/Recruiting-{Player,Touch}.png. Closed emulator 5588.
- Independent review ran `mac-queue game -- bash output/mobile/check4/emu.sh`
  at 340 CSS pixels. All six labels appeared without underlines. Scouted
  Darius Price, used −10k and the minute controls, cancelled review and
  left the editor without sending. Sent the $87,000 starter offer for
  25–33 minutes and verified it and Warren's $93,900 guarantee on restart.
  Keyboard stayed hidden. No fatal or console errors. See output/mobile/check4/
  {profile,scouted,cancelled,confirm,restartPlayer}-small.png, keyboard.txt
  and diagnostics.txt. No tracked edits or builds. Exited with 5594–5595
  closed. No acceptance manifests for either preflight.
- First visual issues were a dim Reset, a 22 px shift on Review and
  curved separators. Hid Reset until a change, moved the Review hint
  below navigation and flattened the action rows. Next rerun the signed
  phone checks on this revision.

- Independent rerun on 0.12.0 (13), SHA-256
  `ec1ab7f23013e56151827b44fb8b06460b950ab091a127fd6be60f939b6ab56e`.
  `mac-queue game -- bash output/mobile/check5/emu.sh` upgraded Android
  code 10 at 340×812, Auburn day 178. Selected six lists, no underlines,
  identical tab bounds in Review. Price's scout cost 5 and confidence
  rose to 87%. Reset appeared on change, restored $97,000, kept minutes
  and disappeared. Sent $87,000 starter 25–33. Verified #3, $3,821,750
  left, reservation and Warren guarantee on restart. No keyboard or
  filtered errors. No failed steps, tracked edits or acceptance run IDs.
  See output/mobile/check5/{targets,review,profile,scouted,editor,adjusted,
  confirm,sent,restartOffers,restartPlayer}-small.png plus diagnostics.txt,
  keyboard.txt and tabs.txt. Exited 0, ports 5594–5595 closed.
- Producer on that hash ran `mac-queue game -- bash output/mobile/design/last-emu.sh`
  at 390×812. Tabs held position, the starter conflict correctly blocked
  Review offer and Back returned to Ellis. First failure was an orange
  focus outline retained after changing Role, visible in
  output/mobile/Final-OfferRole.png. Closed 5588. Next verify the scoped
  selector focus change in phone.css on the new signed build.

#### Android 0.12.0 (13) touch controls

IN_REVIEW, signed ARM64 SHA-256
`67dd7c8b2a0e7900111c6c5bb28e8835957d74458087cd6a04aba57a5067ed54`.

- Producer ran `mac-queue game -- bash output/mobile/design/last-emu.sh`
  on the saved Auburn day 183 dynasty, 390×812. Compared Targets and
  Review, opened Ellis, changed Starter to Rotation and lowered his minimum
  to the 16 minutes remaining. No orange focus box or software keyboard.
  Back from confirmation preserved the offer. Sent $87,000, 16–24 minutes.
  Forced a stop, reopened Offers, checked both $87,000 reservations and
  Warren's $93,900 guarantee, then opened Ellis to verify role and minutes.
  No app errors in the AndroidRuntime and Chromium error filter. Exited 0,
  emulator 5588 closed. See output/mobile/Android-{Targets,Review,Profile,
  Picker,Offer,Confirm,Cancel,Sent,Restart,Ellis}.png and Android-Keyboard.txt.
- Build queue preflight across the change passed 547 Vitest, 123 staging
  and verification checks, 63 recruiting and economy tests, 10 binding and
  world recruiting tests, Clippy and formatting. The release-only two-season
  soak was skipped. Repaired the old guarantee test to create the original
  liability via the economy plan. Repeated type checking, 24 focused tests,
  phone renderer build and signed Android packaging after the focus change.
  No immutable certification manifests were produced.
- Independent final preflight on 67dd7c8b ran
  `mac-queue game -- bash output/mobile/check6/emu.sh` at 340×812.
  Upgraded the prior day 178 save. Price's reservation and Warren's
  guarantee survived. Changed Lawson's role. The orange outline was gone,
  with gray focus until the next tap. Adjusted −$10,000 without keyboard
  and left through Android Back without sending or changing the budget.
  No first failure, matching errors, builds, tracked changes or acceptance
  runs. See output/mobile/check6/{roleChangedAgain,adjusted,unchanged}-small.png,
  diagnostics.txt and keyboard.txt. Emulator closed, ports 5594–5595 free.
  Next run on a physical phone, review the visual matrix and certify
  signing through roster rollover with independent reproduction.

- Main integration at 46c9d9b, SYS-REC, REC-001–004 and PAGE-004 still
  IN_REVIEW. Combined the recruiting dossier and sorting imports with
  the rotation plan tests and retained both development histories.
  The shared build queue ran 468 desktop tests including the phone and
  rotation suites, 59 contracts tests, type checking and Cargo check for
  sim-bindings with tests enabled. All passed, as did formatting and
  whitespace checks. No new Android build or acceptance run for this
  conflict resolution. The 67dd7c8b evidence predates the rotation merge.
  Next check integrated CI and repeat phone verification on the combined
  build before certification.

### 2026-12-12 · Phone rotation and Auto-set (SYS-ROT, PAGE-003A)

- Independent development review, product de7ea8d plus docs f4f22bb. No
  tracked files edited. Ran the queued Electron harness in
  `output/rotation-review/review.cjs` against the canonical Watch save.
  Fingerprints and actions in `output/rotation-review/flow-GUe5M4/report.json`.
  Auto-set, 199/201 blocks, five-player limit, three-player anchor, repeated
  recommendation, manual change and cancelled confirmation passed. Committed
  revision 0 → 1. Reopened at 390×812 after editing at 340×812. All 13 targets,
  five starters, four groups and projections matched. No console, page or
  network errors. First visible defect was singular minute grammar in the
  budget warning. No review processes or ports remain. Next correct the copy
  and verify on Android. Preflight only, no immutable run.
- Independent follow-up on the same SYS-ROT / PAGE-003A source and binaries.
  No tracked edits. `mac-queue game -- mise exec node@24.18.0 -- node
  output/rotation-review/pair.cjs` exited zero. Swap, Undo, 12-minute shared
  goal and Keep apart changed projected overlap from 18 to 0 and survived
  relaunch. No console, page or network errors, running processes or ports.
  `output/rotation-review/flow-DHqPkp/report.json` records the checks. The
  first scratch attempt had an exact-label locator failure. No acceptance
  claim. Next verify the singular budget warning and Android touch flow.
- Root mobile preflight on de7ea8d with APK 0.10.0 (11), SHA-256
  `25f8674c8f863e20fa4398c446cc8e1749e842dabd1943984ed3060c48316186`.
  Used an isolated offline Android 15 ARM64 emulator, 390×812 and 340×740
  display sizes at 2× density. Imported the canonical Day 160 Instant save
  through the picker. Roster → Edit rotation → Auto-set changed 6 players to
  10. Moved one minute from Ari to Caleb and added Inside out with a shared
  goal of 10. Commit, process stop and relaunch kept 34 and 26 minutes and
  the pair. Instant finished 61–62. After another cold start, Results showed
  29:53 together. See `output/rotation/phone-{auto,groups,pair,saved,reopen,
  restored,box,results}.png`. Logcat recorded WebView cache and variations
  startup errors in android-errors.log. No crash observed. This is separate
  from Electron checks. Android Watch and Live Coach still need full review.
- Root Electron preflight, same source. Under `output/rotation`,
  `run-instant-rMtXXg`, `run-watch-ox4YMZ` and `run-live-coach-69L1MH`
  each have report.json, plan.json and verified.json. Used the canonical
  mode saves, Auto-set, undo, repeat, an additional high priority anchor
  group and one manual minute transfer. Saved then reopened. Game
  gam_00000001 reached one final, 60–54 twice and 58–55 with a verified
  manual substitution. Reloaded game input matched the saved plan, standings,
  team totals and 40:00 of lineup data. No console, page or network errors.
  Desktop zoom previews used CSS zoom on the five sizes. At 200% parts of
  the global header can leave the viewport. The full stress matrix, shared
  preview and independent acceptance on a frozen package remain open.
- Root follow-up through ea73226. Consolidated the phone and desktop
  rotation editors, removed obsolete phone-minute styles, fixed singular
  warnings and clarified shared goals. The Android update preserved the
  61–62 final and the plan, but the toolbar overlapped the heading. Moved
  the gutter to the title in 88c261f. Typechecks, 557 Vitest cases, 123
  Node checks and the 1680 fixture preview passed before that CSS change.
  `output/rotation-review/flow-QOrhK8` reran the saved-draft flow after
  scoping a duplicate Home/menu label to the dialog. Both one-minute
  messages are correct. The control inventory is in docs/page-purpose-ia.md.
- Root final phone preflight, SYS-ROT and PAGE-003A remain IN_REVIEW.
  Product 19e2b4151786 and merge dbf5763 share tree
  `6231160e0bb13d8b14eb8ceae7aa559bfd11f0b0`. Android could mark an
  unchanged plan dirty after JSON keys were reordered. Comparing values
  fixed that on a repeated Auto-set. Signed 0.10.0 (11) at
  `output/mobile/CBB-Dynasty.apk`, SHA-256
  `656113445d777df0a9932ca8c15aa10420bed5c5fe66999b0a159bf5d714a92d`.
  Updated the isolated Android 15 emulator in place. The 61–62 result
  and all three groups survived. Transferred one minute from Ari to Caleb,
  committed and reopened at 34/26. Auto-set drafted 35/25 with the groups
  preserved. See `output/rotation/apk-{recommend,edit,top,results,reopen,auto,narrow}.png`.
  Focused tests (44) and all 558 Vitest cases passed.
- Mac preflight on dbf5763. Queued `npm run package:dir` produced
  `apps/desktop/release/mac-arm64/cbb-dynasty.app`. SHA-256 of executable
  `837b8fb2f60394477fe7d502d7c3176cbaea359e64a36836f17ba9ac677aa628`
  and app.asar `2022bb904859be5221837fafca62cf453461fe1dde6d60b806f493f4bae13f77`.
  Corrected the scratch launcher's bundle name, then ran
  `mac-queue game -- mise exec node@24.18.0 -- node output/rotation/full.cjs <mode>`.
  Under `output/rotation/`, see `run-instant-RdFVzW`, `run-watch-dlkYpY`
  and `run-live-coach-aKtVS3` for report.json, plan.json, verified.json
  and captures. On separate canonical Day 160 saves, edited and committed
  Auto-set, quit and reopened, played gam_00000001 and relaunched to
  compare results. Exactly one final per save, 60–54, 60–54 and 58–55
  respectively. Verified the manual change on the next possession in
  Live Coach, exact saved input and starters, 200 player-minutes, 40:00
  of lineup data, standings and team totals. No page, console or network
  errors. Reviewed the five desktop sizes at four CSS zoom settings in
  run-instant-RdFVzW/matrix.png. The global header clips at high zoom.
  PR #12 CI flagged a line wrap in App.tsx. Prettier changed only whitespace.
  Formatting, lint (warnings) and workspace typechecks then passed locally.
- Dec 13, same signed APK and offline emulator at 390×812. Started with
  `mac-queue game -- bash output/rotation/update.sh`. Imported fresh Day 160
  mode saves with the Android picker. Committed Auto-set from Home → Rotation
  in each. Instant and Watch ended 51–60 after advancing Watch a segment.
  Live Coach ended 57–50 after subbing Bennett for Ari between checkpoints.
  Each cold start showed the same final and record on Home and a saved
  200-minute plan in Rotation. Results showed 18:52 together for the ball
  handlers in Instant and Watch, 19:24 in Live Coach and 0:00 with neither
  in all three. Captures in `output/rotation/{i,w,l}-{draft,saved,mode,final,restored,results}.png`,
  plus w-step, l-step, l-sub and l-next. Empty modes-crash.log. On cold
  launch instant-logcat.log records debugger, WebView variations seed
  and emulator EGL startup errors. No physical-device evidence.
  No test processes or ports remain. These are development checks only,
  before integrating f36da8d (CI and backup flush, same Careers fixture
  and digest mutation). No immutable acceptance run. Next verify the merged
  source independently on a frozen package, including the high-zoom header,
  stress states, shared preview and outstanding full game-loop evidence.
  SYS-ROT and PAGE-003A stay IN_REVIEW. The release P0 remains open.

### 2026-12-13 · Rotation controls (SYS-ROT, PAGE-003A)

- IN_REVIEW. Gavin requested clearer priorities, less boxed selection, a
  replacement for the steppers and larger adjustment targets. A small inline
  slider made phone editing unclear. The phone now expands one full player
  row into a wide slider with an exact number field. Tab selection uses a
  baseline, group membership uses a checkmark, and Auto-balance is a switch.
  See docs/page-purpose-ia.md for the updated inventory. Updated the desktop
  route audit to use the slider's ArrowLeft key and check the one-minute delta.
- Preflight on 61a3b2d plus local changes. 38 focused Vitest and 12 FND-006
  tests passed, along with formatting, lint (warnings) and typechecks.
  `output/rotation/run-instant-V1qG32` exercised a draft at 320, 340 and
  390 px, drag, exact entry, Undo, high-priority group, save, cold start,
  Instant 60–54 and shared minutes. The review caught a residual hover fill
  and duplicate minute value. Removed both and made group fields flat on
  desktop as well. New checks needed for those final visual changes.
- SYS-ROT / PAGE-003A independent static review on fc36509. No tracked
  reviewer edits. Prepared the revised Electron flow under
  `output/rotation-review`. Before the first runtime step the reviewer
  identified a mismatch by inspection. Opening Ari, comparing another
  player under Groups and returning could show that player's position
  split under Ari. Root changed rotation-management-workspace.tsx to
  resolve the expanded player's own split and reselect him on Compare.
  No evidence ID or reviewer process yet. The Android build is queued.
  Next exercise the sequence and verify cold-start state.
- Independent SYS-ROT / PAGE-003A preflight at 66cec87 with the Watch
  golden save. Only scratch files changed. `mac-queue game -- mise exec
  node@24.18.0 -- node output/rotation-review/slider.cjs` exited 0.
  `output/rotation-review/flow-qD3AnA/report.json` records SHA-256 values
  and interactions. All 13 minute targets and three groups survived cold
  start with one revision. Ari → Micah → Ari kept the correct split. Undo,
  Escape, exact entry, keyboard adjustments, 199/201 save guards, switch,
  checkmarks and group selection passed. No console, page or network errors.
  The first scratch attempt also exposed a duplicate locator. The slider
  measured 289×34 at 340 px and focus crossed its tick labels. No reviewer
  processes or ports remain. Root confirmed a drag from 35 to 31 in the
  signed Android preflight build b12322cb558c, with 4 minutes transferred
  to Caleb. Next enlarge the actual hit area and verify keyboard focus.
- Independent SYS-ROT / PAGE-003A follow-up on renderer 1aa404e.
  `mac-queue game -- mise exec node@24.18.0 -- node output/rotation-review/slider.cjs`
  with the height assertion passed. No tracked edits. Reproduction, file
  hashes and actions in `output/rotation-review/flow-KPOqEJ/report.json`.
  Measured 289×48 at width 340. Keyboard focus in invalid-199.png clears
  the tick labels. All 13 targets and three groups persisted. No console,
  page or network failures, open processes or ports. Root repeated the
  Instant game through the edited plan and cold start, 60–54 on the same
  renderer, `output/rotation/run-instant-xdmFxd/verified.json`. Next review
  desktop selection and sign the final Android renderer.
- Root final development check for the control revision. Removed the
  remaining desktop row fill and section box. The 1680 fixture caught
  omitted save consequences. Restored the wording about replacing the saved
  rotation and 200 regulation minutes. `npm run pr:screenshots --
  premium-rotations-1680.png` passed under mac-queue game, screenshot
  reviewed. Product 29122f0, test-only follow-up bf21356. The real Electron
  Instant flow `output/rotation/run-instant-co9f9V` verified the 60–54
  result, committed plan and 200 player-minutes after restart. Reviewed
  matrix.png at five sizes and four CSS zoom levels. The shell header still
  clips at high zoom. No console, page or network failures in this flow.
- Reused the queued native build after renderer-only changes, then signed
  Android 0.10.1 (12) with `mac-queue build` and apps/android/build.sh.
  `output/mobile/CBB-Dynasty.apk` SHA-256
  `1ecb2fc5b70f2e73371c0e2ebdde640827c9c478f7a1db7759b5871c0e2794dc`.
  Used `mac-queue game -- bash output/rotation/update.sh` on offline
  Android 15 ARM64. Retained the 51–60 final. Verified 35 → 31 by drag,
  automatic transfer to Caleb, numeric keyboard entry of 34, three
  checked bench players for Second unit, confirm, quit and restart.
  Targets 34/26 and all three groups survived. Auto-set kept the groups.
  Reviewed at 390×812 and 340×740. Empty crash log. See
  `output/rotation/rotation12-{target,drag,entered,group,selected,reopen,restored,small}.png`.
  PR #12 has three reviewed phone captures at screenshot commit 54591e7.
- Final tests in `output/rotation/revised-final.log` passed 560 Vitest,
  132 Node verification, native staging and traceability tests, Prettier,
  lint (warnings) and workspace typechecks. The first broad Vitest command
  also collected Node suites, so reran with separate runners. Extra suites
  exposed stale checks on main f36da8d. Updated the relevant My Team test
  to check saved roster minutes and editing in Rotation. Five other fixture
  checks (Careers, authorization, game, recap, offseason) and five registry
  checks including missing acceptance manifests reproduce against main.
  See baseline-fixture.log, updated-fixture.log and baseline-quality.log
  under output/rotation. No test processes or ports remain. SYS-ROT and
  PAGE-003A remain IN_REVIEW. Next run the independent packaged acceptance
  matrix, physical phone review and high-zoom check. These preflight runs
  do not certify the game-loop P0 or replace immutable acceptance evidence.

### 2026-12-13 · Rotation base refresh (SYS-ROT, PAGE-003A)

- IN_REVIEW. Integrated main 46c9d9b (#8) at 442ca16. Retained the editable
  Auto-set sheet, slider, menu and group controls. Reused main's starter
  labels, immutable role exchange and phone Results layout. Kept swap
  validation for availability, limits, groups and position coverage.
- Signed Android 0.10.1 (12), SHA-256
  `ee7dfad15ebcd3d37bf8ce17117fa52396ce8483f1c914a13df543074d894dbd`.
  Updated the isolated Android 15 ARM64 emulator offline. At 390×812 and
  340×740, Both, One, Neither and Team stayed readable while swiping
  Results between possessions and efficiency. Auto-set retained all three
  groups. Swapped Caleb and Ari, used Undo, committed and cold-started
  back to 25/35 minutes and the same three groups. Empty crash log.
  See `output/rotation/merge-{results,efficiency,340,340-start,swap,reopen,groups}-small.png`.
- Queued Android build, 561 Vitest and 132 Node checks, formatting, lint
  (warnings) and typechecks passed. See `output/rotation/merge-build.log`.
  Desktop Instant on the Day 160 fixture ended 60–54 with the exact plan
  and 200 player-minutes on reload. See `output/rotation/run-instant-Pv3pr0`
  for verified.json, report.json and matrix.png. No console, page or network
  failures. Rotation fixture capture passed at 1680. Processes and ports
  closed. Development preflight only. Next verify the integrated package
  independently, including physical touch, high zoom and all game modes.
  No new acceptance manifest or change to the open game-loop P0.

### 2026-12-13 · Rotation and recruiting integration (SYS-ROT, PAGE-003A)

- IN_REVIEW. Integrated af583e6 (#10) at a59c4da. Preserved both work
  histories. Android 0.12.1 (14) supersedes rotation 0.10.1 (12) and
  recruiting 0.12.0 (13). Signed ARM64 APK SHA-256
  `3cdbe043f5b7e7835fc7b6e510c5d10812d1698f19d0a2a8d7e4e1ce3bc3cc52`.
- Installed over build 12 on the offline Android 15 emulator at 390×812.
  Retained the Day 160 Pine Grove final (51–60). Dragged Ari from 35 to
  33, saw Caleb go from 25 to 27, saved and cold-started. Both targets,
  200 minutes and all three groups persisted. Auto-set kept the groups
  and Undo restored 33/27. Opened Recruiting with 36 prospects. No crash
  log entries. See `output/rotation/recur-{home,drag2,reopen,groups,auto,undo,board}-small.png`.
- Queued Android build, 568 Vitest and 132 Node checks, formatting,
  lint (warnings) and typechecks passed. See `output/rotation/recruit-merge-build.log`.
- Rebuilt the Mac native module and Electron entry points. Instant finished
  60–54 with one recorded final, the saved plan in the game input and
  200 player-minutes on reload. No console, page or network errors. See
  `output/rotation/run-instant-lcVCgD/{report,verified}.json`. Reviewed the
  1680 rotation fixture. Processes and ports closed. Development preflight
  only. Next check CI and independently verify the integrated package,
  including physical touch, high zoom and all modes. No new acceptance
  manifest or change to the open game-loop P0.

### 2026-12-13 · Possession model (LOOP-003–005, SYS-ROT, SYS-STRAT)

IN_REVIEW · /root · User-directed engine preflight on 215c71b. No open
ownership in the ledger. Changes invalidate prior mode and downstream
statistics evidence. No P0 closure or certification claim.

- Independent read-only review by /root/review, base 215c71b plus the
  working v3 changes in sim-core, sim-models and sim-benchmarks. No files
  changed, runtime, ports, commands beyond inspection or acceptance runs.
  First failure by inspection was a fifth-foul defender eligible to rebound.
  Also found unrecorded offensive fouls, premature shot-clock violations
  and an overtime bonus reset. Correct these and run targeted regressions,
  followed by Android and benchmark preflight. No independent runtime claim.
- Corrected the four review findings. The engine now excludes disqualified
  defenders from subsequent actions and rebound credit, keeps the bonus in
  overtime, requires zero on the shot clock for violations and no longer
  labels a turnover as an unrecorded offensive foul. Rotation changes still
  take effect at the next possession. See [v3 calibration and remaining
  limits](tuning/possession-engine-v3.md).
- Android 15, 390×812, read-only emulator 5694. Signed local ARM64 0.12.1
  (14) APK SHA-256 `bec52f93e3f4974902cfeedfee6c6aa3ab52617a20efd3dc64be0147acee3d98`.
  Imported separate copies of the golden Day 160 mode-instant SQLite save
  through the file picker. Pine Grove vs Willow Grove, Choose how to play
  and visible Start in all three modes. Instant 74–55 and Watch 74–55
  had identical box text and 200 minutes. Watch resumed at 18:46 after
  force-stop. Rotation Results showed Ari and Micah sharing 40 minutes,
  64 offensive and 63 defensive possessions. Live Coach changed tempo at
  checkpoint 1 and subbed Darius for Caleb at 2. Darius played 2:01 in
  a 79–87 loss. Each final persisted after force-stop and cold launch.
  Reopened Instant and coached boxes matched before and after.
- Local preflight files in `output/sim/` include due, final, reopened,
  box-after, results, resumeWatch, watchFinal, wEnd, liveFinal, liveHome
  and liveBox PNG/XML pairs. Android UiAutomation dump failed once during
  relaunch with a bad file descriptor. Retried successfully. Logcat showed
  WebView cache and seed diagnostics, no app crash. Closed emulator.
- Queued tests passed for sim-core (38), sim-models (10) and sim-benchmarks
  (6), strict three-crate Clippy and workspace formatting. Balance runner
  with test profile and evidence sample sizes reconciled 4,896 games and
  102 repeats, digest `2c8de0a76ee3ba38d1808fec1560531b73c95cba56b4a80ec731f90aee052a24`.
  See `output/sim/{core-final.log,bench-tests.log,balance.json,mobile-checks.log}`.
  No acceptance run. Prior mode, stats and history evidence is historical.
- Initial Mac ARM64 preflight stopped in Live Coach at Schedule, 1280×720
  at 200% zoom. The 80–63 result was visible but the phone row lacked
  the game ID. Preserved the failed run under
  `output/sim/loop005-packaged-live-coach/loop005-preflight-20261213t063122874z/`.
  Added the same data attribute as desktop and a phone regression test.
  All 10 season flow tests and Prettier passed.
- Rebuilt Android APK SHA-256
  `b423a915a84a862c20b45341bfc0e498230de2734819f4c95d923795ad60cc3e`.
  Repeated Instant from the imported save, force-stopped, reopened
  Schedule and tapped Willow Grove W 74–55. The 361 recap text entries
  matched. Only the return destination changed. No crash log entries.
  See `output/sim/{recap2,res2,reopen2}.png`. The two other Android
  modes ran before the nonvisual Schedule attribute was added.
- Mac ARM64 packaged tree SHA-256
  `73c093f6ff7371072a69f81ad53bd1aac8d461270a19214ab4568c3d15fa4ae1`.
  All three packaged harnesses passed preflight on relaunch. Instant,
  Watch and uncoached Live Coach finished 74–55. The scripted tactical
  branch finished 80–63. Reviewed Schedule at 1280×720, 100% and 200%.
  Local summaries under `output/sim/loop00*-packaged-*/` in
  `loop003-preflight-20261213t063705849z`,
  `loop004-preflight-20261213t063735389z` and
  `loop005-preflight-20261213t063746891z`. No owned processes or ports
  left open. Next reverify LOOP-002 on a physical phone and independently
  reproduce LOOP-003–005 and downstream season state on a frozen build.
  Game-start P0 remains open.

### Weekly recruiting reminders

SYS-REC, REC-003, REC-004, PAGE-004. Home reminder also touches the
PAGE-001 checklist only. Base 215c71b. Phone and desktop development.

- Independent source review on 215c71b with local edits. No tracked changes
  by reviewer, game, commands beyond source inspection, ports or run IDs.
  First defect was a visit marked due after the signing window closed.
  Also retry a failed Home read before advancing. Next check both conditions
  and exercise the week boundary on an isolated Android save.
- Same review also found redundant Home reads when Advance crossed
  intermediate phase markers. Suppress reads until idle and recheck the
  phone advance flow. Same source-only scope, no new runs or processes.
- Producer Android 15 offline ARM64 emulator at 390×812, Auburn day 178,
  f63f218, APK SHA-256 3cbe663b15893473624ecb4a88c095a2910af00410f9185b2a92c35b12a6173a.
  Used `mac-queue game -- bash output/mobile/emu.sh`. Advance warned at
  80 points before Nov 23. Android Back and Review recruiting both kept
  the date. Pitched 30 to Lawson and 30 then 20 to Price, booked Price
  for W26. At zero, Advance opened Nov 24 Lipscomb without a warning.
  Home showed 100 points and two visits after a full restart. Completing
  Price left one visit. Instant recorded a 51–27 win, then Advance warned
  before Clemson. See output/mobile/{home,warning,review,allspent,nowarn,
  relaunch,visitslist,onevisit,warnvisit}.png. Emulator 5574 closed. One
  Chromium cache-index warning during upgrade in diagnostics.txt. No fatal
  runtime errors. No network permission.
- Fixed the source review findings and shortened the phone prompt. Integrated
  main through 2300fd5. Native tests on f63f218 passed 9/9 with
  `cargo test -j 2 -p sim-bindings recruiting --lib`. Rustfmt and diff
  checks passed. After integration, 81 focused Vitest checks and desktop
  type checking passed. Android native build and signed packaging passed.
  No save schema change. The first desktop 1280×800 fixture put the
  dossier below the viewport. Integrated the reminder into the summary
  and restored the weekly confirmation's resolution details. Reviewed
  Electron fixture captures via `npm run pr:screenshots` for Home and
  Recruiting at 1280×800 and Recruiting at 1680×909. See
  output/mobile/{desktop-final,final-checks}.log and output/pr-screenshots/.
- Independent check on 51074f1, Android 15 ARM64 390×812, signed APK
  4f320a4c94cbe3a73f234cd11955f732e3a8f67a8da2c91e5e0f8a1a57d79ccf,
  `mac-queue game -- bash output/mobile/emu.sh`. Auburn day 183 showed
  100 points, Nov 30 and one visit. Back dismissed the matching warning,
  Review opened W26 with Trey Warren due, day unchanged. Advance anyway
  opened Clemson day 190. Force-stop and relaunch retained day 190,
  Dec 7 reset and the same due visit. Android am start -W timed out at
  10s during boot, app appeared at 11.7s. Cold restart 316ms. No tracked
  changes by reviewer. See output/mobile/final{Ready,Warning,Back,Review,
  Visits,ReviewReturn,Advance,Reset,Restart}.png. Emulator 5574 retained
  for same-week check. No acceptance manifests.
- Independent follow-up, same fingerprint, device and command. Instant
  finished Auburn 75–57 Clemson. With 100 points and one due visit, a
  single Advance opened Eastern Kentucky on Dec 6 with no warning before
  the Dec 7 reset. Home showed “Resets tomorrow”. See output/mobile/
  final{Instant,Clemson,SameWeek,NoWarning,Tomorrow}.png and
  finalPhoneDiagnostics.txt, no matched runtime, console or network errors.
  No tracked changes by reviewer. Exited 0, ports 5574–5575 closed.
  Scratch save left at day 195. Reviewed additional desktop fixtures at
  1024×768 and 1680×909. Preflight only, no certification run IDs.
- Integrated main 52e1674 in 8768e27. Kept Home independent of the lazy
  recruiting workspace. Signed Android APK SHA-256
  183ce9a7d198749faabc282ca658b7f3619a19971bf599842bb326411c6937fc.
  `mac-queue game -- bash output/mobile/merge-emu.sh`, offline Android 15
  ARM64 390×812. Auburn day 195 Home and Recruiting showed 100 points,
  Dec 7 reset and one due visit. After Instant vs Eastern Kentucky, Advance
  warned and Review kept the date. Pitches of 30, 30, 30 and 10 to Trey
  Warren left only his visit in the warning. Completed his visit and
  advanced without a prompt to day 202. Force-stop and restart retained
  Dec 13, 100 new points, Dec 14 reset and no due visit. See output/mobile/
  merge{Home,Board,Warning,Review,DueOnly,Clear,NewGame,Restart}.png.
  WebView reported cache initialization errors in mergeDiagnostics.txt.
  No AndroidRuntime crash. Emulator 5574 closed. Preflight only.
- Typecheck, 89 focused tests and 119 verification tests passed. First
  Electron capture matched the Home shortcut before the board loaded.
  Scoped readiness to the recruiting workspace with an enabled prospect.
  Repeated `npm run pr:screenshots` with keyboard, paging and week confirmation
  checks. Reviewed Home at 1280×800 and Recruiting at 1024×768, 1280×800
  and 1680×909. Logs in output/mobile/merge-{checks,build,verification,
  desktop,desktop-scoped,desktop-widths}.log. No certification run.
- Next REC-003/004 check the final offer opportunity and repeat the fully
  spent crossing on the final build on a physical phone. Complete the
  remaining desktop zoom and viewport checks and certify independently.
  The Home reminder is one part of PAGE-001, which remains TODO.
