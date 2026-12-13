import {
  CONTRACT_VERSION,
  type DynastySummary,
  type PreviewSaveRestoreResult,
  type SaveBackupRecord,
  type ScanSaveRecoveryResult
} from "@cbb/contracts";
import {
  useEffect,
  useReducer,
  useRef,
  type KeyboardEvent,
  type RefObject
} from "react";

import { CommandStatus, RouteState } from "./command-state.js";
import { createRendererRequestId } from "./request-id.js";
import { slateDate } from "./season-date.js";
import "./recovery-settings-view.css";

type RecoveryApi = Pick<
  NonNullable<Window["cbb"]>,
  | "createSaveBackup"
  | "listSaveBackups"
  | "previewSaveRestore"
  | "restoreLatestSaveBackup"
  | "scanSaveRecovery"
  | "verifySaveBackup"
>;

export type RecoveryDynastyStatus =
  "demo" | "loading" | "empty" | "needs-control" | "ready" | "error";

type RecoveryOperation =
  "catalog" | "create" | "scan" | "verify" | "preview" | "restore";

const SAVE_OPEN_RETRY_DELAYS_MS = [250, 500, 1_000] as const;

export interface RecoveryOperationTicket {
  id: number;
  operation: RecoveryOperation;
}

export interface RecoveryOperationGate {
  activate: () => void;
  begin: (operation: RecoveryOperation) => RecoveryOperationTicket | undefined;
  cancel: (ticket: RecoveryOperationTicket) => void;
  complete: (ticket: RecoveryOperationTicket) => boolean;
  invalidate: () => void;
  isCurrent: (ticket: RecoveryOperationTicket) => boolean;
  isOperationActive: (operation: RecoveryOperation) => boolean;
}

interface RecoveryNotice {
  tone: "success" | "info" | "warning" | "danger";
  message: string;
}

export interface RecoverySettingsState {
  backups: SaveBackupRecord[];
  busy?: RecoveryOperation | undefined;
  confirmation?: PreviewSaveRestoreResult | undefined;
  notice?: RecoveryNotice | undefined;
  preview?: PreviewSaveRestoreResult | undefined;
  scan?: ScanSaveRecoveryResult | undefined;
  selectedBackupId?: string | undefined;
  verifiedBackupIds: string[];
  verifiedAt: Record<string, string>;
}

export type RecoverySettingsAction =
  | { type: "operation-started"; operation: RecoveryOperation }
  | {
      type: "catalog-loaded";
      backups: SaveBackupRecord[];
      scan: ScanSaveRecoveryResult;
      scannedAt?: string;
      notice?: RecoveryNotice;
      selectedBackupId?: string;
    }
  | {
      type: "restore-completed";
      backups: SaveBackupRecord[];
      notice: RecoveryNotice;
      scan: ScanSaveRecoveryResult;
      scannedAt?: string;
      selectedBackupId: string;
    }
  | { type: "restore-refresh-failed"; notice: RecoveryNotice }
  | { type: "operation-failed"; message: string }
  | { type: "backup-selected"; backupId: string }
  | { type: "backup-verified"; backup: SaveBackupRecord; verifiedAt: string }
  | { type: "restore-previewed"; preview: PreviewSaveRestoreResult }
  | { type: "confirmation-opened"; preview: PreviewSaveRestoreResult }
  | { type: "confirmation-closed" }
  | { type: "notice-set"; notice: RecoveryNotice };

export const initialRecoverySettingsState: RecoverySettingsState = {
  backups: [],
  verifiedBackupIds: [],
  verifiedAt: {}
};

export function createRecoveryOperationGate(): RecoveryOperationGate {
  let accepting = true;
  let active: RecoveryOperationTicket | undefined;
  let sequence = 0;

  return {
    activate() {
      accepting = true;
    },
    begin(operation) {
      if (!accepting || active !== undefined) {
        return undefined;
      }
      sequence += 1;
      active = { id: sequence, operation };
      return active;
    },
    cancel(ticket) {
      if (active?.id === ticket.id) {
        active = undefined;
      }
    },
    complete(ticket) {
      if (!accepting || active?.id !== ticket.id) {
        return false;
      }
      active = undefined;
      return true;
    },
    invalidate() {
      accepting = false;
      active = undefined;
      sequence += 1;
    },
    isCurrent(ticket) {
      return accepting && active?.id === ticket.id;
    },
    isOperationActive(operation) {
      return accepting && active?.operation === operation;
    }
  };
}

function newestFirst(backups: readonly SaveBackupRecord[]): SaveBackupRecord[] {
  return [...backups].sort((left, right) => {
    const byDate = Date.parse(right.createdAt) - Date.parse(left.createdAt);
    if (byDate !== 0) {
      return byDate;
    }
    const leftId = BigInt(left.backupId);
    const rightId = BigInt(right.backupId);
    return leftId < rightId ? 1 : leftId > rightId ? -1 : 0;
  });
}

function verifiedAfterScan(
  state: RecoverySettingsState,
  backups: SaveBackupRecord[],
  scan: ScanSaveRecoveryResult,
  scannedAt?: string
) {
  const ids = state.verifiedBackupIds.filter(
    (id) =>
      backups.some(
        (backup) =>
          backup.backupId === id &&
          state.backups.some(
            (prior) =>
              prior.backupId === id && prior.fileDigest === backup.fileDigest
          )
      ) && !scan.rejectedBackupIds.includes(id)
  );
  const times = { ...state.verifiedAt };
  const fallback = scan.fallbackBackup;
  if (
    scannedAt &&
    fallback &&
    backups.some(
      (backup) =>
        backup.backupId === fallback.backupId &&
        backup.fileDigest === fallback.fileDigest
    ) &&
    !scan.rejectedBackupIds.includes(fallback.backupId)
  ) {
    if (!ids.includes(fallback.backupId)) ids.push(fallback.backupId);
    times[fallback.backupId] = scannedAt;
  }
  return { verifiedBackupIds: ids, verifiedAt: times };
}

