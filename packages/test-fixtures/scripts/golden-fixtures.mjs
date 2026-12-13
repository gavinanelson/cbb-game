import assert from "node:assert/strict";
import { constants } from "node:fs";
import {
  access,
  copyFile,
  mkdir,
  readFile,
  readdir,
  stat,
  writeFile
} from "node:fs/promises";
import { createHash } from "node:crypto";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = resolve(HERE, "..");
const CATALOG_PATH = join(PACKAGE_ROOT, "scenarios/v1/catalog.json");
const GOLDEN_ROOT = join(PACKAGE_ROOT, "golden/v1");
const MANIFEST_PATH = join(GOLDEN_ROOT, "manifest.json");
const FINGERPRINT_DOMAIN = "cbb-game/fnd003-generation-fingerprint/v1\0";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, child]) => [key, canonicalize(child)])
    );
  }
  return value;
}

function combinedFingerprint(fingerprints) {
  return sha256(
    Buffer.concat([
      Buffer.from(FINGERPRINT_DOMAIN),
      Buffer.from(JSON.stringify(canonicalize(fingerprints)))
    ])
  );
}

async function fileWitness(path) {
  const bytes = await readFile(path);
  return { bytes: bytes.length, sha256: sha256(bytes) };
}

function assertCatalogMember(member) {
  assert.equal(member, basename(member), `catalog member must be a filename: ${member}`);
  assert.ok(member.endsWith(".gz"), `catalog member must be gzip: ${member}`);
}

function assertInside(root, candidate) {
  const resolvedRoot = resolve(root);
  const resolvedCandidate = resolve(candidate);
  assert.ok(
    resolvedCandidate.startsWith(`${resolvedRoot}${sep}`),
    `source path escapes producer root: ${candidate}`
  );
}

function validateGzipHeader(bytes) {
  assert.ok(bytes.length >= 18, "gzip member is too short");
  assert.equal(bytes[0], 0x1f);
  assert.equal(bytes[1], 0x8b);
  assert.equal(bytes[2], 8);
  assert.equal(bytes.readUInt32LE(4), 0);
  assert.equal(bytes[9], 255);
}

function readOctal(block, offset, length) {
  const encoded = block
    .subarray(offset, offset + length)
    .toString("ascii")
    .replace(/[\0 ]+$/u, "");
  const value = Number.parseInt(encoded === "" ? "0" : encoded, 8);
  assert.ok(Number.isSafeInteger(value), "invalid USTAR octal field");
  return value;
}

function validateUstar(tar) {
  assert.equal(tar.length % 512, 0);
  let offset = 0;
  let end = false;
  const entries = [];
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) {
      assert.ok(
        tar.subarray(offset + 512, offset + 1024).every((byte) => byte === 0),
        "USTAR lacks two end blocks"
      );
      assert.ok(
        tar.subarray(offset + 1024).every((byte) => byte === 0),
        "USTAR has trailing nonzero data"
      );
      end = true;
      break;
    }
    const normalized = Buffer.from(header);
    const storedChecksum = readOctal(header, 148, 8);
    normalized.fill(0x20, 148, 156);
    assert.equal(
      normalized.reduce((total, byte) => total + byte, 0),
      storedChecksum,
      "USTAR checksum mismatch"
    );
    assert.equal(header.subarray(257, 262).toString("ascii"), "ustar");
    const typeFlag = header[156];
    assert.ok(typeFlag === 0x30 || typeFlag === 0x35, "unsupported USTAR entry");
    assert.equal(readOctal(header, 108, 8), 0);
    assert.equal(readOctal(header, 116, 8), 0);
    assert.equal(readOctal(header, 136, 12), 0);
    assert.equal(readOctal(header, 100, 8), typeFlag === 0x35 ? 0o755 : 0o644);
    const size = readOctal(header, 124, 12);
    if (typeFlag === 0x35) assert.equal(size, 0);
    entries.push(typeFlag === 0x35 ? "directory" : "file");
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  assert.equal(end, true, "USTAR is not terminated");
  return {
    entryCount: entries.length,
    fileCount: entries.filter((entry) => entry === "file").length,
    directoryCount: entries.filter((entry) => entry === "directory").length
  };
}

async function loadRun(root) {
  return {
    root: resolve(root),
    context: await readJson(join(root, "runner-context.json")),
    runner: await readJson(join(root, "runner-result.json")),
    generation: await readJson(join(root, "generation-result.json")),
    artifacts: {
      runnerContext: await fileWitness(join(root, "runner-context.json")),
      runnerResult: await fileWitness(join(root, "runner-result.json")),
      generationResult: await fileWitness(join(root, "generation-result.json"))
    }
  };
}

