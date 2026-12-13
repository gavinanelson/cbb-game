import type { LeagueSnapshotView, ProgramView } from "@cbb/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  ProgramDossierView,
  programDossierSnapshot
} from "./program-dossier-view.js";

const program: ProgramView = {
  arenaCapacity: 9_400,
  arenaId: "arena-quartz-falls",
  arenaLocation: "Quartz Falls, Oregon",
  arenaName: "Comet Fieldhouse",
  conferenceId: "conf-summit-coast",
  conferenceName: "Summit Coast",
  displayName: "Quartz Falls Comets",
  id: "prg-quartz-falls",
  locationName: "Quartz Falls",
  primaryColor: "#4d161a",
  rosterCount: 15,
  secondaryColor: "#f9ecfa",
  shortName: "Quartz Falls"
};

const league = {
  asOfDay: 51,
  conferences: [
    {
      conferenceId: "conf-summit-coast",
      conferenceName: "Summit Coast",
      conferenceShortName: "Summit",
      entries: [
        {
          conferenceLosses: 3,
          conferenceWins: 13,
          losses: 6,
          pointsAgainst: 1_820,
          pointsFor: 2_044,
          programId: "prg-quartz-falls",
          seed: 2,
          wins: 22
        }
      ]
    }
  ],
  polls: {
    analytics: [
      { programId: "prg-quartz-falls", rank: 7, scoreBasisPoints: 1 }
    ],
    coaches: [{ programId: "prg-quartz-falls", rank: 10, scoreBasisPoints: 1 }],
    media: [{ programId: "prg-quartz-falls", rank: 9, scoreBasisPoints: 1 }],
    tournamentResume: [
      { programId: "prg-quartz-falls", rank: 6, scoreBasisPoints: 1 }
    ]
  },
  summary: { seasonYear: 2026 }
} as LeagueSnapshotView;

describe("program dossier", () => {
  it("derives only published record, rate, standing, and poll evidence", () => {
    expect(programDossierSnapshot(program, league)).toMatchObject({
      analyticsRank: 7,
      coachesRank: 10,
      conferenceLosses: 3,
      conferenceSeed: 2,
      conferenceWins: 13,
      games: 28,
      losses: 6,
      margin: 8,
      mediaRank: 9,
      offense: 73,
      resumeRank: 6,
      wins: 22
    });
  });

  it("renders a dense exact-program dossier with controlled identity", () => {
    const markup = renderToStaticMarkup(
      <ProgramDossierView
        activeProgramId={program.id}
        league={league}
        onBack={vi.fn()}
        onViewSchedule={vi.fn()}
        program={program}
        sourceLabel="League Programs"
      />
    );

    expect(markup).toContain("Quartz Falls Comets");
    expect(markup).toContain("Your team");
    expect(markup).toContain("Back to League Programs");
    expect(markup).toContain("View schedule");
    expect(markup).toContain("22–6");
    expect(markup).toContain("13–3");
    expect(markup).toContain("#2 in Summit Coast");
    expect(markup).toContain(">73.0<");
    expect(markup).toContain(">65.0<");
    expect(markup).toContain(">+8.0<");
    expect(markup).toContain("Comet Fieldhouse");
    expect(markup).toContain("9,400");
    expect(markup).toContain("#9");
    expect(markup).not.toContain("revision");
    expect(markup).not.toContain("authority");
  });

  it("keeps identity useful without inventing standings or rates", () => {
    const snapshot = programDossierSnapshot(program, undefined);
    const markup = renderToStaticMarkup(
      <ProgramDossierView
        onBack={vi.fn()}
        program={program}
        sourceLabel="Search results"
      />
    );

    expect(snapshot).toEqual({ conferenceName: "Summit Coast" });
    expect(markup).toContain("No current standings row");
    expect(markup).toContain("no record or scoring rate has been inferred");
    expect(markup).toContain("Not ranked");
    expect(markup).not.toContain("View schedule");
    expect(markup).not.toContain("0.0");
  });
});
