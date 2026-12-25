import type {
  LeagueSnapshotView,
  LeagueStandingEntryView
} from "@cbb/contracts";

import type {
  PlayerSeasonStatisticsRow,
  PlayerSeasonStatisticsView
} from "./player-season-statistics-view.js";

export type StatLeaderCategoryId =
  | "pointsPerGame"
  | "reboundsPerGame"
  | "assistsPerGame"
  | "stealsPerGame"
  | "blocksPerGame";

export interface AwardCandidate {
  rank: number;
  player: PlayerSeasonStatisticsRow;
  score: number;
  statLine: string;
  teamContext?: string | undefined;
}

export interface StatLeaderEntry {
  rank: number;
  player: PlayerSeasonStatisticsRow;
  value: number;
  displayValue: string;
  statLine: string;
}

export interface StatLeaderboard {
  id: StatLeaderCategoryId;
  label: string;
  shortLabel: string;
  leaders: StatLeaderEntry[];
}

export interface AwardRacesSnapshot {
  season: number;
  minimumGames: number;
  qualifiedCount: number;
  poy: AwardCandidate[];
  dpoy: AwardCandidate[];
  statLeaders: Record<StatLeaderCategoryId, StatLeaderboard>;
  statLeaderList: StatLeaderboard[];
}

export interface ProgramTopFiveHighlight {
  playerId: string;
  playerName: string;
  categoryLabel: string;
  rank: number;
  statLine: string;
  kind: "award" | "stat";
}

interface TeamAwardContext {
  defensiveMargin: number;
  pollRank: number | undefined;
  recordLabel: string | undefined;
  winPct: number;
}

const STAT_CATEGORIES: readonly {
  id: StatLeaderCategoryId;
  label: string;
  shortLabel: string;
  total: (row: PlayerSeasonStatisticsRow) => number;
}[] = [
  {
    id: "pointsPerGame",
    label: "Scoring",
    shortLabel: "PPG",
    total: (row) => row.points
  },
  {
    id: "reboundsPerGame",
    label: "Rebounding",
    shortLabel: "RPG",
    total: (row) => row.rebounds
  },
  {
    id: "assistsPerGame",
    label: "Assists",
    shortLabel: "APG",
    total: (row) => row.assists
  },
  {
    id: "stealsPerGame",
    label: "Steals",
    shortLabel: "SPG",
    total: (row) => row.steals
  },
  {
    id: "blocksPerGame",
    label: "Blocks",
    shortLabel: "BPG",
    total: (row) => row.blocks
  }
];

