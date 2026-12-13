import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const rendererEntry = readFileSync(
  new URL("../renderer/main.tsx", import.meta.url),
  "utf8"
);
const captureEntry = readFileSync(
  new URL("../renderer/management-prototype-capture.tsx", import.meta.url),
  "utf8"
);
const captureRunner = readFileSync(
  new URL("../../scripts/capture-management-prototypes.mjs", import.meta.url),
  "utf8"
);
const browserPreviewApi = readFileSync(
  new URL("../renderer/browser-preview-api.ts", import.meta.url),
  "utf8"
);
const browserNativeBridge = readFileSync(
  new URL("../shared/native-methods.ts", import.meta.url),
  "utf8"
);

describe("production renderer entry", () => {
  it("always mounts the real application regardless of query parameters", () => {
    expect(rendererEntry).toContain("<App />");
    expect(rendererEntry).not.toContain("URLSearchParams");
    expect(rendererEntry).not.toContain("window.location.search");
    expect(rendererEntry).not.toContain("ManagementPrototypeApp");
    expect(rendererEntry).not.toContain("resolveManagementPrototype");
    expect(rendererEntry).not.toContain("./management-prototypes.js");
  });

  it("keeps management prototypes isolated to the capture-only entry", () => {
    expect(captureEntry).toContain("ManagementPrototypeApp");
    expect(captureEntry).toContain("resolveManagementPrototype");
    expect(captureEntry).toContain("./management-prototypes.js");
    expect(captureRunner).toContain("management-prototype-capture.html");
  });

  it("keeps every browser API command connected to the native preview bridge", () => {
    const previewMethods = [
      ...browserPreviewApi.matchAll(/method\(\s*"([A-Za-z0-9]+)"\s*\)/g)
    ].flatMap((match) => (match[1] === undefined ? [] : [match[1]]));
    const bridgeMethodsSource = browserNativeBridge.slice(
      browserNativeBridge.indexOf("const METHODS = {"),
      browserNativeBridge.indexOf(
        "} as const satisfies Record<string, MethodSpec>"
      )
    );
    const bridgeMethods = new Set(
      [...bridgeMethodsSource.matchAll(/^\s{2}([A-Za-z0-9]+):/gm)].flatMap(
        (match) => (match[1] === undefined ? [] : [match[1]])
      )
    );
    const directSimulationMethods = new Set([
      "simulateGame",
      "simulateGameBatch"
    ]);

    expect(previewMethods).toContain("applyInstitutionalAction");
    expect(
      previewMethods.filter(
        (method) =>
          !bridgeMethods.has(method) && !directSimulationMethods.has(method)
      )
    ).toEqual([]);
  });
});