async function buildManifest(producerRoot, peerRoot, comparisonPath) {
  const catalogBytes = await readFile(CATALOG_PATH);
  const catalog = JSON.parse(catalogBytes);
  const producer = await loadRun(producerRoot);
  const peer = await loadRun(peerRoot);
  const comparison = await readJson(comparisonPath);
  assert.equal(producer.runner.status, "passed");
  assert.equal(peer.runner.status, "passed");
  assert.equal(producer.generation.status, "passed");
  assert.equal(peer.generation.status, "passed");
  assert.deepEqual(producer.context.fingerprints, peer.context.fingerprints);
  assert.equal(producer.context.fingerprints.catalogSha256, sha256(catalogBytes));
  assert.equal(comparison.schemaVersion, 3);
  assert.equal(comparison.authority, "authoritative-cross-run-semantic-v3");
  assert.equal(comparison.comparedPathCount, 1820);
  assert.equal(comparison.mismatchCount, 0);
  assert.deepEqual(comparison.mismatchedPaths, []);

  const fixtureIds = catalog.fixtures.map((fixture) => fixture.id);
  assert.deepEqual(
    producer.generation.fixtures.map((fixture) => fixture.id),
    fixtureIds
  );
  const members = [];
  for (const fixtureContract of catalog.fixtures) {
    const fixture = producer.generation.fixtures.find(
      (candidate) => candidate.id === fixtureContract.id
    );
    assert.ok(fixture);
    assert.deepEqual(
      fixture.members.map((member) => basename(member.path)),
      fixtureContract.outputMembers
    );
    for (const catalogMember of fixtureContract.outputMembers) {
      assertCatalogMember(catalogMember);
      const generated = fixture.members.find(
        (member) => basename(member.path) === catalogMember
      );
      assert.ok(generated);
      assertInside(producer.root, generated.path);
      const packaged = producer.generation.packaging.members.find(
        (member) =>
          member.fixtureId === fixtureContract.id &&
          member.packagedPath === generated.path
      );
      assert.ok(packaged);
      assert.equal(packaged.exactDecodeEqual, true);
      const actual = await fileWitness(generated.path);
      assert.deepEqual(actual, {
        bytes: packaged.packagedBytes,
        sha256: packaged.packagedSha256
      });
      const relativePath = `${fixtureContract.id}/${catalogMember}`;
      members.push({
        fixtureId: fixtureContract.id,
        catalogMember,
        relativePath,
        bytes: actual.bytes,
        sha256: actual.sha256,
        sourceSha256: packaged.sourceSha256,
        format: packaged.format,
        exactDecode: packaged.exactDecodeEqual,
        ...(packaged.format === "ustar+gzip"
          ? {
              archive: {
                entryCount: fixture.invariants.archive.entryCount,
                fileCount: fixture.invariants.archive.fileCount,
                directoryCount: fixture.invariants.archive.directoryCount,
                decodedTreeExactEqual:
                  fixture.invariants.archive.decodedTreeExactEqual,
                decodedRecoveryWorkflowPassed:
                  fixture.invariants.archive.decodedRecoveryWorkflowPassed
              }
            }
          : {})
      });
    }
  }
  assert.equal(members.length, 16);

  const comparisonRoot = dirname(resolve(comparisonPath));
  const comparisonFiles = {
    v1: await fileWitness(join(comparisonRoot, "semantic-comparison-x-y.json")),
    v2: await fileWitness(
      join(comparisonRoot, "semantic-comparison-x-y-semantic-v2.json")
    ),
    v3: await fileWitness(comparisonPath)
  };
  const v1 = await readJson(join(comparisonRoot, "semantic-comparison-x-y.json"));
  const v2 = await readJson(
    join(comparisonRoot, "semantic-comparison-x-y-semantic-v2.json")
  );

  return {
    manifest: {
      schemaVersion: 1,
      promotionAdapterVersion: 1,
      generationFingerprint: {
        schemaVersion: 1,
        algorithm: "sha256",
        domain: FINGERPRINT_DOMAIN.slice(0, -1),
        combinedSha256: combinedFingerprint(producer.context.fingerprints),
        inputs: producer.context.fingerprints
      },
      catalog: {
        schemaVersion: catalog.schemaVersion,
        catalogVersion: catalog.catalogVersion,
        generatorVersion: catalog.generatorVersion,
        sha256: sha256(catalogBytes),
        versions: catalog.versions,
        fixtures: catalog.fixtures.map((fixture) => ({
          id: fixture.id,
          version: fixture.version,
          seed: fixture.seed,
          sourceKind: fixture.sourceKind,
          provenance: fixture.provenance,
          outputMembers: fixture.outputMembers
        }))
      },
      producerRun: { id: "x", artifacts: producer.artifacts },
      semanticPeerRun: { id: "y", artifacts: peer.artifacts },
      semanticComparison: {
        authority: "v3",
        authoritative: {
          schemaVersion: 3,
          sha256: comparisonFiles.v3.sha256,
          bytes: comparisonFiles.v3.bytes,
          comparedPathCount: comparison.comparedPathCount,
          mismatchCount: comparison.mismatchCount
        },
        supersededDiagnostics: [
          {
            schemaVersion: 1,
            sha256: comparisonFiles.v1.sha256,
            bytes: comparisonFiles.v1.bytes,
            mismatchCount: v1.mismatchCount
          },
          {
            schemaVersion: 2,
            sha256: comparisonFiles.v2.sha256,
            bytes: comparisonFiles.v2.bytes,
            mismatchCount: v2.mismatchCount,
            reason: "fallbackBackupId remained compared despite the exclusion contract"
          }
        ]
      },
      packaging: producer.generation.packaging.contract,
      determinism: producer.generation.packaging.determinism,
      memberCount: members.length,
      members
    },
    producer
  };
}

