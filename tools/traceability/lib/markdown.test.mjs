import assert from "node:assert/strict";
import test from "node:test";

import {
  extractBacktickCommands,
  extractMarkdownLinks,
  extractRequirementIds,
  parseMarkdownTable
} from "./markdown.mjs";

test("parses a named Markdown table with source lines", () => {
  const document = [
    "# Example",
    "",
    "## Evidence log",
    "",
    "| Date | Requirement IDs |",
    "|---|---|",
    "| 2026-07-29 | M0, AS01 |",
    ""
  ].join("\n");
  const table = parseMarkdownTable(document, "## Evidence log");
  assert.deepEqual(table.headers, ["Date", "Requirement IDs"]);
  assert.equal(table.rows[0].line, 7);
  assert.equal(table.rows[0].values.Date, "2026-07-29");
});

test("extracts requirement IDs, executable commands, and artifact links", () => {
  assert.deepEqual(extractRequirementIds("M0, M14; AS01 AS25 M14"), [
    "M0",
    "M14",
    "AS01",
    "AS25"
  ]);
  assert.deepEqual(
    extractBacktickCommands(
      "`cargo test -p sim-core`; note `not a command`; `npm run test:ts`"
    ),
    ["cargo test -p sim-core", "npm run test:ts"]
  );
  assert.deepEqual(
    extractMarkdownLinks(
      "[test](../crates/test.rs), [CI](https://example.test/run)"
    ),
    ["../crates/test.rs", "https://example.test/run"]
  );
});

test("rejects malformed tables", () => {
  assert.throws(
    () =>
      parseMarkdownTable(
        ["## Evidence log", "| Date | ID |", "|---|", "| x | y |"].join("\n"),
        "## Evidence log"
      ),
    /Malformed Markdown table header/
  );
});
