import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { generateStarterBundle } from "./starter-generator.js";

const packageRoot = fileURLToPath(new URL("..", import.meta.url));
const outputRoot = resolve(
  packageRoot,
  "fixtures/fictional-starter-production"
);

function prettyJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function expectedFiles(): Map<string, string> {
  const bundle = generateStarterBundle();
  return new Map([
    ["base-pack.v1.json", prettyJson(bundle.basePack)],
    ["identity-override.v1.json", prettyJson(bundle.identityOverridePack)],
    ["metadata.v1.json", prettyJson(bundle.metadata)],
    ["hashes.v1.json", prettyJson(bundle.hashes)],
    ...Object.entries(bundle.assetFiles)
  ]);
}

async function listRelativeFiles(
  directory: string,
  relativeDirectory = ""
): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(resolve(directory, relativeDirectory), {
      withFileTypes: true
    });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return [];
    }
    throw error;
  }

  const results: string[] = [];
  for (const entry of entries) {
    const relativePath = relativeDirectory
      ? `${relativeDirectory}/${entry.name}`
      : entry.name;
    if (entry.isDirectory()) {
      results.push(...(await listRelativeFiles(directory, relativePath)));
    } else if (entry.isFile()) {
      results.push(relativePath);
    }
  }
  return results.sort();
}

async function writeGeneratedFiles(files: Map<string, string>): Promise<void> {
  for (const [relativePath, content] of files) {
    const absolutePath = resolve(outputRoot, relativePath);
    await mkdir(dirname(absolutePath), { recursive: true });
    await writeFile(absolutePath, content, "utf8");
  }
  process.stdout.write(
    `Generated ${files.size} starter-pack files under ${outputRoot}\n`
  );
}

async function checkGeneratedFiles(files: Map<string, string>): Promise<void> {
  const drift: string[] = [];
  for (const [relativePath, expected] of files) {
    try {
      const actual = await readFile(resolve(outputRoot, relativePath), "utf8");
      if (actual !== expected) {
        drift.push(`${relativePath} has changed`);
      }
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        error.code === "ENOENT"
      ) {
        drift.push(`${relativePath} is missing`);
      } else {
        throw error;
      }
    }
  }

  const actualPaths = await listRelativeFiles(outputRoot);
  for (const actualPath of actualPaths) {
    if (!files.has(actualPath)) {
      drift.push(`${actualPath} is unexpected`);
    }
  }

  if (drift.length > 0) {
    throw new Error(
      `Generated starter pack is out of date:\n${drift
        .map((message) => `- ${message}`)
        .join("\n")}`
    );
  }
  process.stdout.write(
    `Starter-pack generation is deterministic; ${files.size} files match.\n`
  );
}

async function main(): Promise<void> {
  const mode = process.argv[2];
  if (mode !== "--write" && mode !== "--check") {
    throw new Error("Usage: generate-starter-pack (--write | --check)");
  }

  const files = expectedFiles();
  if (mode === "--write") {
    await writeGeneratedFiles(files);
  } else {
    await checkGeneratedFiles(files);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
