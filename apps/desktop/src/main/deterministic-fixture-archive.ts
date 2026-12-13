import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";

const TAR_BLOCK_BYTES = 512;
const TAR_END_BYTES = TAR_BLOCK_BYTES * 2;

export const DETERMINISTIC_FIXTURE_ARCHIVE_CONTRACT = {
  schemaVersion: 1,
  archiveFormat: "ustar",
  archiveVersion: 1,
  compression: "gzip",
  compressionLevel: 9,
  gzipMtime: 0,
  gzipOs: 255,
  fileMode: 0o644,
  directoryMode: 0o755,
  uid: 0,
  gid: 0,
  entryOrder: "ascending-code-unit-relative-path"
} as const;

interface DirectoryEntry {
  readonly path: string;
  readonly type: "directory" | "file";
  readonly data?: Buffer;
}

export interface DeterministicDirectoryArchive {
  readonly archive: Buffer;
  readonly archiveFormat: "ustar+gzip";
  readonly archiveVersion: 1;
  readonly compressionLevel: 9;
  readonly entryCount: number;
  readonly fileCount: number;
  readonly directoryCount: number;
  readonly uncompressedBytes: number;
}

export async function createDeterministicDirectoryArchive(
  sourceRoot: string
): Promise<DeterministicDirectoryArchive> {
  const entries = await collectDirectoryEntries(sourceRoot);
  const tar = encodeUstar(entries);
  return {
    archive: deterministicGzip(tar),
    archiveFormat: "ustar+gzip",
    archiveVersion: DETERMINISTIC_FIXTURE_ARCHIVE_CONTRACT.archiveVersion,
    compressionLevel: DETERMINISTIC_FIXTURE_ARCHIVE_CONTRACT.compressionLevel,
    entryCount: entries.length,
    fileCount: entries.filter((entry) => entry.type === "file").length,
    directoryCount: entries.filter((entry) => entry.type === "directory")
      .length,
    uncompressedBytes: tar.length
  };
}

export async function extractDeterministicDirectoryArchive(
  archive: Buffer,
  destinationRoot: string
): Promise<void> {
  validateDeterministicGzipHeader(archive);
  const entries = decodeUstar(deterministicGunzip(archive));
  await mkdir(destinationRoot, { recursive: false });
  for (const entry of entries) {
    const target = join(destinationRoot, ...entry.path.split("/"));
    if (entry.type === "directory") {
      await mkdir(target, {
        recursive: true,
        mode: DETERMINISTIC_FIXTURE_ARCHIVE_CONTRACT.directoryMode
      });
      continue;
    }
    assert.ok(entry.data);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, entry.data, {
      flag: "wx",
      mode: DETERMINISTIC_FIXTURE_ARCHIVE_CONTRACT.fileMode
    });
  }
}

export async function assertDirectoryTreesEqual(
  expectedRoot: string,
  actualRoot: string
): Promise<void> {
  const expected = await collectDirectoryEntries(expectedRoot);
  const actual = await collectDirectoryEntries(actualRoot);
  assert.equal(actual.length, expected.length);
  expected.forEach((entry, index) => {
    const candidate = actual[index];
    assert.ok(candidate);
    assert.equal(candidate.path, entry.path);
    assert.equal(candidate.type, entry.type);
    if (entry.type === "file") {
      assert.deepEqual(candidate.data, entry.data);
    }
  });
}

export function deterministicGzip(input: Buffer): Buffer {
  const compressed = Buffer.from(
    gzipSync(input, {
      level: DETERMINISTIC_FIXTURE_ARCHIVE_CONTRACT.compressionLevel
    })
  );
  compressed.writeUInt32LE(DETERMINISTIC_FIXTURE_ARCHIVE_CONTRACT.gzipMtime, 4);
  compressed[9] = DETERMINISTIC_FIXTURE_ARCHIVE_CONTRACT.gzipOs;
  return compressed;
}

export function deterministicGunzip(input: Buffer): Buffer {
  return gunzipSync(input);
}

export function bufferSha256(input: Buffer): string {
  return createHash("sha256").update(input).digest("hex");
}