export function recoverySettingsReducer(
  state: RecoverySettingsState,
  action: RecoverySettingsAction
): RecoverySettingsState {
  switch (action.type) {
    case "operation-started":
      return { ...state, busy: action.operation, notice: undefined };
    case "catalog-loaded": {
      const backups = newestFirst(action.backups);
      const selectedBackupId =
        action.selectedBackupId ??
        (state.selectedBackupId !== undefined &&
        backups.some((backup) => backup.backupId === state.selectedBackupId)
          ? state.selectedBackupId
          : backups[0]?.backupId);
      return {
        ...state,
        backups,
        busy: undefined,
        notice: action.notice,
        scan: action.scan,
        selectedBackupId,
        ...verifiedAfterScan(state, backups, action.scan, action.scannedAt)
      };
    }
    case "restore-completed": {
      const backups = newestFirst(action.backups);
      return {
        ...state,
        backups,
        busy: undefined,
        confirmation: undefined,
        notice: action.notice,
        preview: undefined,
        scan: action.scan,
        selectedBackupId: backups.some(
          (backup) => backup.backupId === action.selectedBackupId
        )
          ? action.selectedBackupId
          : backups[0]?.backupId,
        ...verifiedAfterScan(state, backups, action.scan, action.scannedAt)
      };
    }
    case "restore-refresh-failed":
      return {
        ...state,
        backups: [],
        busy: undefined,
        confirmation: undefined,
        notice: action.notice,
        preview: undefined,
        scan: undefined,
        selectedBackupId: undefined,
        verifiedBackupIds: []
      };
    case "operation-failed":
      return {
        ...state,
        busy: undefined,
        notice: { tone: "danger", message: action.message }
      };
    case "backup-selected":
      return {
        ...state,
        notice: undefined,
        preview:
          state.preview?.backup.backupId === action.backupId
            ? state.preview
            : undefined,
        selectedBackupId: action.backupId
      };
    case "backup-verified":
      return {
        ...state,
        busy: undefined,
        notice: {
          tone: "success",
          message: `Backup ${action.backup.backupId} passed integrity verification.`
        },
        verifiedBackupIds: Array.from(
          new Set([...state.verifiedBackupIds, action.backup.backupId])
        ),
        verifiedAt: {
          ...state.verifiedAt,
          [action.backup.backupId]: action.verifiedAt
        }
      };
    case "restore-previewed":
      return {
        ...state,
        busy: undefined,
        notice: {
          tone: action.preview.alreadyRestored ? "info" : "success",
          message: action.preview.alreadyRestored
            ? `Backup ${action.preview.backup.backupId} already matches the active save.`
            : `Restore preview for backup ${action.preview.backup.backupId} is ready. No data was changed.`
        },
        preview: action.preview
      };
    case "confirmation-opened":
      return {
        ...state,
        busy: undefined,
        confirmation: action.preview,
        preview: action.preview
      };
    case "confirmation-closed":
      return { ...state, confirmation: undefined };
    case "notice-set":
      return { ...state, busy: undefined, notice: action.notice };
  }
}

function phaseLabel(phase: DynastySummary["phase"]): string {
  const labels: Record<DynastySummary["phase"], string> = {
    offseason: "Offseason",
    preseason: "Preseason",
    nonConference: "Non-conference",
    conference: "Conference play",
    conferenceTournament: "Conference tournament",
    nationalPostseason: "National postseason",
    seasonArchive: "Season complete"
  };
  return labels[phase];
}

function formatTimestamp(timestamp: string): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return "Timestamp unavailable";
  }
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(date);
}

function formatByteLength(value: string): string {
  const bytes = BigInt(value);
  if (bytes < 1024n) {
    return `${bytes.toString()} B`;
  }
  const units = [
    { divisor: 1024n ** 3n, label: "GB" },
    { divisor: 1024n ** 2n, label: "MB" },
    { divisor: 1024n, label: "KB" }
  ] as const;
  const unit = units.find(({ divisor }) => bytes >= divisor) ?? units[2];
  const tenths = (bytes * 10n) / unit.divisor;
  return `${tenths / 10n}.${tenths % 10n} ${unit.label}`;
}

function operationMessage(operation: RecoveryOperation): string {
  const messages: Record<RecoveryOperation, string> = {
    catalog: "Loading backups and recovery status…",
    create: "Creating a verified backup…",
    scan: "Checking the active save and backups…",
    verify: "Verifying the selected backup…",
    preview: "Preparing a read-only restore preview…",
    restore: "Restoring the latest verified backup…"
  };
  return messages[operation];
}

export function recoveryErrorMessage(error: unknown, fallback: string): string {
  if (isRetryableSaveOpen(error)) {
    return "Save activity is still finishing. Wait a moment, then try again.";
  }
  return fallback;
}

