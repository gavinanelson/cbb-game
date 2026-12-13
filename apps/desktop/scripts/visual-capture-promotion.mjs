import { mkdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";

export async function promoteCaptureSet({
  backupDirectory,
  captureDirectory,
  files,
  renameFile = rename,
  stagingDirectory
}) {
  for (const file of files) {
    const staged = await stat(join(stagingDirectory, file));
    if (!staged.isFile()) {
      throw new Error(`Staged capture is not a regular file: ${file}`);
    }
  }

  await rm(backupDirectory, { force: true, recursive: true });
  await mkdir(backupDirectory, { recursive: true });
  const backedUpFiles = [];
  const promotedFiles = [];

  try {
    for (const file of files) {
      try {
        await renameFile(
          join(captureDirectory, file),
          join(backupDirectory, file)
        );
        backedUpFiles.push(file);
      } catch (error) {
        if (
          !(error instanceof Error) ||
          !("code" in error) ||
          error.code !== "ENOENT"
        ) {
          throw error;
        }
      }
    }

    for (const file of files) {
      await renameFile(
        join(stagingDirectory, file),
        join(captureDirectory, file)
      );
      promotedFiles.push(file);
    }
  } catch (error) {
    for (const file of promotedFiles.reverse()) {
      await renameFile(
        join(captureDirectory, file),
        join(stagingDirectory, file)
      );
    }
    for (const file of backedUpFiles.reverse()) {
      await renameFile(
        join(backupDirectory, file),
        join(captureDirectory, file)
      );
    }
    await rm(backupDirectory, { force: true, recursive: true });
    throw error;
  }

  await rm(backupDirectory, { force: true, recursive: true });
}
