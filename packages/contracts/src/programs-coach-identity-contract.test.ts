import { describe, expect, it } from "vitest";

import { programsCoachIdentitySchema } from "./index.js";

describe("Programs coach identity projection contract", () => {
  it("accepts authoritative Basketball name fields with a stable coach ID", () => {
    expect(
      programsCoachIdentitySchema.parse({
        coachId: "coa_00000001",
        displayName: "Marion Hayes",
        firstName: "Marion",
        lastName: "Hayes"
      })
    ).toEqual({
      coachId: "coa_00000001",
      displayName: "Marion Hayes",
      firstName: "Marion",
      lastName: "Hayes"
    });
  });

  it("rejects missing names and raw-ID-only identity payloads", () => {
    expect(() =>
      programsCoachIdentitySchema.parse({
        coachId: "coa_00000001",
        displayName: "coa_00000001",
        firstName: "",
        lastName: ""
      })
    ).toThrow();
  });
});