async function listFiles(root, current = "") {
  const directory = current === "" ? root : join(root, current);
  const children = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const child of children) {
    const childPath = current === "" ? child.name : `${current}/${child.name}`;
    if (child.isDirectory()) files.push(...(await listFiles(root, childPath)));
    else if (child.isFile()) files.push(childPath);
    else throw new Error(`unsupported golden entry: ${childPath}`);
  }
  return files.sort();
}

async function verifyGolden() {
  const manifestBytes = await readFile(MANIFEST_PATH);
  const manifest = JSON.parse(manifestBytes);
  const catalogBytes = await readFile(CATALOG_PATH);
  const catalog = JSON.parse(catalogBytes);
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.catalog.sha256, sha256(catalogBytes));
  assert.equal(manifest.semanticComparison.authority, "v3");
  assert.equal(manifest.semanticComparison.authoritative.mismatchCount, 0);
  assert.equal(manifest.semanticComparison.authoritative.comparedPathCount, 1820);
  assert.equal(manifest.memberCount, 16);
  assert.deepEqual(
    manifest.catalog.fixtures.map((fixture) => fixture.id),
    catalog.fixtures.map((fixture) => fixture.id)
  );
  const expectedFiles = ["manifest.json", ...manifest.members.map((member) => member.relativePath)].sort();
  assert.deepEqual(await listFiles(GOLDEN_ROOT), expectedFiles);
  for (const member of manifest.members) {
    assertCatalogMember(member.catalogMember);
    assert.equal(member.relativePath, `${member.fixtureId}/${member.catalogMember}`);
    const contract = catalog.fixtures.find((fixture) => fixture.id === member.fixtureId);
    assert.ok(contract?.outputMembers.includes(member.catalogMember));
    const bytes = await readFile(join(GOLDEN_ROOT, member.relativePath));
    assert.equal(bytes.length, member.bytes);
    assert.equal(sha256(bytes), member.sha256);
    validateGzipHeader(bytes);
    const decoded = gunzipSync(bytes);
    assert.ok(decoded.length > 0);
    if (member.format === "gzip") {
      assert.equal(sha256(decoded), member.sourceSha256);
    } else {
      assert.equal(member.format, "ustar+gzip");
      assert.equal(member.sha256, member.sourceSha256);
      const archive = validateUstar(decoded);
      assert.deepEqual(archive, {
        entryCount: member.archive.entryCount,
        fileCount: member.archive.fileCount,
        directoryCount: member.archive.directoryCount
      });
      assert.equal(member.archive.decodedTreeExactEqual, true);
      assert.equal(member.archive.decodedRecoveryWorkflowPassed, true);
    }
    assert.equal(member.exactDecode, true);
  }
  return {
    manifestPath: MANIFEST_PATH,
    manifestSha256: sha256(manifestBytes),
    combinedGenerationFingerprint:
      manifest.generationFingerprint.combinedSha256,
    memberCount: manifest.memberCount,
    verified: true
  };
}

async function promote(producerRoot, peerRoot, comparisonPath) {
  const { manifest, producer } = await buildManifest(
    producerRoot,
    peerRoot,
    comparisonPath
  );
  await mkdir(GOLDEN_ROOT, { recursive: true });
  const existing = await listFiles(GOLDEN_ROOT);
  assert.deepEqual(existing, [], "refusing to overwrite non-empty golden/v1");
  for (const member of manifest.members) {
    const generated = producer.generation.fixtures
      .find((fixture) => fixture.id === member.fixtureId)
      ?.members.find((candidate) => basename(candidate.path) === member.catalogMember);
    assert.ok(generated);
    const destination = join(GOLDEN_ROOT, member.relativePath);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(generated.path, destination, constants.COPYFILE_EXCL);
    assert.deepEqual(await fileWitness(destination), {
      bytes: member.bytes,
      sha256: member.sha256
    });
  }
  await writeFile(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`, {
    encoding: "utf8",
    flag: "wx"
  });
  return verifyGolden();
}

const [mode, producerRoot, peerRoot, comparisonPath] = process.argv.slice(2);
if (mode === "promote") {
  if (!producerRoot || !peerRoot || !comparisonPath) {
    throw new TypeError(
      "Usage: golden-fixtures.mjs promote <producer-run-x> <semantic-peer-y> <comparison-v3>"
    );
  }
  console.log(JSON.stringify(await promote(producerRoot, peerRoot, comparisonPath), null, 2));
} else if (mode === "verify") {
  console.log(JSON.stringify(await verifyGolden(), null, 2));
} else {
  throw new TypeError("Usage: golden-fixtures.mjs <promote|verify> ...");
}
