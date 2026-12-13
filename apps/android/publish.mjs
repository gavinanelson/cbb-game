import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const host = "https://androidpublisher.googleapis.com";
const edits = "/androidpublisher/v3/applications/game.cbb.dynasty/edits";

// The account owner creates the track and approves the signing identity once.
// Never bootstrap a first release, change testers or promote to another track.
export async function publish({ bundle, code, notes, token }, send = fetch) {
  if (
    !token ||
    !Number.isSafeInteger(code) ||
    code < 17 ||
    code > 2100000000 ||
    !bundle.length ||
    !notes.trim() ||
    notes.length > 500
  ) {
    throw new Error(
      "Missing credentials, bundle or valid Play release metadata"
    );
  }
  async function request(method, path, data) {
    const upload = data === bundle;
    const response = await send(host + path, {
      method,
      redirect: "error",
      signal: AbortSignal.timeout(180000),
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": upload ? "application/octet-stream" : "application/json"
      },
      body: upload ? data : JSON.stringify(data)
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(
        `Play ${method} ${path}: ${response.status} ${result.error?.message ?? ""}`
      );
    }
    return response.status === 204 ? {} : response.json();
  }

  const { id } = await request("POST", edits, {});
  if (!id) throw new Error("Missing Play edit ID");
  const edit = `${edits}/${encodeURIComponent(id)}`;

  try {
    // Play documents "qa", but the console/API can return "internal".
    // Resolve the existing track once and fail closed on ambiguous labels.
    const { tracks } = await request("GET", edit + "/tracks");
    const matches = tracks.filter(
      (t) => t.track === "qa" || t.track === "internal"
    );
    if (matches.length !== 1)
      throw new Error("Expected exactly one active internal test");
    const [current] = matches;
    const track = edit + "/tracks/" + current.track;
    const releases = current.releases ?? [];
    const versions = releases.flatMap((r) => r.versionCodes ?? []);
    if (
      !versions.length ||
      releases.some((r) => r.status !== "completed") ||
      versions.some((v) => !/^\d+$/.test(v) || Number(v) >= code)
    ) {
      throw new Error(
        "Expected an active internal test with older builds only"
      );
    }
    const uploaded = await request(
      "POST",
      "/upload" + edit + "/bundles?uploadType=media",
      bundle
    );
    if (
      uploaded.versionCode !== code ||
      uploaded.sha256 !== createHash("sha256").update(bundle).digest("hex")
    ) {
      throw new Error("Play returned an unexpected bundle version or digest");
    }
    await request("PUT", track, {
      track: current.track,
      releases: [
        {
          status: "completed",
          versionCodes: [String(code)],
          releaseNotes: [{ language: "en-US", text: notes }]
        }
      ]
    });
    await request("POST", edit + ":validate");
    await request("POST", edit + ":commit");
  } catch (error) {
    // Discard only our uncommitted edit. Never retry an ambiguous commit.
    await request("DELETE", edit).catch(() => {});
    throw error;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await publish({
    token: process.env.PLAY_TOKEN,
    code: Number(process.env.CBB_VERSION_CODE),
    bundle: await readFile("output/mobile/CBB-Dynasty.aab"),
    notes: (await readFile("apps/android/whats-new.txt", "utf8")).trim()
  });
  console.log(
    `Submitted build ${process.env.CBB_VERSION_CODE} to internal testing`
  );
}
