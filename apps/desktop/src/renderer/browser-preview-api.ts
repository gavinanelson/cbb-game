import { invokeAndroid } from "./android-bridge.js";

const PREVIEW_API_PATH = "/__cbb-preview-api";

interface PreviewApiResponse {
  ok?: boolean;
  result?: unknown;
  error?: {
    code?: string;
    message?: string;
  };
}

function previewConnectionError(status: number): Error {
  const error = new Error(
    "The playable preview connection expired. Reload this build, then retry the action."
  );
  Object.assign(error, {
    code: "preview-connection-expired",
    name: "SimulationBoundaryError",
    retryable: true,
    status
  });
  return error;
}

async function readPreviewApiResponse(
  response: Response
): Promise<PreviewApiResponse> {
  const contentType = response.headers.get("Content-Type")?.toLowerCase();
  if (contentType?.includes("application/json") !== true) {
    throw previewConnectionError(response.status);
  }
  try {
    return (await response.json()) as PreviewApiResponse;
  } catch {
    throw previewConnectionError(response.status);
  }
}

async function invoke(method: string, request: unknown): Promise<unknown> {
  if (window.CbbAndroid) return invokeAndroid(method, request);
  const headers: Record<string, string> = {
    "Content-Type": "application/json"
  };
  if (window.location?.hostname?.endsWith(".loca.lt") === true) {
    // LocalTunnel rejects same-origin API POSTs with a 408 unless the client
    // explicitly opts out of its browser reminder. T3 uses this public origin,
    // so omitting the header makes every save-backed route look broken even
    // while the native bridge is healthy.
    headers["bypass-tunnel-reminder"] = "true";
  }
  const response = await fetch(PREVIEW_API_PATH, {
    method: "POST",
    headers,
    body: JSON.stringify({ method, request })
  });
  const body = await readPreviewApiResponse(response);
  if (!response.ok || body.ok !== true) {
    const error = new Error(
      body.error?.message ?? "The browser simulation bridge failed safely"
    );
    Object.assign(error, {
      code: body.error?.code ?? "preview-api-failure",
      name: "SimulationBoundaryError",
      retryable: response.status >= 500
    });
    throw error;
  }
  return body.result;
}

export function installBrowserPreviewApi(): boolean {
  const servedFromBrowserPreview =
    import.meta.env.DEV ||
    window.location?.protocol === "http:" ||
    window.location?.protocol === "https:";
  if (!servedFromBrowserPreview || window.cbb !== undefined) {
    return false;
  }

  const method = (name: string) => (request: unknown) => invoke(name, request);
  const api = {
    loadEditorPackAuthority: method("loadEditorPackAuthority"),
    previewEditorPack: method("previewEditorPack"),
    decideEditorPack: method("decideEditorPack"),
    createDynasty: method("createDynasty"),
    configureDynastyControl: method("configureDynastyControl"),
    loadDynastySummary: method("loadDynastySummary"),
    loadWeekDashboard: method("loadWeekDashboard"),
    loadLeagueSnapshot: method("loadLeagueSnapshot"),
    syncLeagueMemory: method("syncLeagueMemory"),
    loadLeagueMemoryPage: method("loadLeagueMemoryPage"),
    setLeagueMemoryRead: method("setLeagueMemoryRead"),
    loadPostseasonHistory: method("loadPostseasonHistory"),
    loadPlayerSeasonStatistics: method("loadPlayerSeasonStatistics"),
    listPrograms: method("listPrograms"),
    getProgramRoster: method("getProgramRoster"),
    updateProgramRotation: method("updateProgramRotation"),
    advanceCalendar: method("advanceCalendar"),
    loadOrchestration: method("loadOrchestration"),
    initializeRecruiting: method("initializeRecruiting"),
    loadRecruitingBoard: method("loadRecruitingBoard"),
    addToRecruitingBoard: method("addToRecruitingBoard"),
    removeFromRecruitingBoard: method("removeFromRecruitingBoard"),
    setRecruitingPriority: method("setRecruitingPriority"),
    allocateRecruitingAttention: method("allocateRecruitingAttention"),
    scoutRecruitingProspect: method("scoutRecruitingProspect"),
    scheduleRecruitingVisit: method("scheduleRecruitingVisit"),
    completeRecruitingVisit: method("completeRecruitingVisit"),
    advanceRecruitingWeek: method("advanceRecruitingWeek"),
    requestRecruitingOffer: method("requestRecruitingOffer"),
    initializeEconomy: method("initializeEconomy"),
    loadEconomy: method("loadEconomy"),
    signEconomyAgreement: method("signEconomyAgreement"),
    payEconomyAgreement: method("payEconomyAgreement"),
    signEconomyEndorsement: method("signEconomyEndorsement"),
    advanceEconomyMarket: method("advanceEconomyMarket"),
    completeEconomyTransfer: method("completeEconomyTransfer"),
    cutEconomyPlayer: method("cutEconomyPlayer"),
    recordEconomyCoachDeparture: method("recordEconomyCoachDeparture"),
    advanceEconomySeason: method("advanceEconomySeason"),
    quoteEconomyBuyout: method("quoteEconomyBuyout"),
    loadPrograms: method("loadPrograms"),
    submitBoosterRequest: method("submitBoosterRequest"),
    applyProgramsAction: method("applyProgramsAction"),
    applyInstitutionalAction: method("applyInstitutionalAction"),
    initializeDevelopment: method("initializeDevelopment"),
    loadDevelopment: method("loadDevelopment"),
    setDevelopmentTrainingPlan: method("setDevelopmentTrainingPlan"),
    runDevelopmentCheckpoint: method("runDevelopmentCheckpoint"),
    recordDevelopmentSharedFloor: method("recordDevelopmentSharedFloor"),
    runDevelopmentPeopleCheckpoint: method("runDevelopmentPeopleCheckpoint"),
    runDevelopmentRecoveryCheckpoint: method(
      "runDevelopmentRecoveryCheckpoint"
    ),
    initializeCareers: method("initializeCareers"),
    loadCareers: method("loadCareers"),
    evaluateTransferRisk: method("evaluateTransferRisk"),
    applyCareersAction: method("applyCareersAction"),
    loadGamePlan: method("loadGamePlan"),
    saveGamePlan: method("saveGamePlan"),
    startLiveGameSession: method("startLiveGameSession"),
    resumeLiveGameSession: method("resumeLiveGameSession"),
    advanceLiveGameSession: method("advanceLiveGameSession"),
    applyLiveGameCommand: method("applyLiveGameCommand"),
    closeLiveGameSession: method("closeLiveGameSession"),
    finishLiveGameSession: method("finishLiveGameSession"),
    getGameAnalytics: method("getGameAnalytics"),
    createSaveBackup: method("createSaveBackup"),
    listSaveBackups: method("listSaveBackups"),
    verifySaveBackup: method("verifySaveBackup"),
    previewSaveRestore: method("previewSaveRestore"),
    restoreLatestSaveBackup: method("restoreLatestSaveBackup"),
    scanSaveRecovery: method("scanSaveRecovery"),
    simulateGame: method("simulateGame"),
    simulateGameBatch: method("simulateGameBatch"),
    cancelSimulation: async (request: { requestId: string }) => ({
      accepted: false,
      contractVersion: 1,
      requestId: request.requestId
    }),
    onSimulationProgress: () => () => undefined
  } as NonNullable<Window["cbb"]>;

  Object.defineProperty(window, "cbb", {
    configurable: false,
    enumerable: false,
    value: Object.freeze(api),
    writable: false
  });
  return true;
}
