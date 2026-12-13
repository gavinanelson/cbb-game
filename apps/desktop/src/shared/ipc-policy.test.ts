import { describe, expect, it } from "vitest";

import {
  DEVELOPMENT_CSP_NONCE_HEADER,
  buildContentSecurityPolicy,
  isAllowedIpcChannel,
  isTrustedRendererUrl,
  parseDevelopmentCspNonce,
  resolveDevelopmentRendererUrl
} from "./ipc-policy.js";

describe("Electron boundary policy", () => {
  it("allows only declared channels", () => {
    expect(isAllowedIpcChannel("simulation:simulate-game")).toBe(true);
    expect(isAllowedIpcChannel("filesystem:read-arbitrary")).toBe(false);
  });

  it("allows packaged files and the exact development origin", () => {
    expect(
      isTrustedRendererUrl(
        "file:///app/dist/index.html",
        "file:///app/dist/index.html"
      )
    ).toBe(true);
    expect(
      isTrustedRendererUrl(
        "file:///tmp/untrusted.html",
        "file:///app/dist/index.html"
      )
    ).toBe(false);
    expect(
      isTrustedRendererUrl(
        "file://remote-host/app/dist/index.html",
        "file:///app/dist/index.html"
      )
    ).toBe(false);
    expect(
      isTrustedRendererUrl(
        "http://127.0.0.1:5173/operations",
        "file:///app/dist/index.html",
        "http://127.0.0.1:5173"
      )
    ).toBe(true);
    expect(
      isTrustedRendererUrl(
        "https://attacker.example/",
        "file:///app/dist/index.html",
        "http://127.0.0.1:5173"
      )
    ).toBe(false);
  });

  it("uses a strict production content security policy", () => {
    const policy = buildContentSecurityPolicy();

    expect(policy).toContain("default-src 'self'");
    expect(policy).toContain("object-src 'none'");
    expect(policy).not.toContain("unsafe-eval");
  });

  it("allows the Vite refresh preamble with a validated document nonce", () => {
    const nonce = "0123456789abcdef0123456789abcdef";
    const policy = buildContentSecurityPolicy("http://127.0.0.1:5173", nonce);

    expect(DEVELOPMENT_CSP_NONCE_HEADER).toBe("X-CBB-CSP-Nonce");
    expect(parseDevelopmentCspNonce(nonce)).toBe(nonce);
    expect(policy).toContain(`'nonce-${nonce}'`);
    expect(policy).toContain("'unsafe-eval'");
    expect(
      policy
        .split("; ")
        .find((directive) => directive.startsWith("script-src "))
    ).not.toContain("'unsafe-inline'");
  });

  it("rejects missing, malformed, or ambiguous development nonces", () => {
    expect(parseDevelopmentCspNonce(["valid", "second"])).toBeUndefined();
    expect(parseDevelopmentCspNonce("contains spaces")).toBeUndefined();
    expect(() => buildContentSecurityPolicy("http://127.0.0.1:5173")).toThrow(
      /nonce/
    );
  });

  it("never enables a development renderer in a packaged or non-development runtime", () => {
    const configuredUrl = "http://127.0.0.1:5173";

    expect(
      resolveDevelopmentRendererUrl({
        configuredUrl,
        isPackaged: true,
        nodeEnvironment: "development"
      })
    ).toBeUndefined();
    expect(
      resolveDevelopmentRendererUrl({
        configuredUrl,
        isPackaged: false,
        nodeEnvironment: "production"
      })
    ).toBeUndefined();
    expect(
      resolveDevelopmentRendererUrl({
        configuredUrl,
        isPackaged: false,
        nodeEnvironment: "development"
      })
    ).toBe(configuredUrl);
  });

  it("limits the development renderer to a credential-free loopback HTTP origin", () => {
    const context = {
      isPackaged: false,
      nodeEnvironment: "development"
    };

    for (const configuredUrl of [
      "https://attacker.example",
      "http://0.0.0.0:5173",
      "http://user:secret@127.0.0.1:5173",
      "file:///tmp/index.html",
      "http://127.0.0.1:5173/path"
    ]) {
      expect(
        resolveDevelopmentRendererUrl({ ...context, configuredUrl })
      ).toBeUndefined();
    }
  });
});
