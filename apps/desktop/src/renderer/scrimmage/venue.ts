import type { ProgramView } from "@cbb/contracts";
import { stableCharacterHash } from "../character-appearance.js";

// Venue identity follows the saved school and arena, independent of the opponent.
export function venueFor(
  home: Pick<ProgramView, "id" | "arenaId" | "arenaCapacity">
) {
  const seed = stableCharacterHash(home.id + "/" + home.arenaId);
  const type =
    home.arenaCapacity < 7500
      ? "gym"
      : home.arenaCapacity < 12500
        ? "fieldhouse"
        : "bowl";
  const architecture = {
    gym: {
      rows: 8,
      rise: 1.22,
      depth: 2.35,
      corner: 0,
      apron: 0,
      balcony: false
    },
    fieldhouse: {
      rows: 14,
      rise: 1.54,
      depth: 2.15,
      corner: 2,
      apron: 2,
      balcony: false
    },
    bowl: {
      rows: 21,
      rise: 1.62,
      depth: 2.07,
      corner: 5,
      apron: 3,
      balcony: true
    }
  }[type];
  return {
    ...architecture,
    type,
    seed,
    studentEnd: seed % 2 ? 1 : -1,
    studentSide: seed % 3 ? 1 : -1,
    parquet: seed % 4,
    sectionName: ["THE PIT", "STUDENT SECTION", "THE DEN", "STUDENT SECTION"][
      seed % 4
    ]!
  };
}
