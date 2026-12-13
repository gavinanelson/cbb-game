import { afterEach, describe, expect, it, vi } from "vitest";
import { installBrowserPreviewApi } from "./browser-preview-api.js";
import { METHODS } from "../shared/native-methods.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function offlineHost() {
  const request = vi.fn();
  vi.stubGlobal("window", { CbbAndroid: { request } });
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Offline"));
  expect(installBrowserPreviewApi()).toBe(true);
  return request;
}

describe("offline Android bridge", () => {
  it("dispatches every mapped method to the local worker, preserving request envelopes", async () => {
    const send = offlineHost();
    const payload = { contractVersion: 1, requestId: "offline-test" };
    for (const [name, spec] of Object.entries(METHODS)) {
      const api = window.cbb as unknown as Record<
        string,
        (input: unknown) => Promise<unknown>
      >;
      const command = api[name]!(payload);
      const [id, domain, json] = send.mock.lastCall!;
      expect(domain).toBe(spec.domain);
      expect(JSON.parse(json)).toEqual(
        spec.domain === "storage"
          ? { ...payload, kind: spec.kind }
          : { contractVersion: 1, kind: spec.kind, request: payload }
      );
      window.cbbAndroidResult!(id, { ok: true, result: payload });
      expect(await command).toEqual(payload);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("correlates responses and preserves a missing dynasty for first run", async () => {
    const send = offlineHost();
    const first = window.cbb!.loadDynastySummary({
      contractVersion: 1,
      requestId: "one"
    });
    const second = window.cbb!.loadDynastySummary({
      contractVersion: 1,
      requestId: "two"
    });
    const [[a], [b]] = send.mock.calls as [[number], [number]];
    window.cbbAndroidResult!(b, { ok: true, result: { requestId: "two" } });
    window.cbbAndroidResult!(a, { ok: false, code: "not-found" });
    await expect(first).rejects.toMatchObject({ code: "not-found" });
    await expect(second).resolves.toEqual({ requestId: "two" });
  });
});
