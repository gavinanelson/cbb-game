import {
  CONTRACT_VERSION,
  type EditorPackAuthority,
  type EditorPackPreview
} from "@cbb/contracts";
import { useEffect, useRef, useState } from "react";

import { createRendererRequestId } from "./request-id.js";

type EditorPackApi = Pick<
  NonNullable<Window["cbb"]>,
  "decideEditorPack" | "loadEditorPackAuthority" | "previewEditorPack"
>;

type PendingDecision = "apply" | "reject";

function errorMessage(_error: unknown): string {
  return "The data pack could not be processed. Check its format and try again.";
}

export function EditorPackSettingsView({
  api,
  enabled,
  onApplied
}: {
  api?: EditorPackApi | undefined;
  enabled: boolean;
  onApplied: () => Promise<boolean>;
}): React.JSX.Element {
  const [authority, setAuthority] = useState<EditorPackAuthority>();
  const [packJson, setPackJson] = useState("");
  const [preview, setPreview] = useState<EditorPackPreview>();
  const [busy, setBusy] = useState<"load" | "preview" | "decision">();
  const [notice, setNotice] = useState<{
    tone: "info" | "success" | "danger";
    message: string;
  }>();
  const [pendingDecision, setPendingDecision] = useState<PendingDecision>();
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (api === undefined || !enabled) return;
    let active = true;
    setBusy("load");
    void api
      .loadEditorPackAuthority({
        contractVersion: CONTRACT_VERSION,
        requestId: createRendererRequestId("editor-pack", "authority")
      })
      .then((result) => {
        if (!active) return;
        setAuthority(result.authority);
        setNotice(undefined);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setNotice({ tone: "danger", message: errorMessage(error) });
      })
      .finally(() => {
        if (active) setBusy(undefined);
      });
    return () => {
      active = false;
    };
  }, [api, enabled]);

  useEffect(() => {
    if (pendingDecision !== undefined) confirmRef.current?.focus();
  }, [pendingDecision]);

  async function runPreview(): Promise<void> {
    if (api === undefined || packJson.trim().length === 0 || busy !== undefined)
      return;
    setBusy("preview");
    setPendingDecision(undefined);
    setNotice({
      tone: "info",
      message: "Checking the pack and preparing an exact change list…"
    });
    try {
      const result = await api.previewEditorPack({
        contractVersion: CONTRACT_VERSION,
        requestId: createRendererRequestId("editor-pack", "preview"),
        packJson
      });
      setPreview(result.preview);
      setAuthority(result.preview.authority);
      setNotice({
        tone: result.preview.canApply ? "success" : "info",
        message: result.preview.canApply
          ? `Compatible identity pack. ${result.preview.changes.length} exact change${result.preview.changes.length === 1 ? "" : "s"} ready for approval.`
          : "Preview complete. Review the compatibility notes below."
      });
    } catch (error) {
      setPreview(undefined);
      setNotice({ tone: "danger", message: errorMessage(error) });
    } finally {
      setBusy(undefined);
    }
  }

  async function confirmDecision(): Promise<void> {
    if (
      api === undefined ||
      preview === undefined ||
      preview.previewDigest === null ||
      pendingDecision === undefined ||
      busy !== undefined
    )
      return;
    const decision = pendingDecision;
    setBusy("decision");
    setPendingDecision(undefined);
    try {
      const result = await api.decideEditorPack({
        contractVersion: CONTRACT_VERSION,
        requestId: createRendererRequestId("editor-pack", decision),
        decision,
        expectedRevision: preview.authority.revision,
        expectedStateDigest: preview.authority.stateDigest,
        expectedHistoryDigest: preview.authority.historyDigest,
        expectedAssetCatalogDigest: preview.authority.assetCatalogDigest,
        previewDigest: preview.previewDigest,
        packJson
      });
      setAuthority(result.decision.authority);
      setPreview(undefined);
      setNotice({
        tone: decision === "apply" ? "success" : "info",
        message:
          decision === "apply"
            ? "Identity pack applied. Existing seasons and results were preserved."
            : "Pack rejected. No identity information changed."
      });
      if (decision === "apply") await onApplied();
    } catch (error) {
      setNotice({ tone: "danger", message: errorMessage(error) });
    } finally {
      setBusy(undefined);
    }
  }

  const manifest = preview?.manifest;
  const isAvailable = api !== undefined && enabled;

  return (
    <section
      className="editor-pack-settings"
      aria-labelledby="editor-pack-title"
    >
      <header className="editor-pack-hero">
        <div>
          <span className="editor-pack-kicker">Identity data pack</span>
          <h2 id="editor-pack-title">Data pack editor</h2>
          <p>
            Preview program names, colors, conference labels, and verified logo
            references before anything in the dynasty changes.
          </p>
        </div>
        <div
          className="editor-pack-seal"
          aria-label="Identity data safety rules"
        >
          <span>IDENTITY</span>
          <strong>ONLY</strong>
          <small>History protected</small>
        </div>
      </header>

      <div
        className="editor-pack-authority"
        aria-label="Current data pack status"
      >
        <div>
          <span>Pack status</span>
          <strong>{authority === undefined ? "Not loaded" : "Ready"}</strong>
        </div>
        <div>
          <span>Current pack</span>
          <strong>
            {authority?.currentParentPackId === undefined
              ? "Default identities"
              : "Custom identities"}
          </strong>
        </div>
        <div>
          <span>Season history</span>
          <strong>Protected</strong>
        </div>
        <div>
          <span>Previous updates</span>
          <strong>{authority?.receiptCount ?? 0}</strong>
        </div>
      </div>

      <div className="editor-pack-workbench">
        <div className="editor-pack-input-card">
          <div className="editor-pack-card-heading">
            <div>
              <span>01</span>
              <h3>Paste data pack</h3>
            </div>
            <small>8 MiB maximum</small>
          </div>
          <label htmlFor="editor-pack-json">Data pack contents</label>
          <textarea
            id="editor-pack-json"
            onChange={(event) => {
              setPackJson(event.currentTarget.value);
              setPreview(undefined);
              setPendingDecision(undefined);
            }}
            placeholder="Paste a compatible identity data pack"
            spellCheck={false}
            value={packJson}
          />
          <div className="editor-pack-input-footer">
            <p>
              Logos must already be available in this dynasty. The preview flags
              missing references before you apply the pack.
            </p>
            <button
              className="button button--primary"
              disabled={
                !isAvailable ||
                packJson.trim().length === 0 ||
                busy !== undefined
              }
              onClick={() => void runPreview()}
              type="button"
            >
              {busy === "preview" ? "Validating…" : "Preview compatibility"}
            </button>
          </div>
        </div>

        <aside className="editor-pack-rules" aria-label="Data pack guardrails">
          <span className="editor-pack-rules__eyebrow">Before you apply</span>
          <ol>
            <li>
              <strong>Format check</strong>
              <span>Malformed and oversized packs stop here.</span>
            </li>
            <li>
              <strong>Exact diff</strong>
              <span>Every before-and-after field appears in the preview.</span>
            </li>
            <li>
              <strong>Your decision</strong>
              <span>Nothing changes until you choose Apply.</span>
            </li>
            <li>
              <strong>Backup first</strong>
              <span>
                Apply creates a restore point before changing identities.
              </span>
            </li>
          </ol>
        </aside>
      </div>

      <div
        className="editor-pack-live"
        aria-live="polite"
        data-tone={notice?.tone ?? "info"}
        role="status"
      >
        <span aria-hidden="true" />
        {busy === "load"
          ? "Loading data pack status…"
          : (notice?.message ?? "Paste a pack to begin a read-only preview.")}
      </div>

      {preview !== undefined && (
        <div className="editor-pack-review">
          <section
            className="editor-pack-manifest"
            aria-labelledby="editor-pack-manifest-title"
          >
            <div className="editor-pack-card-heading">
              <div>
                <span>02</span>
                <h3 id="editor-pack-manifest-title">
                  Pack details & compatibility
                </h3>
              </div>
              <span
                className={`editor-pack-status editor-pack-status--${preview.compatibilityStatus ?? preview.jsonCompatibility.status}`}
              >
                {preview.compatibilityStatus ??
                  preview.jsonCompatibility.status}
              </span>
            </div>
            {manifest !== undefined && manifest !== null ? (
              <dl>
                <div>
                  <dt>Pack</dt>
                  <dd>{manifest.packId}</dd>
                </div>
                <div>
                  <dt>Version</dt>
                  <dd>{manifest.packVersion}</dd>
                </div>
                <div>
                  <dt>Author</dt>
                  <dd>{manifest.author}</dd>
                </div>
                <div>
                  <dt>Attribution</dt>
                  <dd>{manifest.attribution}</dd>
                </div>
                <div>
                  <dt>Categories</dt>
                  <dd>{manifest.categories.join(" · ") || "None declared"}</dd>
                </div>
                <div>
                  <dt>Assets</dt>
                  <dd>
                    {manifest.assets.length} verified reference
                    {manifest.assets.length === 1 ? "" : "s"}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="editor-pack-empty">
                No trusted manifest could be decoded.
              </p>
            )}
            <ul
              className="editor-pack-diagnostics"
              aria-label="Compatibility diagnostics"
            >
              {preview.diagnostics.map((diagnostic, index) => (
                <li
                  data-severity={diagnostic.severity}
                  key={`${diagnostic.code}-${index}`}
                >
                  <strong>{diagnostic.code.replaceAll("-", " ")}</strong>
                  <span>{diagnostic.message}</span>
                </li>
              ))}
            </ul>
          </section>

          <section
            className="editor-pack-changes"
            aria-labelledby="editor-pack-changes-title"
          >
            <div className="editor-pack-card-heading">
              <div>
                <span>03</span>
                <h3 id="editor-pack-changes-title">Change list</h3>
              </div>
              <strong>{preview.changes.length} changes</strong>
            </div>
            {preview.changes.length === 0 ? (
              <p className="editor-pack-empty">
                No applicable identity changes were derived.
              </p>
            ) : (
              <div className="editor-pack-table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Entity</th>
                      <th>Field</th>
                      <th>Before</th>
                      <th>After</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.changes.map((change, index) => (
                      <tr key={`${change.entityId}-${change.field}-${index}`}>
                        <td>
                          <small>{change.kind}</small>
                          <strong>Item {index + 1}</strong>
                        </td>
                        <td>{change.field}</td>
                        <td>{change.before ?? "—"}</td>
                        <td>{change.after ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="editor-pack-actions">
              <button
                className="button button--secondary"
                disabled={!preview.canReject || busy !== undefined}
                onClick={() => setPendingDecision("reject")}
                type="button"
              >
                Reject pack
              </button>
              <button
                className="button button--primary"
                disabled={!preview.canApply || busy !== undefined}
                onClick={() => setPendingDecision("apply")}
                type="button"
              >
                Apply identity pack
              </button>
            </div>
          </section>
        </div>
      )}

      {pendingDecision !== undefined && preview !== undefined && (
        <section
          aria-labelledby="editor-pack-confirm-title"
          className="editor-pack-confirm"
          role="alertdialog"
        >
          <div>
            <span>Explicit {pendingDecision}</span>
            <h3 id="editor-pack-confirm-title">
              {pendingDecision === "apply"
                ? "Commit this exact identity diff?"
                : "Record rejection without changing identity?"}
            </h3>
            <p>
              {pendingDecision === "apply"
                ? "A restore point is created first. Existing seasons and results stay protected."
                : "The pack will be dismissed without changing the dynasty."}
            </p>
          </div>
          <div>
            <button
              className="button button--secondary"
              onClick={() => setPendingDecision(undefined)}
              type="button"
            >
              Cancel
            </button>
            <button
              className="button button--primary"
              onClick={() => void confirmDecision()}
              ref={confirmRef}
              type="button"
            >
              Confirm {pendingDecision}
            </button>
          </div>
        </section>
      )}
    </section>
  );
}