async function collectDirectoryEntries(
  root: string,
  relative = ""
): Promise<DirectoryEntry[]> {
  const directory = relative === "" ? root : join(root, ...relative.split("/"));
  const children = (await readdir(directory, { withFileTypes: true })).sort(
    (left, right) => compareCodeUnits(left.name, right.name)
  );
  const entries: DirectoryEntry[] = [];
  for (const child of children) {
    const path = relative === "" ? child.name : `${relative}/${child.name}`;
    const absolutePath = join(root, ...path.split("/"));
    if (child.isDirectory()) {
      entries.push({ path, type: "directory" });
      entries.push(...(await collectDirectoryEntries(root, path)));
    } else if (child.isFile()) {
      const metadata = await stat(absolutePath);
      assert.ok(metadata.isFile());
      entries.push({ path, type: "file", data: await readFile(absolutePath) });
    } else {
      throw new TypeError(`Unsupported archive entry type: ${path}`);
    }
  }
  return entries.sort((left, right) => compareCodeUnits(left.path, right.path));
}

function encodeUstar(entries: readonly DirectoryEntry[]): Buffer {
  const chunks: Buffer[] = [];
  for (const entry of entries) {
    const header = Buffer.alloc(TAR_BLOCK_BYTES);
    const { name, prefix } = splitUstarPath(entry.path);
    writeAscii(header, 0, 100, name);
    writeOctal(
      header,
      100,
      8,
      entry.type === "directory"
        ? DETERMINISTIC_FIXTURE_ARCHIVE_CONTRACT.directoryMode
        : DETERMINISTIC_FIXTURE_ARCHIVE_CONTRACT.fileMode
    );
    writeOctal(header, 108, 8, DETERMINISTIC_FIXTURE_ARCHIVE_CONTRACT.uid);
    writeOctal(header, 116, 8, DETERMINISTIC_FIXTURE_ARCHIVE_CONTRACT.gid);
    const data = entry.data ?? Buffer.alloc(0);
    writeOctal(header, 124, 12, data.length);
    writeOctal(header, 136, 12, 0);
    header.fill(0x20, 148, 156);
    header[156] = entry.type === "directory" ? 0x35 : 0x30;
    writeAscii(header, 257, 6, "ustar\0");
    writeAscii(header, 263, 2, "00");
    writeOctal(header, 329, 8, 0);
    writeOctal(header, 337, 8, 0);
    writeAscii(header, 345, 155, prefix);
    const checksum = header.reduce((total, byte) => total + byte, 0);
    const encodedChecksum = checksum.toString(8).padStart(6, "0");
    writeAscii(header, 148, 6, encodedChecksum);
    header[154] = 0;
    header[155] = 0x20;
    chunks.push(header);
    if (data.length > 0) {
      chunks.push(data);
      const padding =
        (TAR_BLOCK_BYTES - (data.length % TAR_BLOCK_BYTES)) % TAR_BLOCK_BYTES;
      if (padding > 0) chunks.push(Buffer.alloc(padding));
    }
  }
  chunks.push(Buffer.alloc(TAR_END_BYTES));
  return Buffer.concat(chunks);
}

function decodeUstar(tar: Buffer): DirectoryEntry[] {
  if (tar.length < TAR_END_BYTES || tar.length % TAR_BLOCK_BYTES !== 0) {
    throw new TypeError("Malformed USTAR byte length");
  }
  const entries: DirectoryEntry[] = [];
  const seen = new Set<string>();
  let offset = 0;
  let ended = false;
  while (offset + TAR_BLOCK_BYTES <= tar.length) {
    const header = tar.subarray(offset, offset + TAR_BLOCK_BYTES);
    if (header.every((byte) => byte === 0)) {
      const secondEndBlock = tar.subarray(
        offset + TAR_BLOCK_BYTES,
        offset + TAR_END_BYTES
      );
      if (
        secondEndBlock.length !== TAR_BLOCK_BYTES ||
        !secondEndBlock.every((byte) => byte === 0)
      ) {
        throw new TypeError("USTAR archive lacks two end blocks");
      }
      const trailingBytes = tar.subarray(offset + TAR_END_BYTES);
      if (!trailingBytes.every((byte) => byte === 0)) {
        throw new TypeError("USTAR archive has trailing nonzero data");
      }
      ended = true;
      break;
    }
    validateHeaderChecksum(header);
    if (readAscii(header, 257, 6) !== "ustar") {
      throw new TypeError("Unsupported TAR archive format");
    }
    const name = readAscii(header, 0, 100);
    const prefix = readAscii(header, 345, 155);
    const archivePath = prefix === "" ? name : `${prefix}/${name}`;
    const path = normalizeArchivePath(archivePath);
    if (seen.has(path)) throw new TypeError(`Duplicate archive path: ${path}`);
    seen.add(path);
    const size = readOctal(header, 124, 12);
    const typeFlag = header[156];
    offset += TAR_BLOCK_BYTES;
    if (typeFlag === 0x35) {
      if (size !== 0) throw new TypeError("Directory archive entry has bytes");
      entries.push({ path, type: "directory" });
    } else if (typeFlag === 0 || typeFlag === 0x30) {
      if (offset + size > tar.length) {
        throw new TypeError("Archive file exceeds USTAR bounds");
      }
      entries.push({
        path,
        type: "file",
        data: Buffer.from(tar.subarray(offset, offset + size))
      });
    } else {
      throw new TypeError(`Unsupported USTAR entry type: ${typeFlag}`);
    }
    offset += Math.ceil(size / TAR_BLOCK_BYTES) * TAR_BLOCK_BYTES;
  }
  if (!ended) throw new TypeError("USTAR archive is not terminated");
  return entries;
}

