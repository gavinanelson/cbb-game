import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  generateBrandAssets,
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
