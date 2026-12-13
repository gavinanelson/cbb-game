# Playability completeness audit

Status: **Incomplete — do not describe the game as fully playable.**

## Current user-observed override — 2026-08-03

The historical evidence below does **not** certify the current working tree or
the user's current saved dynasty. The user reports that the visible
`Open Game -> Live Coach / Watch / Instant -> Play` flow does not start a game.
They also report primary Strategy, Practice, and Development destinations as
unavailable. These are open P0/P1 failures regardless of older unit, fixture,
browser-checkpoint, packaged-story, or soak results.

The project has been reset to a dependency-ordered verification process:

- current state and next work: [`work-status.md`](work-status.md);
- canonical backlog: [`orchestrator-worklist.md`](orchestrator-worklist.md);
- runtime/persistence/visual evidence loop:
  [`verification-workflow.md`](verification-workflow.md).

Do not change the status above until the new workflow reproduces and closes the
current failures on one fingerprinted build/save and the independent release
gates pass.

Validated checkpoint (2026-07-31):

- A locally packaged unsigned macOS build passed the exact 21-boundary,
  two-profile journey in
  `apps/desktop/artifacts/verification/packaged-story-journey.json`.
- The live browser build passed all 12 connected-domain checkpoints in
  `apps/desktop/artifacts/verification/browser-preview-story-smoke.json`.
- The browser Game Plan journey changed the saved pace, reloaded exact strategy
  equality, then restored the original plan in
  `apps/desktop/artifacts/verification/game-plan-browser-lifecycle.json`.
- The browser Careers journey committed a retention action, reloaded the exact
  index and player record, then opened and cancelled an irreversible draft
  departure without another mutation in
  `apps/desktop/artifacts/verification/careers-browser-lifecycle.json`.
- The connected sidebar audit reached all 24 routes with no shell, stuck
  loading state, HTTP failure, console error, or page error in
  `apps/desktop/artifacts/verification/sidebar-route-audit.json`.
- The browser Programs capability proof confirmed the production App cannot be
  replaced by a `?prototype=` query, rendered all eight authoritative facility
  rows, exposed only commands supported by published authority, and survived an
  exact reload with no HTTP, console, or page errors in
  `apps/desktop/artifacts/verification/programs-browser-capability.json`.
- The 30-year full-universe soak completed 169,260 regular-season and 2,940
  postseason games with no failed check in
  `artifacts/verification/final-30y-sim-soak/sim-soak-report.json`.
- Twelve-season strategy and financial soaks passed 4,368 program-seasons in
  `artifacts/verification/final-m12-production-strategy-soak.json` and
  `artifacts/verification/final-as20-financial-soak.json`; the three-season,
  two-authority Careers baseline is recorded in
  `artifacts/verification/final-careers-balance-soak.json`.
- These passes validate the implemented career spine; they do not waive any
  blocking gap listed below.

The acceptance story is a continuous packaged-Electron career:

1. Create a dynasty and choose Program or Coach control.
2. Manage roster, rotation, game plan, development, recruiting, retention,
   economy, staff, facilities, and program decisions.
3. Advance the authoritative calendar and play, watch, coach, or simulate every
   controlled game while the national slate resolves exactly once.
4. Complete conference tournaments, selection, national/secondary postseason,
   awards, records, and season history.
5. Resolve transfer, draft, recruiting, contract, staff, facility, and carousel
   offseason decisions.
6. Begin the next season with a valid schedule and roster, then quit and reload
   the exact authoritative state.

## Historical route matrix — 2026-07-31

| Route                  | Current authority               | Completion state                                                        |
| ---------------------- | ------------------------------- | ----------------------------------------------------------------------- |
| Week Dashboard         | Dynasty/season persistence      | Connected regular-season and season-transition command surface          |
| Inbox & News           | Derived dynasty operations feed | Connected read-only feed                                                |
| Recruiting             | Recruiting persistence          | Working slice                                                           |
| Live Game              | Live-game persistence           | Working slice                                                           |
| My Team                | Roster/rotation persistence     | Working slice                                                           |
| Rotations              | Roster/rotation persistence     | Connected atomic 200-minute editor                                      |
| Game Plan              | Game-plan persistence           | Connected revision-guarded season strategy editor                       |
| Practice & Development | Development persistence         | Connected planning slice; Basketball/live-game projection in validation |
| Schemes                | Game-plan persistence           | Connected offense/defense install editor consumed by live games         |
| Staff                  | Programs persistence            | Connected read-only staff, contract, security, and offer view           |
| NIL & Retention        | Careers persistence             | Connected retention, portal, return, and draft decision command surface |
| Program Overview       | Universe/program persistence    | Connected read-only overview                                            |
| Facilities             | Programs persistence            | Connected inventory and revision-guarded active-project advancement     |
| Finances & Boosters    | Economy/Programs persistence    | Working economy slice plus atomic booster-request command               |
| Schedule               | Season persistence              | Working current-season slice                                            |
| League Overview        | Universe persistence            | Working directory                                                       |
| Scores                 | Season and game persistence     | Working current-season slice                                            |
| Standings              | Season persistence              | Working current-season slice                                            |
| Rankings               | Season persistence              | Working current-season slice                                            |
| Statistics             | League standings persistence    | Connected current-season team aggregates; player aggregates absent      |
| National Tournament    | Postseason persistence          | Connected archived selection and national-bracket projection            |
| History                | Postseason archive persistence  | Connected season index and controlled-program archive detail            |
| Leaderboards           | League standings persistence    | Connected current-season team leaderboard; historical queries absent    |
| Settings               | Storage persistence             | Working backup/recovery slice                                           |
| New Dynasty            | Dynasty/control persistence     | Connected league generation and coaching appointment                    |
| Roster                 | Roster/rotation persistence     | Legacy deep-link to the authoritative My Team surface                   |

