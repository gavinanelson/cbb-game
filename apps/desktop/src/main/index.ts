import {
  BOUNDARY_ERROR_VERSION,
  CONTRACT_VERSION,
  IPC_CHANNELS,
  type BoundaryErrorCode,
  type BoundaryErrorEnvelope,
  advanceCalendarRequestSchema,
  advanceLiveGameSessionRequestSchema,
  applyLiveGameCommandRequestSchema,
  boundaryIdSchema,
  cancelSimulationRequestSchema,
  closeLiveGameSessionRequestSchema,
  configureDynastyControlRequestSchema,
  createSaveBackupRequestSchema,
  createDynastyRequestSchema,
  finishLiveGameSessionRequestSchema,
  getGameAnalyticsRequestSchema,
  getProgramRosterRequestSchema,
  isBoundaryPayloadWithinLimit,
  isEditorPackPayloadWithinLimit,
  listSaveBackupsRequestSchema,
  listProgramsRequestSchema,
  loadGamePlanRequestSchema,
  loadDynastySummaryRequestSchema,
  loadLeagueSnapshotRequestSchema,
  loadLeagueMemoryPageRequestSchema,
  setLeagueMemoryReadRequestSchema,
  syncLeagueMemoryRequestSchema,
  loadPostseasonHistoryRequestSchema,
  loadPlayerSeasonStatisticsRequestSchema,
  loadOrchestrationRequestSchema,
  loadWeekDashboardRequestSchema,
  initializeRecruitingRequestSchema,
  loadRecruitingBoardRequestSchema,
  advanceRecruitingWeekRequestSchema,
  recruitingProspectMutationRequestSchema,
  recruitingPriorityRequestSchema,
  recruitingAttentionRequestSchema,
  recruitingScheduleVisitRequestSchema,
  recruitingCompleteVisitRequestSchema,
  recruitingOfferRequestSchema,
  initializeEconomyRequestSchema,
  loadEconomyRequestSchema,
  economySignAgreementRequestSchema,
  economyPayAgreementRequestSchema,
  economySignEndorsementRequestSchema,
  economyAdvanceMarketRequestSchema,
  economyCompleteTransferRequestSchema,
  economyAgreementMutationRequestSchema,
  economyCoachDepartureRequestSchema,
  economyAdvanceSeasonRequestSchema,
  economyQuoteBuyoutRequestSchema,
  applyInstitutionalActionRequestSchema,
  applyProgramsActionRequestSchema,
  loadProgramsRequestSchema,
  submitBoosterRequestSchema,
  initializeDevelopmentRequestSchema,
  loadDevelopmentRequestSchema,
  setDevelopmentTrainingPlanRequestSchema,
  runDevelopmentCheckpointRequestSchema,
  recordDevelopmentSharedFloorRequestSchema,
  runDevelopmentPeopleCheckpointRequestSchema,
  runDevelopmentRecoveryCheckpointRequestSchema,
  initializeCareersRequestSchema,
  loadCareersRequestSchema,
  evaluateTransferRiskRequestSchema,
  applyCareersActionRequestSchema,
  simulateGameBatchRequestSchema,
  simulateGameRequestSchema,
  previewSaveRestoreRequestSchema,
  restoreLatestSaveBackupRequestSchema,
  scanSaveRecoveryRequestSchema,
  saveGamePlanRequestSchema,
  resumeLiveGameSessionRequestSchema,
  startLiveGameSessionRequestSchema,
  type SimulationProgress,
  updateProgramRotationRequestSchema,
  verifySaveBackupRequestSchema,
  loadEditorPackAuthorityRequestSchema,
  previewEditorPackRequestSchema,
  decideEditorPackRequestSchema
} from "@cbb/contracts";
import { app, BrowserWindow, ipcMain } from "electron";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { SimulationBoundaryError } from "./operation-client.js";
import { installDevShellSmoke } from "./dev-shell-smoke.js";
import { installFirstRunJourney } from "./first-run-journey.js";
import { DynastyClient } from "./dynasty-client.js";
import { EditorPackClient } from "./editor-pack-client.js";
import { DevelopmentClient } from "./development-client.js";
import { CareersClient } from "./careers-client.js";
import { EconomyClient } from "./economy-client.js";
import { ProgramsClient } from "./programs-client.js";
import { PlayerStatisticsClient } from "./player-statistics-client.js";
import { isTrustedIpcSender } from "./ipc-sender-guard.js";
import { LiveGameClient } from "./live-game-client.js";
import { RecruitingClient } from "./recruiting-client.js";
import { SimulationClient } from "./simulation-client.js";
import { SaveBackupClient } from "./save-backup-client.js";
import { UtilityProcessManager } from "./utility-process-manager.js";
import {
  DEVELOPMENT_CSP_NONCE_HEADER,
  buildContentSecurityPolicy,
  isTrustedRendererUrl,
  parseDevelopmentCspNonce,
  resolveDevelopmentRendererUrl
} from "../shared/ipc-policy.js";

