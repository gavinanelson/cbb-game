import type {
  AdvanceCalendarRequest,
  AdvanceCalendarResult,
  AdvanceLiveGameSessionRequest,
  AdvanceLiveGameSessionResult,
  ApplyLiveGameCommandRequest,
  ApplyLiveGameCommandResult,
  CancelSimulationRequest,
  CancelSimulationResponse,
  CloseLiveGameSessionRequest,
  CloseLiveGameSessionResult,
  ConfigureDynastyControlRequest,
  ConfigureDynastyControlResult,
  CreateSaveBackupRequest,
  CreateSaveBackupResult,
  CreateDynastyRequest,
  CreateDynastyResult,
  DecideEditorPackRequest,
  DecideEditorPackResult,
  FinishLiveGameSessionRequest,
  FinishLiveGameSessionResult,
  GetGameAnalyticsRequest,
  GetGameAnalyticsResult,
  GetProgramRosterRequest,
  GetProgramRosterResult,
  ListSaveBackupsRequest,
  ListSaveBackupsResult,
  LoadGamePlanRequest,
  LoadGamePlanResult,
  ListProgramsRequest,
  ListProgramsResult,
  LoadDynastySummaryRequest,
  LoadDynastySummaryResult,
  LoadEditorPackAuthorityRequest,
  LoadEditorPackAuthorityResult,
  LoadLeagueSnapshotRequest,
  LoadLeagueSnapshotResult,
  LoadLeagueMemoryPageRequest,
  LoadLeagueMemoryPageResult,
  LeagueMemoryCommandResult,
  SetLeagueMemoryReadRequest,
  SyncLeagueMemoryRequest,
  LoadPostseasonHistoryRequest,
  LoadPostseasonHistoryResult,
  LoadPlayerSeasonStatisticsRequest,
  LoadPlayerSeasonStatisticsResult,
  LoadOrchestrationRequest,
  LoadOrchestrationResult,
  LoadWeekDashboardRequest,
  LoadWeekDashboardResult,
  PreviewSaveRestoreRequest,
  PreviewSaveRestoreResult,
  PreviewEditorPackRequest,
  PreviewEditorPackResult,
  InitializeRecruitingRequest,
  LoadRecruitingBoardRequest,
  AdvanceRecruitingWeekRequest,
  RecruitingAttentionRequest,
  RecruitingCommandResult,
  RecruitingCompleteVisitRequest,
  RecruitingPriorityRequest,
  RecruitingProspectMutationRequest,
  RecruitingOfferRequest,
  RecruitingScheduleVisitRequest,
  EconomyCommandResult,
  InitializeEconomyRequest,
  LoadEconomyRequest,
  EconomySignAgreementRequest,
  EconomyPayAgreementRequest,
  EconomySignEndorsementRequest,
  EconomyAdvanceMarketRequest,
  EconomyCompleteTransferRequest,
  EconomyAgreementMutationRequest,
  EconomyCoachDepartureRequest,
  EconomyAdvanceSeasonRequest,
  EconomyQuoteBuyoutRequest,
  ProgramsCommandResult,
  ApplyInstitutionalActionRequest,
  ApplyProgramsActionRequest,
  LoadProgramsRequest,
  SubmitBoosterRequest,
  DevelopmentCommandResult,
  InitializeDevelopmentRequest,
  LoadDevelopmentRequest,
  SetDevelopmentTrainingPlanRequest,
  RunDevelopmentCheckpointRequest,
  RecordDevelopmentSharedFloorRequest,
  RunDevelopmentPeopleCheckpointRequest,
  RunDevelopmentRecoveryCheckpointRequest,
  CareersCommandResult,
  InitializeCareersRequest,
  LoadCareersRequest,
  EvaluateTransferRiskRequest,
  ApplyCareersActionRequest,
  RestoreLatestSaveBackupRequest,
  ResumeLiveGameSessionRequest,
  ResumeLiveGameSessionResult,
  RestoreLatestSaveBackupResult,
  SaveGamePlanRequest,
  SaveGamePlanResult,
  ScanSaveRecoveryRequest,
  ScanSaveRecoveryResult,
  SimulateGameBatchRequest,
  SimulateGameBatchResult,
  SimulateGameRequest,
  SimulateGameResult,
  SimulationProgress,
  StartLiveGameSessionRequest,
  StartLiveGameSessionResult,
  UpdateProgramRotationRequest,
  UpdateProgramRotationResult,
  VerifySaveBackupRequest,
  VerifySaveBackupResult
} from "@cbb/contracts";

