import { afterEach, describe, expect, it, vi } from "vitest";

import { installBrowserPreviewApi } from "./browser-preview-api.js";

describe("browser preview simulation API", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("installs a real same-origin development bridge before the renderer mounts", async () => {
    vi.stubGlobal("window", {});
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: true,
          result: {
            contractVersion: 1,
            requestId: "preview-summary",
            summary: { saveId: "browser-preview" }
          }
        }),
        {
          headers: { "Content-Type": "application/json" },
          status: 200
        }
      )
    );

    expect(installBrowserPreviewApi()).toBe(true);
    const result = await window.cbb?.loadDynastySummary({
      contractVersion: 1,
      requestId: "preview-summary"
    });

    expect(result).toMatchObject({
      requestId: "preview-summary",
      summary: { saveId: "browser-preview" }
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/__cbb-preview-api",
      expect.objectContaining({
        body: JSON.stringify({
          method: "loadDynastySummary",
          request: {
            contractVersion: 1,
            requestId: "preview-summary"
          }
        }),
        method: "POST"
      })
    );
  });

  it("opts T3 LocalTunnel API requests out of the reminder timeout", async () => {
    vi.stubGlobal("window", {
      location: {
        hostname: "cbb-dynasty.loca.lt",
        protocol: "https:"
      }
    });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: true,
          result: { contractVersion: 1, requestId: "preview-recruiting" }
        }),
        {
          headers: { "Content-Type": "application/json" },
          status: 200
        }
      )
    );

    expect(installBrowserPreviewApi()).toBe(true);
    await window.cbb?.loadRecruitingBoard({
      contractVersion: 1,
      requestId: "preview-recruiting",
      limit: 20
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/__cbb-preview-api",
      expect.objectContaining({
        headers: {
          "Content-Type": "application/json",
          "bypass-tunnel-reminder": "true"
        },
        method: "POST"
      })
    );
  });

  it("turns an expired tunnel page into a clear retryable boundary error", async () => {
    vi.stubGlobal("window", {
      location: {
        hostname: "expired-preview.lhr.life",
        protocol: "https:"
      }
    });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("<h1>no tunnel here</h1>", {
        headers: { "Content-Type": "text/html; charset=utf-8" },
        status: 404
      })
    );

    expect(installBrowserPreviewApi()).toBe(true);
    await expect(
      window.cbb?.getGameAnalytics({
        contractVersion: 1,
        requestId: "preview-expired-recap",
        gameId: "gam_00000001",
        seasonId: "ssn_00002026",
        playByPlayOffset: 0,
        playByPlayLimit: 100
      })
    ).rejects.toMatchObject({
      code: "preview-connection-expired",
      message:
        "The playable preview connection expired. Reload this build, then retry the action.",
      name: "SimulationBoundaryError",
      retryable: true,
      status: 404
    });
  });
});
