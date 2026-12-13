import {
  BOUNDARY_ERROR_VERSION,
  CONTRACT_VERSION,
  IPC_CHANNELS,
  type AdvanceCalendarResult,
  type AdvanceLiveGameSessionResult,
  type ApplyLiveGameCommandResult,
  type CloseLiveGameSessionResult,
  type ConfigureDynastyControlResult,
  type CreateSaveBackupResult,
  type CreateDynastyResult,
  type DecideEditorPackResult,
  type FinishLiveGameSessionResult,
  type GetProgramRosterResult,
  type LoadGamePlanResult,
  type GetGameAnalyticsResult,
  type ListProgramsResult,
  type ListSaveBackupsResult,
  type LoadDynastySummaryResult,
  type LoadEditorPackAuthorityResult,
  type LoadLeagueSnapshotResult,
  type LoadLeagueMemoryPageResult,
  type LeagueMemoryCommandResult,
  type LoadPostseasonHistoryResult,
  type LoadPlayerSeasonStatisticsResult,
  type LoadOrchestrationResult,
  type LoadWeekDashboardResult,
  type RecruitingCommandResult,
  type EconomyCommandResult,
  type ProgramsCommandResult,
  type DevelopmentCommandResult,
  type CareersCommandResult,
  type PreviewSaveRestoreResult,
  type PreviewEditorPackResult,
  type RestoreLatestSaveBackupResult,
  type SaveGamePlanResult,
  type ScanSaveRecoveryResult,
  type UpdateProgramRotationResult,
  advanceCalendarIpcResponseSchema,
  advanceCalendarRequestSchema,
  advanceCalendarResultSchema,
  advanceLiveGameSessionIpcResponseSchema,
  advanceLiveGameSessionRequestSchema,
  advanceLiveGameSessionResultSchema,
  applyLiveGameCommandIpcResponseSchema,
  applyLiveGameCommandRequestSchema,
  applyLiveGameCommandResultSchema,
  boundaryIdSchema,
  cancelSimulationIpcResponseSchema,
  cancelSimulationRequestSchema,
  cancelSimulationResponseSchema,
  closeLiveGameSessionIpcResponseSchema,
  closeLiveGameSessionRequestSchema,
  closeLiveGameSessionResultSchema,
  configureDynastyControlIpcResponseSchema,
  configureDynastyControlRequestSchema,
  configureDynastyControlResultSchema,
  createSaveBackupIpcResponseSchema,
  createSaveBackupRequestSchema,
  createSaveBackupResultSchema,
  createDynastyIpcResponseSchema,
  createDynastyRequestSchema,
  createDynastyResultSchema,
  finishLiveGameSessionIpcResponseSchema,
  finishLiveGameSessionRequestSchema,
  finishLiveGameSessionResultSchema,
  getGameAnalyticsIpcResponseSchema,
  getGameAnalyticsRequestSchema,
  getGameAnalyticsResultSchema,
  getProgramRosterIpcResponseSchema,
  getProgramRosterRequestSchema,
  getProgramRosterResultSchema,
  isBoundaryPayloadWithinLimit,
  isEditorPackPayloadWithinLimit,
  listProgramsIpcResponseSchema,
  listProgramsRequestSchema,
  listProgramsResultSchema,
  listSaveBackupsIpcResponseSchema,
  listSaveBackupsRequestSchema,
  listSaveBackupsResultSchema,
  loadGamePlanIpcResponseSchema,
  loadGamePlanRequestSchema,
  loadGamePlanResultSchema,
  loadDynastySummaryIpcResponseSchema,
  loadDynastySummaryRequestSchema,
  loadDynastySummaryResultSchema,
  loadLeagueSnapshotIpcResponseSchema,
  loadLeagueSnapshotRequestSchema,
  loadLeagueSnapshotResultSchema,
  loadLeagueMemoryPageIpcResponseSchema,
  loadLeagueMemoryPageRequestSchema,
  loadLeagueMemoryPageResultSchema,
  leagueMemoryCommandIpcResponseSchema,
  leagueMemoryCommandResultSchema,
  setLeagueMemoryReadRequestSchema,
  syncLeagueMemoryRequestSchema,
  loadPostseasonHistoryIpcResponseSchema,
  loadPostseasonHistoryRequestSchema,
  loadPostseasonHistoryResultSchema,
  loadPlayerSeasonStatisticsIpcResponseSchema,
  loadPlayerSeasonStatisticsRequestSchema,
  loadPlayerSeasonStatisticsResultSchema,
  loadOrchestrationIpcResponseSchema,
  loadOrchestrationRequestSchema,
  loadOrchestrationResultSchema,
  loadWeekDashboardIpcResponseSchema,
  loadWeekDashboardRequestSchema,
  loadWeekDashboardResultSchema,
  initializeRecruitingRequestSchema,
  loadRecruitingBoardRequestSchema,
  advanceRecruitingWeekRequestSchema,
  recruitingProspectMutationRequestSchema,
  recruitingPriorityRequestSchema,
  recruitingAttentionRequestSchema,
  recruitingScheduleVisitRequestSchema,
  recruitingCompleteVisitRequestSchema,
  recruitingCommandIpcResponseSchema,
  recruitingCommandResultSchema,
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
  economyCommandIpcResponseSchema,
  economyCommandResultSchema,
  loadProgramsRequestSchema,
  applyInstitutionalActionRequestSchema,
  applyProgramsActionRequestSchema,
  submitBoosterRequestSchema,
  programsCommandIpcResponseSchema,
  programsCommandResultSchema,
  initializeDevelopmentRequestSchema,
  loadDevelopmentRequestSchema,
  setDevelopmentTrainingPlanRequestSchema,
  runDevelopmentCheckpointRequestSchema,
  recordDevelopmentSharedFloorRequestSchema,
  runDevelopmentPeopleCheckpointRequestSchema,
  runDevelopmentRecoveryCheckpointRequestSchema,
  developmentCommandIpcResponseSchema,
  developmentCommandResultSchema,
  initializeCareersRequestSchema,
  loadCareersRequestSchema,
  evaluateTransferRiskRequestSchema,
  applyCareersActionRequestSchema,
  careersCommandIpcResponseSchema,
  careersCommandResultSchema,
  previewSaveRestoreIpcResponseSchema,
  previewSaveRestoreRequestSchema,
  previewSaveRestoreResultSchema,
  restoreLatestSaveBackupIpcResponseSchema,
  restoreLatestSaveBackupRequestSchema,
  restoreLatestSaveBackupResultSchema,
  scanSaveRecoveryIpcResponseSchema,
  scanSaveRecoveryRequestSchema,
  scanSaveRecoveryResultSchema,
  saveGamePlanIpcResponseSchema,
  saveGamePlanRequestSchema,
  saveGamePlanResultSchema,
  resumeLiveGameSessionIpcResponseSchema,
  resumeLiveGameSessionRequestSchema,
  resumeLiveGameSessionResultSchema,
  simulateGameBatchRequestSchema,
  simulateGameBatchIpcResponseSchema,
  simulateGameBatchResultSchema,
  simulateGameIpcResponseSchema,
  simulateGameResultSchema,
  simulateGameRequestSchema,
  simulationProgressSchema,
  startLiveGameSessionIpcResponseSchema,
  startLiveGameSessionRequestSchema,
  startLiveGameSessionResultSchema,
  type StartLiveGameSessionResult,
  type ResumeLiveGameSessionResult,
  updateProgramRotationIpcResponseSchema,
  updateProgramRotationRequestSchema,
  updateProgramRotationResultSchema,
  type CancelSimulationResponse,
  type SimulateGameBatchResult,
  type SimulateGameResult,
  type SimulationProgress,
  type VerifySaveBackupResult,
  verifySaveBackupIpcResponseSchema,
  verifySaveBackupRequestSchema,
  verifySaveBackupResultSchema,
  loadEditorPackAuthorityIpcResponseSchema,
  loadEditorPackAuthorityRequestSchema,
  loadEditorPackAuthorityResultSchema,
  previewEditorPackIpcResponseSchema,
  previewEditorPackRequestSchema,
  previewEditorPackResultSchema,
  decideEditorPackIpcResponseSchema,
  decideEditorPackRequestSchema,
  decideEditorPackResultSchema
} from "@cbb/contracts";
import { contextBridge, ipcRenderer } from "electron";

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

