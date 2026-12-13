import { CONTRACT_VERSION } from "@cbb/contracts";

import type {
  LoadPlayerSeasonStatistics,
  PlayerSeasonStatisticsRequest
} from "./player-season-statistics-view.js";

type PlayerStatisticsApi = Pick<
  NonNullable<Window["cbb"]>,
  "loadPlayerSeasonStatistics"
>;

export function createPlayerSeasonStatisticsLoader(
  api: PlayerStatisticsApi,
  createRequestId: () => string
): LoadPlayerSeasonStatistics {
  return async (
    request: PlayerSeasonStatisticsRequest
  ): ReturnType<LoadPlayerSeasonStatistics> => {
    const result = await api.loadPlayerSeasonStatistics({
      contractVersion: CONTRACT_VERSION,
      requestId: createRequestId(),
      minimumGames: request.minimumGames,
      ...(request.programId === undefined
        ? {}
        : { programId: request.programId }),
      scope: request.scope,
      season: request.season
    });
    return result.statistics;
  };
}
