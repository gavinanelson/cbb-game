import {
  CONTRACT_VERSION,
  type DynastySummary,
  type PreviewSaveRestoreResult,
  type SaveBackupRecord,
  type ScanSaveRecoveryResult
} from "@cbb/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  RecoveryBackupCatalogTable,
  RecoveryRestoreDialog,
  RecoveryScanSummary,
  RecoverySettingsView,
  createRecoveryOperationGate,
  getLatestRestoreCandidate,
  initialRecoverySettingsState,
  recoveryErrorMessage,
  recoverySettingsReducer,
  retryRetryableSaveOpen
} from "./recovery-settings-view.js";

const DIGEST_A = "a".repeat(64);
const DIGEST_B = "b".repeat(64);

function backup(
  backupId: string,
  createdAt: string,
  digest = DIGEST_A
): SaveBackupRecord {
  return {
    backupId,
    createdAt,
    byteLength: "10485760",
    fileDigest: digest,
    schemaVersion: 6,
    authoritativeDigest: digest,
    metadata: {
      schemaVersion: 6,
      contractVersion: CONTRACT_VERSION,
      simulationVersion: "sim-1",
      rulesetVersion: "rules-1",
      rngVersion: "rng-1",
      packSchemaVersion: 1,
      generatedUniverseVersion: "universe-1"
    }
  };
}

const olderBackup = backup("1", "2026-07-29T16:00:00.000Z");
const latestBackup = backup("2", "2026-07-29T17:00:00.000Z", DIGEST_B);

const healthyScan: ScanSaveRecoveryResult = {
  contractVersion: CONTRACT_VERSION,
  requestId: "recovery-scan-test",
  kind: "save-recovery-scanned",
  primaryStatus: "valid",
  primaryAuthoritativeDigest: DIGEST_B,
  rejectedBackupIds: [],
  cleanupRequired: false,
  restoreRequired: false
};

const preview: PreviewSaveRestoreResult = {
  contractVersion: CONTRACT_VERSION,
  requestId: "restore-preview-test",
  kind: "save-restore-previewed",
  backup: latestBackup,
  targetExists: true,
  alreadyRestored: false
};

const summary: DynastySummary = {
  saveId: "save-test",
  seed: "42",
  worldRevision: 8,
  basketballRevision: 5,
  seasonRevision: 3,
  seasonId: "season-2026",
  seasonYear: 2026,
  day: 48,
  phase: "conference",
  rulesHash: DIGEST_A,
  authoritativeDigest: DIGEST_B,
  programCount: 364,
  defaultProgramId: "program-001",
  control: {
    configured: true,
    mode: "program",
    programId: "program-001"
  }
};

function boundaryError(
  code: string,
  retryable: boolean,
  message = "sanitized boundary failure"
): Readonly<Record<string, unknown>> {
  const envelope = Object.freeze({ code, message, retryable });
  return Object.freeze({
    name: "SimulationBoundaryError",
    message,
    code,
    envelope
  });
}

