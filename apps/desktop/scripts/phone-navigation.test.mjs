// mac-queue game -- node --test apps/desktop/scripts/phone-navigation.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright-core";

test("a full right swipe opens the phone menu without stealing other gestures", async (t) => {
  const renderer = fileURLToPath(new URL("../src/renderer/", import.meta.url));
  const bundle = await build({
    stdin: {
      contents: `
        import { createRoot } from "react-dom/client";
        import { useState } from "react";
        import { PhoneNavigation } from "./phone-navigation.tsx";
        function Shell() {
          const [active, navigate] = useState("week-dashboard");
          return <PhoneNavigation active={active} onNavigate={navigate}
            program="Silver Harbor" season="2026" />;
        }
        createRoot(document.querySelector("#root")).render(<Shell />);
      `,
      loader: "tsx",
      resolveDir: renderer
    },
    jsx: "automatic",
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
      <button class="rp-minute-bar" style="width:100%;height:60px">Minutes</button>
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
  await page.keyboard.press("Escape");

  await swipe(100, 600, 30, -300);
  await page.waitForFunction(() => window.scrollY > 0);
  assert.equal(await menu.isVisible(), false);

  await swipe(100, 400, 240, -45);
  await menu.getByRole("button", { name: "Roster" }).tap();
  assert.equal(await menu.isVisible(), false);
  await page.setViewportSize({ width: 340, height: 812 });
  await swipe(60, 360, 180);
  await menu.waitFor();
  assert.equal(
    await menu.locator('[aria-current="page"]').textContent(),
    "Roster"
  );
  await menu.getByRole("button", { name: "Close" }).tap();
  await button.tap();
  await menu.waitFor();
});
