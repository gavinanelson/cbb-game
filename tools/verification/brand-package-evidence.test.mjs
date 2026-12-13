import assert from "node:assert/strict";
import test from "node:test";

import { parseDesktopEntry } from "./brand-package-evidence.mjs";

test("desktop entry parsing preserves the packaged launcher identity", () => {
  assert.deepEqual(
    parseDesktopEntry(`[Desktop Entry]
Name=CBB Dynasty
Type=Application
Icon=cbb-dynasty
Categories=Game;Simulation;
`),
    {
      Categories: "Game;Simulation;",
      Icon: "cbb-dynasty",
      Name: "CBB Dynasty",
      Type: "Application"
    }
  );
});