let simulations: SimulationClient | undefined;
let dynasties: DynastyClient | undefined;
let editorPacks: EditorPackClient | undefined;
let development: DevelopmentClient | undefined;
let careers: CareersClient | undefined;
let economy: EconomyClient | undefined;
let programs: ProgramsClient | undefined;
let playerStatistics: PlayerStatisticsClient | undefined;
let liveGames: LiveGameClient | undefined;
let recruiting: RecruitingClient | undefined;
let saveBackups: SaveBackupClient | undefined;
let utilityManager: UtilityProcessManager | undefined;
const PACKAGED_RENDERER_URL = pathToFileURL(
  join(__dirname, "../dist/index.html")
).toString();

function requestIdFromInput(input: unknown): string {
  if (typeof input !== "object" || input === null) {
    return "unknown";
  }
  const candidate =
    "requestId" in input
      ? input.requestId
      : "base" in input &&
          typeof input.base === "object" &&
          input.base !== null &&
          "requestId" in input.base
        ? input.base.requestId
        : undefined;
  const parsed = boundaryIdSchema.safeParse(candidate);
  return parsed.success ? parsed.data : "unknown";
}

function hasUnsupportedContractVersion(input: unknown): boolean {
  return (
    typeof input === "object" &&
    input !== null &&
    "contractVersion" in input &&
    input.contractVersion !== CONTRACT_VERSION
  );
}

function boundaryError(
  requestId: string,
  code: BoundaryErrorCode,
  message: string,
  retryable = false
): BoundaryErrorEnvelope {
  return {
    errorVersion: BOUNDARY_ERROR_VERSION,
    contractVersion: CONTRACT_VERSION,
    requestId,
    code,
    message,
    retryable
  };
}

function operationError(
  error: unknown,
  requestId: string
): BoundaryErrorEnvelope {
  if (error instanceof SimulationBoundaryError) {
    return error.envelope;
  }
  return boundaryError(
    requestId,
    "internal-error",
    "Simulation request failed safely",
    true
  );
}

function isTrustedSender(
  event: Electron.IpcMainInvokeEvent,
  developmentUrl?: string
): boolean {
  return isTrustedIpcSender(event, PACKAGED_RENDERER_URL, developmentUrl);
}

function installContentSecurityPolicy(
  window: BrowserWindow,
  developmentUrl?: string
): void {
  window.webContents.session.webRequest.onHeadersReceived(
    (details, callback) => {
      if (details.resourceType !== "mainFrame") {
        callback(
          details.responseHeaders === undefined
            ? {}
            : { responseHeaders: details.responseHeaders }
        );
        return;
      }

      const responseHeaders = { ...details.responseHeaders };
      const nonceHeaderName = Object.keys(responseHeaders).find(
        (name) =>
          name.toLowerCase() === DEVELOPMENT_CSP_NONCE_HEADER.toLowerCase()
      );
      const developmentNonce =
        developmentUrl === undefined
          ? undefined
          : parseDevelopmentCspNonce(
              nonceHeaderName === undefined
                ? undefined
                : responseHeaders[nonceHeaderName]
            );

      if (nonceHeaderName !== undefined) {
        delete responseHeaders[nonceHeaderName];
      }

      let policy: string;
      try {
        policy = buildContentSecurityPolicy(developmentUrl, developmentNonce);
      } catch (error) {
        console.error(
          "Blocked development renderer document without a valid CSP nonce",
          error
        );
        policy = "default-src 'none'; object-src 'none'; base-uri 'none'";
      }

      callback({
        responseHeaders: {
          ...responseHeaders,
          "Content-Security-Policy": [policy]
        }
      });
    }
  );
}

