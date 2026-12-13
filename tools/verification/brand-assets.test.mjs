import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  generateBrandAssets,
  parsePng,
  validateBrandAssets
} from "../../apps/desktop/scripts/brand-assets.mjs";

test("application brand assets match their deterministic manifest", async () => {
  const result = await validateBrandAssets();
  assert.equal(result.status, "passed");
  assert.deepEqual(result.iconSizes, [16, 24, 32, 48, 64, 128, 256, 512, 1024]);
  assert.ok(result.contrast.orangeOnBackground >= 4.5);
  assert.ok(result.contrast.foregroundOnBackground >= 7);
});

test("application brand generation is byte-for-byte reproducible", async () => {
  const manifestPath = new URL(
    "../../apps/desktop/assets/brand/brand-assets.json",
    import.meta.url
  );
  const before = await readFile(manifestPath, "utf8");
  await generateBrandAssets();
  const after = await readFile(manifestPath, "utf8");
  assert.equal(after, before);
  await validateBrandAssets();
});

test("Campus Dome uses the compact drawing only for small icons and the renderer", async () => {
  const desktop = new URL("../../apps/desktop/", import.meta.url);
  const original = await readFile(
    new URL("assets/brand/source/app-icon.svg", desktop),
    "utf8"
  );
  const compact = await readFile(
    new URL("assets/brand/source/app-icon-compact.svg", desktop),
    "utf8"
  );
  assert.match(original, /aria-label="CBB Dynasty Campus Dome"/);
  assert.match(compact, /aria-label="CBB Dynasty compact Campus Dome"/);

  const renderer = await readFile(
    new URL("public/brand/app-mark.png", desktop)
  );
  assert.deepEqual(
    renderer,
    await readFile(new URL("assets/brand/platform/linux/64x64.png", desktop))
  );
  const html = await readFile(new URL("index.html", desktop), "utf8");
  assert.match(html, /type="image\/png" href="\/brand\/app-mark\.png"/);

  // Halfway down the icon between the first two columns, only the
  // compact drawing still has a solid ivory beam.
  for (const size of [16, 24, 32, 48, 64, 128, 256, 512, 1024]) {
    const file = new URL(
      `assets/brand/platform/linux/${size}x${size}.png`,
      desktop
    );
    const { rgba } = parsePng(await readFile(file));
    const pixel = (size / 2) * size + Math.floor(size * 0.39);
    const green = rgba[pixel * 4 + 1];
    assert.ok(
      size <= 64 ? green > 128 : green < 64,
      `wrong drawing at ${size}px`
    );
  }
});
