# Deliver a CBB Dynasty change from T3

## Start in the thread's worktree

Questions, investigations and reviews end with findings. For implementation,
honor any explicit local-only, draft, review-first or no-merge instruction.
Otherwise own one change from a fresh branch through a checked squash merge.
An issue is optional. Use the project reading order and evidence rules in
[AGENTS.md](../AGENTS.md). Keep existing work and saves intact.

1. Check `git status --short --branch`, `git worktree list` and
   `git fetch origin main`. Start independent work from current `origin/main`.
   If a local thread is on shared main, use T3's worktree handoff. Never reset
   someone else's branch or build from an unrelated unmerged change.
2. Check `git config --get core.hooksPath`. This Mac uses `scripts/git-hooks`
   across worktrees. On a fresh clone inspect the hooks before enabling them
   with `git config --local core.hooksPath scripts/git-hooks`. They reject
   detached commits and direct main pushes. They are local safeguards.
3. Use Node 24.18.0, npm 11.16.0 and the pinned Rust toolchain. On this Mac
   prefix npm commands with `mise exec node@24.18.0 --` if needed. Run
   `npm ci` in the worktree. Use isolated saves and ports. Historical evidence
   and local profiles stay in the original checkout. Never copy a live save
   or package into a PR.

## Phone updates

Keep the current phone download available while Gavin tries it and sends
feedback. A wave can span several threads and PRs. With each change, record
the affected touch flow and any outstanding Android checks in the PR or
linked handoff. Use focused tests and phone-sized previews during iteration.
Keep required CI and review in place. Label preview evidence accurately.

### What's in this wave?

Fetch main and compare it with the last update handed to Gavin. This local
Git ref is shared by the Mac's worktrees. It tracks delivery only. Installation
and device verification need separate confirmation.

```sh
set -e
git fetch origin main
base=$(git rev-parse --verify -q refs/cbb/phone-handoff || true)
head=$(git rev-parse origin/main)
if [ -n "$base" ] && git merge-base --is-ancestor "$base" "$head"; then
  git log --first-parent --reverse --oneline "$base..$head"
else
  echo "Check the previous phone handoff for the starting revision."
fi
```

On first use or after a history change, compare against the last confirmed
download SHA if known. Leave the captured ref value in `base` unchanged.
If the previous delivery is unknown, say so. Review the actual
changes and open PRs. Summarize player-facing changes separately from work
still in review. A local test APK or a matching version name cannot establish
what Gavin received.

### Update my phone

1. Coordinate one owner. Finish the requested changes through normal review
   and merge. Flag any blocked or excluded requests before handoff. Refresh
   the comparison above and pin the combined main SHA. Later merges belong
   to the next wave. If nothing affecting the phone changed, reuse the
   existing download unless Gavin requested a rebuild.
2. Use a clean isolated checkout at that SHA. Check `mac-queue status` and
   `mac-queue storage`. Run the [Android build](../apps/android/README.md#build-on-the-mac)
   once for the wave. Keep the same signing identity. Record the source SHA,
   version, APK path and SHA-256. Reuse that exact APK for all the checks.
3. After releasing the build slot, use the game queue to test the in-place
   update over the previous version with a disposable saved dynasty. Check
   each changed flow by touch, then quit and relaunch to verify the save.
   Follow the [verification workflow](verification-workflow.md). On failure,
   preserve the evidence and keep the previous download and checkpoint.
4. Hand off one verified update through the authorized delivery path. Include
   what changed, what missed the cutoff, what to try and any device gaps.
   Record the handoff details with the download. Only after successful
   delivery, advance the local checkpoint using the exact values from the
   comparison, even if main has moved since the build.

```sh
git update-ref refs/cbb/phone-handoff "${head:?}" "${base?}"
```

If the checkpoint changed concurrently, reconcile the two deliveries before
retrying. Never move it back over a newer handoff. Keep the app installed
and choose **Update**. Cancel if Android asks to uninstall.

## Validate and open the PR

Run focused tests first. Examples include `npm run test:ts`,
`cargo test -p sim-world`, `npm run test:verification` and `npm run ci:check`.
Follow [testing](testing.md) and the [verification workflow](verification-workflow.md)
for the actual scope. Check the staged diff and the full diff from origin/main
including `git diff --check`. Stage only owned paths and commit on the thread
branch. Push with `git push -u origin HEAD`. Use the T3 PR tools when available
or the GitHub connector, base main, and the [template](../.github/pull_request_template.md).
Link the PR in T3. Keep fixes on that branch.

### Put screenshots directly in the PR

For UI changes, embed the affected journey in the PR description. Capture the
real route on an isolated save for runtime claims. Review each PNG for the
right state, clipping and private data. For a quick Electron fixture preview,
run the following in the worktree. The first command captures Dashboard and
Schedule. Use the second form to select a different screen.

```sh
npm run pr:screenshots
npm run pr:screenshots -- premium-recruiting-1680.png
```

Choose names from [the capture list](../apps/desktop/scripts/run-visual-capture.mjs).
After pushing the source, publish only the reviewed files. For example, run

```sh
npm run --silent pr:publish -- output/pr-screenshots/premium-dashboard-1680.png
```

The same command accepts explicit PNG paths from real runs. It prints Markdown
for the PR body, including a source revision and clickable inline images.
Paste that output under Screenshots, label each route, viewport and save or
fixture, and verify the rendered images. Refresh after a visual change.
Keep before and after revisions clearly identified. If the evidence branch
advanced, retry the normal push via the helper. Never force-push.

Only one to three PNGs totaling up to 2 MiB are published per invocation.
The private `pr-screenshots` branch holds images separately from main. Links
use immutable commits and survive deletion of the feature branch. Never merge
that image branch. CI also keeps two fixture previews for three days on UI PRs.
Those previews are diagnostic. They cannot certify gameplay, persistence or
the manual visual matrix. Keep large captures and database snapshots local.

## Check, merge and verify

Read current-head checks, feedback and unresolved threads. Fix failures,
including any merge conflicts. Wait with T3's PR watch when needed. Require a
non-draft, mergeable PR to main, no outstanding changes requested, all review
threads resolved and successful selected checks. Code PRs run the desktop
build, TypeScript and verification tests. Rust changes select crate tests, UI paths select
fixture previews and dependency changes select audits. Docs-only PRs use
whitespace and secret checks. Full native verification and the three desktop
packages run on main and can be dispatched manually.
Only unselected jobs may skip. Missing, stale, cancelled or failed results
block merge. Obtain human review for save migrations, destructive recovery or
release safeguards. Product acceptance still needs independent reproduction.

1. From the clean PR worktree run
   `bash scripts/agent/merge-slot.sh acquire <reviewed-head-sha>`.
   The two-minute lease serializes cooperating worktrees on this clone. If
   busy, wait for release. Integrate a newer main and revalidate if required.
2. Recheck the base, head, reviews and checks immediately. Squash merge with
   the reviewed head SHA as a precondition. Never bypass the hook or approve
   your own work. The lease cannot exclude another clone or GitHub users.
3. Always run `bash scripts/agent/merge-slot.sh release <token>`, even on
   failure. Never hold a lease while waiting on CI. Confirm the merged SHA,
   stop the watch and check relevant main verification and unsigned packages.
   A package build alone cannot close a gameplay task.
4. Report the PR, merged SHA, checks, evidence and outstanding failures.
   Settle a completed T3 thread at handoff. Keep blocked work active.