function createMainWindow(developmentUrl?: string): BrowserWindow {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 680,
    backgroundColor: "#000000",
    show: false,
    webPreferences: {
      contextIsolation: true,
      devTools: developmentUrl !== undefined,
      nodeIntegration: false,
      preload: join(__dirname, "preload.cjs"),
      sandbox: true,
      webSecurity: true
    }
  });

  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event, url) => {
    if (!isTrustedRendererUrl(url, PACKAGED_RENDERER_URL, developmentUrl)) {
      event.preventDefault();
    }
  });
  window.once("ready-to-show", () => window.show());

  installContentSecurityPolicy(window, developmentUrl);
  installDevShellSmoke(window);
  installFirstRunJourney(window);
  if (developmentUrl !== undefined) {
    void window.loadURL(developmentUrl);
  } else {
    void window.loadURL(PACKAGED_RENDERER_URL);
  }

  return window;
}

app.whenReady().then(async () => {
  const developmentUrl = resolveDevelopmentRendererUrl({
    configuredUrl: process.env.VITE_DEV_SERVER_URL,
    isPackaged: app.isPackaged,
    nodeEnvironment: process.env.NODE_ENV
  });
  console.info("[startup] electron-ready", {
    developmentRenderer: developmentUrl !== undefined,
    packaged: app.isPackaged
  });
  const applicationRoot = join(app.getPath("userData"), "save-data");
  mkdirSync(applicationRoot, { recursive: true });
  const databasePath = join(applicationRoot, "cbb-dynasty.sqlite");
  const sharedUtility = new UtilityProcessManager();
  const client = new SimulationClient(databasePath, {
    utilityManager: sharedUtility
  });
  const dynastyClient = new DynastyClient(databasePath, {
    utilityManager: sharedUtility
  });
  const editorPackClient = new EditorPackClient(databasePath, {
    utilityManager: sharedUtility
  });
  const liveGameClient = new LiveGameClient(databasePath, {
    utilityManager: sharedUtility
  });
  const recruitingClient = new RecruitingClient(databasePath, {
    utilityManager: sharedUtility
  });
  const economyClient = new EconomyClient(databasePath, {
    utilityManager: sharedUtility
  });
  const programsClient = new ProgramsClient(databasePath, {
    utilityManager: sharedUtility
  });
  const playerStatisticsClient = new PlayerStatisticsClient(databasePath, {
    utilityManager: sharedUtility
  });
  const developmentClient = new DevelopmentClient(databasePath, {
    utilityManager: sharedUtility
  });
  const careersClient = new CareersClient(databasePath, {
    utilityManager: sharedUtility
  });
  const saveBackupClient = new SaveBackupClient(applicationRoot, databasePath, {
    utilityManager: sharedUtility
  });
  simulations = client;
  dynasties = dynastyClient;
  editorPacks = editorPackClient;
  liveGames = liveGameClient;
  recruiting = recruitingClient;
  economy = economyClient;
  programs = programsClient;
  playerStatistics = playerStatisticsClient;
  development = developmentClient;
  careers = careersClient;
  saveBackups = saveBackupClient;
  utilityManager = sharedUtility;

  const installDynastyHandler = (
    channel: string,
    schema: {
      safeParse(
        input: unknown
      ): { success: true; data: unknown } | { success: false };
    },
    execute: (input: unknown) => Promise<unknown>,
    operationLabel = "Dynasty",
    withinLimit: (input: unknown) => boolean = isBoundaryPayloadWithinLimit
  ): void => {
    ipcMain.handle(channel, async (event, input: unknown) => {
      if (!isTrustedSender(event, developmentUrl)) {
        throw new Error(
          `Rejected ${operationLabel.toLowerCase()} request from an untrusted frame`
        );
      }
      const requestId = requestIdFromInput(input);
      if (!withinLimit(input)) {
        return {
          ok: false,
          error: boundaryError(
            requestId,
            "payload-too-large",
            `${operationLabel} request exceeded the boundary payload limit`
          )
        };
      }
      const parsed = schema.safeParse(input);
      if (!parsed.success) {
        const unsupportedVersion = hasUnsupportedContractVersion(input);
        return {
          ok: false,
          error: boundaryError(
            requestId,
            unsupportedVersion ? "unsupported-version" : "invalid-request",
            unsupportedVersion
              ? `${operationLabel} request used an unsupported contract version`
              : `${operationLabel} request did not match the versioned contract`
          )
        };
      }
      try {
        return { ok: true, result: await execute(parsed.data) };
      } catch (error) {
        return {
          ok: false,
          error: operationError(error, requestIdFromInput(parsed.data))
        };
      }
    });
  };

  installDynastyHandler(
    IPC_CHANNELS.createDynasty,
    createDynastyRequestSchema,
    (input) => dynastyClient.createDynasty(input)
  );
  installDynastyHandler(
    IPC_CHANNELS.loadEditorPackAuthority,
    loadEditorPackAuthorityRequestSchema,
    (input) => editorPackClient.loadAuthority(input),
    "Data pack",
    isEditorPackPayloadWithinLimit
  );
  installDynastyHandler(
    IPC_CHANNELS.previewEditorPack,
    previewEditorPackRequestSchema,
    (input) => editorPackClient.preview(input),
    "Data pack",
    isEditorPackPayloadWithinLimit
  );
  installDynastyHandler(
    IPC_CHANNELS.decideEditorPack,
    decideEditorPackRequestSchema,
    (input) => editorPackClient.decide(input),
    "Data pack",
    isEditorPackPayloadWithinLimit
  );
  installDynastyHandler(
    IPC_CHANNELS.configureDynastyControl,
    configureDynastyControlRequestSchema,
    (input) => dynastyClient.configureControl(input)
  );
  installDynastyHandler(
    IPC_CHANNELS.loadDynastySummary,
    loadDynastySummaryRequestSchema,
    (input) => dynastyClient.loadSummary(input)
  );
  installDynastyHandler(
    IPC_CHANNELS.loadWeekDashboard,
    loadWeekDashboardRequestSchema,
    (input) => dynastyClient.loadWeekDashboard(input)
  );
  installDynastyHandler(
    IPC_CHANNELS.loadLeagueSnapshot,
    loadLeagueSnapshotRequestSchema,
    (input) => dynastyClient.loadLeagueSnapshot(input)
  );
  installDynastyHandler(
    IPC_CHANNELS.syncLeagueMemory,
    syncLeagueMemoryRequestSchema,
    (input) => dynastyClient.syncLeagueMemory(input)
  );
  installDynastyHandler(
    IPC_CHANNELS.loadLeagueMemoryPage,
    loadLeagueMemoryPageRequestSchema,
    (input) => dynastyClient.loadLeagueMemoryPage(input)
  );
  installDynastyHandler(
    IPC_CHANNELS.setLeagueMemoryRead,
    setLeagueMemoryReadRequestSchema,
    (input) => dynastyClient.setLeagueMemoryRead(input)
  );
  installDynastyHandler(
    IPC_CHANNELS.loadPostseasonHistory,
    loadPostseasonHistoryRequestSchema,
    (input) => dynastyClient.loadPostseasonHistory(input)
  );
  installDynastyHandler(
    IPC_CHANNELS.loadPlayerSeasonStatistics,
    loadPlayerSeasonStatisticsRequestSchema,
    (input) => playerStatisticsClient.load(input),
    "Player statistics"
  );
  installDynastyHandler(
    IPC_CHANNELS.listPrograms,
    listProgramsRequestSchema,
    (input) => dynastyClient.listPrograms(input)
  );
  installDynastyHandler(
    IPC_CHANNELS.getProgramRoster,
    getProgramRosterRequestSchema,
    (input) => dynastyClient.getProgramRoster(input)
  );
  installDynastyHandler(
    IPC_CHANNELS.updateProgramRotation,
    updateProgramRotationRequestSchema,
    (input) => dynastyClient.updateProgramRotation(input)
  );
  installDynastyHandler(
    IPC_CHANNELS.advanceCalendar,
    advanceCalendarRequestSchema,
    (input) => dynastyClient.advanceCalendar(input)
  );
  installDynastyHandler(
    IPC_CHANNELS.loadOrchestration,
    loadOrchestrationRequestSchema,
    (input) => dynastyClient.loadOrchestration(input),
    "Orchestration"
  );
  installDynastyHandler(
    IPC_CHANNELS.initializeRecruiting,
    initializeRecruitingRequestSchema,
    (input) => recruitingClient.initialize(input),
    "Recruiting"
  );
  installDynastyHandler(
    IPC_CHANNELS.loadRecruitingBoard,
    loadRecruitingBoardRequestSchema,
    (input) => recruitingClient.loadBoard(input),
    "Recruiting"
  );
  installDynastyHandler(
    IPC_CHANNELS.addToRecruitingBoard,
    recruitingProspectMutationRequestSchema,
    (input) => recruitingClient.addToBoard(input),
    "Recruiting"
  );
  installDynastyHandler(
    IPC_CHANNELS.removeFromRecruitingBoard,
    recruitingProspectMutationRequestSchema,
    (input) => recruitingClient.removeFromBoard(input),
    "Recruiting"
  );
  installDynastyHandler(
    IPC_CHANNELS.setRecruitingPriority,
    recruitingPriorityRequestSchema,
    (input) => recruitingClient.setPriority(input),
    "Recruiting"
  );
  installDynastyHandler(
    IPC_CHANNELS.allocateRecruitingAttention,
    recruitingAttentionRequestSchema,
    (input) => recruitingClient.allocateAttention(input),
    "Recruiting"
  );
  installDynastyHandler(
    IPC_CHANNELS.scoutRecruitingProspect,
    recruitingProspectMutationRequestSchema,
    (input) => recruitingClient.scout(input),
    "Recruiting"
  );
  installDynastyHandler(
    IPC_CHANNELS.scheduleRecruitingVisit,
    recruitingScheduleVisitRequestSchema,
    (input) => recruitingClient.scheduleVisit(input),
    "Recruiting"
  );
  installDynastyHandler(
    IPC_CHANNELS.completeRecruitingVisit,
    recruitingCompleteVisitRequestSchema,
    (input) => recruitingClient.completeVisit(input),
    "Recruiting"
  );
  installDynastyHandler(
    IPC_CHANNELS.advanceRecruitingWeek,
    advanceRecruitingWeekRequestSchema,
    (input) => recruitingClient.advanceWeek(input),
    "Recruiting"
  );
  installDynastyHandler(
    IPC_CHANNELS.requestRecruitingOffer,
    recruitingOfferRequestSchema,
    (input) => recruitingClient.requestOffer(input),
    "Recruiting"
  );
  installDynastyHandler(
    IPC_CHANNELS.initializeEconomy,
    initializeEconomyRequestSchema,
    (input) => economyClient.initialize(input),
    "Economy"
  );
  installDynastyHandler(
    IPC_CHANNELS.loadEconomy,
    loadEconomyRequestSchema,
    (input) => economyClient.load(input),
    "Economy"
  );
  installDynastyHandler(
    IPC_CHANNELS.signEconomyAgreement,
    economySignAgreementRequestSchema,
    (input) => economyClient.signAgreement(input),
    "Economy"
  );
  installDynastyHandler(
    IPC_CHANNELS.payEconomyAgreement,
    economyPayAgreementRequestSchema,
    (input) => economyClient.payAgreement(input),
    "Economy"
  );
  installDynastyHandler(
    IPC_CHANNELS.signEconomyEndorsement,
    economySignEndorsementRequestSchema,
    (input) => economyClient.signEndorsement(input),
    "Economy"
  );
  installDynastyHandler(
    IPC_CHANNELS.advanceEconomyMarket,
    economyAdvanceMarketRequestSchema,
    (input) => economyClient.advanceMarket(input),
    "Economy"
  );
  installDynastyHandler(
    IPC_CHANNELS.completeEconomyTransfer,
    economyCompleteTransferRequestSchema,
    (input) => economyClient.completeTransfer(input),
    "Economy"
  );
  installDynastyHandler(
    IPC_CHANNELS.cutEconomyPlayer,
    economyAgreementMutationRequestSchema,
    (input) => economyClient.cutPlayer(input),
    "Economy"
  );
  installDynastyHandler(
    IPC_CHANNELS.recordEconomyCoachDeparture,
    economyCoachDepartureRequestSchema,
    (input) => economyClient.recordCoachDeparture(input),
    "Economy"
  );
  installDynastyHandler(
    IPC_CHANNELS.advanceEconomySeason,
    economyAdvanceSeasonRequestSchema,
    (input) => economyClient.advanceSeason(input),
    "Economy"
  );
  installDynastyHandler(
    IPC_CHANNELS.quoteEconomyBuyout,
    economyQuoteBuyoutRequestSchema,
    (input) => economyClient.quoteBuyout(input),
    "Economy"
  );
  installDynastyHandler(
    IPC_CHANNELS.loadPrograms,
    loadProgramsRequestSchema,
    (input) => programsClient.load(input),
    "Programs"
  );
  installDynastyHandler(
    IPC_CHANNELS.submitBoosterRequest,
    submitBoosterRequestSchema,
    (input) => programsClient.submitBoosterRequest(input),
    "Programs"
  );
  installDynastyHandler(
    IPC_CHANNELS.applyProgramsAction,
    applyProgramsActionRequestSchema,
    (input) => programsClient.applyAction(input),
    "Programs"
  );
  installDynastyHandler(
    IPC_CHANNELS.applyInstitutionalAction,
    applyInstitutionalActionRequestSchema,
    (input) => programsClient.applyInstitutionalAction(input),
    "Programs"
  );
  installDynastyHandler(
    IPC_CHANNELS.initializeDevelopment,
    initializeDevelopmentRequestSchema,
    (input) => developmentClient.initialize(input),
    "Development"
  );
  installDynastyHandler(
    IPC_CHANNELS.loadDevelopment,
    loadDevelopmentRequestSchema,
    (input) => developmentClient.load(input),
    "Development"
  );
  installDynastyHandler(
    IPC_CHANNELS.setDevelopmentTrainingPlan,
    setDevelopmentTrainingPlanRequestSchema,
    (input) => developmentClient.setTrainingPlan(input),
    "Development"
  );
  installDynastyHandler(
    IPC_CHANNELS.runDevelopmentCheckpoint,
    runDevelopmentCheckpointRequestSchema,
    (input) => developmentClient.runCheckpoint(input),
    "Development"
  );
  installDynastyHandler(
    IPC_CHANNELS.recordDevelopmentSharedFloor,
    recordDevelopmentSharedFloorRequestSchema,
    (input) => developmentClient.recordSharedFloor(input),
    "Development"
  );
  installDynastyHandler(
    IPC_CHANNELS.runDevelopmentPeopleCheckpoint,
    runDevelopmentPeopleCheckpointRequestSchema,
    (input) => developmentClient.runPeopleCheckpoint(input),
    "Development"
  );
  installDynastyHandler(
    IPC_CHANNELS.runDevelopmentRecoveryCheckpoint,
    runDevelopmentRecoveryCheckpointRequestSchema,
    (input) => developmentClient.runRecoveryCheckpoint(input),
    "Development"
  );
  installDynastyHandler(
    IPC_CHANNELS.initializeCareers,
    initializeCareersRequestSchema,
    (input) => careersClient.initialize(input),
    "Careers"
  );
  installDynastyHandler(
    IPC_CHANNELS.loadCareers,
    loadCareersRequestSchema,
    (input) => careersClient.load(input),
    "Careers"
  );
  installDynastyHandler(
    IPC_CHANNELS.evaluateTransferRisk,
    evaluateTransferRiskRequestSchema,
    (input) => careersClient.evaluateRisk(input),
    "Careers"
  );
  installDynastyHandler(
    IPC_CHANNELS.applyCareersAction,
    applyCareersActionRequestSchema,
    (input) => careersClient.applyAction(input),
    "Careers"
  );
  installDynastyHandler(
    IPC_CHANNELS.loadGamePlan,
    loadGamePlanRequestSchema,
    (input) => liveGameClient.loadGamePlan(input)
  );
  installDynastyHandler(
    IPC_CHANNELS.saveGamePlan,
    saveGamePlanRequestSchema,
    (input) => liveGameClient.saveGamePlan(input)
  );
  installDynastyHandler(
    IPC_CHANNELS.startLiveGameSession,
    startLiveGameSessionRequestSchema,
    (input) => liveGameClient.startSession(input)
  );
  installDynastyHandler(
    IPC_CHANNELS.resumeLiveGameSession,
    resumeLiveGameSessionRequestSchema,
    (input) => liveGameClient.resumeSession(input)
  );
  installDynastyHandler(
    IPC_CHANNELS.advanceLiveGameSession,
    advanceLiveGameSessionRequestSchema,
    (input) => liveGameClient.advanceSession(input)
  );
  installDynastyHandler(
    IPC_CHANNELS.applyLiveGameCommand,
    applyLiveGameCommandRequestSchema,
    (input) => liveGameClient.applyCommand(input)
  );
  installDynastyHandler(
    IPC_CHANNELS.closeLiveGameSession,
    closeLiveGameSessionRequestSchema,
    (input) => liveGameClient.closeSession(input)
  );
  installDynastyHandler(
    IPC_CHANNELS.finishLiveGameSession,
    finishLiveGameSessionRequestSchema,
    (input) => liveGameClient.finishSession(input)
  );
  installDynastyHandler(
    IPC_CHANNELS.getGameAnalytics,
    getGameAnalyticsRequestSchema,
    (input) => liveGameClient.getAnalytics(input)
  );
  installDynastyHandler(
    IPC_CHANNELS.createSaveBackup,
    createSaveBackupRequestSchema,
    (input) => saveBackupClient.create(input),
    "Save backup"
  );
  installDynastyHandler(
    IPC_CHANNELS.listSaveBackups,
    listSaveBackupsRequestSchema,
    (input) => saveBackupClient.list(input),
    "Save backup"
  );
  installDynastyHandler(
    IPC_CHANNELS.verifySaveBackup,
    verifySaveBackupRequestSchema,
    (input) => saveBackupClient.verify(input),
    "Save backup"
  );
  installDynastyHandler(
    IPC_CHANNELS.previewSaveRestore,
    previewSaveRestoreRequestSchema,
    (input) => saveBackupClient.previewRestore(input),
    "Save backup"
  );
  installDynastyHandler(
    IPC_CHANNELS.restoreLatestSaveBackup,
    restoreLatestSaveBackupRequestSchema,
    (input) => saveBackupClient.restoreLatest(input),
    "Save backup"
  );
  installDynastyHandler(
    IPC_CHANNELS.scanSaveRecovery,
    scanSaveRecoveryRequestSchema,
    (input) => saveBackupClient.scanRecovery(input),
    "Save backup"
  );

  ipcMain.handle(IPC_CHANNELS.simulateGame, async (event, input: unknown) => {
    if (!isTrustedSender(event, developmentUrl)) {
      throw new Error("Rejected simulation request from an untrusted frame");
    }
    const requestId = requestIdFromInput(input);
    if (!isBoundaryPayloadWithinLimit(input)) {
      return {
        ok: false,
        error: boundaryError(
          requestId,
          "payload-too-large",
          "Simulation request exceeded the boundary payload limit"
        )
      };
    }
    const parsed = simulateGameRequestSchema.safeParse(input);
    if (!parsed.success) {
      const unsupportedVersion = hasUnsupportedContractVersion(input);
      return {
        ok: false,
        error: boundaryError(
          requestId,
          unsupportedVersion ? "unsupported-version" : "invalid-request",
          unsupportedVersion
            ? "Simulation request used an unsupported contract version"
            : "Simulation request did not match the versioned contract"
        )
      };
    }
    const request = parsed.data;
    const progress = (update: SimulationProgress): void => {
      if (!event.sender.isDestroyed()) {
        event.sender.send(IPC_CHANNELS.simulationProgress, update);
      }
    };

    try {
      return {
        ok: true,
        result: await client.simulateGame(request, progress)
      };
    } catch (error) {
      return { ok: false, error: operationError(error, request.requestId) };
    }
  });

  ipcMain.handle(
    IPC_CHANNELS.simulateGameBatch,
    async (event, input: unknown) => {
      if (!isTrustedSender(event, developmentUrl)) {
        throw new Error("Rejected simulation request from an untrusted frame");
      }
      const requestId = requestIdFromInput(input);
      if (!isBoundaryPayloadWithinLimit(input)) {
        return {
          ok: false,
          error: boundaryError(
            requestId,
            "payload-too-large",
            "Simulation request exceeded the boundary payload limit"
          )
        };
      }
      const parsed = simulateGameBatchRequestSchema.safeParse(input);
      if (!parsed.success) {
        const unsupportedVersion = hasUnsupportedContractVersion(input);
        return {
          ok: false,
          error: boundaryError(
            requestId,
            unsupportedVersion ? "unsupported-version" : "invalid-request",
            unsupportedVersion
              ? "Simulation request used an unsupported contract version"
              : "Simulation request did not match the versioned contract"
          )
        };
      }
      const request = parsed.data;
      const progress = (update: SimulationProgress): void => {
        if (!event.sender.isDestroyed()) {
          event.sender.send(IPC_CHANNELS.simulationProgress, update);
        }
      };

      try {
        return {
          ok: true,
          result: await client.simulateGameBatch(request, progress)
        };
      } catch (error) {
        return { ok: false, error: operationError(error, request.requestId) };
      }
    }
  );

  ipcMain.handle(IPC_CHANNELS.cancelSimulation, (event, input: unknown) => {
    if (!isTrustedSender(event, developmentUrl)) {
      throw new Error("Rejected simulation request from an untrusted frame");
    }
    const requestId = requestIdFromInput(input);
    if (!isBoundaryPayloadWithinLimit(input)) {
      return {
        ok: false,
        error: boundaryError(
          requestId,
          "payload-too-large",
          "Cancellation request exceeded the boundary payload limit"
        )
      };
    }
    const parsed = cancelSimulationRequestSchema.safeParse(input);
    if (!parsed.success) {
      const unsupportedVersion = hasUnsupportedContractVersion(input);
      return {
        ok: false,
        error: boundaryError(
          requestId,
          unsupportedVersion ? "unsupported-version" : "invalid-request",
          unsupportedVersion
            ? "Cancellation request used an unsupported contract version"
            : "Cancellation request did not match the versioned contract"
        )
      };
    }
    const request = parsed.data;
    return {
      ok: true,
      result: {
        contractVersion: CONTRACT_VERSION,
        requestId: request.requestId,
        accepted: client.cancel(request)
      }
    };
  });

  console.info("[startup] recovery-scan:start");
  try {
    await saveBackupClient.scanRecovery({
      contractVersion: CONTRACT_VERSION,
      requestId: `startup-recovery-${process.pid}`
    });
    console.info("[startup] recovery-scan:complete");
  } catch (error) {
    const safe = operationError(error, `startup-recovery-${process.pid}`);
    console.warn(`Startup save recovery scan: ${safe.code}`);
  }

  console.info("[startup] main-window:create");
  createMainWindow(developmentUrl);

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow(developmentUrl);
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("before-quit", () => {
  simulations?.dispose();
  dynasties?.dispose();
  editorPacks?.dispose();
  liveGames?.dispose();
  recruiting?.dispose();
  economy?.dispose();
  programs?.dispose();
  playerStatistics?.dispose();
  development?.dispose();
  careers?.dispose();
  saveBackups?.dispose();
  utilityManager?.dispose();
});