declare global {
  interface Window {
    readonly cbb?: {
      loadEditorPackAuthority(
        request: LoadEditorPackAuthorityRequest
      ): Promise<LoadEditorPackAuthorityResult>;
      previewEditorPack(
        request: PreviewEditorPackRequest
      ): Promise<PreviewEditorPackResult>;
      decideEditorPack(
        request: DecideEditorPackRequest
      ): Promise<DecideEditorPackResult>;
      createDynasty(
        request: CreateDynastyRequest
      ): Promise<CreateDynastyResult>;
      configureDynastyControl(
        request: ConfigureDynastyControlRequest
      ): Promise<ConfigureDynastyControlResult>;
      loadDynastySummary(
        request: LoadDynastySummaryRequest
      ): Promise<LoadDynastySummaryResult>;
      loadWeekDashboard(
        request: LoadWeekDashboardRequest
      ): Promise<LoadWeekDashboardResult>;
      loadLeagueSnapshot(
        request: LoadLeagueSnapshotRequest
      ): Promise<LoadLeagueSnapshotResult>;
      syncLeagueMemory?(
        request: SyncLeagueMemoryRequest
      ): Promise<LeagueMemoryCommandResult>;
      loadLeagueMemoryPage?(
        request: LoadLeagueMemoryPageRequest
      ): Promise<LoadLeagueMemoryPageResult>;
      setLeagueMemoryRead?(
        request: SetLeagueMemoryReadRequest
      ): Promise<LeagueMemoryCommandResult>;
      loadPostseasonHistory(
        request: LoadPostseasonHistoryRequest
      ): Promise<LoadPostseasonHistoryResult>;
      loadPlayerSeasonStatistics(
        request: LoadPlayerSeasonStatisticsRequest
      ): Promise<LoadPlayerSeasonStatisticsResult>;
      listPrograms(request: ListProgramsRequest): Promise<ListProgramsResult>;
      getProgramRoster(
        request: GetProgramRosterRequest
      ): Promise<GetProgramRosterResult>;
      updateProgramRotation(
        request: UpdateProgramRotationRequest
      ): Promise<UpdateProgramRotationResult>;
      advanceCalendar(
        request: AdvanceCalendarRequest
      ): Promise<AdvanceCalendarResult>;
      loadOrchestration(
        request: LoadOrchestrationRequest
      ): Promise<LoadOrchestrationResult>;
      initializeRecruiting(
        request: InitializeRecruitingRequest
      ): Promise<RecruitingCommandResult>;
      loadRecruitingBoard(
        request: LoadRecruitingBoardRequest
      ): Promise<RecruitingCommandResult>;
      addToRecruitingBoard(
        request: RecruitingProspectMutationRequest
      ): Promise<RecruitingCommandResult>;
      removeFromRecruitingBoard(
        request: RecruitingProspectMutationRequest
      ): Promise<RecruitingCommandResult>;
      setRecruitingPriority(
        request: RecruitingPriorityRequest
      ): Promise<RecruitingCommandResult>;
      allocateRecruitingAttention(
        request: RecruitingAttentionRequest
      ): Promise<RecruitingCommandResult>;
      scoutRecruitingProspect(
        request: RecruitingProspectMutationRequest
      ): Promise<RecruitingCommandResult>;
      scheduleRecruitingVisit(
        request: RecruitingScheduleVisitRequest
      ): Promise<RecruitingCommandResult>;
      completeRecruitingVisit(
        request: RecruitingCompleteVisitRequest
      ): Promise<RecruitingCommandResult>;
      advanceRecruitingWeek(
        request: AdvanceRecruitingWeekRequest
      ): Promise<RecruitingCommandResult>;
      requestRecruitingOffer(
        request: RecruitingOfferRequest
      ): Promise<RecruitingCommandResult>;
      initializeEconomy(
        request: InitializeEconomyRequest
      ): Promise<EconomyCommandResult>;
      loadEconomy(request: LoadEconomyRequest): Promise<EconomyCommandResult>;
      signEconomyAgreement(
        request: EconomySignAgreementRequest
      ): Promise<EconomyCommandResult>;
      payEconomyAgreement(
        request: EconomyPayAgreementRequest
      ): Promise<EconomyCommandResult>;
      signEconomyEndorsement(
        request: EconomySignEndorsementRequest
      ): Promise<EconomyCommandResult>;
      advanceEconomyMarket(
        request: EconomyAdvanceMarketRequest
      ): Promise<EconomyCommandResult>;
      completeEconomyTransfer(
        request: EconomyCompleteTransferRequest
      ): Promise<EconomyCommandResult>;
      cutEconomyPlayer(
        request: EconomyAgreementMutationRequest
      ): Promise<EconomyCommandResult>;
      recordEconomyCoachDeparture(
        request: EconomyCoachDepartureRequest
      ): Promise<EconomyCommandResult>;
      advanceEconomySeason(
        request: EconomyAdvanceSeasonRequest
      ): Promise<EconomyCommandResult>;
      quoteEconomyBuyout(
        request: EconomyQuoteBuyoutRequest
      ): Promise<EconomyCommandResult>;
      loadPrograms(
        request: LoadProgramsRequest
      ): Promise<ProgramsCommandResult>;
      submitBoosterRequest(
        request: SubmitBoosterRequest
      ): Promise<ProgramsCommandResult>;
      applyProgramsAction(
        request: ApplyProgramsActionRequest
      ): Promise<ProgramsCommandResult>;
      applyInstitutionalAction(
        request: ApplyInstitutionalActionRequest
      ): Promise<ProgramsCommandResult>;
      initializeDevelopment(
        request: InitializeDevelopmentRequest
      ): Promise<DevelopmentCommandResult>;
      loadDevelopment(
        request: LoadDevelopmentRequest
      ): Promise<DevelopmentCommandResult>;
      setDevelopmentTrainingPlan(
        request: SetDevelopmentTrainingPlanRequest
      ): Promise<DevelopmentCommandResult>;
      runDevelopmentCheckpoint(
        request: RunDevelopmentCheckpointRequest
      ): Promise<DevelopmentCommandResult>;
      recordDevelopmentSharedFloor(
        request: RecordDevelopmentSharedFloorRequest
      ): Promise<DevelopmentCommandResult>;
      runDevelopmentPeopleCheckpoint(
        request: RunDevelopmentPeopleCheckpointRequest
      ): Promise<DevelopmentCommandResult>;
      runDevelopmentRecoveryCheckpoint(
        request: RunDevelopmentRecoveryCheckpointRequest
      ): Promise<DevelopmentCommandResult>;
      initializeCareers(
        request: InitializeCareersRequest
      ): Promise<CareersCommandResult>;
      loadCareers(request: LoadCareersRequest): Promise<CareersCommandResult>;
      evaluateTransferRisk(
        request: EvaluateTransferRiskRequest
      ): Promise<CareersCommandResult>;
      applyCareersAction(
        request: ApplyCareersActionRequest
      ): Promise<CareersCommandResult>;
      loadGamePlan(request: LoadGamePlanRequest): Promise<LoadGamePlanResult>;
      saveGamePlan(request: SaveGamePlanRequest): Promise<SaveGamePlanResult>;
      startLiveGameSession(
        request: StartLiveGameSessionRequest
      ): Promise<StartLiveGameSessionResult>;
      resumeLiveGameSession(
        request: ResumeLiveGameSessionRequest
      ): Promise<ResumeLiveGameSessionResult>;
      advanceLiveGameSession(
        request: AdvanceLiveGameSessionRequest
      ): Promise<AdvanceLiveGameSessionResult>;
      applyLiveGameCommand(
        request: ApplyLiveGameCommandRequest
      ): Promise<ApplyLiveGameCommandResult>;
      closeLiveGameSession(
        request: CloseLiveGameSessionRequest
      ): Promise<CloseLiveGameSessionResult>;
      finishLiveGameSession(
        request: FinishLiveGameSessionRequest
      ): Promise<FinishLiveGameSessionResult>;
      getGameAnalytics(
        request: GetGameAnalyticsRequest
      ): Promise<GetGameAnalyticsResult>;
      createSaveBackup(
        request: CreateSaveBackupRequest
      ): Promise<CreateSaveBackupResult>;
      listSaveBackups(
        request: ListSaveBackupsRequest
      ): Promise<ListSaveBackupsResult>;
      verifySaveBackup(
        request: VerifySaveBackupRequest
      ): Promise<VerifySaveBackupResult>;
      previewSaveRestore(
        request: PreviewSaveRestoreRequest
      ): Promise<PreviewSaveRestoreResult>;
      restoreLatestSaveBackup(
        request: RestoreLatestSaveBackupRequest
      ): Promise<RestoreLatestSaveBackupResult>;
      scanSaveRecovery(
        request: ScanSaveRecoveryRequest
      ): Promise<ScanSaveRecoveryResult>;
      simulateGame(request: SimulateGameRequest): Promise<SimulateGameResult>;
      simulateGameBatch(
        request: SimulateGameBatchRequest
      ): Promise<SimulateGameBatchResult>;
      cancelSimulation(
        request: CancelSimulationRequest
      ): Promise<CancelSimulationResponse>;
      onSimulationProgress(
        listener: (progress: SimulationProgress) => void
      ): () => void;
    };
  }
}

export {};
