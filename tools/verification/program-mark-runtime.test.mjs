import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  colorContrastRatio,
  stageProgramMarks,
  validateRuntimeProgramMarkSvg,
  validateStagedProgramMarks
} from "../../apps/desktop/scripts/program-marks.mjs";

test("runtime program marks stage reproducibly from the validated data pack", async () => {
  const first = await stageProgramMarks();
  const catalogUrl = new URL(
    "../../apps/desktop/src/renderer/generated/program-mark-catalog.ts",
    import.meta.url
  );
  const firstCatalog = await readFile(catalogUrl, "utf8");
  const repeated = await stageProgramMarks();
  const repeatedCatalog = await readFile(catalogUrl, "utf8");
  const verified = await validateStagedProgramMarks();

  assert.deepEqual(first, repeated);
  assert.deepEqual(repeated, verified);
  assert.equal(verified.files, 364);
  assert.equal(
    verified.assetSetDigest,
    "9f33b8232d79deeb2843c3b98f97e4680c3e6260f98571a09e64dd448d68ad40"
  );
  assert.equal(firstCatalog, repeatedCatalog);
  assert.ok(verified.contrast.minimumPrimaryOnLight.ratio >= 4.5);
  assert.ok(verified.contrast.minimumSecondaryOnDark.ratio >= 4.5);
  assert.ok(verified.contrast.minimumColorPair.ratio >= 4.5);
  assert.match(verified.contrast.darkestPrimary.programId, /^prg_/);
  assert.match(verified.contrast.lightestSecondary.programId, /^prg_/);
  assert.ok(verified.interactionContrast.default >= 4.5);
  assert.ok(verified.interactionContrast.hover >= 4.5);
  assert.doesNotMatch(firstCatalog, /assets\/logos|https?:|file:\/\//);
  assert.equal(
    (firstCatalog.match(/\n  prg_[a-z0-9]+: \{/g) ?? []).length,
    364
  );
});

test("renderer identity scope keeps text and semantic controls independent of 364 program colors", async () => {
  const recruitingCss = await readFile(
    new URL("../../apps/desktop/src/renderer/recruiting.css", import.meta.url),
    "utf8"
  );
  const arenaCss = await readFile(
    new URL("../../apps/desktop/src/renderer/arena-night.css", import.meta.url),
    "utf8"
  );

  assert.doesNotMatch(
    recruitingCss,
    /(?:^|\n)\s*color\s*:[^;]*var\(--recruiting-accent\)/,
    "Program color must not become recruiting text color"
  );
  const action = recruitingCss.match(
    /\.recruiting-scorebar__action button\s*\{([^}]+)\}/
  )?.[1];
  assert.ok(action);
  assert.match(action, /background:\s*var\(--dynasty-game-plan\);/);
  assert.match(action, /color:\s*var\(--dynasty-on-action\);/);
  assert.match(
    recruitingCss,
    /\.rc-primary:not\(:disabled\):hover\s*\{[^}]*background:\s*var\(--dynasty-game-plan-hover\);/
  );
  const theme = await readFile(
    new URL(
      "../../apps/desktop/src/renderer/coach-ui/college-dynasty.css",
      import.meta.url
    ),
    "utf8"
  );
  const tokens = new Map(
    Array.from(
      theme.matchAll(/(--dynasty-[\w-]+):\s*([^;]+);/g),
      ([, key, value]) => [key, value]
    )
  );
  function resolveColor(key) {
    const value = tokens.get(key);
    const alias = value?.match(/^var\((--dynasty-[\w-]+)\)$/)?.[1];
    const hex = alias ? tokens.get(alias) : value;
    assert.match(hex, /^#(?:[a-f\d]{3}|[a-f\d]{6})$/i);
    return (
      hex.length === 4 ? hex.replace(/[a-f\d]/gi, "$&$&") : hex
    ).toUpperCase();
  }
  for (const fill of ["--dynasty-game-plan", "--dynasty-game-plan-hover"]) {
    assert.ok(
      colorContrastRatio(
        resolveColor("--dynasty-on-action"),
        resolveColor(fill)
      ) >= 4.5
    );
  }
  assert.match(
    arenaCss,
    /\.ia-shell \.button--primary\s*\{[\s\S]*?var\(--interactive\)/
  );

  for (const [foreground, background] of [
    ["#050B12", "#F06418"],
    ["#050B12", "#FF7530"],
    ["#F3F6F8", "#0C1B29"],
    ["#9BAABA", "#102231"],
    ["#5CA6D1", "#102231"],
    ["#45BF83", "#102231"],
    ["#DFB857", "#102231"],
    ["#E26964", "#102231"]
  ]) {
    assert.ok(
      colorContrastRatio(foreground, background) >= 4.5,
      `${foreground} on ${background} must meet 4.5:1`
    );
  }
});

test("runtime SVG gate rejects executable, embedded, and remote content", () => {
  const valid =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" role="img"><title>Safe team mark</title><desc>Safe local program identity</desc><path d="M0 0H128V128H0Z"/></svg>';
  assert.doesNotThrow(() => validateRuntimeProgramMarkSvg(valid));

  for (const unsafe of [
    valid.replace("</svg>", "<script>alert(1)</script></svg>"),
    valid.replace("<svg ", '<svg onload="alert(1)" '),
    valid.replace(
      "</svg>",
      '<image href="https://example.invalid/logo.png"/></svg>'
    ),
    valid.replace("</svg>", '<use href="data:image/svg+xml,bad"/></svg>'),
    valid.replace(
      "<path ",
      '<path style="fill:u&#114;l(h&#116;tps://example.invalid/mark.svg)" '
    ),
    valid.replace(
      "<path ",
      '<path fill="u&#114;l(h&#116;tps://example.invalid/mark.svg)" '
    ),
    valid.replace("<svg ", "<!DOCTYPE svg><svg ")
  ]) {
    assert.throws(
      () => validateRuntimeProgramMarkSvg(unsafe),
      /complete document|declarations, encoded markup, or inline styling|executable, embedded, or external/
    );
  }
});
