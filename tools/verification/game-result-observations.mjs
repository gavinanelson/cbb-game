import assert from "node:assert/strict";

// These three golden saves start before the controlled program's first game.
// Its season totals must therefore reconcile exactly to this one box score.
function parseRecord(text) {
  const match = text.match(/(\d+)\s*[-–]\s*(\d+)/);
  assert.ok(match, `Expected a win-loss record, received ${text}`);
  const wins = Number(match[1]),
    losses = Number(match[2]);
  return { games: wins + losses, wins, losses };
}

async function readProgramRecord(page) {
  const label = page.locator(".sidebar-program__record span").first();
  await label.waitFor({ state: "visible" });
  return parseRecord(await label.innerText());
}

async function visit(page, name) {
  const nav = page.getByRole("navigation", { name: "Primary" });
  await nav.getByRole("button", { name, exact: true }).click();
}

async function observeStandings(page, record, points, against) {
  await visit(page, "League");
  await page.getByRole("tab", { name: "Standings", exact: true }).click();
  const standing = page.locator("tr.is-active-program");
  await standing.waitFor({ state: "visible" });
  const cells = await standing.locator("td,th").allTextContents();
  const standings = parseRecord(cells[5]);
  assert.deepEqual(standings, record);
  if (record.games === 0) {
    assert.deepEqual(cells.slice(6, 8), ["—", "—"]);
  } else {
    assert.equal(Number(cells[6]), points);
    assert.equal(Number(cells[7]), against);
  }
  return standings;
}

export async function observePregameSeason(page) {
  const record = await readProgramRecord(page);
  const standings = await observeStandings(page, record, 0, 0);
  await visit(page, "Home");
  return { record, standings };
}

async function scoreboard(page, gameId) {
  const board = page.locator('.game-scoreboard[data-game-state="persisted"]');
  await board.waitFor({ state: "visible" });
  assert.equal(await board.getAttribute("data-game-id"), gameId);
  const values = await board
    .locator(".game-scoreboard__team > strong")
    .allInnerTexts();
  assert.equal(values.length, 2);
  const [home, away] = values.map(Number);
  assert.ok(Number.isInteger(home) && Number.isInteger(away) && home !== away);
  return { home, away };
}

