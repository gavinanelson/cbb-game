import { describe, it, expect } from "vitest";
import type {
  RecruitingProspectView,
  RecruitingBoardView
} from "@cbb/contracts";
import { alternativesFor, raceRead } from "./recruiting-race.js";

const board = { week: 5, program: { id: "our" } } as RecruitingBoardView;
const rival = { id: "r", shortName: "Troy" };
const player = {
  standing: 2,
  interestScore: 780,
  onBoard: true,
  position: "SG",
  signingWeek: 6,
  commitmentStatus: "Finalist",
  topSchools: [{ programId: "r", programName: "Troy", score: 880 }],
  minimumCents: 1500
} as RecruitingProspectView;
describe("Recruiting race", () => {
  it("connects the last chance to the real competitor and a same-position search", () => {
    expect(raceRead(player, board)).toEqual({
      title: "Final week to recruit",
      detail:
        "Troy ranks ahead of you (est. 850–899). You still need an offer.",
      alternatives: true
    });
    expect(alternativesFor(player)).toEqual({
      desk: "board",
      race: "untargeted",
      position: "SG",
      sort: "interest"
    });
  });
  it("keeps a verbal distinct from the score leader", () => {
    const read = raceRead(
      {
        ...player,
        standing: 1,
        interestScore: 900,
        commitmentStatus: "Firm verbal",
        committedTo: rival as RecruitingProspectView["committedTo"]
      },
      board
    );
    expect(read.detail).toContain(
      "You rank ahead of Troy (est. 850–899). Troy holds the verbal."
    );
  });
  it("never infers a rival's offer or unscouted reason for a signing", () => {
    const signed = {
      ...player,
      commitmentStatus: "Signed",
      committedTo: rival
    } as RecruitingProspectView;
    expect(raceRead(signed, board).detail).toMatch(/No offer/);
    const offer = {
      annualCents: 1600,
      low: 15,
      high: 24,
      role: "rotation",
      pending: false
    } as const;
    expect(raceRead({ ...signed, offer }, board).detail).toMatch(
      /estimated 850–899 interest/
    );
    expect(
      raceRead({ ...signed, offer, committedTo: board.program }, board)
    ).toMatchObject({
      title: "Joining your class",
      alternatives: false,
      detail: expect.stringContaining("15–24")
    });
  });
});
