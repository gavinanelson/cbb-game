import assert from "node:assert/strict";
import test from "node:test";

import {
  buildInitialCoverageMap,
  classifyRecoveryNotice,
  classifyRecruitingReadiness,
  classifySettingsReadiness,
  classifyPrimaryRoute,
  inventoryLabelSignature,
  isDisabledReasonFailureStatus,
  matchRuntimeControl,
  normalizeControlName,
  recordAppliesToRoute,
  resolveAccessibleName,
  summarizeCoverage,
  validateExplicitControlBindings
} from "./fnd006-primary-route-control-audit.mjs";

test("semantic route readiness and restore notices preserve strict outcomes", () => {
  assert.equal(
    classifyRecruitingReadiness({
      mainText: "Loading recruiting\nPreparing this season’s recruiting cycle…",
      searchboxCount: 0,
      searchboxVisible: false
    }),
    "LOADING"
  );
  assert.equal(
    classifyRecruitingReadiness({
      mainText: "Recruiting board\n20 prospects",
      searchboxCount: 1,
      searchboxVisible: true
    }),
    "POPULATED"
  );
  assert.equal(
    classifyRecruitingReadiness({
      mainText: "Recruiting could not be loaded. Try again.",
      searchboxCount: 0,
      searchboxVisible: false
    }),
    "EXPLICIT_ERROR"
  );
  assert.equal(
    classifyRecruitingReadiness({
      mainText: "Recruiting",
      searchboxCount: 0,
      searchboxVisible: false
    }),
    "PENDING"
  );
  assert.equal(
    classifySettingsReadiness({
      mainText:
        "Loading backups and recovery status\nLoading your available restore points.",
      createButtonCount: 1,
      createButtonVisible: true,
      createButtonEnabled: true
    }),
    "LOADING"
  );
  assert.equal(
    classifySettingsReadiness({
      mainText: "Save and backups are healthy",
      createButtonCount: 1,
      createButtonVisible: true,
      createButtonEnabled: true
    }),
    "POPULATED"
  );
  assert.equal(
    classifySettingsReadiness({
      mainText: "The backup list could not be loaded.",
      createButtonCount: 1,
      createButtonVisible: true,
      createButtonEnabled: false
    }),
    "EXPLICIT_ERROR"
  );
  assert.equal(
    classifyRecoveryNotice(
      "Backup update\nBackup 1 restored. The dynasty was reloaded."
    ),
    "SUCCESS"
  );
  assert.equal(
    classifyRecoveryNotice(
      "Review required\nBackup 1 restored, but the backup list did not refresh."
    ),
    "WARNING"
  );
  assert.equal(
    classifyRecoveryNotice("Action not completed\nRestore did not complete."),
    "ERROR"
  );
});

test("normalizeControlName removes presentation-only punctuation", () => {
  assert.equal(normalizeControlName("  Open box-score…  "), "open box score");
  assert.equal(normalizeControlName("Live Coach"), "live coach");
});

test("inventoryLabelSignature retains literal template text", () => {
  assert.equal(
    inventoryLabelSignature(
      "`Open ${game.result} versus ${game.opponent} box score`"
    ),
    "open versus box score"
  );
  assert.equal(inventoryLabelSignature("Open inbox"), "open inbox");
});

test("initial coverage map preserves every stable action ID", () => {
  const records = [
    { actionId: "route.home", recordType: "route", route: "home" },
    {
      actionId: "action.home.open",
      recordType: "action-template",
      route: "home"
    }
  ];
  const map = buildInitialCoverageMap(records);
  assert.equal(map.length, 2);
  assert.deepEqual(
    map.map((entry) => entry.actionId),
    ["route.home", "action.home.open"]
  );
  assert.ok(map.every((entry) => entry.runtimeStatus === "NOT_OBSERVED"));
});

test("initial coverage map rejects duplicate action IDs", () => {
  assert.throws(
    () =>
      buildInitialCoverageMap([
        { actionId: "action.same" },
        { actionId: "action.same" }
      ]),
    /duplicate/i
  );
});

test("primary route classification distinguishes unavailable and loading", () => {
  assert.equal(
    classifyPrimaryRoute({
      bodyText: "Strategy unavailable for this save",
      loading: false
    }),
    "PRIMARY_ROUTE_UNAVAILABLE"
  );
  assert.equal(
    classifyPrimaryRoute({ bodyText: "Loading strategy…", loading: true }),
    "PRIMARY_ROUTE_STILL_LOADING"
  );
  assert.equal(
    classifyPrimaryRoute({
      bodyText: "Opponent scouting and current plan",
      loading: false
    }),
    "PRIMARY_ROUTE_RENDERED"
  );
  assert.equal(
    classifyPrimaryRoute({
      bodyText: "Rotation supports plan\nAVAILABLE\n13\nUNAVAILABLE\n0",
      loading: false
    }),
    "PRIMARY_ROUTE_RENDERED"
  );
});

