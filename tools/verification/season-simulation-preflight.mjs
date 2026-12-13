// Development-only cross-season regression. All game actions use visible controls.
import { observeSeasonResult } from "./game-result-observations.mjs";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { join, relative } from "node:path";
import { assertPathInsideRepo, treeDigest } from "../quality/lib/common.mjs";
import {
  REPOSITORY_ROOT,
  createProfileDatabase,
  diagnosticsEvaluation,
  launchPackagedApp,
  parseArguments,
  stopPackagedApp
} from "./loop002-packaged-pregame-harness.mjs";

const argv = process.argv.slice(2);
const secondSeason = argv.includes("--second-season");
const fresh = argv.includes("--division-one");
const args = parseArguments(
  argv.filter((arg) => arg !== "--second-season" && arg !== "--division-one")
);
assert.equal(args.mode, "preflight");
const root = await assertPathInsideRepo(args["package-root"]);
const executable = await assertPathInsideRepo(args.executable);
assert.ok(!relative(root, executable).startsWith(".."));
const digest = (await treeDigest(root)).sha256;
assert.equal(digest, args["package-sha256"]);
const dir = await mkdtemp(join(tmpdir(), "cbb-season-preflight-"));
console.log(dir);
const profilePath = join(dir, "profile");
const scenario = JSON.parse(
  await readFile(
    join(REPOSITORY_ROOT, "quality/scenarios/loop009-season-simulation.json"),
    "utf8"
  )
);
assert.equal(scenario.stage, "development");
const golden = JSON.parse(
  await readFile(
    join(REPOSITORY_ROOT, "packages/test-fixtures/golden/v1/manifest.json"),
    "utf8"
  )
);
if (fresh) await mkdir(profilePath);
const fixture = fresh
  ? {
      program: "Auburn",
      seed: "8675309",
      databasePath: join(profilePath, "save-data", "cbb-dynasty.sqlite")
    }
  : await createProfileDatabase({
      profilePath,
      member: scenario.goldenMember,
      goldenByPath: new Map(golden.members.map((m) => [m.relativePath, m]))
    });
const report = {
  stage: "preflight",
  packageRoot: root,
  packageSha256: digest,
  fixture,
  started: new Date().toISOString(),
  sessions: []
};
const save = () =>
  writeFile(join(dir, "report.json"), JSON.stringify(report, null, 2));
const button = (page, name) =>
  page.getByRole("button", { name, exact: typeof name === "string" });
const nav = (page, name) =>
  button(
    page.getByRole("navigation", {
      name: name === "Schedule" ? "Season tools" : "Primary"
    }),
    name
  ).click();
const record = (page) =>
  page.locator(".sidebar-program__record span").first().innerText();
