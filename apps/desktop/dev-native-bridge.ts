import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin, ViteDevServer } from "vite";

const API_PATH = "/__cbb-preview-api";
const MAX_REQUEST_BYTES = 12 * 1024 * 1024;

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

interface NativeBindings {
  executeCareersCommand?(
    inputJson: string,
    databasePath: string
  ): Promise<string>;
  executeDevelopmentCommand?(
    inputJson: string,
    databasePath: string
  ): Promise<string>;
  executeDynastyCommand?(
    inputJson: string,
    databasePath: string
  ): Promise<string>;
  executeEconomyCommand?(
    inputJson: string,
    databasePath: string
  ): Promise<string>;
  executeEditorPackCommand?(
    inputJson: string,
    databasePath: string
  ): Promise<string>;
  executeProgramsCommand?(
    inputJson: string,
    databasePath: string
  ): Promise<string>;
  executeLiveGameCommand?(
    inputJson: string,
    databasePath: string
  ): Promise<string>;
  executeRecruitingCommand?(
    inputJson: string,
    databasePath: string
  ): Promise<string>;
  executePlayerStatisticsCommand?(
    inputJson: string,
    databasePath: string
  ): Promise<string>;
  executeStorageCommand?(
    inputJson: string,
    applicationRoot: string,
    databasePath: string
  ): Promise<string>;
  simulateGameAndPersist?(
    inputJson: string,
    databasePath: string
  ): Promise<string>;
}

const METHODS = {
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

interface PreviewRequest {
  method: string;
  request: unknown;
}

function sendJson(
  response: ServerResponse,
  status: number,
  body: unknown
): void {
  response.statusCode = status;
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.end(JSON.stringify(body));
}

async function readJson(request: IncomingMessage): Promise<PreviewRequest> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_REQUEST_BYTES) {
      throw new RangeError("Preview API request exceeded 12 MiB");
    }
    chunks.push(buffer);
  }
  const decoded = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  if (
    typeof decoded !== "object" ||
    decoded === null ||
    !("method" in decoded) ||
    typeof decoded.method !== "string" ||
    !("request" in decoded)
  ) {
    throw new TypeError("Preview API request is malformed");
  }
  return { method: decoded.method, request: decoded.request };
}

function unwrapNativeOutcome(payload: string): unknown {
  const decoded = JSON.parse(payload) as unknown;
  if (
    typeof decoded !== "object" ||
    decoded === null ||
    !("ok" in decoded) ||
    typeof decoded.ok !== "boolean"
  ) {
    throw new TypeError("Native preview response is malformed");
  }
  if (decoded.ok) {
    if (!("result" in decoded)) {
      throw new TypeError("Native preview response omitted its result");
    }
    return decoded.result;
  }

  const code =
    "code" in decoded && typeof decoded.code === "string"
      ? decoded.code
      : "error" in decoded &&
          typeof decoded.error === "object" &&
          decoded.error !== null &&
          "code" in decoded.error &&
          typeof decoded.error.code === "string"
        ? decoded.error.code
        : "native-failure";
  const nestedMessage =
    "error" in decoded &&
    typeof decoded.error === "object" &&
    decoded.error !== null &&
    "message" in decoded.error &&
    typeof decoded.error.message === "string"
      ? decoded.error.message
      : undefined;
  const message =
    nestedMessage ??
    ("message" in decoded && typeof decoded.message === "string"
      ? decoded.message
      : "The native simulation rejected this operation");
  const error = new Error(message);
  Object.assign(error, { code });
  throw error;
}