function isRetryableSaveOpen(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const envelope =
    "envelope" in error &&
    typeof error.envelope === "object" &&
    error.envelope !== null
      ? error.envelope
      : undefined;
  const code =
    "code" in error && typeof error.code === "string"
      ? error.code
      : envelope !== undefined &&
          "code" in envelope &&
          typeof envelope.code === "string"
        ? envelope.code
        : undefined;
  return (
    code === "save-open" &&
    envelope !== undefined &&
    "retryable" in envelope &&
    envelope.retryable === true
  );
}

function waitForRecoveryRetry(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, milliseconds);
  });
}

export async function retryRetryableSaveOpen<T>(
  operation: () => Promise<T>,
  isCurrent: () => boolean,
  wait: (milliseconds: number) => Promise<void> = waitForRecoveryRetry
): Promise<T> {
  let retryIndex = 0;
  while (true) {
    if (!isCurrent()) {
      throw new Error("Recovery operation is no longer current.");
    }
    try {
      return await operation();
    } catch (error) {
      const retryDelay = SAVE_OPEN_RETRY_DELAYS_MS[retryIndex];
      if (
        retryDelay === undefined ||
        !isRetryableSaveOpen(error) ||
        !isCurrent()
      ) {
        throw error;
      }
      await wait(retryDelay);
      if (!isCurrent()) {
        throw error;
      }
      retryIndex += 1;
    }
  }
}

export function getLatestRestoreCandidate(
  backups: readonly SaveBackupRecord[],
  scan?: ScanSaveRecoveryResult
): SaveBackupRecord | undefined {
  const rejectedBackupIds = new Set(scan?.rejectedBackupIds ?? []);
  if (scan?.fallbackBackup !== undefined) {
    return rejectedBackupIds.has(scan.fallbackBackup.backupId)
      ? undefined
      : scan.fallbackBackup;
  }
  if (scan?.restoreRequired === true) {
    return undefined;
  }
  return newestFirst(backups).find(
    (backup) => !rejectedBackupIds.has(backup.backupId)
  );
}

function AccessibleTimestamp({ value }: { value: string }): React.JSX.Element {
  const formatted = formatTimestamp(value);
  return (
    <time aria-label={formatted} dateTime={value}>
      {formatted}
    </time>
  );
}

function RecoveryUnavailable({
  status,
  onCreateDynasty,
  onRetryDynasty
}: {
  status: Exclude<RecoveryDynastyStatus, "ready">;
  onCreateDynasty: () => void;
  onRetryDynasty: () => void;
}): React.JSX.Element {
  const content = {
    demo: {
      title: "Desktop save services are unavailable",
      body: "Backups cannot be read or changed in this preview. Open the desktop application to manage your dynasty save.",
      action: undefined
    },
    loading: {
      title: "Loading your dynasty",
      body: "Save and recovery controls will become available after the active dynasty has been validated.",
      action: undefined
    },
    empty: {
      title: "Create a dynasty before managing backups",
      body: "There is no dynasty save to protect. Backup controls remain disabled until a dynasty is created.",
      action: "create" as const
    },
    "needs-control": {
      title: "Finish choosing your program",
      body: "The generated universe is already saved. Return to dynasty setup to choose the program and role that this career controls.",
      action: "create" as const
    },
    error: {
      title: "The active dynasty is unavailable",
      body: "Recovery controls will be available after the dynasty finishes loading. Retry the dynasty before working with backups.",
      action: "retry" as const
    }
  }[status];
  const action =
    content.action === "create" ? (
      <button
        className="button button--primary"
        onClick={onCreateDynasty}
        type="button"
      >
        Create a dynasty
      </button>
    ) : content.action === "retry" ? (
      <button
        className="button button--secondary"
        onClick={onRetryDynasty}
        type="button"
      >
        Retry dynasty load
      </button>
    ) : undefined;

  return (
    <RouteState
      actions={action}
      className="recovery-unavailable"
      kicker="Save & recovery"
      message={content.body}
      state={
        status === "loading"
          ? "loading"
          : status === "error"
            ? "error"
            : status === "empty"
              ? "empty"
              : status === "needs-control"
                ? "action-required"
                : "unavailable"
      }
      title={content.title}
    />
  );
}

export function RecoveryScanSummary({
  scan
}: {
  scan?: ScanSaveRecoveryResult | undefined;
}): React.JSX.Element {
  if (scan === undefined) {
    return (
      <div className="recovery-scan recovery-scan--info" role="status">
        <span aria-hidden="true">i</span>
        <div>
          <strong>Recovery scan pending</strong>
          <p>The active save has not been inspected in this session.</p>
        </div>
      </div>
    );
  }

  const hasRejected = scan.rejectedBackupIds.length > 0;
  const tone =
    scan.restoreRequired || scan.primaryStatus === "invalid"
      ? "danger"
      : scan.cleanupRequired || hasRejected
        ? "warning"
        : scan.primaryStatus === "missing"
          ? "warning"
          : "success";
  const title = scan.restoreRequired
    ? "Recovery action required"
    : scan.primaryStatus === "invalid"
      ? "Active save failed integrity checks"
      : scan.primaryStatus === "missing"
        ? "Active save is missing"
        : hasRejected
          ? "Active save is healthy; one or more backups need review"
          : "Active save is healthy";

  return (
    <div
      className={`recovery-scan recovery-scan--${tone}`}
      {...(tone === "danger" ? { role: "alert" as const } : {})}
    >
      <span aria-hidden="true">
        {tone === "success" ? "✓" : tone === "warning" ? "!" : "×"}
      </span>
      <div>
        <strong>{title}</strong>
        <p>
          {scan.restoreRequired && scan.fallbackBackup !== undefined
            ? `Backup ${scan.fallbackBackup.backupId} is the newest safe restore point. Nothing will be replaced without your confirmation.`
            : scan.primaryStatus === "valid"
              ? scan.fallbackBackup
                ? `Your dynasty opened successfully. Backup #${scan.fallbackBackup.backupId} passed the latest check.`
                : "Your dynasty opened successfully. No backup passed the latest check."
              : "The current dynasty cannot be opened safely. Review the newest available backup before restoring."}
        </p>
        {(hasRejected || scan.cleanupRequired) && (
          <p>
            {scan.rejectedBackupIds.length} backup
            {scan.rejectedBackupIds.length === 1 ? "" : "s"} could not be
            verified. Nothing was deleted.
          </p>
        )}
      </div>
    </div>
  );
}