export async function observeSeasonResult(page, gameId) {
  const score = await scoreboard(page, gameId);
  const official = await page
    .getByText("Official result", { exact: true })
    .isVisible();
  assert.ok(official);
  const record = await readProgramRecord(page);
  const program = (
    await page.locator(".sidebar-program__copy > strong").textContent()
  ).trim();
  const box = page.locator(".game-box-score");
  await box.waitFor({ state: "visible" });
  assert.equal(await box.getAttribute("data-game-id"), gameId);
  const teams = await box.locator(".live-game-team-box").evaluateAll((nodes) =>
    nodes.map((node) => ({
      name: node.querySelector("header > span > strong").textContent.trim(),
      total: Number(node.querySelector("tfoot .is-points").textContent),
      players: Array.from(node.querySelectorAll("tbody tr"), (row) => ({
        name: row.cells[0].textContent.trim(),
        minutes: row.cells[1].textContent,
        points: Number(row.cells[2].textContent),
        rebounds: Number(row.cells[6].textContent),
        assists: Number(row.cells[7].textContent)
      }))
    }))
  );
  assert.equal(teams.length, 2);
  for (const [index, team] of teams.entries()) {
    assert.equal(team.total, index === 0 ? score.home : score.away);
    assert.equal(
      team.players.reduce((sum, line) => sum + line.points, 0),
      team.total
    );
  }
  const controlled = teams.find((team) => team.name === program);
  assert.ok(controlled, "Controlled program is missing from the box score");
  const opponent = teams.find((team) => team !== controlled);
  const won = controlled.total > opponent.total;
  const outcome = `${won ? "W" : "L"} ${controlled.total}–${opponent.total}`;
  assert.deepEqual(record, {
    games: 1,
    wins: Number(won),
    losses: Number(!won)
  });
  const final = {
    gameId,
    state: "complete",
    official,
    score,
    teamBoxCount: teams.length,
    playerLineCount: teams.reduce((sum, t) => sum + t.players.length, 0),
    boxScoreTotalsMatch: true
  };
  const surface = { gameId, visible: true, score };
  await page
    .getByRole("navigation", { name: "Season tools" })
    .getByRole("button", { name: "Schedule", exact: true })
    .click();
  const scheduleRows = page
    .locator("li[data-game-id]")
    .filter({ has: page.getByRole("button", { name: /box score$/i }) });
  await scheduleRows.first().waitFor({ state: "visible" });
  const ids = await scheduleRows.evaluateAll((rows) =>
    rows.map((row) => row.dataset.gameId)
  );
  const count = ids.filter((id) => id === gameId).length;
  assert.equal(count, 1);
  const scheduleRow = scheduleRows.nth(ids.indexOf(gameId));
  assert.equal(
    (await scheduleRow.locator(".season-game-score").innerText()).trim(),
    outcome
  );
  const label = await scheduleRow
    .getByRole("button", { name: /box score$/i })
    .getAttribute("aria-label");
  const schedule = { ...surface, status: "final", rowsForGame: count, label };
  const standings = await observeStandings(
    page,
    record,
    controlled.total,
    opponent.total
  );
  await page.getByRole("tab", { name: "Statistics", exact: true }).click();
  const qualifier = page.getByRole("checkbox", {
    name: /Qualified leaders only/i
  });
  await qualifier.uncheck();
  const playerRows = page.locator(
    '.player-statistics[data-statistics-scope="current"] tr.is-user-affiliated'
  );
  await playerRows.first().waitFor({ state: "visible" });
  const players = await playerRows.evaluateAll((rows) =>
    rows.map((row) => {
      const total = (i) =>
        Number(row.cells[i].querySelector("strong").textContent);
      return {
        name: row
          .querySelector("button")
          .getAttribute("aria-label")
          .replace(/^Open | player dossier$/g, ""),
        games: Number(row.cells[2].textContent),
        points: total(4),
        rebounds: total(5),
        assists: total(6)
      };
    })
  );
  const participants = controlled.players.filter(
    (p) => !/^0(?::00)?$/.test(p.minutes)
  );
  assert.ok(participants.length);
  for (const { name, points, rebounds, assists } of participants) {
    assert.deepEqual(
      players.filter((p) => p.name === name),
      [{ name, games: 1, points, rebounds, assists }]
    );
  }
  await page.getByRole("tab", { name: /^Teams\b/i }).click();
  const teamRow = page.locator(".team-statistics__table tr.is-active-program");
  await teamRow.waitFor({ state: "visible" });
  const stats = await teamRow.locator("td,th").allTextContents();
  const team = {
    games: Number(stats[2]),
    points: Number(stats[4]),
    against: Number(stats[5])
  };
  assert.deepEqual(team, {
    games: 1,
    points: controlled.total,
    against: opponent.total
  });
  assert.deepEqual(parseRecord(stats[3]), record);
  await visit(page, "History");
  // After rollover the history page opens on the most recent archive.
  // Explicitly choose this season before comparing the opener.
  await page.getByRole("tab", { name: /^\d{4} Current season$/i }).click();
  const link = page.getByRole("button", {
    name: label.replace(/box score$/i, "game recap"),
    exact: true
  });
  await link.first().waitFor({ state: "visible" });
  const rowsForGame = await link.count();
  assert.equal(rowsForGame, 1);
  assert.equal(
    (await link.locator("..").locator(":scope > span").innerText()).trim(),
    outcome
  );
  await link.click();
  assert.deepEqual(await scoreboard(page, gameId), score);
  assert.equal(
    await page.locator(".game-box-score").getAttribute("data-game-id"),
    gameId
  );
  const history = { ...surface, rowsForGame };
  return {
    program,
    record,
    standings,
    team,
    players,
    participantCount: participants.length,
    final,
    recap: surface,
    boxScore: { ...surface, teams },
    schedule,
    history
  };
}

export function combineSeasonResults(before, after, relaunch) {
  assert.deepEqual(before.record, { games: 0, wins: 0, losses: 0 });
  assert.deepEqual(before.standings, before.record);
  assert.deepEqual(relaunch, after, "Season observations changed on relaunch");
  const { recap, boxScore, schedule, history } = after;
  const shared = {
    visible: true,
    exactControlledProgram: true,
    boxScoreTotalsApplied: true,
    afterEqualsRelaunch: true
  };
  return {
    recap,
    boxScore,
    schedule,
    history,
    navigationUsedVisibleControls: true,
    record: {
      before: before.record,
      after: after.record,
      relaunch: relaunch.record
    },
    standings: {
      before: before.standings,
      after: after.standings,
      relaunch: relaunch.standings
    },
    teamStatistics: {
      ...shared,
      gamesDelta: after.team.games - before.record.games,
      totals: after.team
    },
    playerStatistics: {
      ...shared,
      gamesDelta: after.record.games - before.record.games,
      participantCount: after.participantCount,
      players: after.players
    },
    relaunch: {
      recapGameId: relaunch.recap.gameId,
      boxScoreGameId: relaunch.boxScore.gameId,
      score: relaunch.final.score
    }
  };
}
