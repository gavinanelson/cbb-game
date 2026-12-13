import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { writeEvidence } from "./evidence.mjs";

test("writeEvidence is opt-in and writes formatted JSON when configured", async () => {
  assert.equal(await writeEvidence("unused.json", { ok: true }, {}), null);

  const directory = await mkdtemp(join(tmpdir(), "cbb-evidence-test-"));
  try {
    const path = await writeEvidence(
      "result.json",
      { ok: true },
      {
        CBB_VERIFICATION_EVIDENCE_DIR: directory
      }
    );
    assert.equal(JSON.parse(await readFile(path, "utf8")).ok, true);
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
});

test("writeEvidence rejects path traversal", async () => {
  await assert.rejects(
    () =>
      writeEvidence(
        "../result.json",
        { ok: true },
        {
          CBB_VERIFICATION_EVIDENCE_DIR: tmpdir()
        }
      ),
    /Unsafe verification evidence file name/
  );
});
