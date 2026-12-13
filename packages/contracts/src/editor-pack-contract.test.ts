import { describe, expect, it } from "vitest";

import {
  CONTRACT_VERSION,
  MAX_EDITOR_PACK_JSON_BYTES,
  decideEditorPackRequestSchema,
  editorPackPreviewSchema,
  previewEditorPackRequestSchema
} from "./index.js";

const A = "a".repeat(64);
const B = "b".repeat(64);

describe("editor pack contracts", () => {
  it("accepts an accessible exact identity preview with revision and digest authority", () => {
    const parsed = editorPackPreviewSchema.parse({
      requestId: "editor-preview-1",
      authority: {
        revision: 0,
        stateDigest: A,
        historyDigest: B,
        assetCatalogDigest: A,
        sourceTopologyDigest: B,
        currentParentPackId: "pck_generateduniverse",
        appliedPackIds: ["pck_generateduniverse"],
        receiptCount: 0,
        auditDigest: ""
      },
      jsonCompatibility: {
        status: "supported",
        declaredSchemaVersion: 1,
        supportedSchemaVersion: 1,
        packId: "pck_coastalrefresh",
        payloadBytes: 1024,
        payloadDigest: A,
        diagnostics: [
          {
            severity: "warning",
            code: "pack-schema-supported",
            message: "Content still requires validation.",
            entityIds: []
          }
        ]
      },
      manifest: {
        schemaVersion: 1,
        packId: "pck_coastalrefresh",
        packVersion: "1.0.0",
        kind: "identity",
        layer: "identityHistory",
        compatibleGameVersions: ["0.1.0"],
        parentPackId: "pck_generateduniverse",
        author: "Test Studio",
        attribution: "Contract fixture",
        categories: ["programs", "identities"],
        assets: [],
        declaredContentHash: B
      },
      compatibilityStatus: "compatible",
      changes: [
        {
          kind: "displayIdentity",
          entityId: "prg_00000001",
          field: "displayName",
          before: "Harbor State",
          after: "Harbor State Captains"
        }
      ],
      diagnostics: [
        {
          severity: "warning",
          code: "stable-ids-preserved",
          message: "Stable IDs remain unchanged.",
          entityIds: ["prg_00000001"]
        }
      ],
      previewDigest: A,
      canApply: true,
      canReject: true
    });
    expect(parsed.changes).toHaveLength(1);
    expect(parsed.authority.revision).toBe(0);
  });

  it("binds an explicit decision to all preview authority digests", () => {
    const parsed = decideEditorPackRequestSchema.parse({
      contractVersion: CONTRACT_VERSION,
      requestId: "editor-apply-1",
      decision: "apply",
      expectedRevision: 4,
      expectedStateDigest: A,
      expectedHistoryDigest: B,
      expectedAssetCatalogDigest: A,
      previewDigest: B,
      packJson: "{}"
    });
    expect(parsed.decision).toBe("apply");
    expect(parsed.expectedRevision).toBe(4);
  });

  it("keeps JSON import bounded at eight MiB", () => {
    expect(
      previewEditorPackRequestSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "editor-preview-bounded",
        packJson: "x".repeat(MAX_EDITOR_PACK_JSON_BYTES + 1)
      }).success
    ).toBe(false);
  });
});