test("coverage summary counts every runtime disposition", () => {
  const summary = summarizeCoverage([
    { runtimeStatus: "EXERCISED_ENABLED" },
    { runtimeStatus: "OBSERVED_DISABLED_MISSING_REASON" },
    { runtimeStatus: "NOT_OBSERVED" }
  ]);
  assert.deepEqual(summary, {
    total: 3,
    byRuntimeStatus: {
      EXERCISED_ENABLED: 1,
      NOT_OBSERVED: 1,
      OBSERVED_DISABLED_MISSING_REASON: 1
    }
  });
});

test("disabled reason failures accept both historical status word orders", () => {
  assert.equal(
    isDisabledReasonFailureStatus("OBSERVED_DISABLED_MISSING_REASON"),
    true
  );
  assert.equal(
    isDisabledReasonFailureStatus(
      "EXERCISED_DISABLED_LIFECYCLE_REASON_MISSING"
    ),
    true
  );
  assert.equal(
    isDisabledReasonFailureStatus("OBSERVED_DISABLED_REASON_ONLY"),
    false
  );
  assert.equal(isDisabledReasonFailureStatus("EXERCISED_ENABLED"), false);
});

test("accessible-name resolution honors ARIA and native label precedence", () => {
  assert.deepEqual(
    resolveAccessibleName({
      ariaLabel: "Explicit label",
      labelledByText: "Named by heading",
      nativeLabelText: "Native label",
      text: "Contents",
      title: "Title",
      value: "value"
    }),
    { name: "Named by heading", source: "aria-labelledby" }
  );
  assert.deepEqual(
    resolveAccessibleName({
      nativeLabelText: "Search prospects",
      text: "",
      value: ""
    }),
    { name: "Search prospects", source: "native-label" }
  );
});

test("explicit binding wins without leaking global route labels", () => {
  const records = [
    {
      actionId: "action.shell.primary.game-plan",
      route: "global-shell",
      controlType: "button",
      visibleLabelOrSemanticName: "Game Plan"
    },
    {
      actionId: "action.strategy.save",
      route: null,
      controlType: "button",
      visibleLabelOrSemanticName: "Save game plan"
    }
  ];
  const match = matchRuntimeControl(
    {
      runtimeControlId: "button-1",
      tag: "button",
      accessibleName: "Save game plan",
      text: "Save game plan"
    },
    "game-plan",
    records,
    new Map([
      [
        "button-1",
        {
          binding: {
            route: "game-plan",
            controlType: "button",
            accessibleName: "Save game plan",
            actionId: "action.strategy.save"
          },
          visibleReason: null
        }
      ]
    ])
  );
  assert.equal(match.disposition, "MATCHED");
  assert.equal(match.strategy, "explicit-accessible-name-binding");
  assert.deepEqual(match.candidates, [
    { actionId: "action.strategy.save", score: 100 }
  ]);
});

test("explicit binding validation honors route-null route families", () => {
  const records = [
    {
      actionId: "action.strategy.save",
      route: null,
      routes: ["game-plan", "schemes"],
      controlType: "button"
    }
  ];
  const bindings = [
    {
      route: "game-plan",
      controlType: "button",
      playwrightRole: "button",
      accessibleName: "Save game plan",
      actionId: "action.strategy.save"
    }
  ];
  assert.equal(recordAppliesToRoute(records[0], "game-plan"), true);
  assert.equal(validateExplicitControlBindings(bindings, records), true);
  assert.throws(
    () =>
      validateExplicitControlBindings(
        [{ ...bindings[0], route: "settings" }],
        records
      ),
    /does not apply/i
  );
  assert.throws(
    () =>
      validateExplicitControlBindings(
        [{ ...bindings[0], controlType: "input" }],
        records
      ),
    /control type/i
  );
});

test("literal route labels do not fuzzy-match longer controls", () => {
  const match = matchRuntimeControl(
    {
      tag: "button",
      accessibleName: "Save rotation",
      text: "Save rotation"
    },
    "rotation",
    [
      {
        actionId: "action.route.rotation",
        route: "rotation",
        controlType: "button",
        visibleLabelOrSemanticName: "Rotation"
      }
    ]
  );
  assert.deepEqual(match, {
    disposition: "UNMAPPED_VISIBLE_CONTROL",
    candidates: []
  });
});
