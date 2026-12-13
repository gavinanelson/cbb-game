// mac-queue game -- node --test apps/desktop/scripts/wheel-select.test.mjs
// Isolated input regression test. Does not need a running game or a save.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright-core";

test("the wheel distinguishes a tap, a held drag and a page swipe", async (t) => {
  const renderer = fileURLToPath(new URL("../src/renderer/", import.meta.url));
  const bundle = await build({
    stdin: {
      contents:
        'import { installWheelSelects } from "./wheel-select.ts"; installWheelSelects();',
      resolveDir: renderer
    },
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
    viewport: { width: 340, height: 812 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: "reduce"
  });
  page.setDefaultTimeout(3000);
  await page.setContent(`
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <main style="padding-top:240px;height:1600px;text-align:right">
      <select style="width:80px;height:44px;font:15px system-ui;padding-left:6px" aria-label="Position">
        <option>PG</option><option>SG</option><option>SF</option>
        <option>PF</option><option>Center</option><option disabled>Ineligible players</option>
      </select>
      <output style="display:block"></output>
    </main>`);
  await page.addStyleTag({ path: renderer + "wheel-select.css" });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const select = page.getByRole("combobox");
  await select.evaluate((el) =>
    el.addEventListener("change", () => {
      document.querySelector("output").textContent += el.value + " ";
    })
  );
  const rect = await select.boundingBox();
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  const session = await page.context().newCDPSession(page);
  const touch = (type, offset = 0, atX = x) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x: atX, y: y + offset }]
    });
  const wheel = page.getByRole("listbox");
  async function preview(label) {
    const active = wheel.getByRole("option", { selected: true, name: label });
    const box = await active.boundingBox();
    assert.equal(box.y + box.height / 2, y);
    assert.ok(box.x + box.width <= 340);
    assert.equal(box.height, 30);
    if (label.length === 2) {
      assert.equal(box.x, rect.x);
      assert.equal(box.width, rect.width);
      const inset = await active.evaluate(
        (el) => getComputedStyle(el).paddingLeft
      );
      // Native 4px text inset plus 6px padding and the field border.
      const border = await select.evaluate((el) =>
        parseFloat(getComputedStyle(el).borderLeftWidth)
      );
      assert.equal(parseFloat(inset), 10 + border);
    }
    assert.equal(
      await active.evaluate((el) => getComputedStyle(el).fontSize),
      "15px"
    );
  }
  await select.tap();
  await preview("PG");
  assert.equal(
    await select.evaluate((el) => getComputedStyle(el).opacity),
    "1"
  );
  const beside = 40;
  const next = wheel.getByRole("option", { name: "SG" });
  const before = await next.boundingBox();
  await touch("touchStart", 0, beside);
  await touch("touchMove", -12, beside);
  await preview("PG");
  assert.ok((await next.boundingBox()).y < before.y);
  await touch("touchMove", -22, beside);
  await preview("SG");
  await touch("touchEnd");
  await preview("SG");
  assert.equal(await select.inputValue(), "PG");
  await page.touchscreen.tap(beside, y);
  assert.equal(await wheel.count(), 0);
  assert.equal(await select.inputValue(), "PG");

  await select.tap();
  for (const label of ["SG", "SF"]) {
    await touch("touchStart");
    await touch("touchMove", -30);
    await touch("touchEnd");
    await preview(label);
  }
  const changes = page.locator("output");
  assert.equal(await changes.textContent(), "");
  await page.touchscreen.tap(x, y);
  assert.equal(await changes.textContent(), "SF ");

  await touch("touchStart");
  await preview("SF");
  await touch("touchMove", -140);
  await preview("Center");
  await touch("touchEnd");
  assert.equal(await changes.textContent(), "SF Center ");
  await select.click();
  await page.mouse.wheel(0, -100);
  await preview("PF");
  await page.keyboard.press("Escape");
  assert.equal(await select.inputValue(), "Center");
  await page.keyboard.press("Space");
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  assert.equal(await changes.textContent(), "SF Center PG ");

  await touch("touchStart");
  await touch("touchMove", -92);
  await touch("touchEnd");
  await page.waitForFunction(() => window.scrollY > 0);
  assert.equal(await wheel.count(), 0);
});
