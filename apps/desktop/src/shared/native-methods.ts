type NativeDomain =
  | "careers"
  | "development"
  | "dynasty"
  | "economy"
  | "editor"
  | "live"
  | "programs"
  | "recruiting"
  | "statistics"
  | "storage";

interface MethodSpec {
  domain: NativeDomain;
  kind: string;
}

export const METHODS = {
  loadEditorPackAuthority: {
    domain: "editor",
    kind: "load-editor-pack-authority"
  },
  previewEditorPack: { domain: "editor", kind: "preview-editor-pack" },
  decideEditorPack: { domain: "editor", kind: "decide-editor-pack" },
  createDynasty: { domain: "dynasty", kind: "create-dynasty" },
  configureDynastyControl: {
    domain: "dynasty",
    kind: "configure-dynasty-control"
  },
  loadDynastySummary: {
    domain: "dynasty",
    kind: "load-dynasty-summary"
  },
  loadWeekDashboard: { domain: "dynasty", kind: "load-week-dashboard" },
  loadLeagueSnapshot: { domain: "dynasty", kind: "load-league-snapshot" },
  syncLeagueMemory: { domain: "dynasty", kind: "sync-league-memory" },
  loadLeagueMemoryPage: {
    domain: "dynasty",
    kind: "load-league-memory-page"
  },
  setLeagueMemoryRead: {
    domain: "dynasty",
    kind: "set-league-memory-read"
  },
  loadPostseasonHistory: {
    domain: "dynasty",
    kind: "load-postseason-history"
  },
  loadPlayerSeasonStatistics: {
    domain: "statistics",
    kind: "load-player-season-statistics"
  },
  listPrograms: { domain: "dynasty", kind: "list-programs" },
  getProgramRoster: { domain: "dynasty", kind: "get-program-roster" },
  updateProgramRotation: {
    domain: "dynasty",
    kind: "update-program-rotation"
  },
  advanceCalendar: { domain: "dynasty", kind: "advance-calendar" },
  loadOrchestration: { domain: "dynasty", kind: "load-orchestration" },
  initializeRecruiting: {
    domain: "recruiting",
    kind: "initialize-recruiting"
  },
  loadRecruitingBoard: {
    domain: "recruiting",
    kind: "load-recruiting-board"
  },
  addToRecruitingBoard: { domain: "recruiting", kind: "add-to-board" },
  removeFromRecruitingBoard: {
    domain: "recruiting",
    kind: "remove-from-board"
  },
  setRecruitingPriority: {
    domain: "recruiting",
    kind: "set-board-priority"
  },
  allocateRecruitingAttention: {
    domain: "recruiting",
    kind: "allocate-attention"
  },
  scoutRecruitingProspect: {
    domain: "recruiting",
    kind: "scout-prospect"
  },
  scheduleRecruitingVisit: {
    domain: "recruiting",
    kind: "schedule-visit"
  },
  completeRecruitingVisit: {
    domain: "recruiting",
    kind: "complete-visit"
  },
  advanceRecruitingWeek: {
    domain: "recruiting",
    kind: "advance-recruiting-week"
  },
  requestRecruitingOffer: { domain: "recruiting", kind: "request-offer" },
  initializeEconomy: { domain: "economy", kind: "initialize-economy" },
  loadEconomy: { domain: "economy", kind: "load-economy" },
  signEconomyAgreement: { domain: "economy", kind: "sign-agreement" },
  payEconomyAgreement: { domain: "economy", kind: "pay-agreement-year" },
  signEconomyEndorsement: { domain: "economy", kind: "sign-endorsement" },
  advanceEconomyMarket: {
    domain: "economy",
    kind: "advance-endorsement-market"
  },
  completeEconomyTransfer: { domain: "economy", kind: "complete-transfer" },
  cutEconomyPlayer: { domain: "economy", kind: "cut-player" },
  recordEconomyCoachDeparture: {
    domain: "economy",
    kind: "record-coach-departure"
  },
  advanceEconomySeason: {
    domain: "economy",
    kind: "advance-economy-season"
  },
  quoteEconomyBuyout: { domain: "economy", kind: "quote-buyout" },
  loadPrograms: { domain: "programs", kind: "load-programs" },
  submitBoosterRequest: {
    domain: "programs",
    kind: "submit-booster-request"
  },
  applyProgramsAction: {
    domain: "programs",
    kind: "apply-programs-action"
  },
  applyInstitutionalAction: {
    domain: "programs",
    kind: "apply-institutional-action"
  },
  initializeDevelopment: {
    domain: "development",
    kind: "initialize-development"
  },
  loadDevelopment: { domain: "development", kind: "load-development" },
  setDevelopmentTrainingPlan: {
    domain: "development",
    kind: "set-training-plan"
  },
  runDevelopmentCheckpoint: {
    domain: "development",
    kind: "run-development-checkpoint"
  },
  recordDevelopmentSharedFloor: {
    domain: "development",
    kind: "record-shared-floor"
  },
  runDevelopmentPeopleCheckpoint: {
    domain: "development",
    kind: "run-people-checkpoint"
  },
  runDevelopmentRecoveryCheckpoint: {
    domain: "development",
    kind: "run-recovery-checkpoint"
  },
  initializeCareers: { domain: "careers", kind: "initialize-careers" },
  loadCareers: { domain: "careers", kind: "load-careers" },
  evaluateTransferRisk: {
    domain: "careers",
    kind: "evaluate-transfer-risk"
  },
  applyCareersAction: { domain: "careers", kind: "apply-careers-action" },
  loadGamePlan: { domain: "live", kind: "load-game-plan" },
  saveGamePlan: { domain: "live", kind: "save-game-plan" },
  startLiveGameSession: {
    domain: "live",
    kind: "start-live-game-session"
  },
  resumeLiveGameSession: {
    domain: "live",
    kind: "resume-live-game-session"
  },
  advanceLiveGameSession: {
    domain: "live",
    kind: "advance-live-game-session"
  },
  applyLiveGameCommand: {
    domain: "live",
    kind: "apply-live-game-command"
  },
  closeLiveGameSession: {
    domain: "live",
    kind: "close-live-game-session"
  },
  finishLiveGameSession: {
    domain: "live",
    kind: "finish-live-game-session"
  },
  getGameAnalytics: { domain: "live", kind: "get-game-analytics" },
  createSaveBackup: { domain: "storage", kind: "create-save-backup" },
  listSaveBackups: { domain: "storage", kind: "list-save-backups" },
  verifySaveBackup: { domain: "storage", kind: "verify-save-backup" },
  previewSaveRestore: { domain: "storage", kind: "preview-save-restore" },
  restoreLatestSaveBackup: {
    domain: "storage",
    kind: "restore-latest-save-backup"
  },
  scanSaveRecovery: { domain: "storage", kind: "scan-save-recovery" }
} as const satisfies Record<string, MethodSpec>;
