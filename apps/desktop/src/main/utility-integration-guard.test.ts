import { describe, expect, it } from "vitest";

import {
  assertUtilityIntegrationControlAllowed,
  isUtilityIntegrationControlAllowed
} from "./utility-integration-guard.js";

describe("utility integration control guard", () => {
  it("requires every non-production integration condition", () => {
    expect(
      isUtilityIntegrationControlAllowed({
        enabled: "1",
        isPackaged: false,
        nodeEnvironment: "test"
      })
    ).toBe(true);
    expect(
      isUtilityIntegrationControlAllowed({
        enabled: undefined,
        isPackaged: false,
        nodeEnvironment: "test"
      })
    ).toBe(false);
    expect(
      isUtilityIntegrationControlAllowed({
        enabled: "1",
        isPackaged: false,
        nodeEnvironment: "production"
      })
    ).toBe(false);
    expect(
      isUtilityIntegrationControlAllowed({
        enabled: "1",
        isPackaged: true,
        nodeEnvironment: "test"
      })
    ).toBe(false);
  });

  it("fails closed outside the explicit unpackaged test mode", () => {
    expect(() =>
      assertUtilityIntegrationControlAllowed({
        enabled: "1",
        isPackaged: true,
        nodeEnvironment: "test"
      })
    ).toThrow(/explicit integration guard/);
  });
});
