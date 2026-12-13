# CBB Dynasty

CBB Dynasty is a college basketball coaching and management simulation in
development. We build for phones first and adapt the same game to desktop
afterward. Rust owns the simulation and SQLite saves. The instructions below
cover the browser preview and Electron desktop app.

For agent work, see the [T3 and GitHub workflow](docs/AGENT_GIT_WORKFLOW.md)
for worktrees, checks, inline PR screenshots and merging.

## Open the browser preview

From the repository root:

```sh
npm install
npm run build:native:dev
npm run dev:browser
```

Open [http://localhost:5173](http://localhost:5173). The browser preview uses
the same staged native addon and save-command boundaries as the desktop app.
Its local career is stored under `apps/desktop/.cbb-preview/`.

If T3 Code's collaborative browser isolates `localhost`, open the same server
through the Mac's active LAN address instead. List the active address with:

```sh
for device in en0 en1; do ipconfig getifaddr "$device" 2>/dev/null; done
```

Then open `http://<active-address>:5173/`. For the current workstation session,
that address is [http://192.168.53.7:5173](http://192.168.53.7:5173).

Verify both renderer transforms and the native save bridge at any time:

```sh
npm run preview:health
```

`dev:browser` listens on all local interfaces and remains independent of the
Electron window lifecycle. Stop it with `Ctrl+C`.

## Run the desktop app

```sh
npm run build:native:dev
npm run dev
```

On Gavin's Mac, use `mac-queue build -- npm run build:native:dev` first.
After it finishes, run `mac-queue game -- npm run dev`.

## Simulate a season

Open a dynasty and choose **Sim season** on Home or Schedule. Check the
program and year, then select **Start simulation**. The game uses Instant
for the remaining regular-season and tournament matchups. Each final saves
as it happens. **Pause simulation** stops after the current step. Use **Sim
season** again to continue from the saved schedule.

If **Resume game** appears, finish the Watch or Live Coach game in progress
first. To play a single upcoming game, use **Advance** until tipoff, open
the matchup, choose your mode and press its Start button.

At season review, check the results before choosing **Start** for the next
year. The prior season's games are in **History → Archived season**.

## Recruit an incoming class

On Android, open **Recruiting** to see **Targets** and your roster needs.
Set up the budget if prompted. In **Class**, select a position to find
replacements. Tap **You** to rank the class by your school’s standing.
On desktop, use the class plan and sort by **Best chance**. Check the signing
week on each prospect. Transfers decide in the offseason. High school
recruits in new cycles can stay open through conference play.

1. Add a prospect to your targets. **Scout** spends 5 of your 100 weekly
   attention points and reveals two more priorities. Priority labels help
   you sort your board. You still choose where to spend attention.
2. **Pitch** a strength the recruit values. Choose a coach and an amount.
   Returns taper after 10 and 20 points spent on that player in a week.
   Schedule a themed **Visit** and complete it when due to earn the boost.
3. **Make offer** sets one year of NIL, a role and a minutes range.
   Sending it reserves the money. Withdrawing an outstanding offer or
   losing the race frees it. A verbal can change before signing.
4. In the offseason, **Advance recruiting week** moves the dynasty seven
   days. During the season, the calendar handles weekly decisions. Check
   **Review** for changes and **Commits** for your commitments on Android.

## Validate the build

```sh
npm run typecheck
npm run test:ts
cargo test --workspace
npm run build
```

Release packaging and the complete verification matrix are documented in
[`docs/testing.md`](docs/testing.md) and [`docs/release-matrix.md`](docs/release-matrix.md).