async function capture(page, name) {
  const text = await page.locator("body").ariaSnapshot();
  await writeFile(join(dir, name + ".txt"), text);
  await page.screenshot({ path: join(dir, name + ".png") });
  console.log(
    new Date().toISOString(),
    name,
    await record(page).catch(() => "setup")
  );
}
async function run(name, work) {
  const setup = fresh && name === "home";
  const session = await launchPackagedApp({
    executable,
    profilePath,
    fresh: setup
  });
  const page = session.page;
  page.setDefaultTimeout(90000);
  try {
    if (setup) {
      await button(page, "Create a dynasty").click();
      const seed = page.getByRole("textbox", {
        name: "Deterministic universe seed"
      });
      assert.equal(await seed.inputValue(), fixture.seed);
      await button(page, "Create dynasty").click();
      await button(page, /^Auburn Tigers program mark/).click();
      await button(page, /Accept Auburn control|Sign with Auburn/).click();
      await button(page, "Confirm appointment").click();
      await button(page, "Sim season").waitFor();
    }
    await page.locator(".sidebar-program__record span").first().waitFor();
    await capture(page, name);
    await work(page);
  } catch (error) {
    report.error = String(error);
    await capture(page, "failure").catch(() => {});
    throw error;
  } finally {
    const cleanup = await stopPackagedApp(session, profilePath, dir);
    const diagnostics = session.diagnostics;
    report.sessions.push({ name, cleanup, diagnostics });
    await save();
    assert.ok(cleanup.evaluation.passed && !cleanup.forced);
    assert.ok(diagnosticsEvaluation(diagnostics).passed);
  }
}
async function start(page) {
  await button(page, "Sim season").click();
  await button(page, "Start simulation").click();
}
async function readBox(page, gameId) {
  const box = page.locator(".game-box-score");
  await box.waitFor();
  assert.equal(await box.getAttribute("data-game-id"), gameId);
  const scores = (await box.locator("tfoot .is-points").allTextContents()).map(
    Number
  );
  assert.equal(scores.length, 2);
  assert.ok(scores.every(Number.isInteger));
  assert.notEqual(scores[0], scores[1]);
  const players = await box
    .locator(".live-game-team-box tbody tr")
    .allTextContents();
  assert.ok(players.length > 0);
  const venue = await page.locator(".game-scoreboard__state").innerText();
  return { gameId, scores, players, venue };
}
const rows = (page) => page.locator("li[data-game-id]");
// Only inspect the disposable database after the UI has reopened the archive
// and Electron has exited. Game IDs can repeat in different seasons.
function verifyArchive(year, ids, displayedRecord) {
  const db = new DatabaseSync(fixture.databasePath, { readOnly: true });
  try {
    const programId = fresh ? "prg_00000002" : scenario.programId;
    const games = db.prepare(
      "SELECT game_id, authoritative_digest, result_json FROM archived_detailed_game_results WHERE season_id = ?"
    );
    let wins = 0;
    const digests = new Map();
    for (const row of games.iterate("ssn_" + String(year).padStart(8, "0"))) {
      const game = JSON.parse(row.result_json);
      assert.equal(game.gameId, row.game_id);
      assert.equal(game.authoritativeDigest, row.authoritative_digest);
      assert.ok(!digests.has(game.gameId));
      digests.set(game.gameId, game.authoritativeDigest);
      for (const team of [game.home, game.away]) {
        const sum = (key) =>
          team.players.reduce((total, p) => total + p[key], 0);
        assert.equal(sum("points"), team.points);
        assert.equal(
          sum("minutesSeconds"),
          5 * (2400 + 300 * game.overtimePeriods)
        );
      }
      assert.notEqual(game.home.points, game.away.points);
      const [ours, opponent] =
        game.home.programId === programId
          ? [game.home, game.away]
          : [game.away, game.home];
      assert.equal(ours.programId, programId);
      if (ours.points > opponent.points) wins++;
    }
    assert.deepEqual(new Set(digests.keys()), new Set(ids));
    const losses = ids.length - wins;
    assert.equal(
      displayedRecord.match(/\d+[-–]\d+/)?.[0].replace("–", "-"),
      `${wins}-${losses}`
    );
    return { wins, losses, digests: Object.fromEntries(digests) };
  } finally {
    db.close();
  }
}
async function openBox(page, row) {
  const id = await row.getAttribute("data-game-id");
  await button(row, /box score$/i).click();
  return readBox(page, id);
}
await run("home", async (page) => {
  const before = await record(page);
  await button(page, "Sim season").click();
  const dialog = page.getByRole("dialog");
  assert.ok(
    (await dialog.innerText())
      .toUpperCase()
      .includes((fresh ? fixture.program : scenario.program).toUpperCase())
  );
  await capture(page, "confirm");
  await button(dialog, "Cancel").click();
  assert.equal(await record(page), before);
  await start(page);
  await dialog
    .locator("dd")
    .last()
    .getByText(/^[1-9]/)
    .waitFor();
  await button(dialog, "Pause simulation").click();
  await dialog.getByRole("heading", { name: "Season paused" }).waitFor();
  await capture(page, "paused");
  report.pausedDay = Number(await dialog.locator("dd").nth(1).innerText());
  await button(dialog, "Back to Home").click();
  await page
    .getByRole("heading", { name: new RegExp(`^Day ${report.pausedDay} ·`) })
    .waitFor();
  report.paused = await record(page);
  assert.match(report.paused, fresh ? /0[-–]1|1[-–]0/ : /1[-–]1|2[-–]0/);
});
await run("resumed", async (page) => {
  assert.equal(await record(page), report.paused);
  await nav(page, "Schedule");
  await start(page);
  const startYear = button(page, /^Start 2027/);
  const alert = page.getByRole("dialog").getByRole("alert");
  await startYear.or(alert).first().waitFor({ timeout: 600000 });
  if (await alert.count()) throw new Error(await alert.innerText());
  report.record = await record(page);
  const review = page.getByRole("region", { name: "Offseason review summary" });
  await review.waitFor();
  if (fresh) {
    const champions = await review
      .locator(".offseason-review-seal__champions strong")
      .allInnerTexts();
    assert.equal(champions.length, 2);
    assert.ok(champions.every((name) => name.trim().length > 0));
  } else
    await review
      .getByText(scenario.expectedChampion, { exact: true })
      .waitFor();
  await capture(page, "review");
  report.review = await page
    .getByRole("region", { name: "Offseason review summary" })
    .innerText();
});
await run("reopened", async (page) => {
  assert.equal(await record(page), report.record);
  const review = page.getByRole("region", { name: "Offseason review summary" });
  await review.waitFor();
  assert.equal(await review.innerText(), report.review);
  await button(page, "Latest box score").click();
  const latest = page.locator(".game-box-score");
  await latest.waitFor();
  const latestId = await latest.getAttribute("data-game-id");
  await nav(page, "Home");
  await button(page, "View all results").click();
  const finals = rows(page);
  await finals.first().waitFor();
  report.games = await finals.evaluateAll((items) =>
    items.map((i) => i.dataset.gameId)
  );
  const [, w, l] = report.record.match(/(\d+)[-–](\d+)/);
  assert.equal(report.games.length, Number(w) + Number(l));
  assert.ok(report.games.length > (fresh ? 30 : 31));
  assert.equal(new Set(report.games).size, report.games.length);
  assert.equal(
    await button(finals, /box score$/i).count(),
    report.games.length
  );
  await capture(page, "schedule");
  report.tournament = await openBox(page, finals.last());
  assert.equal(report.tournament.gameId, latestId);
  assert.match(report.tournament.venue, /^neutral court$/i);
  assert.match(report.tournament.gameId, /^gam_2026/);
  await capture(page, "tournament");
  await nav(page, "Home");
  await button(page, /^Start 2027/).click();
  const failure = page.getByRole("alert");
  await page
    .getByText(/Welcome to 2027/)
    .or(failure)
    .first()
    .waitFor();
  if (await failure.count()) throw new Error(await failure.first().innerText());
  await capture(page, "year-two");
  assert.match(await record(page), /0[-–]0/);
  for (let step = 0; step < 3; step++) {
    const advance = button(page, "Advance");
    await advance.click();
    await page.locator(".season-advance:disabled").waitFor({ state: "hidden" });
    if (await page.locator(".live-game-launch").count()) break;
  }
  if (!(await page.locator(".live-game-launch").count()))
    await button(page.locator(".next-game-panel__actions"), /Open Day/).click();
  await page
    .locator(".live-game-mode-picker label")
    .filter({ has: page.getByRole("radio", { name: /Instant/i }) })
    .click();
  const instant = button(page, /^Start Instant$/i);
  const id = await instant.getAttribute("data-game-id");
  await instant.click();
  await page.locator('.game-scoreboard[data-game-state="persisted"]').waitFor();
  report.opener = await readBox(page, id);
  await button(page, /^Return to Home/i).click();
  await page.locator(".next-game-panel").waitFor();
  await capture(page, "opener-saved");
  report.nextRecord = await record(page);
  assert.match(report.nextRecord, /0[-–]1|1[-–]0/);
});
await run("next-season-restored", async (page) => {
  assert.equal(await record(page), report.nextRecord);
  await nav(page, "Schedule");
  assert.deepEqual(await openBox(page, rows(page).first()), report.opener);
  report.downstream = await observeSeasonResult(page, report.opener.gameId);
  await nav(page, "History");
  await page.getByRole("tab", { name: /2026 Archived season/i }).click();
  const archive = page.getByRole("region", { name: "Archived game ledger" });
  const recaps = button(archive, /Open archived 2026 game recap/i);
  await recaps.first().waitFor();
  assert.equal(await recaps.count(), report.games.length);
  assert.deepEqual(
    await rows(archive).evaluateAll((items) =>
      items.map((item) => item.dataset.gameId)
    ),
    report.games
  );
  await capture(page, "history");
  await recaps.last().click();
  assert.deepEqual(
    await readBox(page, report.tournament.gameId),
    report.tournament
  );
  await capture(page, "archived-tournament");
});
if (secondSeason) {
  await run("year-two-resumed", async (page) => {
    assert.equal(await record(page), report.nextRecord);
    await nav(page, "Home");
    await start(page);
    const advance = button(page, /^Start 2028/);
    const alert = page.getByRole("alert");
    await advance.or(alert).first().waitFor({ timeout: 600000 });
    if (await alert.count()) throw new Error(await alert.first().innerText());
    await capture(page, "year-two-review");
    const finalRecord = await record(page);
    await button(page, "View all results").click();
    const finals = rows(page);
    await finals.first().waitFor();
    const ids = await finals.evaluateAll((items) =>
      items.map((i) => i.dataset.gameId)
    );
    const [, wins, losses] = finalRecord.match(/(\d+)[-–](\d+)/);
    assert.equal(ids.length, Number(wins) + Number(losses));
    assert.ok(ids.length > 31);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(await button(finals, /box score$/i).count(), ids.length);
    report.secondSeason = { finalRecord, ids };
    assert.deepEqual(await openBox(page, finals.first()), report.opener);
    await nav(page, "Home");
    await advance.click();
    await page
      .getByText(/Welcome to 2028/)
      .or(alert)
      .first()
      .waitFor();
    if (await alert.count()) throw new Error(await alert.first().innerText());
    await capture(page, "year-three");
    assert.match(await record(page), /0[-–]0/);
  });
  await run("year-three-restored", async (page) => {
    assert.match(await record(page), /0[-–]0/);
    await nav(page, "History");
    for (const [year, ids, expected] of [
      [2027, report.secondSeason.ids, report.opener],
      [2026, report.games, report.tournament]
    ]) {
      await page
        .getByRole("tab", { name: new RegExp(year + " Archived season", "i") })
        .click();
      const archive = page.getByRole("region", {
        name: "Archived game ledger"
      });
      const recaps = button(
        archive,
        new RegExp("Open archived " + year + " game recap", "i")
      );
      await recaps.first().waitFor();
      assert.equal(await recaps.count(), ids.length);
      assert.deepEqual(
        await rows(archive).evaluateAll((items) =>
          items.map((item) => item.dataset.gameId)
        ),
        ids
      );
      await recaps.nth(ids.indexOf(expected.gameId)).click();
      assert.deepEqual(await readBox(page, expected.gameId), expected);
      await capture(page, "reopened-" + year);
      await nav(page, "History");
    }
  });
}
report.archives = {
  2026: verifyArchive(2026, report.games, report.record)
};
if (report.secondSeason) {
  report.archives[2027] = verifyArchive(
    2027,
    report.secondSeason.ids,
    report.secondSeason.finalRecord
  );
}
report.finished = new Date().toISOString();
await save();
