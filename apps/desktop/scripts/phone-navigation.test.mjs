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
          usePhoneBack(active, navigate);
          return <>
            <PhoneNavigation active={active} onNavigate={navigate}
              program="Silver Harbor" season="2026" />
            <output>{active}</output>
            {active === "my-team" && <button onClick={() => navigate("rotation")}>Edit rotation</button>}
            {active === "rotation" && <RotationManagementWorkspace
              state={createInitialPreviewState()} dispatch={() => {}} />}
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
        createRoot(document.querySelector("#root")).render(<Shell />);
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
  page.setDefaultTimeout(3000);
  await page.setContent(`
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <div id="root"></div>
    <main style="height:1600px">
      <button class="rp-minute-bar" style="width:100%;height:60px">Drag minutes</button>
      <div id="stats" style="overflow-x:auto"><div style="width:900px;height:60px">Stats</div></div>
      <dialog style="width:90%;height:80%">Player</dialog>
    </main>`);
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const menu = page.getByRole("dialog", { name: "Dynasty menu" });
  const button = page.getByRole("button", { name: "Menu" });
  await button.waitFor();
  const session = await page.context().newCDPSession(page);
  const touch = (type, ...touchPoints) =>
    session.send("Input.dispatchTouchEvent", { type, touchPoints });
  async function swipe(x, y, dx, dy = 0, end = "touchEnd") {
    await touch("touchStart", { x, y });
    for (let i = 1; i <= 5; i++) {
      await touch("touchMove", { x: x + (dx * i) / 5, y: y + (dy * i) / 5 });
    }
    await touch(end);
  }
  await swipe(100, 400, 180);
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

  // Closing a layer mid-swipe must not also act on the page underneath.
  await page.locator("main dialog").evaluate((el) => el.showModal());
  await touch("touchStart", { x: 65, y: 400 });
  await touch("touchMove", { x: 315, y: 400 });
  await page.locator("main dialog").evaluate((el) => el.close());
  await touch("touchEnd");
  assert.equal(await menu.isVisible(), false);

  await swipe(100, 600, 30, -300);
  await page.waitForFunction(() => window.scrollY > 0);
  assert.equal(await menu.isVisible(), false);

  await swipe(100, 400, 240, -45);
  await menu.getByRole("button", { name: "Roster" }).tap();
  assert.equal(await menu.isVisible(), false);
  const tap = (name) => page.getByRole("button", { name, exact: true }).tap();
  const backTo = async (route) => {
    await swipe(60, 360, 180);
    await page.getByText(route, { exact: true }).waitFor();
    assert.equal(await menu.isVisible(), false);
  };
  await page.setViewportSize({ width: 340, height: 812 });
  await tap("Edit rotation");
  await page.locator("main dialog").evaluate((el) => el.showModal());
  await backTo("rotation");
  assert.equal(await page.locator("main dialog").isVisible(), false);
  const chart = page.locator(".rp-position-chart");
  await chart.locator("summary").tap();
  await chart
    .getByRole("button", { name: /Edit Marcus Cole,/ })
    .first()
    .tap();
  const pg = page.getByLabel("PG minutes for Marcus Cole");
  const sg = page.getByLabel("SG minutes for Marcus Cole");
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
});
