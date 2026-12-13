import assert from "node:assert/strict";
import { rename } from "node:fs/promises";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { promoteCaptureSet } from "./visual-capture-promotion.mjs";

test("failed promotion preserves every prior capture and staged replacement", async () => {
  const root = await mkdtemp(join(tmpdir(), "cbb-capture-promotion-"));
  const captureDirectory = join(root, "captures");
  const stagingDirectory = join(root, "staging");
  const backupDirectory = join(root, "backup");
  const files = ["route-a.png", "route-b.png", "route-c.png"];
  await mkdir(captureDirectory);
  await mkdir(stagingDirectory);

  try {
    for (const [index, file] of files.entries()) {
      await writeFile(
        join(captureDirectory, file),
        `sentinel-prior-image-${index}`
      );
      await writeFile(join(stagingDirectory, file), `replacement-${index}`);
    }

    let stagedRenameCount = 0;
    await assert.rejects(
      promoteCaptureSet({
        backupDirectory,
        captureDirectory,
        files,
        stagingDirectory,
        renameFile: async (source, destination) => {
          if (source.startsWith(stagingDirectory)) {
            stagedRenameCount += 1;
            if (stagedRenameCount === 2) {
              throw new Error("injected promotion failure");
            }
          }
          await rename(source, destination);
        }
      }),
      /injected promotion failure/
    );

    for (const [index, file] of files.entries()) {
      assert.equal(
        await readFile(join(captureDirectory, file), "utf8"),
        `sentinel-prior-image-${index}`
      );
      assert.equal(
        await readFile(join(stagingDirectory, file), "utf8"),
        `replacement-${index}`
      );
    }
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});