describe("recovery settings state", () => {
  it("orders restore points newest-first and selects the newest by default", () => {
    const state = recoverySettingsReducer(initialRecoverySettingsState, {
      type: "catalog-loaded",
      backups: [olderBackup, latestBackup],
      scan: healthyScan
    });

    expect(state.backups.map((item) => item.backupId)).toEqual(["2", "1"]);
    expect(state.selectedBackupId).toBe("2");
    expect(state.scan?.primaryStatus).toBe("valid");
  });

  it("records only the backup verified by the scan and invalidates changed files", () => {
    const loaded = recoverySettingsReducer(initialRecoverySettingsState, {
      type: "catalog-loaded",
      backups: [olderBackup, latestBackup],
      scan: { ...healthyScan, fallbackBackup: latestBackup },
      scannedAt: "2026-07-29T18:00:00.000Z"
    });
    expect(loaded.verifiedBackupIds).toEqual(["2"]);
    expect(loaded.verifiedAt["2"]).toBe("2026-07-29T18:00:00.000Z");
    const replaced = recoverySettingsReducer(loaded, {
      type: "catalog-loaded",
      backups: [backup("2", latestBackup.createdAt, DIGEST_A)],
      scan: healthyScan
    });
    expect(replaced.verifiedBackupIds).toEqual([]);
  });

  it("tracks verification without treating it as a restore", () => {
    const loaded = recoverySettingsReducer(initialRecoverySettingsState, {
      type: "catalog-loaded",
      backups: [latestBackup],
      scan: healthyScan
    });
    const verified = recoverySettingsReducer(loaded, {
      type: "backup-verified",
      backup: latestBackup,
      verifiedAt: "2026-07-29T18:00:00.000Z"
    });

    expect(verified.verifiedAt["2"]).toBe("2026-07-29T18:00:00.000Z");
    expect(verified.verifiedBackupIds).toEqual(["2"]);
    expect(verified.confirmation).toBeUndefined();
    expect(verified.notice?.message).toContain("passed integrity verification");
  });

  it("keeps restore confirmation explicit and closable", () => {
    const opened = recoverySettingsReducer(initialRecoverySettingsState, {
      type: "confirmation-opened",
      preview
    });
    const restoring = recoverySettingsReducer(opened, {
      type: "operation-started",
      operation: "restore"
    });
    const closed = recoverySettingsReducer(restoring, {
      type: "confirmation-closed"
    });

    expect(opened.confirmation?.backup.backupId).toBe("2");
    expect(closed.confirmation).toBeUndefined();
    expect(closed.busy).toBe("restore");
  });

  it("serializes operation starts and invalidates stale completions", () => {
    const gate = createRecoveryOperationGate();
    const catalog = gate.begin("catalog");

    expect(catalog).toBeDefined();
    expect(gate.begin("create")).toBeUndefined();
    expect(gate.complete(catalog!)).toBe(true);

    const create = gate.begin("create");
    expect(create).toBeDefined();
    gate.invalidate();
    expect(gate.complete(create!)).toBe(false);
    expect(gate.begin("scan")).toBeUndefined();

    gate.activate();
    expect(gate.begin("catalog")).toBeDefined();
  });

  it("keeps selected history separate from latest verified restore policy", () => {
    const rejectedLatestScan: ScanSaveRecoveryResult = {
      ...healthyScan,
      rejectedBackupIds: ["2"],
      fallbackBackup: olderBackup
    };

    expect(
      getLatestRestoreCandidate([latestBackup, olderBackup], rejectedLatestScan)
        ?.backupId
    ).toBe("1");
    expect(
      getLatestRestoreCandidate([latestBackup, olderBackup], healthyScan)
        ?.backupId
    ).toBe("2");
    expect(
      getLatestRestoreCandidate([latestBackup, olderBackup], {
        ...rejectedLatestScan,
        rejectedBackupIds: ["1", "2"],
        restoreRequired: true
      })
    ).toBeUndefined();
  });

  it("does not expose arbitrary renderer error details", () => {
    expect(
      recoveryErrorMessage(
        new Error("sqlite open failed at /home/player/.config/private/save.db"),
        "The backup could not be verified safely."
      )
    ).toBe("The backup could not be verified safely.");
  });

  it("shows actionable copy for an exhausted retryable save-open boundary", () => {
    expect(
      recoveryErrorMessage(
        boundaryError("save-open", true),
        "The backup list could not be loaded."
      )
    ).toBe("Save activity is still finishing. Wait a moment, then try again.");
    expect(
      recoveryErrorMessage(
        boundaryError("save-open", false, "/private/save.sqlite is open"),
        "The backup list could not be loaded."
      )
    ).toBe("The backup list could not be loaded.");
  });

  it("retries only retryable save-open and succeeds within the bounded backoff", async () => {
    const attempts = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(boundaryError("save-open", true))
      .mockRejectedValueOnce(boundaryError("save-open", true))
      .mockResolvedValue("ready");
    const waits: number[] = [];

    await expect(
      retryRetryableSaveOpen(
        attempts,
        () => true,
        async (milliseconds) => {
          waits.push(milliseconds);
        }
      )
    ).resolves.toBe("ready");
    expect(attempts).toHaveBeenCalledTimes(3);
    expect(waits).toEqual([250, 500]);
  });

  it("does not retry other failures and caps retryable save-open attempts", async () => {
    const nonRetryable = vi
      .fn<() => Promise<never>>()
      .mockRejectedValue(boundaryError("backup-invalid", false));
    await expect(
      retryRetryableSaveOpen(
        nonRetryable,
        () => true,
        async () => {}
      )
    ).rejects.toMatchObject({ code: "backup-invalid" });
    expect(nonRetryable).toHaveBeenCalledTimes(1);

    const exhausted = vi
      .fn<() => Promise<never>>()
      .mockRejectedValue(boundaryError("save-open", true));
    const waits: number[] = [];
    await expect(
      retryRetryableSaveOpen(
        exhausted,
        () => true,
        async (milliseconds) => {
          waits.push(milliseconds);
        }
      )
    ).rejects.toMatchObject({ code: "save-open" });
    expect(exhausted).toHaveBeenCalledTimes(4);
    expect(waits).toEqual([250, 500, 1_000]);
  });

  it("stops retrying when the recovery operation becomes stale", async () => {
    let current = true;
    const attempts = vi
      .fn<() => Promise<never>>()
      .mockRejectedValue(boundaryError("save-open", true));

    await expect(
      retryRetryableSaveOpen(
        attempts,
        () => current,
        async () => {
          current = false;
        }
      )
    ).rejects.toMatchObject({ code: "save-open" });
    expect(attempts).toHaveBeenCalledTimes(1);
  });
});

