import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  DETERMINISTIC_FIXTURE_ARCHIVE_CONTRACT,
  assertDirectoryTreesEqual,
  createDeterministicDirectoryArchive,
  deterministicGzip,
  deterministicGunzip,
  extractDeterministicDirectoryArchive
} from "./deterministic-fixture-archive.js";

const temporaryRoots: string[] = [];

const TAR_BLOCK_BYTES = 512;

function tarHeaderOffsets(tar: Buffer): number[] {
  const offsets: number[] = [];
  let offset = 0;
  while (offset + TAR_BLOCK_BYTES <= tar.length) {
    const header = tar.subarray(offset, offset + TAR_BLOCK_BYTES);
    if (header.every((byte) => byte === 0)) break;
    offsets.push(offset);
    const encodedSize = header
      .subarray(124, 136)
      .toString("ascii")
      .replace(/[\0 ]+$/u, "");
    const size = Number.parseInt(encodedSize === "" ? "0" : encodedSize, 8);
    offset +=
      TAR_BLOCK_BYTES + Math.ceil(size / TAR_BLOCK_BYTES) * TAR_BLOCK_BYTES;
  }
  return offsets;
}

function rewriteTarChecksum(tar: Buffer, headerOffset: number): void {
  const header = tar.subarray(headerOffset, headerOffset + TAR_BLOCK_BYTES);
  header.fill(0x20, 148, 156);
  const checksum = header.reduce((total, byte) => total + byte, 0);
  header.write(checksum.toString(8).padStart(6, "0"), 148, 6, "ascii");
  header[154] = 0;
  header[155] = 0x20;
}

function rewriteTarPath(tar: Buffer, headerOffset: number, path: string): void {
  const header = tar.subarray(headerOffset, headerOffset + TAR_BLOCK_BYTES);
  const encodedPath = Buffer.from(path, "ascii");
  if (encodedPath.length > 100)
    throw new TypeError("Test path exceeds TAR name field");
  header.fill(0, 0, 100);
  header.fill(0, 345, 500);
  encodedPath.copy(header, 0);
  rewriteTarChecksum(tar, headerOffset);
}

async function createSampleArchive(): Promise<{
  archive: Buffer;
  root: string;
}> {
  const root = await mkdtemp(join(tmpdir(), "cbb-archive-test-"));
  temporaryRoots.push(root);
  const source = join(root, "source");
  await mkdir(join(source, "save-data"), { recursive: true });
  await mkdir(join(source, "backups", "nested"), { recursive: true });
  await writeFile(
    join(source, "save-data", "cbb-dynasty.sqlite"),
    Buffer.from([0, 1, 2, 3])
  );
  await writeFile(
    join(source, "backups", "nested", "manifest.json"),
    '{"ok":true}\n'
  );
  const result = await createDeterministicDirectoryArchive(source);
  return { archive: result.archive, root };
}

afterEach(async () => {
  await Promise.all(
    temporaryRoots
      .splice(0)
      .map((path) => rm(path, { recursive: true, force: true }))
  );
});

