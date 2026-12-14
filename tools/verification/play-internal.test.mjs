import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { publish } from "../../apps/android/publish.mjs";

const release = {
  token: "test",
  code: 1001,
  notes: "Game notes",
  bundle: Buffer.from("sample")
};
const active = {
  track: "internal",
  releases: [{ status: "completed", versionCodes: ["16"] }]
};
const uploaded = {
  versionCode: release.code,
  sha256: createHash("sha256").update(release.bundle).digest("hex")
};

function mock(track = active, receipt = uploaded, fail) {
  const calls = [];
  const send = async (url, init) => {
    const { pathname, origin } = new URL(url);
    assert.equal(origin, "https://androidpublisher.googleapis.com");
    assert.equal(init.redirect, "error");
    const step = init.method + " " + pathname;
    calls.push({ step, body: init.body });
    if (step.endsWith(fail)) return Response.json({}, { status: 403 });
    if (init.method === "GET") return Response.json({ tracks: [track].flat() });
    return Response.json(step.endsWith("/bundles") ? receipt : { id: "123" });
  };
  return { send, calls };
}

test("only commits the exact uploaded bundle to a running internal test after validation", async () => {
  const { send, calls } = mock();
  await publish(release, send);
  const base = "/androidpublisher/v3/applications/game.cbb.dynasty/edits";
  assert.deepEqual(
    calls.map((c) => c.step),
    [
      "POST " + base,
      "GET " + base + "/123/tracks",
      "POST /upload" + base + "/123/bundles",
      "PUT " + base + "/123/tracks/internal",
      "POST " + base + "/123:validate",
      "POST " + base + "/123:commit"
    ]
  );
  assert.equal(calls[2].body, release.bundle);
  assert.deepEqual(JSON.parse(calls[3].body).releases, [
    {
      status: "completed",
      versionCodes: ["1001"],
      releaseNotes: [{ language: "en-US", text: release.notes }]
    }
  ]);
});

test("never creates a new track or replaces a draft, equal or newer build", async () => {
  for (const track of [
    {},
    [active, { ...active, track: "qa" }],
    { ...active, track: "production" },
    ...["draft", "inProgress"].map((status) => ({
      track: active.track,
      releases: [{ status, versionCodes: ["16"] }]
    })),
    ...["1001", "1002"].map((code) => ({
      track: active.track,
      releases: [{ status: "completed", versionCodes: [code] }]
    }))
  ]) {
    const { send, calls } = mock(track);
    await assert.rejects(publish(release, send), /active internal test/);
    assert.equal(calls.length, 3);
    assert.match(calls.at(-1).step, /^DELETE /);
  }
});

test("discards a mismatched or rejected edit without committing", async () => {
  for (const attempt of [
    mock(active, { ...uploaded, versionCode: 18 }),
    mock(active, { ...uploaded, sha256: "wrong" }),
    mock(active, uploaded, ":validate")
  ]) {
    await assert.rejects(
      publish(release, attempt.send),
      /unexpected bundle|403/
    );
    assert.match(attempt.calls.at(-1).step, /^DELETE /);
    assert.ok(!attempt.calls.some((c) => c.step.endsWith(":commit")));
  }
});

test("rejects invalid metadata before any Play request", async () => {
  const { send, calls } = mock();
  for (const bad of [
    { code: 16 },
    { token: "" },
    { notes: "x".repeat(501) },
    { bundle: Buffer.alloc(0) }
  ]) {
    await assert.rejects(publish({ ...release, ...bad }, send), /metadata/);
  }
  assert.equal(calls.length, 0);
});

test("uses the documented qa ID when Play lists it alongside production", async () => {
  const { send, calls } = mock([
    { track: "production" },
    { ...active, track: "qa" }
  ]);
  await publish(release, send);
  assert.match(calls[3].step, /tracks\/qa$/);
  assert.equal(JSON.parse(calls[3].body).track, "qa");
});
