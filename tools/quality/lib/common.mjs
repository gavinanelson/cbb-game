import { createHash } from "node:crypto";
import { lstat, readFile, readdir, readlink, realpath } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const moduleDirectory = path.dirname(fileURLToPath(import.meta.url));

export const REPO_ROOT = path.resolve(moduleDirectory, "../../..");
export const SHA256_PATTERN = /^[a-f0-9]{64}$/;

export function sha256Bytes(value) {
  return createHash("sha256").update(value).digest("hex");
}

export async function sha256File(filePath) {
  return sha256Bytes(await readFile(filePath));
}

export function stableStringify(value, indentation = 2) {
  const normalize = (entry) => {
    if (Array.isArray(entry)) {
      return entry.map(normalize);
    }
    if (entry && typeof entry === "object") {
      return Object.fromEntries(
        Object.keys(entry)
          .sort()
          .map((key) => [key, normalize(entry[key])])
      );
    }
    return entry;
  };
  return `${JSON.stringify(normalize(value), null, indentation)}\n`;
}

export async function readJson(relativeOrAbsolutePath) {
  const absolutePath = resolveRepoPath(relativeOrAbsolutePath);
  return JSON.parse(await readFile(absolutePath, "utf8"));
}

export function resolveRepoPath(relativeOrAbsolutePath) {
  return path.isAbsolute(relativeOrAbsolutePath)
    ? relativeOrAbsolutePath
    : path.resolve(REPO_ROOT, relativeOrAbsolutePath);
}

export function relativeRepoPath(absolutePath) {
  return path.relative(REPO_ROOT, absolutePath).split(path.sep).join("/");
}

export async function assertPathInsideRepo(relativeOrAbsolutePath) {
  const absolutePath = resolveRepoPath(relativeOrAbsolutePath);
  const resolvedRoot = await realpath(REPO_ROOT);
  const existingPath = await realpath(absolutePath);
  if (
    existingPath !== resolvedRoot &&
    !existingPath.startsWith(`${resolvedRoot}${path.sep}`)
  ) {
    throw new Error(`Path escapes repository: ${relativeOrAbsolutePath}`);
  }
  return existingPath;
}

export async function treeDigest(
  relativeOrAbsolutePath,
  digestKind = "tree-sha256"
) {
  const rootPath = await assertPathInsideRepo(relativeOrAbsolutePath);
  if (digestKind === "legacy-fnd001-tree-sha256") {
    const entries = [];
    const collect = async (absolutePath, relativePath) => {
      const metadata = await lstat(absolutePath);
      if (metadata.isDirectory()) {
        for (const child of await readdir(absolutePath)) {
          await collect(
            path.join(absolutePath, child),
            relativePath ? `${relativePath}/${child}` : child
          );
        }
      } else if (metadata.isSymbolicLink()) {
        entries.push({
          path: relativePath,
          type: "L",
          payload: Buffer.from(await readlink(absolutePath))
        });
      } else if (metadata.isFile()) {
        entries.push({
          path: relativePath,
          type: "F",
          payload: await readFile(absolutePath)
        });
      }
    };
    await collect(rootPath, "");
    entries.sort((left, right) => left.path.localeCompare(right.path));
    const legacyHash = createHash("sha256");
    for (const entry of entries) {
      legacyHash.update(`${entry.type}\0${entry.path}\0`);
      legacyHash.update(entry.payload);
      legacyHash.update("\0");
    }
    return {
      sha256: legacyHash.digest("hex"),
      entryCount: entries.length,
      byteCount: entries
        .filter((entry) => entry.type === "F")
        .reduce((total, entry) => total + entry.payload.byteLength, 0)
    };
  }
  const hash = createHash("sha256");
  let entryCount = 0;
  let byteCount = 0;

  const visit = async (absolutePath, relativePath) => {
    const metadata = await lstat(absolutePath);
    const mode = metadata.mode & 0o777;
    if (metadata.isSymbolicLink()) {
      const linkTarget = await readlink(absolutePath);
      hash.update(`${relativePath}\0symlink\0${mode}\0${linkTarget}\0`);
      byteCount += Buffer.byteLength(linkTarget);
      entryCount += 1;
      return;
    }
    if (metadata.isDirectory()) {
      if (relativePath) {
        hash.update(`${relativePath}\0directory\0${mode}\0`);
        entryCount += 1;
      }
      const children = (await readdir(absolutePath)).sort();
      for (const child of children) {
        await visit(
          path.join(absolutePath, child),
          relativePath ? `${relativePath}/${child}` : child
        );
      }
      return;
    }
    if (metadata.isFile()) {
      const bytes = await readFile(absolutePath);
      hash.update(`${relativePath}\0file\0${mode}\0${bytes.length}\0`);
      hash.update(bytes);
      hash.update("\0");
      entryCount += 1;
      byteCount += bytes.byteLength;
    }
  };

  await visit(rootPath, "");
  return { sha256: hash.digest("hex"), entryCount, byteCount };
}

export function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function unique(values) {
  return [...new Set(values)];
}
