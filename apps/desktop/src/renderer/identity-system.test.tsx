import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  CHARACTER_APPEARANCE_OPTIONS,
  resolveCharacterAppearance
} from "./character-appearance.js";
import {
  CharacterAvatar,
  CoachIdentity,
  NavigationIcon,
  PlayerIdentity
} from "./identity-system.js";

describe("renderer identity system", () => {
  it("keeps a recruit's face on signing and separates players with the same name", () => {
    const ids = Array.from(
      { length: 32 },
      (_, i) => "ply_" + String(i).padStart(8, "0")
    );
    const faces = ids.map((id) => resolveCharacterAppearance(id, "prospect"));
    expect(ids.map((id) => resolveCharacterAppearance(id, "player"))).toEqual(
      faces
    );
    expect(
      new Set(faces.map((face) => JSON.stringify(face))).size
    ).toBeGreaterThan(28);
  });

  it("renders the same deterministic procedural portrait for the same person", () => {
    const avatar = (
      <CharacterAvatar badge="03" name="Marcus Cole" size="profile" />
    );
    const first = renderToStaticMarkup(avatar);
    const second = renderToStaticMarkup(avatar);

    expect(first).toBe(second);
    expect(first).toContain('aria-hidden="true"');
    expect(first).toContain('data-baseline="true"');
    expect(first).toContain('data-skin="');
    expect(first).toContain('data-hair-style="');
    expect(first).not.toContain("data-identity");
    expect(first).not.toContain("data-role-code");
    expect(first).not.toContain("PLYR");
    expect(first).not.toContain("REC");
    expect(first).toContain('class="character-avatar__face"');
    expect(first).toContain('class="character-avatar__jersey"');
    expect(first).toContain('class="character-avatar__badge"');
    expect(first).toContain(">03</text>");
    expect(first).not.toContain('role="img"');
  });

  it("accepts compact numbered appearance overrides", () => {
    const markup = renderToStaticMarkup(
      <CharacterAvatar
        appearance={{
          skinTone: 6,
          hairStyle: 5,
          hairColor: 4,
          faceShape: 3,
          facialHair: 2,
          accessory: 1
        }}
        name="Configured Player"
      />
    );

    expect(markup).toContain('data-skin="6"');
    expect(markup).toContain('data-hair-style="5"');
    expect(markup).toContain('data-hair="4"');
    expect(markup).toContain('data-face="3"');
    expect(markup).toContain('data-facial-hair="2"');
    expect(markup).toContain('data-accessory="1"');
    expect(markup).toContain('class="character-avatar__glasses"');
  });

  it("keeps every generated feature inside the authored option catalog", () => {
    const appearance = resolveCharacterAppearance("Generated Person", "player");

    expect(appearance.skinTone).toBeGreaterThanOrEqual(1);
    expect(appearance.skinTone).toBeLessThanOrEqual(
      CHARACTER_APPEARANCE_OPTIONS.skinTone
    );
    expect(appearance.hairStyle).toBeGreaterThanOrEqual(1);
    expect(appearance.hairStyle).toBeLessThanOrEqual(
      CHARACTER_APPEARANCE_OPTIONS.hairStyle
    );
    expect(appearance.accessory).toBeGreaterThanOrEqual(0);
    expect(appearance.accessory).toBeLessThan(
      CHARACTER_APPEARANCE_OPTIONS.accessory
    );
  });

  it("uses one explicit accessible identity when a label is supplied", () => {
    const markup = renderToStaticMarkup(
      <CharacterAvatar
        label="Coach Avery Price"
        name="Avery Price"
        role="coach"
      />
    );

    expect(markup).toContain('aria-label="Coach Avery Price"');
    expect(markup).toContain('role="img"');
    expect(markup).not.toContain('<span aria-hidden="true"');
  });

  it("renders a coach credential without inventing a personal name", () => {
    const markup = renderToStaticMarkup(
      <CoachIdentity
        detail="Summit Coast · appointed"
        identityKey="prg_00000144:head-coach"
        roleLabel="Head coach"
        status="Quartz Falls staff · season command"
        variant="credential"
      />
    );

    expect(markup).toContain("coach-identity--credential");
    expect(markup).toContain("character-avatar--coach");
    expect(markup).toContain(">Head coach</strong>");
    expect(markup).toContain("Summit Coast · appointed");
    expect(markup).toContain("Quartz Falls staff · season command");
    expect(markup).not.toContain("Avery");
  });

  it("uses the standard player-information grammar and semantic portrait size", () => {
    const markup = renderToStaticMarkup(
      <PlayerIdentity
        badge="24"
        classYear="Sophomore"
        colors={{ primary: "#F06418", secondary: "#F3F6F8" }}
        name="Jalen Okafor"
        overall={83}
        position="C"
        status="Starter"
        variant="card"
      />
    );

    expect(markup).toContain('class="player-identity player-identity--card"');
    expect(markup).toContain("character-avatar--card");
    expect(markup).toContain(">Jalen Okafor</strong>");
    expect(markup).toContain(">C · Sophomore</small>");
    expect(markup).toContain(">83</strong>");
    expect(markup).toContain(">OVR</small>");
    expect(markup).toContain(">Starter</small>");
    expect(markup).toContain("--avatar-main:#F06418");
    expect(markup).not.toContain("data-role-code");
  });

  it("keeps a deterministic generic fallback when appearance is not authored", () => {
    const first = renderToStaticMarkup(
      <PlayerIdentity name="Unsigned Prospect" position="SG" role="prospect" />
    );
    const second = renderToStaticMarkup(
      <PlayerIdentity name="Unsigned Prospect" position="SG" role="prospect" />
    );

    expect(first).toBe(second);
    expect(first).toContain("character-avatar--prospect");
    expect(first).toContain('class="character-avatar__face"');
  });

  it("supports an authoritative context detail when position data is unavailable", () => {
    const markup = renderToStaticMarkup(
      <PlayerIdentity
        badge="03"
        detail="Quartz Falls"
        identityKey="ply_00000001"
        name="Marcus Cole"
        status="2 F · 34% fatigue"
      />
    );

    expect(markup).toContain(">Quartz Falls</small>");
    expect(markup).toContain("2 F · 34% fatigue");
  });

  it("renders distinct inline vector symbols for representative routes", () => {
    const dashboard = renderToStaticMarkup(
      <NavigationIcon name="week-dashboard" />
    );
    const recruiting = renderToStaticMarkup(
      <NavigationIcon name="recruiting" />
    );

    expect(dashboard).toContain('viewBox="0 0 24 24"');
    expect(recruiting).toContain("<circle");
    expect(dashboard).not.toBe(recruiting);
  });
});
