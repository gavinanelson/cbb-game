import { describe, expect, it } from "vitest";

import { isTrustedIpcSender } from "./ipc-sender-guard.js";

const PACKAGED_URL = "file:///application/dist/index.html";
const DEVELOPMENT_URL = "http://127.0.0.1:5173/";

describe("IPC sender guard", () => {
  it("allows the trusted main renderer frame", () => {
    const frame = { url: PACKAGED_URL };
    expect(
      isTrustedIpcSender(
        { senderFrame: frame, sender: { mainFrame: frame } },
        PACKAGED_URL
      )
    ).toBe(true);
  });

  it("rejects child frames and untrusted renderer origins", () => {
    const mainFrame = { url: PACKAGED_URL };
    expect(
      isTrustedIpcSender(
        {
          senderFrame: { url: PACKAGED_URL },
          sender: { mainFrame }
        },
        PACKAGED_URL
      )
    ).toBe(false);

    const untrustedFrame = { url: "https://attacker.invalid/" };
    expect(
      isTrustedIpcSender(
        {
          senderFrame: untrustedFrame,
          sender: { mainFrame: untrustedFrame }
        },
        PACKAGED_URL,
        DEVELOPMENT_URL
      )
    ).toBe(false);
  });
});
