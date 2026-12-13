// Exercise the original report without ever opening the player's save directory.
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { assertPathInsideRepo, treeDigest } from "../quality/lib/common.mjs";
import {
  REPOSITORY_ROOT,
  SCENARIO_PATH,
  blockedControlObservation,
  createProfileDatabase,
  diagnosticsEvaluation,
  evaluateBlockedObservation,
  launchPackagedApp,
  openSelectedGame,
  parseArguments,
  runStartFlow,
  stopPackagedApp,
  validateScenario
} from "./loop002-packaged-pregame-harness.mjs";

const args = parseArguments(process.argv.slice(2));
assert.equal(args.mode, "preflight");
const root = await assertPathInsideRepo(args["package-root"]);
const executable = await assertPathInsideRepo(args.executable);
assert.ok(!relative(root, executable).startsWith(".."));
const digest = (await treeDigest(root)).sha256;
assert.equal(digest, args["package-sha256"]);
const dir = await mkdtemp(join(tmpdir(), "cbb-reported-save-"));
console.log(dir);
const scenario = validateScenario(
  JSON.parse(await readFile(SCENARIO_PATH, "utf8"))
);
const future = scenario.cases.find(
  (c) => c.caseId === "future-home-no-blocker"
);
const golden = JSON.parse(
  await readFile(
    join(REPOSITORY_ROOT, "packages/test-fixtures/golden/v1/manifest.json"),
    "utf8"
  )
);
const goldenByPath = new Map(
  golden.members.map((item) => [item.relativePath, item])
);
const report = { packageSha256: digest, stage: "preflight", runs: [] };

async function withGame(run, phase, work) {
  const profilePath = join(dir, run.mode);
  const session = await launchPackagedApp({ executable, profilePath });
  try {
    const page = session.page;
    await page.locator(".sidebar-program__record span").first().waitFor();
    await work(page);
    await page.screenshot({ path: join(dir, run.mode + "-" + phase + ".png") });
  } finally {
    const cleanup = await stopPackagedApp(session, profilePath, dir);
    const diagnostics = session.diagnostics;
    run[phase] = { cleanup, diagnostics };
    assert.ok(cleanup.evaluation.passed && !cleanup.forced);
    assert.ok(diagnosticsEvaluation(diagnostics).passed);
  }
}

async function readFinal(page, id) {
  const box = page.locator(".game-box-score");
  await box.waitFor();
  assert.equal(await box.getAttribute("data-game-id"), id);
  const scoreboard = page.locator(
    '.game-scoreboard[data-game-state="persisted"]'
  );
  assert.equal(await scoreboard.getAttribute("data-game-id"), id);
  const scores = (
    await scoreboard
      .locator(".game-scoreboard__team > strong")
      .allTextContents()
  ).map(Number);
  assert.equal(scores.length, 2);
  assert.notEqual(scores[0], scores[1]);
  const rows = await box
    .locator(".live-game-team-box tbody tr")
    .allTextContents();
  assert.ok(rows.length > 0);
  assert.deepEqual(
    (await box.locator("tfoot .is-points").allTextContents()).map(Number),
    scores
  );
  const record = await page
    .locator(".sidebar-program__record span")
    .first()
    .innerText();
  assert.match(record, scores[0] > scores[1] ? /1[-–]1/ : /2[-–]0/);
  return { id, scores, record, rows };
}

for (const start of scenario.cases.filter((c) => c.kind === "start")) {
  const run = { mode: start.modeLabel };
  report.runs.push(run);
  try {
    run.fixture = await createProfileDatabase({
      profilePath: join(dir, run.mode),
      member: future.goldenMember,
      goldenByPath
    });
    await withGame(run, "played", async (page) => {
      const selected = await openSelectedGame(page, future);
      run.selected = selected;
      run.blocked = await blockedControlObservation(page, [
        selected.selectedOpponentName,
        ...future.requiredReasonPatterns
      ]);
      assert.ok(evaluateBlockedObservation(run.blocked).passed);
      const button = (name) =>
        page.getByRole("button", { name, exact: typeof name === "string" });
      await button("Return to Home").click();
      await button("Advance").click();
      await page
        .getByRole("heading", {
          name: selected.selectedOpponentName + " is ready for tipoff",
          exact: true
        })
        .waitFor();
      run.start = await runStartFlow(page, start, selected);
      if (start.modeLabel !== "Instant") {
        await button(
          start.modeLabel === "Watch"
            ? "Reveal next segment"
            : "Next checkpoint"
        ).click();
        await page.locator('.live-game-skeleton[aria-busy="false"]').waitFor();
        // An older recap uses the same workspace. It must not displace the
        // in-process Watch or Live Coach session or reset its revealed plays.
        const board = page.locator(".game-scoreboard");
        const before = await board.innerText();
        const plays = page.locator(".play-by-play-preview ol li");
        const revealed = await plays.allInnerTexts();
        assert.ok(revealed.length > 0);
        await button("Schedule").click();
        await button("Open Day 160 Timber Junction box score").click();
        const previous = page.locator(".game-box-score");
        await previous.waitFor();
        assert.notEqual(
          await previous.getAttribute("data-game-id"),
          selected.selectedGameId
        );
        await button("Home").click();
        await button("Resume game").click();
        await board.waitFor();
        assert.equal(
          await board.getAttribute("data-game-id"),
          selected.selectedGameId
        );
        assert.equal(await board.innerText(), before);
        assert.deepEqual(await plays.allInnerTexts(), revealed);
        run.resumedAfterRecap = true;
        await button("Sim to final").click();
      }
      run.result = await readFinal(page, selected.selectedGameId);
    });
    await withGame(run, "relaunched", async (page) => {
      // Count unique game rows in Schedule, where the fixture has one final
      // before advancing and exactly two after this result.
      await page
        .getByRole("navigation", { name: "Season tools" })
        .getByRole("button", { name: "Schedule", exact: true })
        .click();
      const { selectedDay, selectedOpponentName, selectedGameId } =
        run.selected;
      const link = page.getByRole("button", {
        name: `Open Day ${selectedDay} ${selectedOpponentName} box score`,
        exact: true
      });
      await link.first().waitFor();
      assert.equal(await link.count(), 1);
      const rows = page.locator("li[data-game-id]").filter({
        has: page.getByRole("button", { name: /box score$/i })
      });
      const finalIds = await rows.evaluateAll((items) =>
        items.map((item) => item.dataset.gameId)
      );
      assert.equal(finalIds.length, 2);
      assert.equal(finalIds.filter((id) => id === selectedGameId).length, 1);
      run.finalIds = finalIds;
      await link.click();
      assert.deepEqual(
        await readFinal(page, run.selected.selectedGameId),
        run.result
      );
    });
    run.passed = true;
    console.log(run.mode, run.result.id, run.result.scores, run.result.record);
  } catch (error) {
    run.error = error.stack;
    process.exitCode = 1;
    console.error(run.mode, error.message);
  } finally {
    await writeFile(join(dir, "results.json"), JSON.stringify(report, null, 2));
  }
}