function throwBoundaryError(
  envelope: import("@cbb/contracts").BoundaryErrorEnvelope
): never {
  const safeEnvelope = Object.freeze({
    ...envelope
  });
  throw Object.freeze({
    name: "SimulationBoundaryError" as const,
    message: safeEnvelope.message,
    code: safeEnvelope.code,
    envelope: safeEnvelope
  });
}

function rejectInput(
  input: unknown,
  code: "invalid-request" | "unsupported-version" | "payload-too-large",
  message: string
): never {
  return throwBoundaryError({
    errorVersion: BOUNDARY_ERROR_VERSION,
    contractVersion: CONTRACT_VERSION,
    requestId: requestIdFromInput(input),
    code,
    message,
    retryable: false
  });
}

interface BoundarySchema<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false };
  parse(input: unknown): T;
}

async function invokeDynasty<TRequest, TResult>(
  input: unknown,
  channel: string,
  requestSchema: BoundarySchema<TRequest>,
  responseSchema: BoundarySchema<
    | { ok: true; result: TResult }
    | { ok: false; error: import("@cbb/contracts").BoundaryErrorEnvelope }
  >,
  resultSchema: BoundarySchema<TResult>,
  operationLabel = "Dynasty",
  withinLimit: (input: unknown) => boolean = isBoundaryPayloadWithinLimit
): Promise<TResult> {
  if (!withinLimit(input)) {
    return rejectInput(
      input,
      "payload-too-large",
      `${operationLabel} request exceeded the boundary payload limit`
    );
  }
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) {
    const unsupported =
      typeof input === "object" &&
      input !== null &&
      "contractVersion" in input &&
      input.contractVersion !== CONTRACT_VERSION;
    return rejectInput(
      input,
      unsupported ? "unsupported-version" : "invalid-request",
      unsupported
        ? `${operationLabel} request used an unsupported contract version`
        : `${operationLabel} request did not match the versioned contract`
    );
  }
  const response = responseSchema.parse(
    (await ipcRenderer.invoke(channel, parsed.data)) as unknown
  );
  if (!response.ok) {
    return throwBoundaryError(response.error);
  }
  return resultSchema.parse(response.result);
}

