import assert from "node:assert/strict";

const baseUrl = new URL(
  process.argv[2] ?? process.env.CBB_PREVIEW_BASE_URL ?? "http://127.0.0.1:5173"
);
const paths = [
  "/",
  "/src/renderer/App.tsx",
  "/src/renderer/development-view.tsx",
  "/src/renderer/recruiting-view.tsx",
  "/src/renderer/careers-view.tsx"
];

async function read(path) {
  const url = new URL(path, baseUrl);
  const response = await fetch(url, {
    headers: { Accept: path === "/" ? "text/html" : "text/javascript" },
    signal: AbortSignal.timeout(10_000)
  });
  const body = await response.text();
  assert.equal(response.status, 200, `${url} returned HTTP ${response.status}`);
  assert.ok(body.length > 100, `${url} returned an unexpectedly small body`);
  assert.ok(
    !body.includes("Internal Server Error"),
    `${url} contains a Vite transform failure`
  );
  return { bytes: Buffer.byteLength(body), path, status: response.status };
}

async function nativeSummary() {
  const response = await fetch(new URL("/__cbb-preview-api", baseUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      method: "loadDynastySummary",
      request: {
        contractVersion: 1,
        requestId: `preview-health-${Date.now().toString(36)}`
      }
    }),
    signal: AbortSignal.timeout(30_000)
  });
  const body = await response.json();
  assert.equal(response.status, 200, "Native preview bridge returned non-200");
  assert.equal(body.ok, true, body.error?.message ?? "Native bridge failed");
  assert.ok(body.result?.summary, "Native bridge omitted the dynasty summary");
  return {
    configured: body.result.summary.control?.configured === true,
    phase: body.result.summary.phase,
    seasonYear: body.result.summary.seasonYear
  };
}

try {
  const modules = [];
  for (const path of paths) modules.push(await read(path));
  const summary = await nativeSummary();
  console.log(
    JSON.stringify(
      {
        baseUrl: baseUrl.href,
        modules,
        nativeBridge: summary,
        status: "passed"
      },
      null,
      2
    )
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