function perGame(total: number, games: number): number {
  return games <= 0 ? 0 : total / games;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function buildTeamContextMap(
  league: LeagueSnapshotView | undefined
): Map<string, TeamAwardContext> {
  const contexts = new Map<string, TeamAwardContext>();
  if (league === undefined) return contexts;

  const standings = new Map<string, LeagueStandingEntryView>();
  let totalOppPpg = 0;
  let playedTeams = 0;

  for (const conference of league.conferences) {
    for (const entry of conference.entries) {
      standings.set(entry.programId, entry);
      const games = entry.wins + entry.losses;
      if (games > 0) {
        totalOppPpg += entry.pointsAgainst / games;
        playedTeams += 1;
      }
    }
  }

  const leagueAvgOppPpg = playedTeams > 0 ? totalOppPpg / playedTeams : 70;
  const pollRanks = new Map(
    league.polls.media.map((entry) => [entry.programId, entry.rank] as const)
  );

  for (const [programId, entry] of standings.entries()) {
    const games = entry.wins + entry.losses;
    const winPct = games > 0 ? entry.wins / games : 0.5;
    const oppPpg = games > 0 ? entry.pointsAgainst / games : leagueAvgOppPpg;
    const defensiveMargin =
      games > 0 ? clamp(leagueAvgOppPpg - oppPpg, -12, 12) : 0;
    const pollRank = pollRanks.get(programId);
    const recordText = games > 0 ? `${entry.wins}–${entry.losses}` : undefined;
    const recordLabel =
      pollRank !== undefined && recordText !== undefined
        ? `#${pollRank} · ${recordText}`
        : pollRank !== undefined
          ? `#${pollRank}`
          : recordText;

    contexts.set(programId, {
      defensiveMargin,
      pollRank,
      recordLabel,
      winPct
    });
  }

  return contexts;
}

function scorePoyCandidate(
  player: PlayerSeasonStatisticsRow,
  team: TeamAwardContext | undefined
): number {
  const ppg = perGame(player.points, player.games);
  const rpg = perGame(player.rebounds, player.games);
  const apg = perGame(player.assists, player.games);
  const spg = perGame(player.steals, player.games);
  const bpg = perGame(player.blocks, player.games);
  const topg = perGame(player.turnovers, player.games);

  const tsa = player.fieldGoalsAttempted + 0.44 * player.freeThrowsAttempted;
  const tsPct = tsa > 0 ? clamp(player.points / (2 * tsa), 0.3, 0.75) : 0.52;
  const volumeFactor = Math.min(1, perGame(tsa, player.games) / 6);
  const efficiencyBonus = (tsPct - 0.52) * 16 * volumeFactor;

  const production =
    ppg * 1.15 +
    rpg * 0.72 +
    apg * 1.1 +
    spg * 1.45 +
    bpg * 1.35 -
    topg * 0.65 +
    efficiencyBonus;

  const teamWinBonus = team === undefined ? 0 : (team.winPct - 0.5) * 8.0;
  const pollBonus =
    team?.pollRank !== undefined ? (26 - team.pollRank) * 0.14 : 0;

  return Number((production + teamWinBonus + pollBonus).toFixed(3));
}

function scoreDpoyCandidate(
  player: PlayerSeasonStatisticsRow,
  team: TeamAwardContext | undefined
): number {
  const spg = perGame(player.steals, player.games);
  const bpg = perGame(player.blocks, player.games);
  const rpg = perGame(player.rebounds, player.games);
  const mpg = perGame(player.minutes, player.games);

  const production =
    spg * 4.2 + bpg * 3.8 + rpg * 0.85 + Math.min(1, mpg / 34) * 1.4;
  const teamDefenseBonus =
    team === undefined
      ? 0
      : team.defensiveMargin * 0.35 + (team.winPct - 0.5) * 2.0;

  return Number((production + teamDefenseBonus).toFixed(3));
}

function formatPoyStatLine(player: PlayerSeasonStatisticsRow): string {
  return `${perGame(player.points, player.games).toFixed(1)} PPG · ${perGame(
    player.rebounds,
    player.games
  ).toFixed(1)} RPG · ${perGame(player.assists, player.games).toFixed(1)} APG`;
}

function formatDpoyStatLine(player: PlayerSeasonStatisticsRow): string {
  return `${perGame(player.steals, player.games).toFixed(1)} SPG · ${perGame(
    player.blocks,
    player.games
  ).toFixed(1)} BPG · ${perGame(player.rebounds, player.games).toFixed(1)} RPG`;
}

export function computeAwardRaces(
  playerStats: PlayerSeasonStatisticsView,
  league?: LeagueSnapshotView | undefined
): AwardRacesSnapshot {
  const maxGames = playerStats.players.reduce(
    (highest, player) => Math.max(highest, player.games),
    0
  );
  const dynamicQualifier = maxGames >= 4 ? Math.ceil(maxGames * 0.6) : 1;
  const minGames = Math.max(1, playerStats.minimumGames, dynamicQualifier);
  const qualified = playerStats.players.filter(
    (player) => player.games >= minGames
  );
  const teamContexts = buildTeamContextMap(league);

  const poy: AwardCandidate[] = qualified
    .map((player) => {
      const team = teamContexts.get(player.program.programId);
      return {
        player,
        score: scorePoyCandidate(player, team),
        statLine: formatPoyStatLine(player),
        teamContext: team?.recordLabel
      };
    })
    .toSorted(
      (left, right) =>
        right.score - left.score ||
        perGame(right.player.points, right.player.games) -
          perGame(left.player.points, left.player.games) ||
        right.player.games - left.player.games ||
        left.player.playerName.localeCompare(right.player.playerName) ||
        left.player.playerId.localeCompare(right.player.playerId)
    )
    .slice(0, 10)
    .map((candidate, index) => ({
      player: candidate.player,
      rank: index + 1,
      score: candidate.score,
      statLine: candidate.statLine,
      teamContext: candidate.teamContext
    }));

  const dpoy: AwardCandidate[] = qualified
    .map((player) => {
      const team = teamContexts.get(player.program.programId);
      return {
        player,
        score: scoreDpoyCandidate(player, team),
        statLine: formatDpoyStatLine(player),
        teamContext: team?.recordLabel
      };
    })
    .toSorted(
      (left, right) =>
        right.score - left.score ||
        perGame(right.player.steals + right.player.blocks, right.player.games) -
          perGame(left.player.steals + left.player.blocks, left.player.games) ||
        perGame(right.player.rebounds, right.player.games) -
          perGame(left.player.rebounds, left.player.games) ||
        right.player.games - left.player.games ||
        left.player.playerName.localeCompare(right.player.playerName) ||
        left.player.playerId.localeCompare(right.player.playerId)
    )
    .slice(0, 10)
    .map((candidate, index) => ({
      player: candidate.player,
      rank: index + 1,
      score: candidate.score,
      statLine: candidate.statLine,
      teamContext: candidate.teamContext
    }));

  const statLeaderList: StatLeaderboard[] = STAT_CATEGORIES.map((category) => {
    const leaders: StatLeaderEntry[] = qualified
      .map((player) => {
        const total = category.total(player);
        const value = perGame(total, player.games);
        return {
          displayValue: value.toFixed(1),
          player,
          statLine: `${value.toFixed(1)} ${category.shortLabel}`,
          total,
          value
        };
      })
      .toSorted(
        (left, right) =>
          right.value - left.value ||
          right.total - left.total ||
          right.player.games - left.player.games ||
          left.player.playerName.localeCompare(right.player.playerName) ||
          left.player.playerId.localeCompare(right.player.playerId)
      )
      .slice(0, 10)
      .map((entry, index) => ({
        displayValue: entry.displayValue,
        player: entry.player,
        rank: index + 1,
        statLine: entry.statLine,
        value: entry.value
      }));

    return {
      id: category.id,
      label: category.label,
      leaders,
      shortLabel: category.shortLabel
    };
  });

  const statLeaders = Object.fromEntries(
    statLeaderList.map((board) => [board.id, board])
  ) as Record<StatLeaderCategoryId, StatLeaderboard>;

  return {
    dpoy,
    minimumGames: playerStats.minimumGames,
    poy,
    qualifiedCount: qualified.length,
    season: playerStats.season,
    statLeaderList,
    statLeaders
  };
}

export function programTopFiveHighlights(
  playerStats: PlayerSeasonStatisticsView,
  activeProgramId: string,
  league?: LeagueSnapshotView | undefined
): ProgramTopFiveHighlight[] {
  const races = computeAwardRaces(playerStats, league);
  const highlights: ProgramTopFiveHighlight[] = [];

  for (const candidate of races.poy.slice(0, 5)) {
    if (candidate.player.program.programId !== activeProgramId) continue;
    highlights.push({
      categoryLabel: "National POY",
      kind: "award",
      playerId: candidate.player.playerId,
      playerName: candidate.player.playerName,
      rank: candidate.rank,
      statLine: candidate.statLine
    });
  }

  for (const candidate of races.dpoy.slice(0, 5)) {
    if (candidate.player.program.programId !== activeProgramId) continue;
    highlights.push({
      categoryLabel: "Defensive POY",
      kind: "award",
      playerId: candidate.player.playerId,
      playerName: candidate.player.playerName,
      rank: candidate.rank,
      statLine: candidate.statLine
    });
  }

  for (const board of races.statLeaderList) {
    for (const entry of board.leaders.slice(0, 5)) {
      if (entry.player.program.programId !== activeProgramId) continue;
      highlights.push({
        categoryLabel: board.label,
        kind: "stat",
        playerId: entry.player.playerId,
        playerName: entry.player.playerName,
        rank: entry.rank,
        statLine: entry.statLine
      });
    }
  }

  return highlights.toSorted(
    (left, right) =>
      (left.kind === right.kind ? 0 : left.kind === "award" ? -1 : 1) ||
      left.rank - right.rank ||
      left.categoryLabel.localeCompare(right.categoryLabel) ||
      left.playerName.localeCompare(right.playerName)
  );
}