function validateDeterministicGzipHeader(archive: Buffer): void {
  if (
    archive.length < 18 ||
    archive[0] !== 0x1f ||
    archive[1] !== 0x8b ||
    archive[2] !== 8 ||
    archive.readUInt32LE(4) !==
      DETERMINISTIC_FIXTURE_ARCHIVE_CONTRACT.gzipMtime ||
    archive[9] !== DETERMINISTIC_FIXTURE_ARCHIVE_CONTRACT.gzipOs
  ) {
    throw new TypeError("Archive does not use the deterministic gzip contract");
  }
}

function validateHeaderChecksum(header: Buffer): void {
  const stored = readOctal(header, 148, 8);
  const normalized = Buffer.from(header);
  normalized.fill(0x20, 148, 156);
  const actual = normalized.reduce((total, byte) => total + byte, 0);
  if (stored !== actual) throw new TypeError("USTAR header checksum mismatch");
}

function normalizeArchivePath(value: string): string {
  const normalized = value.endsWith("/") ? value.slice(0, -1) : value;
  if (
    normalized === "" ||
    normalized.startsWith("/") ||
    normalized.includes("\\") ||
    normalized
      .split("/")
      .some((part) => part === "" || part === "." || part === "..")
  ) {
    throw new TypeError(`Unsafe archive path: ${value}`);
  }
  return normalized;
}

function splitUstarPath(path: string): { name: string; prefix: string } {
  if (Buffer.byteLength(path) <= 100) return { name: path, prefix: "" };
  for (
    let index = path.lastIndexOf("/");
    index > 0;
    index = path.lastIndexOf("/", index - 1)
  ) {
    const prefix = path.slice(0, index);
    const name = path.slice(index + 1);
    if (Buffer.byteLength(prefix) <= 155 && Buffer.byteLength(name) <= 100) {
      return { name, prefix };
    }
  }
  throw new TypeError(`USTAR path exceeds 255 bytes: ${path}`);
}

function writeAscii(
  target: Buffer,
  offset: number,
  length: number,
  value: string
): void {
  const encoded = Buffer.from(value, "ascii");
  if (encoded.length > length) throw new TypeError("USTAR field overflow");
  encoded.copy(target, offset);
}

function readAscii(source: Buffer, offset: number, length: number): string {
  const field = source.subarray(offset, offset + length);
  const end = field.indexOf(0);
  return field.subarray(0, end === -1 ? field.length : end).toString("ascii");
}

function writeOctal(
  target: Buffer,
  offset: number,
  length: number,
  value: number
): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError("USTAR octal value is invalid");
  }
  const encoded = value.toString(8).padStart(length - 1, "0");
  if (encoded.length >= length)
    throw new TypeError("USTAR octal field overflow");
  writeAscii(target, offset, length - 1, encoded);
  target[offset + length - 1] = 0;
}

function readOctal(source: Buffer, offset: number, length: number): number {
  const value = readAscii(source, offset, length).trim();
  if (!/^[0-7]+$/.test(value)) throw new TypeError("Invalid USTAR octal field");
  const parsed = Number.parseInt(value, 8);
  if (!Number.isSafeInteger(parsed)) throw new TypeError("Unsafe USTAR number");
  return parsed;
}

function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
