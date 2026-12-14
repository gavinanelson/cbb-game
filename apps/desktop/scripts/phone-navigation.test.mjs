// mac-queue game -- node --test apps/desktop/scripts/phone-navigation.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright-core";

test("a right swipe backs out one step before opening the phone menu", async (t) => {
  const renderer = fileURLToPath(new URL("../src/renderer/", import.meta.url));
  const bundle = await build({
    stdin: {
      contents: `
        import { createRoot } from "react-dom/client";
        import { useState } from "react";
        import { PhoneNavigation, usePhoneBack } from "./phone-navigation.tsx";
        import { RotationManagementWorkspace } from "./rotation-management-workspace.tsx";
        import { FinalScore } from "./phone-recap.tsx";
        import { createInitialPreviewState } from "./preview-model.ts";
        import { PhoneRecruiting } from "./phone-recruiting.tsx";
        const targets = ["Darius", "Leon"].map((firstName, index) => ({
          playerId: firstName, firstName, lastName: "Price", position: "SG",
          onBoard: true, standing: 2, topSchools: [], priority: "priority",
          topPriorities: ["Playing time"], interestScore: 500, publicGrade: 810,
          commitmentStatus: "Open", scheduledVisits: [], completedVisits: [],
          pool: "high-school", stars: 4, originRegion: "great-lakes",
          heightInches: 77, weightPounds: 190, nationalRank: index + 1, positionRank: index + 1,
          overallEstimate: 730, overallLow: 660, overallHigh: 800, scoutingConfidence: 60,
          signingWeek: 42, attentionThisWeek: 0, marketCents: 10000000, minimumCents: 5000000
        }));
        function Shell() {
          const [active, navigate] = useState("week-dashboard");
          const [selected, select] = useState();
          const [section, setSection] = useState("Game");
          usePhoneBack(active, navigate);
          return <>
            <PhoneNavigation active={active} onNavigate={navigate}
              program="Silver Harbor" season="2026" />
            <output>{active}</output>
            {active === "my-team" && <button onClick={() => navigate("rotation")}>Edit rotation</button>}
            {active === "rotation" && <RotationManagementWorkspace
              state={createInitialPreviewState()} dispatch={() => {}} />}
            {active === "scores" && <div className="phone-stats" data-final="true">
              <FinalScore analytics={{
                game: {day: 12, seasonYear: 2026,
                  home: { id: "home", shortName: "Harbor", displayName: "Silver Harbor" },
                  away: { id: "away", shortName: "Valley", displayName: "Red Valley" }
                },
                recap: {winnerId: "home"}, home: {points: 79}, away: {points: 70}
              }} section={section} side="home" onSection={setSection}
                choose={() => setSection("Box score")} />
            </div>}
            {active === "recruiting" && (
              <div className="workboard">
                <PhoneRecruiting board={{
                  program: { id: "home", shortName: "Akron" }, totalProspectCount: 2,
                  seasonYear: 2026, week: 25, attentionRemaining: 70,
                  weeklyAttentionBudget: 70, visitsRemaining: 3
                }} query={{desk: "targets"}} prospects={targets}
                  selected={targets.find(p => p.playerId === selected)} select={select}
                  needs={[]} budgetReady search="" message="" openSpots={2} deadline={42} />
              </div>
            )}
          </>;
        }
        createRoot(document.querySelector("#app")).render(<Shell />);
      `,
      loader: "tsx",
      resolveDir: renderer
    },
    jsx: "automatic",
    define: { "import.meta.env.BASE_URL": JSON.stringify("/") },
    loader: { ".css": "empty" },
    bundle: true,
    write: false
  });
  const browser = await chromium.launch({
    executablePath:
      process.env.CBB_CHROMIUM_EXECUTABLE ??
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  });
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 390, height: 812 },
    hasTouch: true,
    isMobile: true
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(3000);
  await page.setContent(`
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <div id="root"><div class="app-shell" id="app"></div></div>
    <main style="height:1600px">
      <button class="rp-minute-bar" style="width:100%;height:60px">Drag minutes</button>
      <div id="stats" style="overflow-x:auto"><div style="width:900px;height:60px">Stats</div></div>
      <dialog style="width:90%;height:80%">Player</dialog>
    </main>`);
  await page.evaluate(() => {
    window.CbbAndroid = {
      hasCopies: () => false,
      installedVersion: () => "0.14.0 (18)"
    };
  });
  await page.addStyleTag({ path: renderer + "phone.css" });
  await page.addStyleTag({
    content:
      "body {margin:0} .app-shell {height:auto} .phone-header dialog {background:#111}"
  });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const menu = page.getByRole("dialog", { name: "Dynasty menu" });
  const button = page.getByRole("button", { name: "Menu" });
  await button.waitFor();
  const session = await page.context().newCDPSession(page);
  const touch = (type, ...touchPoints) =>
    session.send("Input.dispatchTouchEvent", { type, touchPoints });
  const settled = () =>
    page.waitForFunction(() => !document.querySelector("[data-swiping]"));
  const menuSelector = '.phone-header dialog[aria-label="Dynasty menu"]';
  const menuSheet = page.locator(menuSelector);
  async function position(locator, x) {
    await page.waitForFunction(
      ([selector, expected]) =>
        Math.abs(
          document.querySelector(selector).getBoundingClientRect().left -
            expected
        ) < 1,
      [locator, x]
    );
  }
  async function swipe(x, y, dx, dy = 0, end = "touchEnd") {
    await touch("touchStart", { x, y });
    for (let i = 1; i <= 5; i++) {
      await touch("touchMove", { x: x + (dx * i) / 5, y: y + (dy * i) / 5 });
    }
    await touch(end);
    await settled();
  }
  // Check live positions, reversal and release before any navigation occurs.
  await touch("touchStart", { x: 50, y: 400 });
  await touch("touchMove", { x: 170, y: 400 });
  await position(menuSelector, -270);
  await touch("touchMove", { x: 290, y: 400 });
  await position(menuSelector, -150);
  assert.equal(await menuSheet.evaluate((el) => el.inert && !el.open), true);
  await touch("touchMove", { x: 90, y: 400 });
  await position(menuSelector, -350);
  await touch("touchEnd");
  await settled();
  assert.equal(await menuSheet.isVisible(), false);

  await button.tap();
  await page.mouse.move(270, 360);
  await page.mouse.down();
  await page.mouse.move(150, 360, { steps: 4 });
  await position(menuSelector, -120);
  await page.mouse.up();
  await settled();
  assert.equal(await menuSheet.isVisible(), false);
  await page.mouse.move(60, 370);
  await page.mouse.down();
  await page.mouse.move(190, 370, { steps: 4 });
  await position(menuSelector, -260);
  await page.mouse.up();
  await menu.waitFor();
  // Dragging within the same button must suppress the synthesized click.
  const roster = menu.getByRole("button", { name: "Roster" });
  const rect = await roster.boundingBox();
  await page.mouse.move(rect.x + 3, rect.y + 8);
  await page.mouse.down();
  await page.mouse.move(rect.x + 28, rect.y + 8, { steps: 3 });
  await page.mouse.up();
  await settled();
  assert.equal(await menu.isVisible(), true);
  await swipe(60, 300, 170);
  assert.equal(await menuSheet.isVisible(), false);

  async function checkReducedMotion() {
    await touch("touchStart", { x: 50, y: 400 });
    await touch("touchMove", { x: 180, y: 400 });
    assert.equal(await menuSheet.isVisible(), false);
    await touch("touchEnd");
    await menu.waitFor();
    await menu.getByRole("button", { name: "Close" }).tap();
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await checkReducedMotion();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(
    () => (document.documentElement.dataset.uiMotion = "reduced")
  );
  await checkReducedMotion();
  await page.evaluate(() => delete document.documentElement.dataset.uiMotion);
  // At 390 px the quarter-width threshold falls between 97 and 98 px.
  await swipe(100, 400, 97);
  assert.equal(await menu.isVisible(), false);
  await swipe(340, 400, -250);
  await swipe(80, 400, 250, 180);
  await swipe(80, 400, 250, 0, "touchCancel");
  await touch("touchStart", { x: 50, y: 400 }, { x: 70, y: 410 });
  await touch("touchMove", { x: 300, y: 400 }, { x: 320, y: 410 });
  await touch("touchEnd");
  assert.equal(await menu.isVisible(), false);

  const center = async (selector) => {
    const { y, height } = await page.locator(selector).boundingBox();
    return y + height / 2;
  };
  await swipe(65, await center(".rp-minute-bar"), 250);
  await page.locator("#stats").evaluate((el) => (el.scrollLeft = 120));
  await swipe(65, await center("#stats"), 250);
  await page.waitForFunction(
    () => document.querySelector("#stats").scrollLeft === 0
  );
  assert.equal(await menu.isVisible(), false);
  await page.locator("main dialog").evaluate((el) => el.showModal());
  await swipe(65, 400, 250);
  assert.equal(await menu.isVisible(), false);
  assert.equal(await page.locator("main dialog").isVisible(), false);

  // A wheel can be appended above an open player profile, then close
  // during a drag. That gesture belongs entirely to the wheel.
  await page.locator("main dialog").evaluate((profile) => {
    profile.className = "phone-profile";
    profile.showModal();
    const wheel = document.createElement("dialog");
    wheel.className = "wheel-selector";
    document.body.append(wheel);
    wheel.showModal();
  });
  await touch("touchStart", { x: 65, y: 400 });
  await touch("touchMove", { x: 315, y: 400 });
  assert.equal(await page.locator("[data-swiping]").count(), 0);
  await page.locator(".wheel-selector").evaluate((el) => el.remove());
  await touch("touchEnd");
  await settled();
  assert.equal(await page.locator("main dialog").isVisible(), true);
  await page.locator("main dialog").evaluate((el) => el.close());

  // Closing a layer mid-swipe must not also act on the page underneath.
  await page.locator("main dialog").evaluate((el) => el.showModal());
  await touch("touchStart", { x: 65, y: 400 });
  await touch("touchMove", { x: 315, y: 400 });
  await page.locator(".phone-profile[data-swiping]").waitFor();
  await page.locator("main dialog").evaluate((el) => el.close());
  await touch("touchEnd");
  await settled();
  assert.equal(await menu.isVisible(), false);

  await swipe(100, 600, 30, -300);
  await page.waitForFunction(() => window.scrollY > 0);
  assert.equal(await menu.isVisible(), false);

  await swipe(100, 400, 98, -30);
  await menu.getByRole("button", { name: "Roster" }).tap();
  assert.equal(await menu.isVisible(), false);
  const tap = (name) => page.getByRole("button", { name, exact: true }).tap();
  const backTo = async (route) => {
    await swipe(60, 360, 85);
    await page.getByText(route, { exact: true }).waitFor();
    assert.equal(await menu.isVisible(), false);
  };
  await page.setViewportSize({ width: 340, height: 812 });
  await button.tap();
  await tap("What’s new");
  const notes = page.getByRole("dialog", { name: "What’s new" });
  await notes.getByText("CBB Dynasty 0.14.0 (18)").waitFor();
  await swipe(60, 360, 84);
  assert.equal(await notes.isVisible(), true);
  await backTo("my-team");
  assert.equal(await notes.isVisible(), false);
  await touch("touchStart", { x: 60, y: 360 });
  await touch("touchMove", { x: 144, y: 360 });
  await position(".app-shell", 84);
  await touch("touchEnd");
  await settled();
  await position(".app-shell", 0);
  await page.getByText("my-team", { exact: true }).waitFor();
  await tap("Edit rotation");
  await page.locator("main dialog").evaluate((el) => el.showModal());
  await backTo("rotation");
  assert.equal(await page.locator("main dialog").isVisible(), false);
  const chart = page.locator(".rp-position-chart");
  await chart.locator("summary").tap();
  await tap("Edit PG minutes");
  const depth = page.getByRole("dialog", { name: "PG minutes" });
  assert.equal(await depth.getByText("Owen Hart").count(), 0);
  await tap("Take 5 PG minutes from Andrés Reyes");
  assert.equal(
    await page.getByRole("button", { name: "Apply PG split" }).isDisabled(),
    true
  );
  await tap("Give 5 PG minutes to Marcus Cole");
  await depth.getByText("34 → 39 total").waitFor();
  await tap("Apply PG split");
  await chart
    .getByRole("button", { name: "Edit Marcus Cole, 5 minutes at PG" })
    .waitFor();
  await chart
    .getByRole("button", { name: "Edit Marcus Cole, 34 minutes at SG" })
    .waitFor();
  // Trade minutes at the other spot so both totals return to baseline.
  // Releasing the two locks must keep the changed positions saveable.
  await tap("Edit SG minutes");
  await tap("Take 5 SG minutes from Marcus Cole");
  await tap("Give 5 SG minutes to Andrés Reyes");
  await tap("Apply SG split");
  await tap("Edit Andrés Reyes, 5 minutes at SG");
  await tap("Auto split");
  await tap("Edit Marcus Cole, 5 minutes at PG");
  await tap("Auto split");
  assert.equal(
    await page.getByRole("button", { name: "Save", exact: true }).isEnabled(),
    true
  );
  await tap("Save");
  await tap("Keep editing");
  for (let i = 0; i < 4; i++) await tap("Undo");
  await tap("Edit PG minutes");
  assert.equal(await depth.getByLabel("Marcus Cole at PG").inputValue(), "0");
  await depth.getByLabel("Marcus Cole at PG").fill("7");
  await depth.getByText(/can play 0–6/).waitFor();
  await tap("Cancel");
  assert.equal(await depth.count(), 0);
  await chart
    .getByRole("button", { name: /Edit Marcus Cole,/ })
    .first()
    .tap();
  const pg = page.getByLabel("PG minutes for Marcus Cole");
  const sg = page.getByLabel("SG minutes for Marcus Cole");
  await tap("PG 17 · SG 17");
  assert.equal(await pg.inputValue(), "17");
  assert.equal(await sg.inputValue(), "17");
  await page
    .locator(".rp-position-edit")
    .getByRole("status")
    .filter({ hasText: /PG [+-]/ })
    .waitFor();
  await tap("Apply split");
  await chart
    .getByRole("button", { name: "Edit Marcus Cole, 17 minutes at SG" })
    .waitFor();
  await tap("Undo");
  await pg.fill("20");
  await sg.fill("25");
  assert.equal(
    await page.getByRole("button", { name: "Apply split" }).isDisabled(),
    true
  );
  await sg.fill("10");
  await tap("Apply split");
  await chart
    .getByRole("button", { name: "Edit Marcus Cole, 20 minutes at PG" })
    .waitFor();
  await chart
    .getByRole("button", { name: "Edit Marcus Cole, 10 minutes at SG" })
    .waitFor();
  assert.equal(
    await page.getByLabel("Team minutes").textContent(),
    "200 / 200"
  );
  await pg.fill("21");
  assert.equal(
    await page.getByRole("button", { name: "Save", exact: true }).isDisabled(),
    true
  );
  await tap("Cancel edits");
  assert.equal(await pg.inputValue(), "20");
  assert.equal(
    await page.getByRole("button", { name: "Save", exact: true }).isEnabled(),
    true
  );
  await tap("Undo");
  assert.equal(
    Number(await pg.inputValue()) + Number(await sg.inputValue()),
    34
  );
  await page.getByRole("button", { name: /Marcus Cole, .*edit target/ }).tap();
  await chart.locator("summary").tap();
  // Keep the group draft alive when swiping out of another tab's editor.
  await tap("Groups");
  await tap("Add group");
  const group = page.getByPlaceholder("Name this group");
  await group.fill("Second unit");
  await tap("Minutes");
  const player = page.getByRole("button", {
    name: /Marcus Cole, .*edit target/
  });
  await player.tap();
  assert.equal(await player.getAttribute("aria-expanded"), "true");
  const swipeToolbar = async () => {
    await page.evaluate(() => window.scrollTo(0, 0));
    await swipe(60, 18, 220);
  };
  await swipeToolbar();
  assert.equal(await player.getAttribute("aria-expanded"), "false");
  assert.equal(await group.isVisible(), false);
  await swipeToolbar();
  await group.waitFor();
  assert.equal(await group.inputValue(), "Second unit");
  await swipeToolbar();
  await page.getByRole("button", { name: "Add group" }).waitFor();
  await swipeToolbar();
  await page.getByText("my-team", { exact: true }).waitFor();
  await backTo("week-dashboard");
  await swipe(60, 360, 180);
  await menu.waitFor();
  assert.equal(
    await menu.locator('[aria-current="page"]').textContent(),
    "Home"
  );
  await tap("Recruiting");
  const row = (name) => page.getByRole("button", { name }).first();
  const first = row(/Darius Price/);
  const second = row(/Leon Price/);
  await first.tap();
  await page.getByRole("group", { name: "Quick actions" }).waitFor();
  await second.tap();
  assert.equal(await first.getAttribute("aria-expanded"), "false");
  assert.equal(await second.getAttribute("aria-expanded"), "true");
  await row(/^Pitch/).tap();
  await row(/^Send pitch/).waitFor();
  await swipeToolbar();
  await tap("Full profile");
  await page.getByRole("heading", { name: "Leon Price" }).waitFor();
  await swipeToolbar();
  await page.getByRole("group", { name: "Quick actions" }).waitFor();
  assert.equal(await second.getAttribute("aria-expanded"), "true");
  await swipeToolbar();
  assert.equal(await second.getAttribute("aria-expanded"), "false");
  assert.equal(await menu.isVisible(), false);
  await button.tap();
  await tap("Close");
  await backTo("week-dashboard");

  // A recap subview returns to Game before leaving the final.
  await button.tap();
  await tap("Scores");
  assert.deepEqual(errors, []);
  await page.getByText("scores", { exact: true }).waitFor();
  await tap("Shots");
  await backTo("scores");
  const game = page.getByRole("button", { name: "Game", exact: true });
  assert.equal(await game.getAttribute("aria-pressed"), "true");
  await tap("Harbor statistics");
  assert.equal(await game.getAttribute("aria-pressed"), "false");
  await backTo("scores");
  assert.equal(await game.getAttribute("aria-pressed"), "true");
  await backTo("week-dashboard");
  assert.deepEqual(errors, []);
});
