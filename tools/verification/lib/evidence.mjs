import { mkdir, rename, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const SAFE_FILE_NAME = /^[a-z0-9][a-z0-9._-]*\.json$/;

export async function writeEvidence(fileName, value, env = process.env) {
  const configuredDirectory = env.CBB_VERIFICATION_EVIDENCE_DIR;
  if (!configuredDirectory) {
    return null;
  }
  if (!SAFE_FILE_NAME.test(fileName)) {
    throw new Error(`Unsafe verification evidence file name: ${fileName}`);
  }

  const directory = resolve(configuredDirectory);
  const destination = resolve(directory, fileName);
  const temporary = `${destination}.${process.pid}.tmp`;
  await mkdir(directory, { recursive: true });
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await rename(temporary, destination);
  return destination;
}