## Blocking gaps

- Source-level calendar progression now persists conference, national, and
  secondary postseason progress, stops before each controlled-program
  tournament game, and resumes that game through the existing Instant, Watch,
  or Live Coach boundary. A focused native journey proves cancel/relaunch,
  unique pending-game identity, byte-exact archive/history equivalence with the
  all-AI baseline, and year-two rollover. Browser and packaged acceptance of
  this new source checkpoint remain required.
- Season-keyed preservation and lookup of prior-year detailed game analytics,
  the national bracket, and archived controlled-program results now cross the
  strict native/Electron boundary. Persisted detailed-game results now also
  aggregate into a strict player season-statistics command and connected route;
  staged-addon browser proof is still pending. Broader history search and
  historical leaderboards remain absent.
- Postseason completion now persists a durable offseason-review stop before any
  rollover deletion. The stop exposes exact Recruiting, Economy, Development,
  Careers, and Programs revision/digest witnesses; ordinary advance is a
  no-write replay, close/reopen preserves the five authorities, and only an
  explicit commit can begin year two. The commit still replaces/reinitializes
  parts of Economy and Programs instead of carrying every longitudinal balance,
  contract, facility, and staff outcome forward, so the broader cross-domain
  offseason lifecycle remains incomplete.
- Season game-plan and scheme settings now have production persistence,
  revision-guarded commands, and direct live-game consumption. Per-opponent
  assignments and player fit projections remain absent. Staff and facility
  state have a connected Programs projection. An already-authorized active
  facility project can advance through its revision-guarded native boundary;
  project creation/funding and staff hiring, firing, assignment, contract, and
  carousel commands remain absent.
- Retention conversations, portal choice/entry/return, draft
  declaration/withdrawal/finalization, and mock-draft refresh now use one
  revision-guarded Careers command boundary and survive relaunch. Compensation
  renegotiation and committing an actual portal offer remain blocked until the
  Economy domain exposes the required atomic funding/transfer authority.
  Final professional departures and active portal participation now project
  into controlled-roster eligibility, repair only invalidated rotation minutes,
  feed live-game inputs, and carry into Basketball rollover. No destination is
  invented. Actual portal enrollment and Economy agreement settlement still
  require one atomic cross-domain commit.
- Development training, progression, shared-floor, chemistry, and recovery
  decisions persist inside Development. Source now projects the controlled
  program's skill, tendency, academic-eligibility, fatigue, workload, and
  injury outcomes into roster, live-game, and rollover Basketball views. The
  focused Rust journey now proves a visible training/fatigue change reaches
  both roster and detailed-game inputs and survives relaunch; browser and
  year-two acceptance remain required.
- Coach Career control exists, but firing, hiring, contract, job-security, and
  carousel outcomes are not playable.
- Current-season team scoring, defense, margin, record statistics, and
  leaderboards are connected from the persisted league snapshot. Persisted
  current/archived player season aggregates are connected in source and pass
  focused native/renderer tests; staged browser acceptance is pending. Full
  award/record categories, historical leaderboards, and searchable history are
  not exposed end to end.
- Long-run performance, strategy validity, and isolated financial/Careers
  invariants now pass their dedicated soaks. The 30-year aggregate still skips
  integrated nine-domain orchestration, integrated year rollover, longitudinal
  player/coach change, persisted bulk standings, and packaged UI/platform
  behavior; those skips remain release gaps rather than being counted as
  passes.
- The editor/pack workflow has no production desktop route.
- The old renderer prototype query bypass is removed from the production entry
  point; capture-only prototypes remain isolated from the shipped app path.
- The production shell no longer publishes fixture-only week, opponent,
  decision-count, or sidebar-notification claims before authoritative data is
  loaded. Runtime badges are derived from loaded roster state or omitted.
- The exact route-level findings and implementation order are recorded in
  `apps/desktop/artifacts/verification/remaining-playability-gaps.json`; its
  current release decision is `playableMultiSeasonCareer: false`.

## Release gate

Do not mark this audit complete until two independently seeded packaged careers
reach year two, every sidebar destination has an authoritative or intentionally
removed implementation, every enabled mutation survives relaunch, and the
complete journey passes with no placeholder or demo-only production route.
