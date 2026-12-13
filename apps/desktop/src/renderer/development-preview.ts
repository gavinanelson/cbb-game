import type { DevelopmentPlayerView, DevelopmentView } from "@cbb/contracts";

function previewPlayer(
  playerId: string,
  firstName: string,
  lastName: string,
  primaryPosition: DevelopmentPlayerView["primaryPosition"],
  classYear: DevelopmentPlayerView["classYear"],
  overall: number,
  morale: number,
  archetype: DevelopmentPlayerView["archetype"],
  skillFocus: DevelopmentPlayerView["trainingPlan"]["skillFocus"]
): DevelopmentPlayerView {
  const offset = overall - 78;
  return {
    playerId,
    firstName,
    lastName,
    classYear,
    primaryPosition,
    overall,
    attributes: {
      finishing: 76 + offset,
      midrange: 70 + offset,
      threePoint: 72 + offset,
      freeThrow: 75 + offset,
      ballHandling: 74 + offset,
      passing: 73 + offset,
      perimeterDefense: 71 + offset,
      interiorDefense: 66 + offset,
      offensiveRebounding: 64 + offset,
      defensiveRebounding: 69 + offset,
      speed: 75 + offset,
      strength: 72 + offset,
      athleticism: 76 + offset,
      stamina: 79 + offset,
      basketballIq: 77 + offset
    },
    tendencies: {
      usage: 58,
      passVersusShoot: 52,
      rimFrequency: 55,
      midrangeFrequency: 28,
      threePointFrequency: 47,
      catchAndShoot: 54,
      pullUp: 42,
      driveFrequency: 58,
      postUpFrequency: 24,
      pickAndRollHandler: 46,
      pickAndRollScreener: 34,
      isolationFrequency: 28,
      offBallMovement: 62,
      transitionAggression: 65,
      offensiveReboundAggression: 48,
      onBallPressure: 58,
      helpAggression: 61,
      stealAttempts: 43,
      blockAttempts: 38,
      foulAggression: 34,
      reboundingCommitment: 57,
      switchingComfort: 64
    },
    archetype,
    personalityArchetype:
      classYear === "senior" ? "teamFirstVeteran" : "quietLeader",
    potentialRange: [
      Math.min(100, overall + 2),
      Math.min(100, overall + (classYear === "freshman" ? 11 : 7))
    ],
    potentialConfidence: classYear === "freshman" ? 580 : 760,
    trainingPlan: {
      skillFocus,
      tendencyFocus: null,
      intensity: 720,
      conditioningEmphasis: 620,
      recoveryEmphasis: 680
    },
    morale,
    coachTrust: morale - 20,
    roleSatisfaction: morale - 10,
    portalRisk: Math.max(80, 780 - morale),
    availability: {
      shortTermFatigue: 180 + Math.max(0, overall - 76) * 8,
      longTermWorkload: 360,
      injury: null,
      available: true
    },
    academics: {
      standing: 760,
      supportLevel: 680,
      eligibilityRisk: 90,
      eligible: true
    },
    discipline: {
      conduct: 840,
      incidentRisk: 80,
      activeSuspensionGames: 0,
      incidentCount: 0
    },
    latestDevelopment: null,
    inbox: []
  };
}

export const DEVELOPMENT_PREVIEW_VIEW: DevelopmentView = {
  revision: 8,
  digest: "a".repeat(64),
  checkpointDigest: "b".repeat(64),
  checkpointSequence: 18,
  seasonId: "ssn_preview_2026",
  programId: "prg_preview_development",
  team: {
    averageOverall: 80,
    averageMorale: 786,
    averageCoachTrust: 752,
    trackedPairCount: 14,
    averagePairFamiliarity: 742,
    actionableDecisionCount: 1,
    leadershipStatus: "balanced"
  },
  players: [
    previewPlayer(
      "ply_preview_0001",
      "Miles",
      "Kelly",
      "pointGuard",
      "sophomore",
      84,
      850,
      "floorGeneral",
      "passing"
    ),
    previewPlayer(
      "ply_preview_0002",
      "Dylan",
      "Cardwell",
      "shootingGuard",
      "sophomore",
      82,
      810,
      "threeAndDGuard",
      "threePoint"
    ),
    previewPlayer(
      "ply_preview_0003",
      "Johni",
      "Broome",
      "smallForward",
      "junior",
      89,
      900,
      "pointForward",
      "finishing"
    ),
    previewPlayer(
      "ply_preview_0004",
      "Darius",
      "Holloway",
      "powerForward",
      "senior",
      83,
      790,
      "stretchForward",
      "interiorDefense"
    ),
    previewPlayer(
      "ply_preview_0005",
      "Derrin",
      "Jones",
      "center",
      "senior",
      81,
      770,
      "rimProtector",
      "defensiveRebounding"
    ),
    previewPlayer(
      "ply_preview_0006",
      "Tahaad",
      "Pettiford",
      "pointGuard",
      "freshman",
      78,
      740,
      "shotCreatingGuard",
      "ballHandling"
    ),
    previewPlayer(
      "ply_preview_0007",
      "Mason",
      "Carter",
      "smallForward",
      "freshman",
      75,
      690,
      "threeAndDWing",
      "perimeterDefense"
    ),
    previewPlayer(
      "ply_preview_0008",
      "Noah",
      "McLeod",
      "center",
      "freshman",
      72,
      650,
      "reboundingBig",
      "strength"
    )
  ]
};