export function RecoveryRestoreDialog({
  busy,
  cancelButtonRef,
  notice,
  onCancel,
  onConfirm,
  preview
}: {
  busy: boolean;
  cancelButtonRef?: RefObject<HTMLButtonElement | null> | undefined;
  notice?: RecoveryNotice | undefined;
  onCancel: () => void;
  onConfirm: () => void;
  preview: PreviewSaveRestoreResult;
}): React.JSX.Element {
  return (
    <div className="recovery-dialog-layer">
      <div
        aria-describedby="restore-dialog-description"
        aria-labelledby="restore-dialog-title"
        aria-modal="true"
        className="recovery-dialog"
        data-command-confirmation="save-restore"
        data-recovery-dialog
        role="alertdialog"
        tabIndex={-1}
      >
        <span className="recovery-dialog__warning" aria-hidden="true">
          !
        </span>
        <div>
          <span className="section-kicker">Final confirmation</span>
          <h2 id="restore-dialog-title">Replace the active dynasty save?</h2>
          <p id="restore-dialog-description">
            Backup #{preview.backup.backupId} from{" "}
            <AccessibleTimestamp value={preview.backup.createdAt} /> is ready.
            Confirming will replace the current dynasty with the newest backup
            that passes verification, then reopen the save.
          </p>
          <dl>
            <div>
              <dt>Current target</dt>
              <dd>
                {preview.targetExists
                  ? "Will be replaced"
                  : "Missing; will be recreated"}
              </dd>
            </div>
            <div>
              <dt>Restore point</dt>
              <dd>
                <AccessibleTimestamp value={preview.backup.createdAt} />
              </dd>
            </div>
            <div>
              <dt>Backup size</dt>
              <dd>{formatByteLength(preview.backup.byteLength)}</dd>
            </div>
          </dl>
          {notice?.tone === "danger" && (
            <p className="recovery-dialog__error" role="alert">
              {notice.message}
            </p>
          )}
          <div className="recovery-dialog__actions">
            <button
              className="button button--secondary"
              disabled={busy}
              onClick={onCancel}
              ref={cancelButtonRef}
              type="button"
            >
              Keep current save
            </button>
            <button
              className="button recovery-confirm-button"
              disabled={busy}
              onClick={onConfirm}
              type="button"
            >
              {busy ? "Restoring…" : "Restore latest backup"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function RecoveryBackupCatalogTable({
  backups,
  onSelect,
  rejectedBackupIds,
  selectedBackupId,
  verifiedBackupIds,
  verifiedAt = {}
}: {
  backups: readonly SaveBackupRecord[];
  onSelect: (backupId: string) => void;
  rejectedBackupIds: readonly string[];
  selectedBackupId?: string | undefined;
  verifiedBackupIds: readonly string[];
  verifiedAt?: Readonly<Record<string, string>>;
}): React.JSX.Element {
  const rowRefs = useRef<Array<HTMLTableRowElement | null>>([]);

  function handleRowKeyDown(
    event: KeyboardEvent<HTMLTableRowElement>,
    index: number,
    backupId: string
  ): void {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(backupId);
      return;
    }
    if (
      event.key !== "ArrowDown" &&
      event.key !== "ArrowUp" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    event.preventDefault();
    const nextIndex =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? backups.length - 1
          : event.key === "ArrowDown"
            ? Math.min(backups.length - 1, index + 1)
            : Math.max(0, index - 1);
    const nextBackup = backups[nextIndex];
    if (nextBackup !== undefined) {
      onSelect(nextBackup.backupId);
      rowRefs.current[nextIndex]?.focus();
    }
  }

  return (
    <div className="recovery-table-scroll">
      <table className="recovery-table" role="grid">
        <caption className="sr-only">
          Save backups. Select a row with Enter or Space; move between rows with
          the arrow keys.
        </caption>
        <thead>
          <tr>
            <th scope="col">Restore point</th>
            <th scope="col">Created</th>
            <th scope="col">Size</th>
            <th scope="col">Integrity</th>
          </tr>
        </thead>
        <tbody>
          {backups.map((backup, index) => {
            const selected = backup.backupId === selectedBackupId;
            const verified = verifiedBackupIds.includes(backup.backupId);
            const rejected = rejectedBackupIds.includes(backup.backupId);
            return (
              <tr
                aria-selected={selected}
                className={selected ? "is-selected" : undefined}
                key={backup.backupId}
                onClick={() => onSelect(backup.backupId)}
                onKeyDown={(event) =>
                  handleRowKeyDown(event, index, backup.backupId)
                }
                ref={(element) => {
                  rowRefs.current[index] = element;
                }}
                tabIndex={selected ? 0 : -1}
              >
                <th scope="row">
                  <span className="backup-sequence">#{backup.backupId}</span>
                  {index === 0 && <span className="backup-latest">Latest</span>}
                </th>
                <td>
                  <AccessibleTimestamp value={backup.createdAt} />
                </td>
                <td className="numeric-cell">
                  {formatByteLength(backup.byteLength)}
                </td>
                <td>
                  <span
                    className={`backup-integrity backup-integrity--${
                      rejected
                        ? "rejected"
                        : verified
                          ? "verified"
                          : "unverified"
                    }`}
                  >
                    {rejected
                      ? "Rejected"
                      : verified
                        ? `Verified ${formatTimestamp(verifiedAt[backup.backupId] ?? "")}`
                        : "Not checked this session"}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function RecoverySettingsView({
  api,
  dynastyStatus,
  dynastySummary,
  onCreateDynasty,
  onRestoreComplete,
  onRetryDynasty
}: {
  api?: RecoveryApi | undefined;
  dynastyStatus: RecoveryDynastyStatus;
  dynastySummary?: DynastySummary | undefined;
  onCreateDynasty: () => void;
  onRestoreComplete: () => Promise<boolean>;
  onRetryDynasty: () => void;
}): React.JSX.Element {
  const [state, dispatch] = useReducer(
    recoverySettingsReducer,
    initialRecoverySettingsState
  );
  const restoreTriggerRef = useRef<HTMLButtonElement>(null);
  const cancelRestoreRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const operationGateRef = useRef<RecoveryOperationGate | null>(null);
  if (operationGateRef.current === null) {
    operationGateRef.current = createRecoveryOperationGate();
  }
  const operationGate = operationGateRef.current;
  const backups = state.backups;
  const selectedBackup = backups.find(
    (backup) => backup.backupId === state.selectedBackupId
  );
  const latestBackup = backups[0];
  const restoreCandidate = getLatestRestoreCandidate(backups, state.scan);
  const isBusy = state.busy !== undefined;
  const isReady =
    (dynastyStatus === "ready" || dynastyStatus === "needs-control") &&
    dynastySummary !== undefined &&
    api !== undefined;

  function beginOperation(
    operation: RecoveryOperation
  ): RecoveryOperationTicket | undefined {
    const ticket = operationGate.begin(operation);
    if (ticket !== undefined) {
      dispatch({ type: "operation-started", operation });
    }
    return ticket;
  }

  function completeOperation(
    ticket: RecoveryOperationTicket,
    action: RecoverySettingsAction
  ): void {
    if (operationGate.complete(ticket)) {
      dispatch(action);
    }
  }

  async function loadCatalogData(currentApi: RecoveryApi) {
    const [catalog, scan] = await Promise.all([
      currentApi.listSaveBackups({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRecoveryRequestId("list")
      }),
      currentApi.scanSaveRecovery({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRecoveryRequestId("scan")
      })
    ]);
    return {
      backups: catalog.backups,
      scan,
      scannedAt: new Date().toISOString()
    };
  }

  function loadCatalogDataWithRetry(
    currentApi: RecoveryApi,
    ticket: RecoveryOperationTicket
  ) {
    return retryRetryableSaveOpen(
      () => loadCatalogData(currentApi),
      () => operationGate.isCurrent(ticket)
    );
  }

  useEffect(() => {
    operationGate.activate();
    return () => {
      operationGate.invalidate();
    };
  }, [operationGate]);

  useEffect(() => {
    if (!isReady || api === undefined) {
      return;
    }
    const ticket = beginOperation("catalog");
    if (ticket === undefined) {
      return;
    }
    const timer = globalThis.setTimeout(() => {
      void loadCatalogDataWithRetry(api, ticket)
        .then((catalog) => {
          completeOperation(ticket, {
            type: "catalog-loaded",
            backups: catalog.backups,
            scan: catalog.scan,
            scannedAt: catalog.scannedAt
          });
        })
        .catch((error: unknown) => {
          completeOperation(ticket, {
            type: "operation-failed",
            message: recoveryErrorMessage(
              error,
              "The backup list could not be loaded."
            )
          });
        });
    }, 0);
    return () => {
      globalThis.clearTimeout(timer);
      operationGate.cancel(ticket);
    };
  }, [api, dynastySummary?.saveId, isReady, operationGate]);

  useEffect(() => {
    if (state.confirmation === undefined) {
      return;
    }
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : restoreTriggerRef.current;
    cancelRestoreRef.current?.focus();

    function handleDialogKeyDown(event: globalThis.KeyboardEvent): void {
      if (
        event.key === "Escape" &&
        !operationGate.isOperationActive("restore")
      ) {
        event.preventDefault();
        dispatch({ type: "confirmation-closed" });
        return;
      }
      if (event.key !== "Tab") {
        return;
      }
      const dialog =
        cancelRestoreRef.current?.closest<HTMLElement>(
          "[data-recovery-dialog]"
        ) ?? null;
      const focusable = Array.from(
        dialog?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
        ) ?? []
      );
      if (focusable.length === 0) {
        event.preventDefault();
        dialog?.focus();
        return;
      }
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (
        dialog !== null &&
        document.activeElement instanceof Node &&
        !dialog.contains(document.activeElement)
      ) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleDialogKeyDown);
    return () => {
      document.removeEventListener("keydown", handleDialogKeyDown);
      previousFocusRef.current?.focus();
      previousFocusRef.current = null;
    };
  }, [operationGate, state.confirmation]);

  async function createBackup(): Promise<void> {
    if (!isReady || api === undefined) {
      return;
    }
    const ticket = beginOperation("create");
    if (ticket === undefined) {
      return;
    }
    let result;
    try {
      result = await retryRetryableSaveOpen(
        () =>
          api.createSaveBackup({
            contractVersion: CONTRACT_VERSION,
            requestId: nextRecoveryRequestId("create")
          }),
        () => operationGate.isCurrent(ticket)
      );
    } catch (error) {
      completeOperation(ticket, {
        type: "operation-failed",
        message: recoveryErrorMessage(
          error,
          "The backup was not created. The active save was not changed."
        )
      });
      return;
    }
    try {
      const catalog = await loadCatalogDataWithRetry(api, ticket);
      const removedCount = result.removedBackupIds.length;
      completeOperation(ticket, {
        type: "catalog-loaded",
        backups: catalog.backups,
        scan: catalog.scan,
        scannedAt: catalog.scannedAt,
        notice: {
          tone: "success",
          message:
            removedCount === 0
              ? `Backup ${result.backup.backupId} was created and is ready.`
              : `Backup ${result.backup.backupId} created. Five-backup retention removed ${removedCount} oldest backup${removedCount === 1 ? "" : "s"}.`
        },
        selectedBackupId: result.backup.backupId
      });
    } catch {
      completeOperation(ticket, {
        type: "restore-refresh-failed",
        notice: {
          tone: "warning",
          message: `Backup ${result.backup.backupId} was created, but the backup list did not refresh. Check backup status before another recovery action.`
        }
      });
    }
  }

  async function scanRecovery(): Promise<void> {
    if (!isReady || api === undefined) {
      return;
    }
    const ticket = beginOperation("scan");
    if (ticket === undefined) {
      return;
    }
    try {
      const catalog = await loadCatalogDataWithRetry(api, ticket);
      completeOperation(ticket, {
        type: "catalog-loaded",
        backups: catalog.backups,
        scan: catalog.scan,
        scannedAt: catalog.scannedAt,
        notice: {
          tone: "info",
          message:
            "Recovery scan completed. The scan did not restore, remove, or modify any save data."
        }
      });
    } catch (error) {
      completeOperation(ticket, {
        type: "operation-failed",
        message: recoveryErrorMessage(
          error,
          "The recovery scan could not establish a safe result."
        )
      });
    }
  }

  async function verifySelected(): Promise<void> {
    if (!isReady || api === undefined || selectedBackup === undefined) {
      return;
    }
    const ticket = beginOperation("verify");
    if (ticket === undefined) {
      return;
    }
    const backupId = selectedBackup.backupId;
    try {
      const result = await api.verifySaveBackup({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRecoveryRequestId("verify"),
        backupId
      });
      completeOperation(ticket, {
        type: "backup-verified",
        backup: result.backup,
        verifiedAt: new Date().toISOString()
      });
    } catch (error) {
      completeOperation(ticket, {
        type: "operation-failed",
        message: recoveryErrorMessage(
          error,
          `Backup ${backupId} did not pass verification.`
        )
      });
    }
  }

  async function previewSelected(): Promise<void> {
    if (!isReady || api === undefined || selectedBackup === undefined) {
      return;
    }
    const ticket = beginOperation("preview");
    if (ticket === undefined) {
      return;
    }
    const backupId = selectedBackup.backupId;
    try {
      const preview = await api.previewSaveRestore({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRecoveryRequestId("preview"),
        backupId
      });
      completeOperation(ticket, { type: "restore-previewed", preview });
    } catch (error) {
      completeOperation(ticket, {
        type: "operation-failed",
        message: recoveryErrorMessage(
          error,
          `A restore preview could not be prepared for backup ${backupId}.`
        )
      });
    }
  }

  async function requestLatestRestore(): Promise<void> {
    if (!isReady || api === undefined || restoreCandidate === undefined) {
      return;
    }
    const ticket = beginOperation("preview");
    if (ticket === undefined) {
      return;
    }
    const backupId = restoreCandidate.backupId;
    try {
      const preview = await api.previewSaveRestore({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRecoveryRequestId("restore-preview"),
        backupId
      });
      completeOperation(ticket, { type: "confirmation-opened", preview });
    } catch (error) {
      completeOperation(ticket, {
        type: "operation-failed",
        message: recoveryErrorMessage(
          error,
          "The latest backup could not be verified for restoration."
        )
      });
    }
  }

  async function confirmLatestRestore(): Promise<void> {
    if (!isReady || api === undefined || state.confirmation === undefined) {
      return;
    }
    const ticket = beginOperation("restore");
    if (ticket === undefined) {
      return;
    }
    const previewedBackupId = state.confirmation.backup.backupId;
    let result;
    try {
      result = await api.restoreLatestSaveBackup({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRecoveryRequestId("restore")
      });
    } catch (error) {
      completeOperation(ticket, {
        type: "operation-failed",
        message: recoveryErrorMessage(
          error,
          "Restore did not complete. The app did not report a replacement save."
        )
      });
      return;
    }
    if (!operationGate.isCurrent(ticket)) {
      return;
    }

    const [refreshResult, catalogResult] = await Promise.allSettled([
      onRestoreComplete(),
      loadCatalogDataWithRetry(api, ticket)
    ]);
    if (!operationGate.isCurrent(ticket)) {
      return;
    }
    if (catalogResult.status === "rejected") {
      completeOperation(ticket, {
        type: "restore-refresh-failed",
        notice: {
          tone: "warning",
          message: `Backup ${result.backup.backupId} was restored, but the backup list did not refresh. Check backup status before another recovery action.`
        }
      });
      return;
    }

    const refreshed =
      refreshResult.status === "fulfilled" && refreshResult.value;
    const restoredPreviewedBackup =
      result.backup.backupId === previewedBackupId;
    completeOperation(ticket, {
      type: "restore-completed",
      backups: catalogResult.value.backups,
      scan: catalogResult.value.scan,
      scannedAt: catalogResult.value.scannedAt,
      notice: {
        tone: refreshed && restoredPreviewedBackup ? "success" : "warning",
        message: !restoredPreviewedBackup
          ? `Backup ${result.backup.backupId} was restored because it was the newest safe restore point at confirmation. Previewed backup ${previewedBackupId} was not restored.`
          : refreshed
            ? `Backup ${result.backup.backupId} restored. The dynasty was reloaded.`
            : `Backup ${result.backup.backupId} restored, but the dynasty summary could not be refreshed. Retry the dynasty load before continuing.`
      },
      selectedBackupId: result.backup.backupId
    });
  }

  if (!isReady) {
    return (
      <RecoveryUnavailable
        onCreateDynasty={onCreateDynasty}
        onRetryDynasty={onRetryDynasty}
        status={
          api === undefined
            ? "demo"
            : dynastyStatus === "ready"
              ? "error"
              : dynastyStatus
        }
      />
    );
  }

  return (
    <div
      aria-busy={isBusy}
      className="recovery-settings"
      data-loading={state.busy === "catalog" ? "true" : undefined}
    >
      <p aria-atomic="true" aria-live="polite" className="sr-only">
        {state.busy === undefined ? "" : operationMessage(state.busy)}
      </p>

      <div
        aria-hidden={state.confirmation === undefined ? undefined : true}
        className="recovery-settings__content"
        inert={state.confirmation === undefined ? undefined : true}
      >
        <section
          aria-labelledby="save-integrity-title"
          className="recovery-hero"
        >
          <div className="recovery-hero__identity">
            <span className="recovery-shield" aria-hidden="true">
              SAVE
            </span>
            <div>
              <span className="section-kicker">Dynasty save</span>
              <h2 id="save-integrity-title">Backup & restore</h2>
              <p>
                Create restore points, check their integrity, and preview the
                result before replacing your current dynasty.
              </p>
            </div>
          </div>
          <dl className="recovery-hero__metrics">
            <div>
              <dt>Active season</dt>
              <dd>{dynastySummary.seasonYear}</dd>
              <small>
                {slateDate(dynastySummary.day, dynastySummary.seasonYear)} ·{" "}
                {phaseLabel(dynastySummary.phase)}
              </small>
            </div>
            <div>
              <dt>Current date</dt>
              <dd>
                {slateDate(dynastySummary.day, dynastySummary.seasonYear)}
              </dd>
              <small>
                {phaseLabel(dynastySummary.phase)} · Day {dynastySummary.day}
              </small>
            </div>
            <div>
              <dt>Restore points</dt>
              <dd>{backups.length}</dd>
              <small>
                {latestBackup === undefined ? (
                  "None created"
                ) : (
                  <AccessibleTimestamp value={latestBackup.createdAt} />
                )}
              </small>
            </div>
          </dl>
        </section>

        <RecoveryScanSummary scan={state.scan} />

        {state.notice !== undefined && (
          <CommandStatus
            className="recovery-notice"
            label={
              state.notice.tone === "danger"
                ? "Action not completed"
                : state.notice.tone === "warning"
                  ? "Review required"
                  : "Backup update"
            }
            message={state.notice.message}
            state={
              state.notice.tone === "danger"
                ? "error"
                : state.notice.tone === "warning"
                  ? "warning"
                  : "saved"
            }
          />
        )}

        <div className="recovery-command-grid">
          <section
            aria-labelledby="backup-catalog-title"
            className="recovery-card recovery-catalog-card"
          >
            <header className="recovery-card__header">
              <div>
                <span className="section-kicker">Backups</span>
                <h2 id="backup-catalog-title">Available restore points</h2>
              </div>
              <div className="recovery-card__actions">
                <button
                  className="button button--secondary"
                  disabled={isBusy}
                  onClick={() => void scanRecovery()}
                  type="button"
                >
                  {state.busy === "scan" ? "Scanning…" : "Scan status"}
                </button>
                <button
                  className="button button--primary"
                  disabled={isBusy}
                  onClick={() => void createBackup()}
                  type="button"
                >
                  {state.busy === "create" ? "Creating…" : "Create backup"}
                </button>
              </div>
            </header>

            {state.busy === "catalog" ? (
              <div
                aria-busy="true"
                className="recovery-loading"
                data-route-state="loading"
                role="status"
              >
                <span aria-hidden="true" />
                <div>
                  <strong>Checking save integrity</strong>
                  <p>Loading your available restore points.</p>
                </div>
              </div>
            ) : backups.length === 0 ? (
              <div
                className="recovery-empty"
                data-route-state="empty"
                role="status"
              >
                <strong>No backups yet</strong>
                <p>
                  Create the first restore point before making major dynasty
                  decisions.
                </p>
              </div>
            ) : (
              <RecoveryBackupCatalogTable
                backups={backups}
                onSelect={(backupId) =>
                  dispatch({ type: "backup-selected", backupId })
                }
                rejectedBackupIds={state.scan?.rejectedBackupIds ?? []}
                selectedBackupId={state.selectedBackupId}
                verifiedBackupIds={state.verifiedBackupIds}
                verifiedAt={state.verifiedAt}
              />
            )}

            <footer className="recovery-catalog-footer">
              <p>
                Creating a backup keeps the newest five restore points and may
                remove the oldest one. Checking integrity never deletes a
                backup.
              </p>
              <div>
                <button
                  className="button button--secondary"
                  disabled={isBusy || selectedBackup === undefined}
                  onClick={() => void verifySelected()}
                  type="button"
                >
                  {state.busy === "verify" ? "Verifying…" : "Verify selected"}
                </button>
                <button
                  className="button button--secondary"
                  disabled={isBusy || selectedBackup === undefined}
                  onClick={() => void previewSelected()}
                  type="button"
                >
                  {state.busy === "preview"
                    ? "Previewing…"
                    : "Preview selected"}
                </button>
              </div>
            </footer>
          </section>

          <aside
            aria-labelledby="restore-control-title"
            className="recovery-card recovery-restore-card"
          >
            <header className="recovery-card__header">
              <div>
                <span className="section-kicker">Restore</span>
                <h2 id="restore-control-title">Restore a backup</h2>
              </div>
              <span className="recovery-lock">Confirmation required</span>
            </header>

            {selectedBackup === undefined ? (
              <div className="recovery-selected-empty">
                <strong>Select a restore point</strong>
                <p>
                  The selected restore point will appear here. Restoring always
                  uses the newest backup that passes verification.
                </p>
              </div>
            ) : (
              <div className="recovery-selected">
                <div className="recovery-selected__number">
                  <span>Selected restore point</span>
                  <strong>#{selectedBackup.backupId}</strong>
                  <small>
                    <AccessibleTimestamp value={selectedBackup.createdAt} />
                  </small>
                </div>
                <dl>
                  <div>
                    <dt>Database size</dt>
                    <dd>{formatByteLength(selectedBackup.byteLength)}</dd>
                  </div>
                  <div>
                    <dt>Created</dt>
                    <dd>
                      <AccessibleTimestamp value={selectedBackup.createdAt} />
                    </dd>
                  </div>
                  <div>
                    <dt>Verification</dt>
                    <dd>
                      {state.scan?.rejectedBackupIds.includes(
                        selectedBackup.backupId
                      )
                        ? "Rejected"
                        : state.verifiedBackupIds.includes(
                              selectedBackup.backupId
                            )
                          ? `Verified ${formatTimestamp(state.verifiedAt[selectedBackup.backupId] ?? "")}`
                          : "Not checked this session"}
                    </dd>
                  </div>
                  <div>
                    <dt>Restore effect</dt>
                    <dd>
                      {state.preview?.backup.backupId ===
                      selectedBackup.backupId
                        ? state.preview.alreadyRestored
                          ? "Matches current save"
                          : "Would replace current save"
                        : "Preview required"}
                    </dd>
                  </div>
                </dl>
                {state.preview?.backup.backupId === selectedBackup.backupId && (
                  <div className="recovery-preview-result" role="status">
                    <strong>Read-only preview complete</strong>
                    <span>
                      {state.preview.alreadyRestored
                        ? "This restore point already matches the active save."
                        : state.preview.targetExists
                          ? "Restoring would replace the current active save."
                          : "Restoring would recreate the missing active save."}
                    </span>
                  </div>
                )}
              </div>
            )}

            <div className="recovery-replacement-candidate">
              <span>Restore target</span>
              <strong>
                {restoreCandidate === undefined
                  ? "None available"
                  : `Restore point #${restoreCandidate.backupId}`}
              </strong>
              <small>
                The selected row is for review. Restore checks the newest
                eligible backup before confirmation.
              </small>
            </div>

            <button
              className="button recovery-restore-button"
              disabled={isBusy || restoreCandidate === undefined}
              onClick={() => void requestLatestRestore()}
              ref={restoreTriggerRef}
              type="button"
            >
              {state.busy === "preview"
                ? "Verifying latest backup…"
                : "Restore latest backup"}
            </button>
            <small className="recovery-restore-caption">
              {restoreCandidate === undefined ? (
                "No restore candidate is available."
              ) : (
                <>
                  Restore will first check backup #{restoreCandidate.backupId} ·{" "}
                  <AccessibleTimestamp value={restoreCandidate.createdAt} />
                </>
              )}
            </small>
            <div className="recovery-restore-policy">
              <strong>Recovery is never automatic</strong>
              <p>
                The app verifies the latest backup again, shows the exact
                restore impact, and waits for explicit confirmation before
                replacing the active save.
              </p>
            </div>
          </aside>
        </div>
      </div>

      {state.confirmation !== undefined && (
        <RecoveryRestoreDialog
          busy={state.busy === "restore"}
          cancelButtonRef={cancelRestoreRef}
          notice={state.notice}
          onCancel={() => {
            if (!operationGate.isOperationActive("restore")) {
              dispatch({ type: "confirmation-closed" });
            }
          }}
          onConfirm={() => void confirmLatestRestore()}
          preview={state.confirmation}
        />
      )}
    </div>
  );
}

function nextRecoveryRequestId(scope: string): string {
  return createRendererRequestId("renderer-recovery", scope);
}