export function developmentNativeBridgePlugin(): Plugin {
  const require = createRequire(import.meta.url);
  const applicationRoot = resolve(".cbb-preview");
  const databasePath = resolve(applicationRoot, "cbb-dynasty-preview.sqlite");
  let bindings: NativeBindings | undefined;
  let operationQueue = Promise.resolve();

  const loadBindings = (): NativeBindings => {
    bindings ??= require(resolve("build/native/index.cjs")) as NativeBindings;
    return bindings;
  };

  const execute = async (input: PreviewRequest): Promise<unknown> => {
    if (
      input.method === "simulateGame" ||
      input.method === "simulateGameBatch"
    ) {
      const native = loadBindings();
      if (native.simulateGameAndPersist === undefined) {
        throw new Error("Native game simulation is unavailable");
      }
      if (input.method === "simulateGame") {
        return JSON.parse(
          await native.simulateGameAndPersist(
            JSON.stringify(input.request),
            databasePath
          )
        ) as unknown;
      }
      if (
        typeof input.request !== "object" ||
        input.request === null ||
        !("contractVersion" in input.request) ||
        !("requestId" in input.request) ||
        typeof input.request.requestId !== "string" ||
        !("games" in input.request) ||
        !Array.isArray(input.request.games) ||
        input.request.games.length === 0
      ) {
        throw new TypeError("Preview simulation batch is malformed");
      }
      const results: unknown[] = [];
      for (const game of input.request.games) {
        results.push(
          JSON.parse(
            await native.simulateGameAndPersist(
              JSON.stringify(game),
              databasePath
            )
          ) as unknown
        );
      }
      return {
        contractVersion: input.request.contractVersion,
        requestId: input.request.requestId,
        results
      };
    }

    const spec = METHODS[input.method as keyof typeof METHODS];
    if (spec === undefined) {
      throw new TypeError(`Unsupported preview API method: ${input.method}`);
    }
    const native = loadBindings();
    const request =
      typeof input.request === "object" && input.request !== null
        ? input.request
        : {};
    const contractVersion =
      "contractVersion" in request ? request.contractVersion : 1;

    if (spec.domain === "storage") {
      if (native.executeStorageCommand === undefined) {
        throw new Error("Native save backup service is unavailable");
      }
      const { contractVersion: _requestVersion, ...requestPayload } =
        request as Record<string, unknown>;
      return unwrapNativeOutcome(
        await native.executeStorageCommand(
          JSON.stringify({
            kind: spec.kind,
            contractVersion,
            ...requestPayload
          }),
          applicationRoot,
          databasePath
        )
      );
    }

    const executors = {
      careers: native.executeCareersCommand,
      development: native.executeDevelopmentCommand,
      dynasty: native.executeDynastyCommand,
      economy: native.executeEconomyCommand,
      editor: native.executeEditorPackCommand,
      live: native.executeLiveGameCommand,
      programs: native.executeProgramsCommand,
      recruiting: native.executeRecruitingCommand,
      statistics: native.executePlayerStatisticsCommand
    } as const;
    const executor = executors[spec.domain];
    if (executor === undefined) {
      throw new Error(`Native ${spec.domain} service is unavailable`);
    }
    return unwrapNativeOutcome(
      await executor(
        JSON.stringify({
          kind: spec.kind,
          contractVersion,
          request
        }),
        databasePath
      )
    );
  };

  const installPreviewBridge = async (
    server: Pick<ViteDevServer, "middlewares">
  ): Promise<void> => {
    await mkdir(applicationRoot, { recursive: true });
    server.middlewares.use((request, response, next) => {
      const pathname = request.url?.split("?", 1)[0];
      if (pathname !== API_PATH) {
        next();
        return;
      }
      if (request.method !== "POST") {
        response.setHeader("Allow", "POST");
        sendJson(response, 405, { error: "method-not-allowed" });
        return;
      }

      void (async () => {
        const payload = await readJson(request);
        const pending = operationQueue.then(() => execute(payload));
        operationQueue = pending.then(
          () => undefined,
          () => undefined
        );
        const result = await pending;
        sendJson(response, 200, { ok: true, result });
      })().catch((caught: unknown) => {
        const code =
          typeof caught === "object" &&
          caught !== null &&
          "code" in caught &&
          typeof caught.code === "string"
            ? caught.code
            : "preview-api-failure";
        const message =
          caught instanceof Error ? caught.message : "Preview API failed";
        sendJson(response, 400, { error: { code, message } });
      });
    });
  };

  return {
    apply: "serve",
    async configureServer(server) {
      await installPreviewBridge(server);
    },
    async configurePreviewServer(server) {
      await installPreviewBridge(server);
    },
    name: "cbb-development-native-bridge"
  };
}