describe("deterministic fixture archives", () => {
  it("compresses raw fixture members byte-identically with exact decoding", () => {
    const source = Buffer.from("deterministic fixture member\0bytes");
    const first = deterministicGzip(source);
    const second = deterministicGzip(source);
    expect(first).toEqual(second);
    expect(first.readUInt32LE(4)).toBe(0);
    expect(first[9]).toBe(255);
    expect(deterministicGunzip(first)).toEqual(source);
  });

  it("encodes byte-identically and extracts an exact fresh directory tree", async () => {
    const root = await mkdtemp(join(tmpdir(), "cbb-archive-test-"));
    temporaryRoots.push(root);
    const source = join(root, "source");
    const extracted = join(root, "extracted");
    await writeFile(join(root, "placeholder"), "keeps root allocated");
    await mkdir(join(source, "save-data"), { recursive: true });
    await mkdir(join(source, "backups", "nested"), { recursive: true });
    await writeFile(
      join(source, "save-data", "cbb-dynasty.sqlite"),
      Buffer.from([0, 1, 2, 3])
    );
    await writeFile(
      join(source, "backups", "nested", "manifest.json"),
      '{"ok":true}\n'
    );

    const first = await createDeterministicDirectoryArchive(source);
    const second = await createDeterministicDirectoryArchive(source);
    expect(first.archive).toEqual(second.archive);
    expect(first.archiveFormat).toBe("ustar+gzip");
    expect(first.archiveVersion).toBe(1);
    expect(first.entryCount).toBe(5);
    expect(first.fileCount).toBe(2);
    expect(first.directoryCount).toBe(3);
    expect(first.archive.readUInt32LE(4)).toBe(0);
    expect(first.archive[9]).toBe(255);
    expect(deterministicGunzip(first.archive).length).toBe(
      first.uncompressedBytes
    );

    await extractDeterministicDirectoryArchive(first.archive, extracted);
    await assertDirectoryTreesEqual(source, extracted);
    expect(
      await readFile(join(extracted, "save-data", "cbb-dynasty.sqlite"))
    ).toEqual(Buffer.from([0, 1, 2, 3]));
    expect(DETERMINISTIC_FIXTURE_ARCHIVE_CONTRACT.entryOrder).toBe(
      "ascending-code-unit-relative-path"
    );
  });

  it("rejects a tampered USTAR header checksum", async () => {
    const { archive, root } = await createSampleArchive();
    const tar = deterministicGunzip(archive);
    tar[0] = tar[0]! ^ 1;

    await expect(
      extractDeterministicDirectoryArchive(
        deterministicGzip(tar),
        join(root, "tampered-checksum")
      )
    ).rejects.toThrow("USTAR header checksum mismatch");
  });

  it("rejects duplicate and traversal paths", async () => {
    const { archive, root } = await createSampleArchive();
    const duplicateTar = deterministicGunzip(archive);
    const duplicateOffsets = tarHeaderOffsets(duplicateTar);
    expect(duplicateOffsets.length).toBeGreaterThanOrEqual(2);
    rewriteTarPath(duplicateTar, duplicateOffsets[1]!, "backups");
    await expect(
      extractDeterministicDirectoryArchive(
        deterministicGzip(duplicateTar),
        join(root, "duplicate-path")
      )
    ).rejects.toThrow("Duplicate archive path: backups");

    const traversalTar = deterministicGunzip(archive);
    const traversalOffset = tarHeaderOffsets(traversalTar)[0]!;
    rewriteTarPath(traversalTar, traversalOffset, "../escape");
    await expect(
      extractDeterministicDirectoryArchive(
        deterministicGzip(traversalTar),
        join(root, "traversal-path")
      )
    ).rejects.toThrow("Unsafe archive path: ../escape");
  });

  it("rejects unsupported entry types and trailing nonzero data", async () => {
    const { archive, root } = await createSampleArchive();
    const unsupportedTypeTar = deterministicGunzip(archive);
    const unsupportedTypeOffset = tarHeaderOffsets(unsupportedTypeTar)[0]!;
    unsupportedTypeTar[unsupportedTypeOffset + 156] = 0x32;
    rewriteTarChecksum(unsupportedTypeTar, unsupportedTypeOffset);
    await expect(
      extractDeterministicDirectoryArchive(
        deterministicGzip(unsupportedTypeTar),
        join(root, "unsupported-type")
      )
    ).rejects.toThrow("Unsupported USTAR entry type: 50");

    const trailingTar = Buffer.concat([
      deterministicGunzip(archive),
      Buffer.alloc(TAR_BLOCK_BYTES, 1)
    ]);
    await expect(
      extractDeterministicDirectoryArchive(
        deterministicGzip(trailingTar),
        join(root, "trailing-data")
      )
    ).rejects.toThrow("USTAR archive has trailing nonzero data");
  });
});