const api = {
  loadEditorPackAuthority(
    input: unknown
  ): Promise<LoadEditorPackAuthorityResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.loadEditorPackAuthority,
      loadEditorPackAuthorityRequestSchema,
      loadEditorPackAuthorityIpcResponseSchema,
      loadEditorPackAuthorityResultSchema,
      "Data pack",
      isEditorPackPayloadWithinLimit
    );
  },
  previewEditorPack(input: unknown): Promise<PreviewEditorPackResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.previewEditorPack,
      previewEditorPackRequestSchema,
      previewEditorPackIpcResponseSchema,
      previewEditorPackResultSchema,
      "Data pack",
      isEditorPackPayloadWithinLimit
    );
  },
  decideEditorPack(input: unknown): Promise<DecideEditorPackResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.decideEditorPack,
      decideEditorPackRequestSchema,
      decideEditorPackIpcResponseSchema,
      decideEditorPackResultSchema,
      "Data pack",
      isEditorPackPayloadWithinLimit
    );
  },
  createDynasty(input: unknown): Promise<CreateDynastyResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.createDynasty,
      createDynastyRequestSchema,
      createDynastyIpcResponseSchema,
      createDynastyResultSchema
    );
  },
  configureDynastyControl(
    input: unknown
  ): Promise<ConfigureDynastyControlResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.configureDynastyControl,
      configureDynastyControlRequestSchema,
      configureDynastyControlIpcResponseSchema,
      configureDynastyControlResultSchema
    );
  },
  loadDynastySummary(input: unknown): Promise<LoadDynastySummaryResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.loadDynastySummary,
      loadDynastySummaryRequestSchema,
      loadDynastySummaryIpcResponseSchema,
      loadDynastySummaryResultSchema
    );
  },
  loadWeekDashboard(input: unknown): Promise<LoadWeekDashboardResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.loadWeekDashboard,
      loadWeekDashboardRequestSchema,
      loadWeekDashboardIpcResponseSchema,
      loadWeekDashboardResultSchema
    );
  },
  loadLeagueSnapshot(input: unknown): Promise<LoadLeagueSnapshotResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.loadLeagueSnapshot,
      loadLeagueSnapshotRequestSchema,
      loadLeagueSnapshotIpcResponseSchema,
      loadLeagueSnapshotResultSchema
    );
  },
  loadLeagueMemoryPage(input: unknown): Promise<LoadLeagueMemoryPageResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.loadLeagueMemoryPage,
      loadLeagueMemoryPageRequestSchema,
      loadLeagueMemoryPageIpcResponseSchema,
      loadLeagueMemoryPageResultSchema
    );
  },
  syncLeagueMemory(input: unknown): Promise<LeagueMemoryCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.syncLeagueMemory,
      syncLeagueMemoryRequestSchema,
      leagueMemoryCommandIpcResponseSchema,
      leagueMemoryCommandResultSchema
    );
  },
  setLeagueMemoryRead(input: unknown): Promise<LeagueMemoryCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.setLeagueMemoryRead,
      setLeagueMemoryReadRequestSchema,
      leagueMemoryCommandIpcResponseSchema,
      leagueMemoryCommandResultSchema
    );
  },
  loadPostseasonHistory(input: unknown): Promise<LoadPostseasonHistoryResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.loadPostseasonHistory,
      loadPostseasonHistoryRequestSchema,
      loadPostseasonHistoryIpcResponseSchema,
      loadPostseasonHistoryResultSchema
    );
  },
  loadPlayerSeasonStatistics(
    input: unknown
  ): Promise<LoadPlayerSeasonStatisticsResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.loadPlayerSeasonStatistics,
      loadPlayerSeasonStatisticsRequestSchema,
      loadPlayerSeasonStatisticsIpcResponseSchema,
      loadPlayerSeasonStatisticsResultSchema,
      "Player statistics"
    );
  },
  listPrograms(input: unknown): Promise<ListProgramsResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.listPrograms,
      listProgramsRequestSchema,
      listProgramsIpcResponseSchema,
      listProgramsResultSchema
    );
  },
  getProgramRoster(input: unknown): Promise<GetProgramRosterResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.getProgramRoster,
      getProgramRosterRequestSchema,
      getProgramRosterIpcResponseSchema,
      getProgramRosterResultSchema
    );
  },
  updateProgramRotation(input: unknown): Promise<UpdateProgramRotationResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.updateProgramRotation,
      updateProgramRotationRequestSchema,
      updateProgramRotationIpcResponseSchema,
      updateProgramRotationResultSchema
    );
  },
  advanceCalendar(input: unknown): Promise<AdvanceCalendarResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.advanceCalendar,
      advanceCalendarRequestSchema,
      advanceCalendarIpcResponseSchema,
      advanceCalendarResultSchema
    );
  },
  loadOrchestration(input: unknown): Promise<LoadOrchestrationResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.loadOrchestration,
      loadOrchestrationRequestSchema,
      loadOrchestrationIpcResponseSchema,
      loadOrchestrationResultSchema,
      "Orchestration"
    );
  },
  initializeRecruiting(input: unknown): Promise<RecruitingCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.initializeRecruiting,
      initializeRecruitingRequestSchema,
      recruitingCommandIpcResponseSchema,
      recruitingCommandResultSchema,
      "Recruiting"
    );
  },
  loadRecruitingBoard(input: unknown): Promise<RecruitingCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.loadRecruitingBoard,
      loadRecruitingBoardRequestSchema,
      recruitingCommandIpcResponseSchema,
      recruitingCommandResultSchema,
      "Recruiting"
    );
  },
  addToRecruitingBoard(input: unknown): Promise<RecruitingCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.addToRecruitingBoard,
      recruitingProspectMutationRequestSchema,
      recruitingCommandIpcResponseSchema,
      recruitingCommandResultSchema,
      "Recruiting"
    );
  },
  removeFromRecruitingBoard(input: unknown): Promise<RecruitingCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.removeFromRecruitingBoard,
      recruitingProspectMutationRequestSchema,
      recruitingCommandIpcResponseSchema,
      recruitingCommandResultSchema,
      "Recruiting"
    );
  },
  setRecruitingPriority(input: unknown): Promise<RecruitingCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.setRecruitingPriority,
      recruitingPriorityRequestSchema,
      recruitingCommandIpcResponseSchema,
      recruitingCommandResultSchema,
      "Recruiting"
    );
  },
  allocateRecruitingAttention(
    input: unknown
  ): Promise<RecruitingCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.allocateRecruitingAttention,
      recruitingAttentionRequestSchema,
      recruitingCommandIpcResponseSchema,
      recruitingCommandResultSchema,
      "Recruiting"
    );
  },
  scoutRecruitingProspect(input: unknown): Promise<RecruitingCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.scoutRecruitingProspect,
      recruitingProspectMutationRequestSchema,
      recruitingCommandIpcResponseSchema,
      recruitingCommandResultSchema,
      "Recruiting"
    );
  },
  scheduleRecruitingVisit(input: unknown): Promise<RecruitingCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.scheduleRecruitingVisit,
      recruitingScheduleVisitRequestSchema,
      recruitingCommandIpcResponseSchema,
      recruitingCommandResultSchema,
      "Recruiting"
    );
  },
  completeRecruitingVisit(input: unknown): Promise<RecruitingCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.completeRecruitingVisit,
      recruitingCompleteVisitRequestSchema,
      recruitingCommandIpcResponseSchema,
      recruitingCommandResultSchema,
      "Recruiting"
    );
  },
  advanceRecruitingWeek(input: unknown): Promise<RecruitingCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.advanceRecruitingWeek,
      advanceRecruitingWeekRequestSchema,
      recruitingCommandIpcResponseSchema,
      recruitingCommandResultSchema,
      "Recruiting"
    );
  },
  requestRecruitingOffer(input: unknown): Promise<RecruitingCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.requestRecruitingOffer,
      recruitingOfferRequestSchema,
      recruitingCommandIpcResponseSchema,
      recruitingCommandResultSchema,
      "Recruiting"
    );
  },
  initializeEconomy(input: unknown): Promise<EconomyCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.initializeEconomy,
      initializeEconomyRequestSchema,
      economyCommandIpcResponseSchema,
      economyCommandResultSchema,
      "Economy"
    );
  },
  loadEconomy(input: unknown): Promise<EconomyCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.loadEconomy,
      loadEconomyRequestSchema,
      economyCommandIpcResponseSchema,
      economyCommandResultSchema,
      "Economy"
    );
  },
  signEconomyAgreement(input: unknown): Promise<EconomyCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.signEconomyAgreement,
      economySignAgreementRequestSchema,
      economyCommandIpcResponseSchema,
      economyCommandResultSchema,
      "Economy"
    );
  },
  payEconomyAgreement(input: unknown): Promise<EconomyCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.payEconomyAgreement,
      economyPayAgreementRequestSchema,
      economyCommandIpcResponseSchema,
      economyCommandResultSchema,
      "Economy"
    );
  },
  signEconomyEndorsement(input: unknown): Promise<EconomyCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.signEconomyEndorsement,
      economySignEndorsementRequestSchema,
      economyCommandIpcResponseSchema,
      economyCommandResultSchema,
      "Economy"
    );
  },
  advanceEconomyMarket(input: unknown): Promise<EconomyCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.advanceEconomyMarket,
      economyAdvanceMarketRequestSchema,
      economyCommandIpcResponseSchema,
      economyCommandResultSchema,
      "Economy"
    );
  },
  completeEconomyTransfer(input: unknown): Promise<EconomyCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.completeEconomyTransfer,
      economyCompleteTransferRequestSchema,
      economyCommandIpcResponseSchema,
      economyCommandResultSchema,
      "Economy"
    );
  },
  cutEconomyPlayer(input: unknown): Promise<EconomyCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.cutEconomyPlayer,
      economyAgreementMutationRequestSchema,
      economyCommandIpcResponseSchema,
      economyCommandResultSchema,
      "Economy"
    );
  },
  recordEconomyCoachDeparture(input: unknown): Promise<EconomyCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.recordEconomyCoachDeparture,
      economyCoachDepartureRequestSchema,
      economyCommandIpcResponseSchema,
      economyCommandResultSchema,
      "Economy"
    );
  },
  advanceEconomySeason(input: unknown): Promise<EconomyCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.advanceEconomySeason,
      economyAdvanceSeasonRequestSchema,
      economyCommandIpcResponseSchema,
      economyCommandResultSchema,
      "Economy"
    );
  },
  quoteEconomyBuyout(input: unknown): Promise<EconomyCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.quoteEconomyBuyout,
      economyQuoteBuyoutRequestSchema,
      economyCommandIpcResponseSchema,
      economyCommandResultSchema,
      "Economy"
    );
  },
  loadPrograms(input: unknown): Promise<ProgramsCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.loadPrograms,
      loadProgramsRequestSchema,
      programsCommandIpcResponseSchema,
      programsCommandResultSchema,
      "Programs"
    );
  },
  submitBoosterRequest(input: unknown): Promise<ProgramsCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.submitBoosterRequest,
      submitBoosterRequestSchema,
      programsCommandIpcResponseSchema,
      programsCommandResultSchema,
      "Programs"
    );
  },
  applyProgramsAction(input: unknown): Promise<ProgramsCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.applyProgramsAction,
      applyProgramsActionRequestSchema,
      programsCommandIpcResponseSchema,
      programsCommandResultSchema,
      "Programs"
    );
  },
  applyInstitutionalAction(input: unknown): Promise<ProgramsCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.applyInstitutionalAction,
      applyInstitutionalActionRequestSchema,
      programsCommandIpcResponseSchema,
      programsCommandResultSchema,
      "Programs"
    );
  },
  initializeDevelopment(input: unknown): Promise<DevelopmentCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.initializeDevelopment,
      initializeDevelopmentRequestSchema,
      developmentCommandIpcResponseSchema,
      developmentCommandResultSchema,
      "Development"
    );
  },
  loadDevelopment(input: unknown): Promise<DevelopmentCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.loadDevelopment,
      loadDevelopmentRequestSchema,
      developmentCommandIpcResponseSchema,
      developmentCommandResultSchema,
      "Development"
    );
  },
  setDevelopmentTrainingPlan(
    input: unknown
  ): Promise<DevelopmentCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.setDevelopmentTrainingPlan,
      setDevelopmentTrainingPlanRequestSchema,
      developmentCommandIpcResponseSchema,
      developmentCommandResultSchema,
      "Development"
    );
  },
  runDevelopmentCheckpoint(input: unknown): Promise<DevelopmentCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.runDevelopmentCheckpoint,
      runDevelopmentCheckpointRequestSchema,
      developmentCommandIpcResponseSchema,
      developmentCommandResultSchema,
      "Development"
    );
  },
  recordDevelopmentSharedFloor(
    input: unknown
  ): Promise<DevelopmentCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.recordDevelopmentSharedFloor,
      recordDevelopmentSharedFloorRequestSchema,
      developmentCommandIpcResponseSchema,
      developmentCommandResultSchema,
      "Development"
    );
  },
  runDevelopmentPeopleCheckpoint(
    input: unknown
  ): Promise<DevelopmentCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.runDevelopmentPeopleCheckpoint,
      runDevelopmentPeopleCheckpointRequestSchema,
      developmentCommandIpcResponseSchema,
      developmentCommandResultSchema,
      "Development"
    );
  },
  runDevelopmentRecoveryCheckpoint(
    input: unknown
  ): Promise<DevelopmentCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.runDevelopmentRecoveryCheckpoint,
      runDevelopmentRecoveryCheckpointRequestSchema,
      developmentCommandIpcResponseSchema,
      developmentCommandResultSchema,
      "Development"
    );
  },
  initializeCareers(input: unknown): Promise<CareersCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.initializeCareers,
      initializeCareersRequestSchema,
      careersCommandIpcResponseSchema,
      careersCommandResultSchema,
      "Careers"
    );
  },
  loadCareers(input: unknown): Promise<CareersCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.loadCareers,
      loadCareersRequestSchema,
      careersCommandIpcResponseSchema,
      careersCommandResultSchema,
      "Careers"
    );
  },
  evaluateTransferRisk(input: unknown): Promise<CareersCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.evaluateTransferRisk,
      evaluateTransferRiskRequestSchema,
      careersCommandIpcResponseSchema,
      careersCommandResultSchema,
      "Careers"
    );
  },
  applyCareersAction(input: unknown): Promise<CareersCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.applyCareersAction,
      applyCareersActionRequestSchema,
      careersCommandIpcResponseSchema,
      careersCommandResultSchema,
      "Careers"
    );
  },
  startLiveGameSession(input: unknown): Promise<StartLiveGameSessionResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.startLiveGameSession,
      startLiveGameSessionRequestSchema,
      startLiveGameSessionIpcResponseSchema,
      startLiveGameSessionResultSchema
    );
  },
  resumeLiveGameSession(input: unknown): Promise<ResumeLiveGameSessionResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.resumeLiveGameSession,
      resumeLiveGameSessionRequestSchema,
      resumeLiveGameSessionIpcResponseSchema,
      resumeLiveGameSessionResultSchema
    );
  },
  loadGamePlan(input: unknown): Promise<LoadGamePlanResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.loadGamePlan,
      loadGamePlanRequestSchema,
      loadGamePlanIpcResponseSchema,
      loadGamePlanResultSchema
    );
  },
  saveGamePlan(input: unknown): Promise<SaveGamePlanResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.saveGamePlan,
      saveGamePlanRequestSchema,
      saveGamePlanIpcResponseSchema,
      saveGamePlanResultSchema
    );
  },
  advanceLiveGameSession(
    input: unknown
  ): Promise<AdvanceLiveGameSessionResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.advanceLiveGameSession,
      advanceLiveGameSessionRequestSchema,
      advanceLiveGameSessionIpcResponseSchema,
      advanceLiveGameSessionResultSchema
    );
  },
  applyLiveGameCommand(input: unknown): Promise<ApplyLiveGameCommandResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.applyLiveGameCommand,
      applyLiveGameCommandRequestSchema,
      applyLiveGameCommandIpcResponseSchema,
      applyLiveGameCommandResultSchema
    );
  },
  closeLiveGameSession(input: unknown): Promise<CloseLiveGameSessionResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.closeLiveGameSession,
      closeLiveGameSessionRequestSchema,
      closeLiveGameSessionIpcResponseSchema,
      closeLiveGameSessionResultSchema
    );
  },
  finishLiveGameSession(input: unknown): Promise<FinishLiveGameSessionResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.finishLiveGameSession,
      finishLiveGameSessionRequestSchema,
      finishLiveGameSessionIpcResponseSchema,
      finishLiveGameSessionResultSchema
    );
  },
  getGameAnalytics(input: unknown): Promise<GetGameAnalyticsResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.getGameAnalytics,
      getGameAnalyticsRequestSchema,
      getGameAnalyticsIpcResponseSchema,
      getGameAnalyticsResultSchema
    );
  },
  createSaveBackup(input: unknown): Promise<CreateSaveBackupResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.createSaveBackup,
      createSaveBackupRequestSchema,
      createSaveBackupIpcResponseSchema,
      createSaveBackupResultSchema,
      "Save backup"
    );
  },
  listSaveBackups(input: unknown): Promise<ListSaveBackupsResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.listSaveBackups,
      listSaveBackupsRequestSchema,
      listSaveBackupsIpcResponseSchema,
      listSaveBackupsResultSchema,
      "Save backup"
    );
  },
  verifySaveBackup(input: unknown): Promise<VerifySaveBackupResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.verifySaveBackup,
      verifySaveBackupRequestSchema,
      verifySaveBackupIpcResponseSchema,
      verifySaveBackupResultSchema,
      "Save backup"
    );
  },
  previewSaveRestore(input: unknown): Promise<PreviewSaveRestoreResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.previewSaveRestore,
      previewSaveRestoreRequestSchema,
      previewSaveRestoreIpcResponseSchema,
      previewSaveRestoreResultSchema,
      "Save backup"
    );
  },
  restoreLatestSaveBackup(
    input: unknown
  ): Promise<RestoreLatestSaveBackupResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.restoreLatestSaveBackup,
      restoreLatestSaveBackupRequestSchema,
      restoreLatestSaveBackupIpcResponseSchema,
      restoreLatestSaveBackupResultSchema,
      "Save backup"
    );
  },
  scanSaveRecovery(input: unknown): Promise<ScanSaveRecoveryResult> {
    return invokeDynasty(
      input,
      IPC_CHANNELS.scanSaveRecovery,
      scanSaveRecoveryRequestSchema,
      scanSaveRecoveryIpcResponseSchema,
      scanSaveRecoveryResultSchema,
      "Save backup"
    );
  },
  async simulateGame(input: unknown): Promise<SimulateGameResult> {
    if (!isBoundaryPayloadWithinLimit(input)) {
      return rejectInput(
        input,
        "payload-too-large",
        "Simulation request exceeded the boundary payload limit"
      );
    }
    const parsed = simulateGameRequestSchema.safeParse(input);
    if (!parsed.success) {
      const unsupported =
        typeof input === "object" &&
        input !== null &&
        "contractVersion" in input &&
        input.contractVersion !== CONTRACT_VERSION;
      return rejectInput(
        input,
        unsupported ? "unsupported-version" : "invalid-request",
        unsupported
          ? "Simulation request used an unsupported contract version"
          : "Simulation request did not match the versioned contract"
      );
    }
    const request = parsed.data;
    const response = simulateGameIpcResponseSchema.parse(
      (await ipcRenderer.invoke(IPC_CHANNELS.simulateGame, request)) as unknown
    );
    if (!response.ok) {
      return throwBoundaryError(response.error);
    }
    return simulateGameResultSchema.parse(response.result);
  },
  async simulateGameBatch(input: unknown): Promise<SimulateGameBatchResult> {
    if (!isBoundaryPayloadWithinLimit(input)) {
      return rejectInput(
        input,
        "payload-too-large",
        "Simulation request exceeded the boundary payload limit"
      );
    }
    const parsed = simulateGameBatchRequestSchema.safeParse(input);
    if (!parsed.success) {
      const unsupported =
        typeof input === "object" &&
        input !== null &&
        "contractVersion" in input &&
        input.contractVersion !== CONTRACT_VERSION;
      return rejectInput(
        input,
        unsupported ? "unsupported-version" : "invalid-request",
        unsupported
          ? "Simulation request used an unsupported contract version"
          : "Simulation request did not match the versioned contract"
      );
    }
    const request = parsed.data;
    const response = simulateGameBatchIpcResponseSchema.parse(
      (await ipcRenderer.invoke(
        IPC_CHANNELS.simulateGameBatch,
        request
      )) as unknown
    );
    if (!response.ok) {
      return throwBoundaryError(response.error);
    }
    return simulateGameBatchResultSchema.parse(response.result);
  },
  async cancelSimulation(input: unknown): Promise<CancelSimulationResponse> {
    if (!isBoundaryPayloadWithinLimit(input)) {
      return rejectInput(
        input,
        "payload-too-large",
        "Cancellation request exceeded the boundary payload limit"
      );
    }
    const parsed = cancelSimulationRequestSchema.safeParse(input);
    if (!parsed.success) {
      const unsupported =
        typeof input === "object" &&
        input !== null &&
        "contractVersion" in input &&
        input.contractVersion !== CONTRACT_VERSION;
      return rejectInput(
        input,
        unsupported ? "unsupported-version" : "invalid-request",
        unsupported
          ? "Cancellation request used an unsupported contract version"
          : "Cancellation request did not match the versioned contract"
      );
    }
    const request = parsed.data;
    const response = cancelSimulationIpcResponseSchema.parse(
      (await ipcRenderer.invoke(
        IPC_CHANNELS.cancelSimulation,
        request
      )) as unknown
    );
    if (!response.ok) {
      return throwBoundaryError(response.error);
    }
    return cancelSimulationResponseSchema.parse(response.result);
  },
  onSimulationProgress(
    listener: (progress: SimulationProgress) => void
  ): () => void {
    const handler = (
      _event: Electron.IpcRendererEvent,
      input: unknown
    ): void => {
      const progress = simulationProgressSchema.safeParse(input);
      if (progress.success) {
        listener(progress.data);
      }
    };

    ipcRenderer.on(IPC_CHANNELS.simulationProgress, handler);
    return () =>
      ipcRenderer.removeListener(IPC_CHANNELS.simulationProgress, handler);
  }
};

contextBridge.exposeInMainWorld("cbb", Object.freeze(api));
