export type SkinTone = 1 | 2 | 3 | 4 | 5 | 6;
export type HairStyle = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
export type HairColor = 1 | 2 | 3 | 4 | 5;
export type FaceShape = 1 | 2 | 3 | 4;
export type FacialHair = 0 | 1 | 2 | 3 | 4;
export type AccessoryStyle = 0 | 1 | 2 | 3;

/**
 * A compact, art-directed description of a person.
 *
 * Every field is optional so authored rosters only need to store deliberate
 * overrides. Missing fields are filled deterministically from the person's
 * stable identity.
 */
export interface CharacterAppearance {
  skinTone?: SkinTone;
  hairStyle?: HairStyle;
  hairColor?: HairColor;
  faceShape?: FaceShape;
  facialHair?: FacialHair;
  accessory?: AccessoryStyle;
}

export interface ResolvedCharacterAppearance {
  skinTone: SkinTone;
  hairStyle: HairStyle;
  hairColor: HairColor;
  faceShape: FaceShape;
  facialHair: FacialHair;
  accessory: AccessoryStyle;
  expression: "focused" | "smile" | "neutral";
  eyeSpacing: number;
}

export const CHARACTER_APPEARANCE_OPTIONS = Object.freeze({
  skinTone: 6,
  hairStyle: 10,
  hairColor: 5,
  faceShape: 4,
  facialHair: 5,
  accessory: 4
});

export function stableCharacterHash(value: string): number {
  let hash = 2166136261;
  for (const character of value) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function featureIndex(
  value: number | undefined,
  minimum: number,
  maximum: number,
  fallback: number
): number {
  return Number.isInteger(value) && value !== undefined
    ? Math.min(maximum, Math.max(minimum, value))
    : fallback;
}

export function resolveCharacterAppearance(
  identity: string,
  role: "coach" | "player" | "prospect",
  appearance: CharacterAppearance = {}
): ResolvedCharacterAppearance {
  // A recruit keeps their canonical player ID on signing. Neither that
  // transition nor changes to jersey, team or season should reroll a face.
  const hash = stableCharacterHash(
    `${identity}:${role === "coach" ? "coach" : "player"}`
  );
  const detail = stableCharacterHash(`details:${identity}`);
  const facialHairRoll = (hash >>> 15) % 10;
  const defaultFacialHair =
    role === "coach"
      ? facialHairRoll < 4
        ? 0
        : 1 + ((hash >>> 17) % 4)
      : facialHairRoll < 7
        ? 0
        : 1 + ((hash >>> 17) % 3);
  const accessoryRoll = (hash >>> 20) % 10;
  const defaultAccessory = accessoryRoll < 7 ? 0 : 1 + ((hash >>> 24) % 3);
  const defaultHairColor =
    1 +
    ((hash >>> 8) %
      (role === "coach"
        ? CHARACTER_APPEARANCE_OPTIONS.hairColor
        : CHARACTER_APPEARANCE_OPTIONS.hairColor - 1));

  return {
    expression: (["focused", "smile", "neutral"] as const)[
      (detail >>> 22) % 3
    ]!,
    eyeSpacing: 9 + ((detail >>> 26) % 3),
    skinTone: featureIndex(
      appearance.skinTone,
      1,
      CHARACTER_APPEARANCE_OPTIONS.skinTone,
      1 + (hash % CHARACTER_APPEARANCE_OPTIONS.skinTone)
    ) as SkinTone,
    hairStyle: featureIndex(
      appearance.hairStyle,
      1,
      CHARACTER_APPEARANCE_OPTIONS.hairStyle,
      role === "coach" || detail % 10 >= 4
        ? 1 + ((hash >>> 4) % 6)
        : 7 + ((detail >>> 10) % 4)
    ) as HairStyle,
    hairColor: featureIndex(
      appearance.hairColor,
      1,
      CHARACTER_APPEARANCE_OPTIONS.hairColor,
      defaultHairColor
    ) as HairColor,
    faceShape: featureIndex(
      appearance.faceShape,
      1,
      CHARACTER_APPEARANCE_OPTIONS.faceShape,
      1 + ((hash >>> 12) % CHARACTER_APPEARANCE_OPTIONS.faceShape)
    ) as FaceShape,
    facialHair: featureIndex(
      appearance.facialHair,
      0,
      CHARACTER_APPEARANCE_OPTIONS.facialHair - 1,
      defaultFacialHair
    ) as FacialHair,
    accessory: featureIndex(
      appearance.accessory,
      0,
      CHARACTER_APPEARANCE_OPTIONS.accessory - 1,
      defaultAccessory
    ) as AccessoryStyle
  };
}