describe("recovery settings accessibility", () => {
  it("renders a semantic, keyboard-selectable backup ledger", () => {
    const markup = renderToStaticMarkup(
      <RecoveryBackupCatalogTable
        backups={[latestBackup, olderBackup]}
        onSelect={vi.fn()}
        rejectedBackupIds={["1"]}
        selectedBackupId="2"
        verifiedBackupIds={["2"]}
        verifiedAt={{ "2": "2026-07-29T18:00:00.000Z" }}
      />
    );

    expect(markup).toContain("<caption");
    expect(markup).toContain('role="grid"');
    expect(markup).toContain("Select a row with Enter or Space");
    expect(markup.match(/scope="col"/g)).toHaveLength(4);
    expect(markup.match(/scope="row"/g)).toHaveLength(2);
    expect(markup).toContain('aria-selected="true"');
    expect(markup).toContain('tabindex="0"');
    expect(markup).toContain("Verified Jul 29, 2026");
    expect(markup).toContain("Rejected");
    expect(markup).toContain('dateTime="2026-07-29T17:00:00.000Z"');
    expect(markup).not.toContain("ISO timestamp");
  });

  it("names the destructive confirmation and offers a safe initial action", () => {
    const markup = renderToStaticMarkup(
      <RecoveryRestoreDialog
        busy={false}
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
        preview={preview}
      />
    );

    expect(markup).toContain('role="alertdialog"');
    expect(markup).toContain('aria-modal="true"');
    expect(markup).toContain('tabindex="-1"');
    expect(markup).toContain('aria-labelledby="restore-dialog-title"');
    expect(markup).toContain('aria-describedby="restore-dialog-description"');
    expect(markup).toContain("Keep current save");
    expect(markup).toContain("Restore latest backup");
    expect(markup).toContain("Backup size");
    expect(markup).not.toContain(DIGEST_B);
    expect(markup.indexOf("Keep current save")).toBeLessThan(
      markup.indexOf("Restore latest backup")
    );
  });

  it("announces required fallback recovery without implying automatic cleanup", () => {
    const markup = renderToStaticMarkup(
      <RecoveryScanSummary
        scan={{
          contractVersion: CONTRACT_VERSION,
          requestId: "recovery-required-test",
          kind: "save-recovery-scanned",
          primaryStatus: "invalid",
          fallbackBackup: olderBackup,
          rejectedBackupIds: ["2"],
          cleanupRequired: true,
          restoreRequired: true
        }}
      />
    );

    expect(markup).toContain('role="alert"');
    expect(markup).toContain("Recovery action required");
    expect(markup).toContain("newest safe restore point");
    expect(markup).toContain("Nothing was deleted");
  });

  it("renders honest demo and no-dynasty states without storage inputs", () => {
    const demoMarkup = renderToStaticMarkup(
      <RecoverySettingsView
        dynastyStatus="demo"
        onCreateDynasty={vi.fn()}
        onRestoreComplete={vi.fn(async () => true)}
        onRetryDynasty={vi.fn()}
      />
    );
    const emptyMarkup = renderToStaticMarkup(
      <RecoverySettingsView
        api={{} as NonNullable<Window["cbb"]>}
        dynastyStatus="empty"
        onCreateDynasty={vi.fn()}
        onRestoreComplete={vi.fn(async () => true)}
        onRetryDynasty={vi.fn()}
      />
    );

    expect(demoMarkup).toContain("Desktop save services are unavailable");
    expect(emptyMarkup).toContain("Create a dynasty before managing backups");
    expect(emptyMarkup).toContain("Create a dynasty");
    expect(`${demoMarkup}${emptyMarkup}`).not.toContain('type="text"');
    expect(`${demoMarkup}${emptyMarkup}`).not.toContain("filesystem");
  });

  it("renders save health before the catalog resolves", () => {
    const markup = renderToStaticMarkup(
      <RecoverySettingsView
        api={{} as NonNullable<Window["cbb"]>}
        dynastyStatus="ready"
        dynastySummary={summary}
        onCreateDynasty={vi.fn()}
        onRestoreComplete={vi.fn(async () => true)}
        onRetryDynasty={vi.fn()}
      />
    );

    expect(markup).toContain("Backup &amp; restore");
    expect(markup).toContain("Recovery scan pending");
    expect(markup).not.toContain('aria-label="Recovery custody chain"');
    expect(markup).toContain("Restore points");
    expect(markup).not.toContain("Save revision");
    expect(markup).not.toContain("Current digest");
    expect(markup).toContain("Restore target");
    expect(markup).toContain("The selected row is for review");
    expect(markup).toContain("Create backup");
    expect(markup).toContain("Recovery is never automatic");
    expect(markup).toContain("newest five");
    expect(markup).not.toContain("/home/");
  });
});
