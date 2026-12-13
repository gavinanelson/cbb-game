import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  readlink,
  realpath,
  stat,
  writeFile
} from "node:fs/promises";
import { createServer } from "node:net";
import { platform, tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

import { chromium } from "playwright-core";

import { computeFingerprints } from "../quality/lib/fingerprint.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPOSITORY_ROOT = resolve(HERE, "../..");
const SCENARIO_PATH = join(
  REPOSITORY_ROOT,
  "quality/scenarios/fnd006-primary-route-control-audit.json"
);
const TEST_PATH = join(
  REPOSITORY_ROOT,
  "tools/verification/fnd006-primary-route-control-audit.test.mjs"
);
const ACCEPTANCE_ROOT = join(REPOSITORY_ROOT, "artifacts/acceptance/FND-006");
const GOLDEN_ROOT = join(REPOSITORY_ROOT, "packages/test-fixtures/golden/v1");
const GOLDEN_MANIFEST_PATH = join(GOLDEN_ROOT, "manifest.json");
const FND002_RUN = join(
  REPOSITORY_ROOT,
  "artifacts/acceptance/FND-002/741b28cb9ab9f75e409b5d0c4a0fe6359296a42ab063aef2c26853ff49c3370a/source-inventory-branch-session-refreeze-20260804T021049Z"
);
const FND002_MANIFEST_PATH = join(FND002_RUN, "manifest.json");
const FND002_INVENTORY_PATH = join(FND002_RUN, "inventory.json");
const QUALITY_WORK_ITEMS_PATH = join(
  REPOSITORY_ROOT,
  "quality/work-items.json"
);
const QUALITY_EVIDENCE_LEDGER_PATH = join(
  REPOSITORY_ROOT,
  "quality/evidence-ledger.json"
);
const DEFAULT_APP_PATH = join(
  REPOSITORY_ROOT,
  "apps/desktop/release/fnd004-c9b1d2f471acb41b-producer-20260804t084308717z/mac-arm64/cbb-dynasty.app"
);
const EXPECTED_FND003_FINGERPRINT =
  "4c5b743e1872e09b36764c0307500fe9e63297a6d99bc2a9b692a9f650802c3d";
const PAGE_TIMEOUT_MS = Number.parseInt(
  process.env.CBB_FND006_PAGE_TIMEOUT_MS ?? "60000",
  10
);
const MAX_TEXT = 100_000;
const CONTROL_SELECTOR =
  "button, a, input, select, textarea, [role='tab'], [role='menuitem'], [role='slider']";

function now() {
  return new Date().toISOString();
}

function sha256Bytes(value) {
  return createHash("sha256").update(value).digest("hex");
}

async function sha256File(path) {
  return sha256Bytes(await readFile(path));
}

function canonicalJson(value) {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export function normalizeControlName(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[’'`]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .toLowerCase();
}

export function inventoryLabelSignature(value) {
  const withoutExpressions = String(value ?? "")
    .replace(/\$\{[^}]*\}/g, " ")
    .replace(/\{[^}]*\}/g, " ")
    .replace(/\bvalue\b/gi, " ");
  return normalizeControlName(withoutExpressions);
}

export function resolveAccessibleName(control) {
  const candidates = [
    ["aria-labelledby", control.labelledByText],
    ["aria-label", control.ariaLabel],
    ["native-label", control.nativeLabelText],
    ["contents", control.text],
    ["title", control.title],
    ["value", control.value]
  ];
  for (const [source, value] of candidates) {
    if (typeof value === "string" && value.trim().length > 0) {
      return { name: value.trim(), source };
    }
  }
  return { name: "", source: "none" };
}

export function buildInitialCoverageMap(records) {
  const seen = new Set();
  return records.map((record) => {
    assert.match(
      record.actionId,
      /\S+/,
      "Every inventory record needs actionId"
    );
    assert.equal(
      seen.has(record.actionId),
      false,
      `Inventory contains duplicate action ID ${record.actionId}`
    );
    seen.add(record.actionId);
    return {
      actionId: record.actionId,
      recordType: record.recordType,
      route: record.route,
      controlType: record.controlType,
      expectedName: record.visibleLabelOrSemanticName,
      currentStaticClassification: record.currentClassification,
      canonicalEntityTarget: record.canonicalEntityTarget ?? null,
      disabledContract: record.enabledDisabledContract ?? null,
      duplicateAudit: record.duplicateAudit ?? null,
      runtimeStatus: "NOT_OBSERVED",
      observations: []
    };
  });
}

export function summarizeCoverage(coverage) {
  const byRuntimeStatus = {};
  for (const entry of coverage) {
    byRuntimeStatus[entry.runtimeStatus] =
      (byRuntimeStatus[entry.runtimeStatus] ?? 0) + 1;
  }
  return {
    total: coverage.length,
    byRuntimeStatus: Object.fromEntries(
      Object.entries(byRuntimeStatus).sort(([left], [right]) =>
        left.localeCompare(right)
      )
    )
  };
}

export function isDisabledReasonFailureStatus(status) {
  return (
    typeof status === "string" &&
    status.includes("DISABLED") &&
    (status.includes("MISSING_REASON") || status.includes("REASON_MISSING"))
  );
}

export function classifyPrimaryRoute({ bodyText, loading }) {
  if (loading) return "PRIMARY_ROUTE_STILL_LOADING";
  const text = String(bodyText ?? "");
  if (
    /\b(?:route|page|workspace|strategy|practice|development)\s+(?:is\s+)?(?:currently\s+)?unavailable\b/i.test(
      text
    ) ||
    /\bcoming soon\b/i.test(text)
  ) {
    return "PRIMARY_ROUTE_UNAVAILABLE";
  }
  return "PRIMARY_ROUTE_RENDERED";
}

export function classifyRecruitingReadiness({
  mainText,
  searchboxCount,
  searchboxVisible
}) {
  if (searchboxCount === 1 && searchboxVisible === true) {
    return "POPULATED";
  }
  if (
    /\b(?:recruiting could not be loaded|unable to load recruiting|failed to load recruiting|recruiting is unavailable|action not completed)\b/i.test(
      mainText
    )
  ) {
    return "EXPLICIT_ERROR";
  }
  if (
    /\b(?:loading recruiting|loading the recruiting board|preparing this season(?:'|’)s recruiting cycle)\b/i.test(
      mainText
    )
  ) {
    return "LOADING";
  }
  return "PENDING";
}

export function classifySettingsReadiness({
  createButtonCount,
  createButtonEnabled,
  createButtonVisible,
  mainText
}) {
  if (
    /\b(?:the backup list could not be loaded|desktop save services are unavailable|the active dynasty is unavailable|action not completed)\b/i.test(
      mainText
    )
  ) {
    return "EXPLICIT_ERROR";
  }
  if (
    /\b(?:loading backups and recovery status|checking save integrity|loading your available restore points)\b/i.test(
      mainText
    )
  ) {
    return "LOADING";
  }
  if (
    createButtonCount === 1 &&
    createButtonVisible === true &&
    createButtonEnabled === true
  ) {
    return "POPULATED";
  }
  return "PENDING";
}

export function classifyRecoveryNotice(text) {
  const normalized = String(text ?? "");
  if (
    /\b(?:action not completed|restore did not complete|could not be restored)\b/i.test(
      normalized
    )
  ) {
    return "ERROR";
  }
  if (
    /\b(?:review required|restored, but|was restored because)\b/i.test(
      normalized
    )
  ) {
    return "WARNING";
  }
  if (
    /\b(?:backup update|restored\. the dynasty was reloaded)\b/i.test(
      normalized
    )
  ) {
    return "SUCCESS";
  }
  return normalized.trim() ? "UNKNOWN" : null;
}

async function pathExists(path) {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
}

async function writeJson(path, value, options = undefined) {
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, options);
}

async function treeFingerprint(root) {
  const hash = createHash("sha256");
  const entries = [];
  async function visit(current, relativeDirectory = "") {
    const names = (await readdir(current)).sort();
    for (const name of names) {
      const absolute = join(current, name);
      const childRelative = join(relativeDirectory, name).split(sep).join("/");
      const information = await lstat(absolute);
      const mode = information.mode & 0o777;
      if (information.isDirectory()) {
        const entry = {
          path: childRelative,
          type: "directory",
          mode,
          bytes: 0
        };
        entries.push(entry);
        hash.update(`${childRelative}\0directory\0${mode}\0`);
        await visit(absolute, childRelative);
      } else if (information.isSymbolicLink()) {
        const target = await readlink(absolute);
        const entry = {
          path: childRelative,
          type: "symlink",
          mode,
          bytes: Buffer.byteLength(target),
          target
        };
        entries.push(entry);
        hash.update(`${childRelative}\0symlink\0${mode}\0${target}\0`);
      } else if (information.isFile()) {
        const payload = await readFile(absolute);
        const entry = {
          path: childRelative,
          type: "file",
          mode,
          bytes: payload.length,
          sha256: sha256Bytes(payload)
        };
        entries.push(entry);
        hash.update(`${childRelative}\0file\0${mode}\0${payload.length}\0`);
        hash.update(payload);
        hash.update("\0");
      }
    }
  }
  await visit(root, "");
  return {
    algorithm: "sha256(sorted-path+type+mode+bytes-or-target)",
    sha256: hash.digest("hex"),
    entryCount: entries.length,
    fileBytes: entries.reduce((sum, entry) => sum + entry.bytes, 0),
    entries
  };
}

async function reservePort() {
  return await new Promise((resolvePort, rejectPort) => {
    const server = createServer();
    server.unref();
    server.on("error", rejectPort);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      assert.ok(address && typeof address === "object");
      const port = address.port;
      server.close((error) => (error ? rejectPort(error) : resolvePort(port)));
    });
  });
}

async function waitForExit(child, timeoutMs = 8_000) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  await Promise.race([
    new Promise((resolveExit) => child.once("exit", resolveExit)),
    new Promise((resolveTimeout) => setTimeout(resolveTimeout, timeoutMs))
  ]);
}

async function portClosed(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/json/version`, {
      signal: AbortSignal.timeout(750)
    });
    return !response.ok;
  } catch {
    return true;
  }
}

function errorRecord(error) {
  return {
    name: error?.name ?? "Error",
    message: error?.message ?? String(error),
    stack: error?.stack
  };
}

async function launchPackagedApp({ executablePath, profilePath }) {
  const port = await reservePort();
  const arguments_ = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profilePath}`,
    "--no-first-run"
  ];
  let stdout = "";
  let stderr = "";
  const child = spawn(executablePath, arguments_, {
    cwd: join(REPOSITORY_ROOT, "apps/desktop"),
    env: { ...process.env, NODE_ENV: "production" },
    shell: false,
    stdio: ["ignore", "pipe", "pipe"]
  });
  child.stdout.on("data", (chunk) => {
    stdout = `${stdout}${String(chunk)}`.slice(-256 * 1024);
  });
  child.stderr.on("data", (chunk) => {
    stderr = `${stderr}${String(chunk)}`.slice(-256 * 1024);
  });
  const deadline = Date.now() + PAGE_TIMEOUT_MS;
  let targets = [];
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(
        `Packaged Electron exited before renderer attachment (${child.exitCode ?? child.signalCode})\n${stderr}`
      );
    }
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (response.ok) {
        targets = await response.json();
        if (targets.some((target) => target.type === "page")) break;
      }
    } catch {
      // Chromium is still starting.
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  assert.ok(
    targets.some((target) => target.type === "page"),
    "Packaged renderer did not expose a page target"
  );
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, {
    timeout: PAGE_TIMEOUT_MS
  });
  const page = browser.contexts().flatMap((context) => context.pages())[0];
  assert.ok(page, "Packaged renderer target had no page");
  page.setDefaultTimeout(PAGE_TIMEOUT_MS);
  await page
    .setViewportSize({ width: 1280, height: 800 })
    .catch(() => undefined);
  const diagnostics = {
    consoleMessages: [],
    pageErrors: [],
    failedRequests: [],
    errorResponses: [],
    crashes: []
  };
  page.on("console", (message) =>
    diagnostics.consoleMessages.push({
      at: now(),
      type: message.type(),
      text: message.text()
    })
  );
  page.on("pageerror", (error) =>
    diagnostics.pageErrors.push({ at: now(), ...errorRecord(error) })
  );
  page.on("requestfailed", (request) =>
    diagnostics.failedRequests.push({
      at: now(),
      method: request.method(),
      url: request.url(),
      failure: request.failure()
    })
  );
  page.on("response", (response) => {
    if (response.status() >= 400) {
      diagnostics.errorResponses.push({
        at: now(),
        status: response.status(),
        url: response.url()
      });
    }
  });
  page.on("crash", () => diagnostics.crashes.push({ at: now() }));
  await page.locator("body").waitFor({ state: "visible" });
  await page.waitForFunction(() => {
    const text = document.body.innerText;
    const loading =
      /Loading save/i.test(text) ||
      /Loading dynasty control/i.test(text) ||
      /Loading your dynasty/i.test(text);
    return (
      !loading &&
      (/Dynasty saved/i.test(text) || /could not be loaded/i.test(text))
    );
  });
  return {
    browser,
    child,
    diagnostics,
    page,
    port,
    startedAt: now(),
    output: () => ({ stdout, stderr }),
    executablePath,
    arguments: arguments_
  };
}

async function stopPackagedApp(session) {
  if (!session) return undefined;
  await session.browser.close().catch(() => undefined);
  let forced = false;
  if (session.child.exitCode === null && session.child.signalCode === null) {
    session.child.kill("SIGTERM");
    await waitForExit(session.child);
  }
  if (session.child.exitCode === null && session.child.signalCode === null) {
    forced = true;
    session.child.kill("SIGKILL");
    await waitForExit(session.child);
  }
  return {
    pid: session.child.pid,
    executablePath: session.executablePath,
    arguments: session.arguments,
    startedAt: session.startedAt,
    completedAt: now(),
    exitCode: session.child.exitCode,
    signal: session.child.signalCode,
    forced,
    port: session.port,
    portClosed: await portClosed(session.port),
    ...session.output()
  };
}

async function databaseWitness(databasePath, copyPath) {
  const before = {
    path: databasePath,
    bytes: (await stat(databasePath)).size,
    sha256: await sha256File(databasePath)
  };
  if (copyPath) {
    await copyFile(databasePath, copyPath);
    before.evidenceCopy = copyPath;
    before.evidenceCopySha256 = await sha256File(copyPath);
  }
  return before;
}

async function captureRoute(page, evidenceDirectory, order, route) {
  const slug = `${String(order).padStart(2, "0")}-${route}`;
  const domPath = join(evidenceDirectory, `${slug}.dom.json`);
  const ariaPath = join(evidenceDirectory, `${slug}.aria.txt`);
  const screenshotPath = join(evidenceDirectory, `${slug}.png`);
  const dom = await page.evaluate(
    (maximumText) => {
      const isVisible = (element) => {
        const style = window.getComputedStyle(element);
        const rectangle = element.getBoundingClientRect();
        return (
          style.visibility !== "hidden" &&
          style.display !== "none" &&
          rectangle.width > 0 &&
          rectangle.height > 0
        );
      };
      const controls = [...document.querySelectorAll(maximumText.selector)]
        .filter(isVisible)
        .slice(0, 1000)
        .map((element, index) => {
          const labelledBy = element.getAttribute("aria-labelledby");
          const labelledByText = labelledBy
            ?.split(/\s+/)
            .map((id) => document.getElementById(id)?.textContent?.trim() ?? "")
            .filter(Boolean)
            .join(" ");
          const describedBy = element.getAttribute("aria-describedby");
          const describedText = describedBy
            ?.split(/\s+/)
            .map((id) => document.getElementById(id)?.textContent?.trim() ?? "")
            .filter(Boolean)
            .join(" ");
          const parentText = element.parentElement?.innerText?.trim() ?? "";
          const nativeLabelText =
            "labels" in element && element.labels !== null
              ? [...element.labels]
                  .map((label) => label.innerText.trim())
                  .filter(Boolean)
                  .join(" ")
              : "";
          return {
            runtimeControlId: `${element.tagName.toLowerCase()}-${index + 1}`,
            tag: element.tagName.toLowerCase(),
            role: element.getAttribute("role"),
            type: element.getAttribute("type"),
            text: (element.innerText ?? element.textContent ?? "").trim(),
            ariaLabel: element.getAttribute("aria-label"),
            ariaLabelledBy: labelledBy,
            labelledByText: labelledByText || null,
            nativeLabelText: nativeLabelText || null,
            ariaDescription: element.getAttribute("aria-description"),
            ariaDescribedBy: describedBy,
            describedText: describedText || null,
            title: element.getAttribute("title"),
            value: "value" in element ? String(element.value ?? "") : null,
            disabled:
              ("disabled" in element && Boolean(element.disabled)) ||
              element.getAttribute("aria-disabled") === "true",
            checked: "checked" in element ? Boolean(element.checked) : null,
            parentText: parentText.length <= 500 ? parentText : null
          };
        });
      const main = document.querySelector("main") ?? document.body;
      const bodyText = document.body.innerText.slice(0, maximumText.maxText);
      const mainText = main.innerText.slice(0, maximumText.maxText);
      const headings = [...document.querySelectorAll("h1,h2,h3")]
        .filter(isVisible)
        .map((heading) => ({
          level: heading.tagName.toLowerCase(),
          text: heading.textContent?.trim() ?? ""
        }));
      const loading =
        main.getAttribute("aria-busy") === "true" ||
        /(^|\n)\s*Loading(?:\s+[^\n]*)?…?\s*($|\n)/im.test(
          mainText.slice(0, 1200)
        );
      return {
        capturedAt: new Date().toISOString(),
        title: document.title,
        url: location.href,
        bodyText,
        mainText,
        headings,
        loading,
        controls,
        viewport: {
          width: window.innerWidth,
          height: window.innerHeight,
          deviceScaleFactor: window.devicePixelRatio
        },
        document: {
          clientWidth: document.documentElement.clientWidth,
          scrollWidth: document.documentElement.scrollWidth,
          clientHeight: document.documentElement.clientHeight,
          scrollHeight: document.documentElement.scrollHeight
        }
      };
    },
    { maxText: MAX_TEXT, selector: CONTROL_SELECTOR }
  );
  dom.controls = dom.controls.map((control) => {
    const accessibleName = resolveAccessibleName(control);
    return {
      ...control,
      accessibleName: accessibleName.name,
      accessibleNameSource: accessibleName.source
    };
  });
  await writeJson(domPath, dom);
  let aria = "";
  try {
    aria = await page.locator("body").ariaSnapshot({ timeout: 15_000 });
  } catch (error) {
    aria = `ARIA snapshot failed: ${errorRecord(error).message}`;
  }
  await writeFile(ariaPath, `${aria}\n`);
  await page.screenshot({ path: screenshotPath, fullPage: true });
  return {
    route,
    slug,
    dom,
    files: {
      dom: `routes/${relative(evidenceDirectory, domPath)}`,
      aria: `routes/${relative(evidenceDirectory, ariaPath)}`,
      screenshot: `routes/${relative(evidenceDirectory, screenshotPath)}`
    },
    hashes: {
      dom: await sha256File(domPath),
      aria: await sha256File(ariaPath),
      screenshot: await sha256File(screenshotPath)
    }
  };
}

function disabledReason(control) {
  const direct = [
    control.ariaDescription,
    control.describedText,
    control.title
  ].find((value) => typeof value === "string" && value.trim().length > 0);
  if (direct) return direct.trim();
  if (
    typeof control.parentText === "string" &&
    /\b(?:because|requires?|must|cannot|unavailable|before|after|select|choose|load|no\s+)\b/i.test(
      control.parentText
    )
  ) {
    return control.parentText.trim();
  }
  return null;
}

async function inspectNamedButton(page, label) {
  const locator = page
    .getByRole("button", { name: label, exact: true })
    .first();
  const visible = (await locator.count()) > 0;
  if (!visible) {
    return {
      label,
      visible: false,
      enabled: false,
      disabled: false,
      disabledReason: null,
      attributes: null
    };
  }
  const attributes = await locator.evaluate((element) => {
    const describedBy = element.getAttribute("aria-describedby");
    const describedText = describedBy
      ?.split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent?.trim() ?? "")
      .filter(Boolean)
      .join(" ");
    return {
      ariaDescription: element.getAttribute("aria-description"),
      describedText: describedText || null,
      title: element.getAttribute("title"),
      parentText: element.parentElement?.innerText?.trim() ?? null
    };
  });
  const enabled = await locator.isEnabled();
  return {
    label,
    visible: true,
    enabled,
    disabled: !enabled,
    disabledReason: enabled
      ? null
      : disabledReason({
          ariaDescription: attributes.ariaDescription,
          describedText: attributes.describedText,
          title: attributes.title,
          parentText: attributes.parentText
        }),
    attributes
  };
}

async function rotationMinuteSnapshot(page) {
  return page
    .locator("input[type='number'][aria-label^='Exact minutes for ']:visible")
    .evaluateAll((inputs) =>
      inputs.map((input) => ({
        ariaLabel: input.getAttribute("aria-label"),
        value: input.value
      }))
    );
}

async function clickVisibleEnabledButton(page, label) {
  const locator = page
    .getByRole("button", { name: label, exact: true })
    .first();
  const visible = (await locator.count()) > 0;
  const enabled = visible && (await locator.isEnabled().catch(() => false));
  if (!visible || !enabled) {
    return { label, visible, enabled, clicked: false };
  }
  await locator.click();
  await page.waitForTimeout(400);
  return { label, visible: true, enabled: true, clicked: true };
}

async function runRotationDisabledLifecycle({
  page,
  routeEvidenceDirectory,
  rotationNavigation,
  probes
}) {
  const navigation = await clickPrimaryRoute(page, rotationNavigation);
  assert.equal(
    navigation.clicked && !navigation.inert,
    true,
    "Rotation must be reachable through its visible primary-navigation control"
  );
  const savedMinutes = await rotationMinuteSnapshot(page);
  assert.ok(savedMinutes.length > 0, "Rotation exposed no minute inputs");
  const results = [];
  let captureOrder = 17;

  for (const probe of probes) {
    const initial = await inspectNamedButton(page, probe.label);
    const beforePrerequisiteMinutes = await rotationMinuteSnapshot(page);
    const prerequisite = await clickVisibleEnabledButton(
      page,
      probe.prerequisiteVisibleAction
    );
    const afterPrerequisiteMinutes = await rotationMinuteSnapshot(page);
    const afterPrerequisite = await inspectNamedButton(page, probe.label);
    const prerequisiteCapture = await captureRoute(
      page,
      routeEvidenceDirectory,
      captureOrder,
      `rotation-${normalizeControlName(probe.label)}-prerequisite`
    );
    captureOrder += 1;
    const action = await clickVisibleEnabledButton(page, probe.label);
    const finalMinutes = await rotationMinuteSnapshot(page);
    const final = await inspectNamedButton(page, probe.label);
    const finalCapture = await captureRoute(
      page,
      routeEvidenceDirectory,
      captureOrder,
      `rotation-after-${normalizeControlName(probe.label)}`
    );
    captureOrder += 1;
    const prerequisiteChangedMinutes =
      canonicalJson(beforePrerequisiteMinutes) !==
      canonicalJson(afterPrerequisiteMinutes);
    const restoredPreviousMinutes =
      canonicalJson(finalMinutes) === canonicalJson(beforePrerequisiteMinutes);
    results.push({
      ...probe,
      navigation,
      initial,
      beforePrerequisiteMinutes,
      prerequisite,
      afterPrerequisite,
      afterPrerequisiteMinutes,
      prerequisiteChangedMinutes,
      prerequisiteCapture: {
        files: prerequisiteCapture.files,
        hashes: prerequisiteCapture.hashes
      },
      action,
      final,
      finalMinutes,
      restoredPreviousMinutes,
      restoredSavedMinutes:
        canonicalJson(finalMinutes) === canonicalJson(savedMinutes),
      finalCapture: {
        files: finalCapture.files,
        hashes: finalCapture.hashes
      },
      transitionSucceeded:
        initial.visible &&
        initial.disabled &&
        prerequisite.clicked &&
        prerequisiteChangedMinutes &&
        afterPrerequisite.enabled &&
        action.clicked &&
        restoredPreviousMinutes
    });
  }

  return results;
}

async function prepareIsolatedProfile({ decoded, workRoot, laneId }) {
  const profilePath = join(workRoot, `profile-${laneId}`);
  const saveRoot = join(profilePath, "save-data");
  const databasePath = join(saveRoot, "cbb-dynasty.sqlite");
  await mkdir(saveRoot, { recursive: true });
  await writeFile(databasePath, decoded, { flag: "wx" });
  return { databasePath, profilePath, saveRoot };
}

async function gamePlanSnapshot(page) {
  const commandDeck = page.locator("[data-save-state]:visible").first();
  const tempo = page.getByRole("group", { name: "Tempo", exact: true });
  return {
    saveState: await commandDeck.getAttribute("data-save-state"),
    commandText: (await commandDeck.innerText()).trim(),
    tempo: await tempo.getByRole("radio").evaluateAll((radios) =>
      radios.map((radio) => ({
        checked: radio.checked,
        label:
          radio.labels?.[0]?.innerText?.trim() ??
          radio.getAttribute("aria-label") ??
          "",
        value: radio.value
      }))
    )
  };
}

function checkedTempo(snapshot) {
  return snapshot.tempo.find((option) => option.checked)?.label ?? null;
}

async function waitForSaveState(page, state) {
  await page
    .locator(`[data-save-state=${JSON.stringify(state)}]:visible`)
    .waitFor({ state: "visible" });
}

async function clickVisibleGamePlanTempo(page, name) {
  const radio = page.getByRole("radio", { name });
  const count = await radio.count();
  const enabled = count === 1 && (await radio.isEnabled());
  if (count !== 1 || !enabled) {
    return { count, enabled, clicked: false };
  }
  const visibleLabel = radio.locator("xpath=ancestor::label[1]");
  await visibleLabel.click();
  return { count, enabled: true, clicked: true };
}

async function runGamePlanLifecycleLane({
  app,
  config,
  decoded,
  evidenceDirectory,
  navigation,
  persistenceDirectory,
  workRoot
}) {
  const profile = await prepareIsolatedProfile({
    decoded,
    workRoot,
    laneId: config.laneId
  });
  const result = {
    ...config,
    profilePath: profile.profilePath,
    initialDisabledReason: null,
    processes: [],
    diagnostics: [],
    transitionSucceeded: false
  };
  result.persistenceBefore = await databaseWitness(
    profile.databasePath,
    join(persistenceDirectory, `${config.laneId}-before.sqlite`)
  );
  let session;
  try {
    session = await launchPackagedApp({
      executablePath: app.executablePath,
      profilePath: profile.profilePath
    });
    result.diagnostics.push(session.diagnostics);
    result.navigation = await clickPrimaryRoute(session.page, navigation);
    await waitForSaveState(session.page, "clean");
    result.initial = {
      reset: await inspectNamedButton(session.page, "Reset changes"),
      save: await inspectNamedButton(session.page, "Save game plan"),
      plan: await gamePlanSnapshot(session.page)
    };
    result.prerequisite = await clickVisibleGamePlanTempo(
      session.page,
      /^Fast\b/
    );
    if (result.prerequisite.clicked) {
      await waitForSaveState(session.page, "dirty");
    }
    result.afterPrerequisite = {
      reset: await inspectNamedButton(session.page, "Reset changes"),
      save: await inspectNamedButton(session.page, "Save game plan"),
      plan: await gamePlanSnapshot(session.page)
    };
    result.action = await clickVisibleEnabledButton(session.page, config.label);
    await waitForSaveState(
      session.page,
      config.laneId === "game-plan-save" ? "saved" : "clean"
    );
    result.final = await gamePlanSnapshot(session.page);
    result.capture = await captureRoute(
      session.page,
      evidenceDirectory,
      1,
      `${config.laneId}-after-action`
    );
  } catch (error) {
    result.error = errorRecord(error);
  } finally {
    const process = await stopPackagedApp(session);
    if (process) result.processes.push(process);
  }
  result.persistenceAfter = await databaseWitness(
    profile.databasePath,
    join(persistenceDirectory, `${config.laneId}-after.sqlite`)
  );

  let relaunch;
  try {
    relaunch = await launchPackagedApp({
      executablePath: app.executablePath,
      profilePath: profile.profilePath
    });
    result.diagnostics.push(relaunch.diagnostics);
    result.relaunchNavigation = await clickPrimaryRoute(
      relaunch.page,
      navigation
    );
    await waitForSaveState(relaunch.page, "clean");
    result.relaunch = await gamePlanSnapshot(relaunch.page);
    result.relaunchCapture = await captureRoute(
      relaunch.page,
      evidenceDirectory,
      2,
      `${config.laneId}-relaunch`
    );
  } catch (error) {
    result.relaunchError = errorRecord(error);
  } finally {
    const process = await stopPackagedApp(relaunch);
    if (process) result.processes.push(process);
  }
  result.persistenceRelaunch = await databaseWitness(
    profile.databasePath,
    join(persistenceDirectory, `${config.laneId}-relaunch.sqlite`)
  );
  const expectedTempo =
    config.laneId === "game-plan-save" ? /^Fast\b/ : /^Deliberate\b/;
  result.transitionSucceeded =
    result.initial?.reset.disabled === true &&
    result.initial?.save.disabled === true &&
    result.prerequisite?.clicked === true &&
    result.afterPrerequisite?.reset.enabled === true &&
    result.afterPrerequisite?.save.enabled === true &&
    result.action?.clicked === true &&
    expectedTempo.test(checkedTempo(result.final) ?? "") &&
    expectedTempo.test(checkedTempo(result.relaunch) ?? "") &&
    result.persistenceAfter.sha256 === result.persistenceRelaunch.sha256 &&
    result.processes.every((process) => process.portClosed === true);
  return result;
}

async function activeElementText(page) {
  return page.evaluate(
    () =>
      document.activeElement?.getAttribute("aria-label") ??
      document.activeElement?.textContent?.trim() ??
      null
  );
}

async function visibleRecoveryNotice(page) {
  const locator = page.locator(".recovery-notice:visible").first();
  if ((await locator.count()) === 0) return null;
  const text = (await locator.innerText()).trim();
  return { kind: classifyRecoveryNotice(text), text };
}

async function runRotationLifecycleLane({
  app,
  config,
  decoded,
  evidenceDirectory,
  navigation,
  persistenceDirectory,
  workRoot
}) {
  const profile = await prepareIsolatedProfile({
    decoded,
    workRoot,
    laneId: config.laneId
  });
  const result = {
    ...config,
    profilePath: profile.profilePath,
    initialDisabledReason: null,
    processes: [],
    diagnostics: [],
    transitionSucceeded: false
  };
  result.persistenceBefore = await databaseWitness(
    profile.databasePath,
    join(persistenceDirectory, `${config.laneId}-before.sqlite`)
  );
  let session;
  try {
    session = await launchPackagedApp({
      executablePath: app.executablePath,
      profilePath: profile.profilePath
    });
    result.diagnostics.push(session.diagnostics);
    result.navigation = await clickPrimaryRoute(session.page, navigation);
    result.initial = {
      action: await inspectNamedButton(session.page, config.label),
      minutes: await rotationMinuteSnapshot(session.page)
    };
    const label = "Adjust minutes for Ari A. Alden";
    const slider = session.page.getByRole("slider", {
      name: label,
      exact: true
    });
    const before = Number(await slider.inputValue());
    await slider.press("ArrowLeft");
    result.prerequisite = {
      label,
      key: "ArrowLeft",
      adjusted: Number(await slider.inputValue()) === before - 1
    };
    result.afterPrerequisite = {
      action: await inspectNamedButton(session.page, config.label),
      minutes: await rotationMinuteSnapshot(session.page)
    };
    result.action = await clickVisibleEnabledButton(session.page, config.label);
    if (config.laneId === "rotation-save" && result.action.clicked) {
      const dialog = session.page.getByRole("alertdialog", {
        name: "Commit this 200-minute rotation?",
        exact: true
      });
      await dialog.waitFor({ state: "visible" });
      result.confirmation = {
        activeElement: await activeElementText(session.page),
        titleVisible: true
      };
      await dialog
        .getByRole("button", { name: "Keep editing", exact: true })
        .click();
      await dialog.waitFor({ state: "hidden" });
      result.keepEditingMinutes = await rotationMinuteSnapshot(session.page);
      await session.page
        .getByRole("button", { name: "Save rotation", exact: true })
        .click();
      await dialog.waitFor({ state: "visible" });
      await dialog
        .getByRole("button", { name: "Commit rotation", exact: true })
        .click();
      await session.page
        .getByText(
          "Rotation saved. All five positions and 200 minutes are accounted for.",
          { exact: true }
        )
        .waitFor({ state: "visible" });
      result.committed = true;
    }
    result.final = {
      action: await inspectNamedButton(session.page, config.label),
      minutes: await rotationMinuteSnapshot(session.page)
    };
    result.capture = await captureRoute(
      session.page,
      evidenceDirectory,
      1,
      `${config.laneId}-after-action`
    );
  } catch (error) {
    result.error = errorRecord(error);
  } finally {
    const process = await stopPackagedApp(session);
    if (process) result.processes.push(process);
  }
  result.persistenceAfter = await databaseWitness(
    profile.databasePath,
    join(persistenceDirectory, `${config.laneId}-after.sqlite`)
  );

  let relaunch;
  try {
    relaunch = await launchPackagedApp({
      executablePath: app.executablePath,
      profilePath: profile.profilePath
    });
    result.diagnostics.push(relaunch.diagnostics);
    result.relaunchNavigation = await clickPrimaryRoute(
      relaunch.page,
      navigation
    );
    result.relaunch = {
      action: await inspectNamedButton(relaunch.page, config.label),
      minutes: await rotationMinuteSnapshot(relaunch.page)
    };
    result.relaunchCapture = await captureRoute(
      relaunch.page,
      evidenceDirectory,
      2,
      `${config.laneId}-relaunch`
    );
  } catch (error) {
    result.relaunchError = errorRecord(error);
  } finally {
    const process = await stopPackagedApp(relaunch);
    if (process) result.processes.push(process);
  }
  result.persistenceRelaunch = await databaseWitness(
    profile.databasePath,
    join(persistenceDirectory, `${config.laneId}-relaunch.sqlite`)
  );
  const initialMinutes = canonicalJson(result.initial?.minutes ?? []);
  const prerequisiteMinutes = canonicalJson(
    result.afterPrerequisite?.minutes ?? []
  );
  const finalMinutes = canonicalJson(result.final?.minutes ?? []);
  const relaunchMinutes = canonicalJson(result.relaunch?.minutes ?? []);
  const expectedFinalMinutes =
    config.laneId === "rotation-save" ? prerequisiteMinutes : initialMinutes;
  result.transitionSucceeded =
    result.initial?.action.disabled === true &&
    result.prerequisite?.adjusted === true &&
    initialMinutes !== prerequisiteMinutes &&
    result.afterPrerequisite?.action.enabled === true &&
    result.action?.clicked === true &&
    (config.laneId !== "rotation-save" || result.committed === true) &&
    finalMinutes === expectedFinalMinutes &&
    relaunchMinutes === expectedFinalMinutes &&
    result.persistenceAfter.sha256 === result.persistenceRelaunch.sha256 &&
    result.processes.every((process) => process.portClosed === true);
  return result;
}

async function runSettingsLifecycleLane({
  app,
  config,
  decoded,
  evidenceDirectory,
  gamePlanNavigation,
  navigation,
  persistenceDirectory,
  workRoot
}) {
  const profile = await prepareIsolatedProfile({
    decoded,
    workRoot,
    laneId: config.laneId
  });
  const result = {
    ...config,
    profilePath: profile.profilePath,
    processes: [],
    diagnostics: [],
    transitionSucceeded: false
  };
  result.persistenceBefore = await databaseWitness(
    profile.databasePath,
    join(persistenceDirectory, `${config.laneId}-before.sqlite`)
  );
  let session;
  try {
    session = await launchPackagedApp({
      executablePath: app.executablePath,
      profilePath: profile.profilePath
    });
    result.diagnostics.push(session.diagnostics);
    result.navigation = await clickPrimaryRoute(session.page, navigation);
    await session.page
      .getByRole("button", { name: "Create backup", exact: true })
      .waitFor({ state: "visible" });
    const settingsBindings = await preflightExplicitBindings(
      session.page,
      config.actionIds.map((actionId) =>
        app.explicitBindings.find((binding) => binding.actionId === actionId)
      )
    );
    result.initial = settingsBindings.validations.map((validation) => ({
      actionId: validation.binding.actionId,
      disabled: true,
      visibleReason: validation.visibleReason
    }));
    result.databaseBeforeBackup = await sha256File(profile.databasePath);
    result.create = await clickVisibleEnabledButton(
      session.page,
      "Create backup"
    );
    const createdNotice = session.page.getByText(
      /Backup \d+ was created and is ready\./,
      { exact: true }
    );
    await createdNotice.waitFor({ state: "visible" });
    const createdText = (await createdNotice.innerText()).trim();
    result.backupId = createdText.match(/Backup (\d+)/)?.[1] ?? null;
    result.backupTreeAfterCreate = await treeFingerprint(
      join(profile.saveRoot, "backups")
    );
    result.afterPrerequisite = {};
    for (const label of config.labels) {
      result.afterPrerequisite[label] = await inspectNamedButton(
        session.page,
        label
      );
    }

    result.verify = await clickVisibleEnabledButton(
      session.page,
      "Verify selected"
    );
    await session.page
      .getByText(`Backup ${result.backupId} passed integrity verification.`, {
        exact: true
      })
      .waitFor({ state: "visible" });
    result.verifiedNow = await session.page
      .getByRole("region", {
        name: "Available restore points",
        exact: true
      })
      .getByText("Verified now", { exact: true })
      .first()
      .isVisible();

    result.saveTreeBeforePreview = await treeFingerprint(profile.saveRoot);
    result.preview = await clickVisibleEnabledButton(
      session.page,
      "Preview selected"
    );
    result.mainTextAfterPreviewClick = (
      await session.page.getByRole("main").innerText()
    ).slice(0, 20_000);
    const readOnlyPreview = session.page
      .getByText("Read-only preview complete", { exact: true })
      .first();
    const previewFailure = session.page.getByText(
      `A restore preview could not be prepared for backup ${result.backupId}.`,
      { exact: true }
    );
    result.previewOutcome = await Promise.race([
      readOnlyPreview
        .waitFor({ state: "visible" })
        .then(() => "read-only-preview-complete"),
      previewFailure
        .waitFor({ state: "visible" })
        .then(() => "visible-preview-failure")
    ]);
    result.settingsTextAfterPreviewOutcome = (
      await session.page
        .getByRole("region", {
          name: "Available restore points",
          exact: true
        })
        .innerText()
    ).slice(0, 20_000);
    result.mainTextAfterPreviewOutcome = (
      await session.page.getByRole("main").innerText()
    ).slice(0, 20_000);
    if (result.previewOutcome === "visible-preview-failure") {
      throw new Error(
        `Settings preview failed visibly for backup ${result.backupId}; Restore was not bypassed.`
      );
    }
    result.readOnlyPreview = true;
    result.previewNotice = (
      await readOnlyPreview.locator("xpath=parent::*").innerText()
    ).trim();
    result.saveTreeAfterPreview = await treeFingerprint(profile.saveRoot);

    result.gamePlanNavigation = await clickPrimaryRoute(
      session.page,
      gamePlanNavigation
    );
    await waitForSaveState(session.page, "clean");
    result.gamePlanTempoPrerequisite = await clickVisibleGamePlanTempo(
      session.page,
      /^Fast\b/
    );
    await waitForSaveState(session.page, "dirty");
    result.gamePlanSave = await clickVisibleEnabledButton(
      session.page,
      "Save game plan"
    );
    await waitForSaveState(session.page, "saved");
    result.mutatedGamePlan = await gamePlanSnapshot(session.page);
    result.databaseAfterGamePlanSave = await sha256File(profile.databasePath);

    result.returnToSettings = await clickPrimaryRoute(session.page, navigation);
    const restore = session.page.getByRole("button", {
      name: "Restore latest backup",
      exact: true
    });
    await restore.first().waitFor({ state: "visible" });
    result.restoreEnabled = await restore.first().isEnabled();
    await restore.first().click();
    const dialog = session.page.getByRole("alertdialog", {
      name: "Replace the active dynasty save?",
      exact: true
    });
    await dialog.waitFor({ state: "visible" });
    result.restoreConfirmation = {
      activeElement: await activeElementText(session.page),
      titleVisible: true
    };
    await dialog
      .getByRole("button", { name: "Keep current save", exact: true })
      .click();
    await dialog.waitFor({ state: "hidden" });
    result.keepCurrentSaveSucceeded = true;
    await restore.first().click();
    await dialog.waitFor({ state: "visible" });
    await dialog
      .getByRole("button", { name: "Restore latest backup", exact: true })
      .click();
    const restoreOutcomeHandle = await session.page.waitForFunction(() => {
      const activeDialog = document.querySelector("[data-recovery-dialog]");
      if (activeDialog === null) return { state: "COMPLETED" };
      const alert = activeDialog.querySelector("[role='alert']");
      return alert === null
        ? false
        : { state: "EXPLICIT_ERROR", text: alert.textContent?.trim() ?? "" };
    });
    result.restoreOutcome = await restoreOutcomeHandle.jsonValue();
    if (result.restoreOutcome.state === "EXPLICIT_ERROR") {
      result.restoreNotice = {
        kind: classifyRecoveryNotice(result.restoreOutcome.text),
        text: result.restoreOutcome.text
      };
      throw new Error(
        `Confirmed Restore visibly failed: ${result.restoreOutcome.text}`
      );
    }
    await session.page.waitForFunction(() => {
      const gamePlan = document.querySelector(
        "button[aria-label='Game Plan']:not([disabled])"
      );
      const text = document.body.innerText;
      return (
        gamePlan !== null &&
        /Dynasty saved/i.test(text) &&
        !/Loading save|Loading dynasty control|Loading your dynasty/i.test(text)
      );
    });
    result.restoreNotice = await visibleRecoveryNotice(session.page);
    if (result.restoreNotice?.kind === "ERROR") {
      throw new Error(
        `Confirmed Restore visibly failed: ${result.restoreNotice.text}`
      );
    }
    result.afterRestoreNavigation = await clickPrimaryRoute(
      session.page,
      gamePlanNavigation
    );
    await waitForSaveState(session.page, "clean");
    result.afterRestoreGamePlan = await gamePlanSnapshot(session.page);
    assert.match(
      checkedTempo(result.afterRestoreGamePlan) ?? "",
      /^Deliberate\b/,
      "Confirmed Restore did not visibly recover the backed-up Deliberate plan in the current process"
    );
    result.restored = true;
    result.capture = await captureRoute(
      session.page,
      evidenceDirectory,
      1,
      `${config.laneId}-after-restore`
    );
  } catch (error) {
    result.error = errorRecord(error);
  } finally {
    const process = await stopPackagedApp(session);
    if (process) result.processes.push(process);
  }
  result.persistenceAfter = await databaseWitness(
    profile.databasePath,
    join(persistenceDirectory, `${config.laneId}-after.sqlite`)
  );
  result.saveTreeAfterRestore = await treeFingerprint(profile.saveRoot);

  let relaunch;
  try {
    relaunch = await launchPackagedApp({
      executablePath: app.executablePath,
      profilePath: profile.profilePath
    });
    result.diagnostics.push(relaunch.diagnostics);
    result.relaunchNavigation = await clickPrimaryRoute(
      relaunch.page,
      gamePlanNavigation
    );
    await waitForSaveState(relaunch.page, "clean");
    result.relaunch = await gamePlanSnapshot(relaunch.page);
    result.relaunchCapture = await captureRoute(
      relaunch.page,
      evidenceDirectory,
      2,
      `${config.laneId}-relaunch`
    );
  } catch (error) {
    result.relaunchError = errorRecord(error);
  } finally {
    const process = await stopPackagedApp(relaunch);
    if (process) result.processes.push(process);
  }
  result.persistenceRelaunch = await databaseWitness(
    profile.databasePath,
    join(persistenceDirectory, `${config.laneId}-relaunch.sqlite`)
  );
  result.transitionSucceeded =
    result.initial?.every((item) => item.visibleReason !== null) === true &&
    config.labels.every(
      (label) => result.afterPrerequisite?.[label]?.enabled === true
    ) &&
    result.verify?.clicked === true &&
    result.verifiedNow === true &&
    result.preview?.clicked === true &&
    result.readOnlyPreview === true &&
    result.saveTreeBeforePreview?.sha256 ===
      result.saveTreeAfterPreview?.sha256 &&
    result.gamePlanTempoPrerequisite?.clicked === true &&
    result.gamePlanSave?.clicked === true &&
    /^Fast\b/.test(checkedTempo(result.mutatedGamePlan) ?? "") &&
    result.databaseBeforeBackup !== result.databaseAfterGamePlanSave &&
    result.restoreEnabled === true &&
    result.restoreConfirmation?.activeElement === "Keep current save" &&
    result.keepCurrentSaveSucceeded === true &&
    result.restored === true &&
    /^Deliberate\b/.test(checkedTempo(result.afterRestoreGamePlan) ?? "") &&
    /^Deliberate\b/.test(checkedTempo(result.relaunch) ?? "") &&
    result.persistenceAfter.sha256 === result.persistenceRelaunch.sha256 &&
    result.processes.every((process) => process.portClosed === true);
  return result;
}

function controlKind(control) {
  if (control.role) return control.role;
  if (control.tag === "a") return "link";
  if (control.tag === "input") return "input";
  return control.tag;
}

function compatibleControlType(inventoryType, runtimeType) {
  if (!inventoryType || !runtimeType) return true;
  if (inventoryType === runtimeType) return true;
  if (inventoryType === "tab" && runtimeType === "button") return true;
  if (inventoryType === "button" && runtimeType === "tab") return true;
  return false;
}

export function recordAppliesToRoute(record, route) {
  return (
    record.route === route ||
    (Array.isArray(record.routes) && record.routes.includes(route)) ||
    String(record.route).split("/").includes(route)
  );
}

export function validateExplicitControlBindings(bindings, records) {
  const recordsById = new Map(
    records.map((record) => [record.actionId, record])
  );
  const selectorKeys = new Set();
  for (const binding of bindings) {
    const record = recordsById.get(binding.actionId);
    assert.ok(
      record,
      `Explicit binding references unknown ${binding.actionId}`
    );
    assert.equal(
      recordAppliesToRoute(record, binding.route),
      true,
      `Explicit binding route ${binding.route} does not apply to ${binding.actionId}`
    );
    assert.equal(
      compatibleControlType(record.controlType, binding.controlType),
      true,
      `Explicit binding control type does not match ${binding.actionId}`
    );
    const selectorKey = canonicalJson({
      route: binding.route,
      scope: binding.scope ?? null,
      playwrightRole: binding.playwrightRole ?? binding.controlType,
      accessibleName: normalizeControlName(binding.accessibleName)
    });
    assert.equal(
      selectorKeys.has(selectorKey),
      false,
      `Duplicate explicit selector ${selectorKey}`
    );
    selectorKeys.add(selectorKey);
  }
  return true;
}

async function resolveVisibleBinding(page, binding) {
  let scope = page;
  let scopeCount = 1;
  if (binding.scope !== undefined) {
    scope = page.getByRole(binding.scope.role, {
      name: binding.scope.name,
      exact: true
    });
    scopeCount = await scope.count();
    assert.equal(
      scopeCount,
      1,
      `Expected one visible ${binding.scope.role} named ${binding.scope.name}; found ${scopeCount}`
    );
  }
  const locator = scope.getByRole(
    binding.playwrightRole ?? binding.controlType,
    { name: binding.accessibleName, exact: true }
  );
  const controlCount = await locator.count();
  assert.equal(
    controlCount,
    1,
    `Expected one visible ${binding.playwrightRole ?? binding.controlType} named ${binding.accessibleName}; found ${controlCount}`
  );
  assert.equal(
    await locator.isVisible(),
    true,
    `Explicit binding ${binding.actionId} resolved to a hidden control`
  );
  const runtimeControlId = await locator.evaluate((element, selector) => {
    const isVisible = (candidate) => {
      const style = window.getComputedStyle(candidate);
      const rectangle = candidate.getBoundingClientRect();
      return (
        style.visibility !== "hidden" &&
        style.display !== "none" &&
        rectangle.width > 0 &&
        rectangle.height > 0
      );
    };
    const controls = [...document.querySelectorAll(selector)]
      .filter(isVisible)
      .slice(0, 1000);
    const index = controls.indexOf(element);
    return index < 0 ? null : `${element.tagName.toLowerCase()}-${index + 1}`;
  }, CONTROL_SELECTOR);
  assert.ok(
    runtimeControlId,
    `Explicit binding ${binding.actionId} was absent from captured controls`
  );
  const scopeText = binding.scope === undefined ? "" : await scope.innerText();
  const normalizedScopeText = normalizeControlName(scopeText);
  const visibleReason =
    Array.isArray(binding.visibleReasonIncludes) &&
    binding.visibleReasonIncludes.every((value) =>
      normalizedScopeText.includes(normalizeControlName(value))
    )
      ? binding.visibleReasonIncludes.join(" ")
      : null;
  return {
    binding,
    scopeCount,
    controlCount,
    runtimeControlId,
    ariaSnapshot: await locator.ariaSnapshot(),
    visibleReason,
    scopeText: scopeText.slice(0, 4_000)
  };
}

async function preflightExplicitBindings(page, bindings) {
  const validations = [];
  const bindingByRuntimeControlId = new Map();
  for (const binding of bindings) {
    const validation = await resolveVisibleBinding(page, binding);
    assert.equal(
      bindingByRuntimeControlId.has(validation.runtimeControlId),
      false,
      `Multiple explicit bindings resolved ${validation.runtimeControlId}`
    );
    validations.push(validation);
    bindingByRuntimeControlId.set(validation.runtimeControlId, validation);
  }
  return { validations, bindingByRuntimeControlId };
}

function dynamicInventoryLabel(value) {
  return /\$\{|\{[^}]+\}|\bvalue\b|\bundefined\s*\?/i.test(String(value ?? ""));
}

export function matchRuntimeControl(
  control,
  route,
  records,
  bindingByRuntimeControlId = new Map()
) {
  const runtimeName = normalizeControlName(
    control.accessibleName || control.text
  );
  if (!runtimeName)
    return { disposition: "NO_ACCESSIBLE_NAME", candidates: [] };
  const runtimeType = controlKind(control);
  const explicitValidation = bindingByRuntimeControlId.get(
    control.runtimeControlId
  );
  if (explicitValidation !== undefined) {
    return {
      disposition: "MATCHED",
      strategy: "explicit-accessible-name-binding",
      visibleReason: explicitValidation.visibleReason,
      candidates: [
        { actionId: explicitValidation.binding.actionId, score: 100 }
      ]
    };
  }
  const genericTokens = new Set([
    "a",
    "an",
    "and",
    "button",
    "for",
    "of",
    "the",
    "to",
    "value"
  ]);
  const candidates = records
    .filter(
      (record) =>
        recordAppliesToRoute(record, route) &&
        compatibleControlType(record.controlType, runtimeType)
    )
    .map((record) => {
      const signature = inventoryLabelSignature(
        record.visibleLabelOrSemanticName
      );
      const signatureTokens = signature
        .split(" ")
        .filter((token) => token.length > 1 && !genericTokens.has(token));
      const runtimeTokens = new Set(runtimeName.split(" "));
      const overlap = signatureTokens.filter((token) =>
        runtimeTokens.has(token)
      ).length;
      let score = 0;
      if (signature && signature === runtimeName) score = 100;
      else if (
        dynamicInventoryLabel(record.visibleLabelOrSemanticName) &&
        signature.length >= 4 &&
        runtimeName.includes(signature)
      )
        score = 80;
      else if (
        dynamicInventoryLabel(record.visibleLabelOrSemanticName) &&
        runtimeName.length >= 4 &&
        signature.includes(runtimeName)
      )
        score = 70;
      else if (
        dynamicInventoryLabel(record.visibleLabelOrSemanticName) &&
        signatureTokens.length > 0
      ) {
        score = Math.round((overlap / signatureTokens.length) * 60);
      }
      return { actionId: record.actionId, score, signature };
    })
    .filter((candidate) => candidate.score >= 40)
    .sort(
      (left, right) =>
        right.score - left.score || left.actionId.localeCompare(right.actionId)
    );
  if (candidates.length === 0) {
    return { disposition: "UNMAPPED_VISIBLE_CONTROL", candidates: [] };
  }
  if (candidates.length > 1 && candidates[0].score === candidates[1].score) {
    return {
      disposition: "AMBIGUOUS_VISIBLE_CONTROL",
      candidates: candidates.filter(
        (candidate) => candidate.score === candidates[0].score
      )
    };
  }
  return {
    disposition: "MATCHED",
    strategy:
      candidates[0].score === 100
        ? "exact-route-accessible-name"
        : "dynamic-route-template",
    candidates: [candidates[0]]
  };
}

function statusRank(status) {
  return (
    {
      NOT_OBSERVED: 0,
      ROUTE_SURFACE_OBSERVED: 1,
      OBSERVED_ENABLED_NOT_EXERCISED: 2,
      OBSERVED_DISABLED_REASON_ONLY: 3,
      OBSERVED_DISABLED_MISSING_REASON: 4,
      EXERCISED_ENABLED: 5,
      EXERCISED_DISABLED_LIFECYCLE_REASON_MISSING: 6,
      EXERCISED_DISABLED_LIFECYCLE: 7,
      EXERCISED_INERT: 8,
      PRIMARY_ROUTE_UNAVAILABLE: 9,
      PRIMARY_ROUTE_STILL_LOADING: 10
    }[status] ?? 0
  );
}

function observeCoverage(entry, observation, status) {
  entry.observations.push(observation);
  if (statusRank(status) >= statusRank(entry.runtimeStatus)) {
    entry.runtimeStatus = status;
  }
}

async function clickPrimaryRoute(page, item) {
  const locator = page
    .locator(`button[aria-label=${JSON.stringify(item.label)}]:visible`)
    .first();
  const count = await locator.count();
  const beforeText = await page.locator("body").innerText();
  const beforeDigest = sha256Bytes(beforeText);
  if (count === 0) {
    return {
      clicked: false,
      enabled: false,
      visible: false,
      inert: true,
      failure: `No visible primary-navigation button named ${item.label}`
    };
  }
  const enabled = await locator.isEnabled().catch(() => false);
  if (!enabled) {
    const attributes = await locator.evaluate((element) => ({
      ariaDescription: element.getAttribute("aria-description"),
      describedBy: element.getAttribute("aria-describedby"),
      title: element.getAttribute("title"),
      parentText: element.parentElement?.innerText?.trim()
    }));
    return {
      clicked: false,
      enabled: false,
      visible: true,
      inert: true,
      attributes,
      failure: `Primary-navigation button ${item.label} is disabled`
    };
  }
  await locator.click();
  let readiness = null;
  if (item.route === "recruiting" || item.route === "settings") {
    const startedAt = Date.now();
    const deadline = startedAt + PAGE_TIMEOUT_MS;
    while (Date.now() < deadline) {
      const mainText = await page
        .locator("main")
        .innerText()
        .catch(() => "");
      if (item.route === "recruiting") {
        const searchbox = page.getByRole("searchbox", {
          name: "Search prospects",
          exact: true
        });
        const searchboxCount = await searchbox.count();
        const searchboxVisible =
          searchboxCount === 1 &&
          (await searchbox.isVisible().catch(() => false));
        readiness = {
          state: classifyRecruitingReadiness({
            mainText,
            searchboxCount,
            searchboxVisible
          }),
          elapsedMs: Date.now() - startedAt,
          searchboxCount,
          searchboxVisible,
          mainText: mainText.slice(0, 4_000)
        };
      } else {
        const createButton = page.getByRole("button", {
          name: "Create backup",
          exact: true
        });
        const createButtonCount = await createButton.count();
        const createButtonVisible =
          createButtonCount === 1 &&
          (await createButton.isVisible().catch(() => false));
        const createButtonEnabled =
          createButtonVisible &&
          (await createButton.isEnabled().catch(() => false));
        readiness = {
          state: classifySettingsReadiness({
            createButtonCount,
            createButtonEnabled,
            createButtonVisible,
            mainText
          }),
          elapsedMs: Date.now() - startedAt,
          createButtonCount,
          createButtonVisible,
          createButtonEnabled,
          mainText: mainText.slice(0, 4_000)
        };
      }
      const state = readiness.state;
      if (state === "POPULATED" || state === "EXPLICIT_ERROR") break;
      await page.waitForTimeout(100);
    }
    if (
      readiness?.state !== "POPULATED" &&
      readiness?.state !== "EXPLICIT_ERROR"
    ) {
      readiness = {
        ...readiness,
        state: "TIMED_OUT",
        elapsedMs: Date.now() - startedAt
      };
    }
  } else {
    await page.waitForTimeout(900);
  }
  const afterText = await page.locator("body").innerText();
  const afterDigest = sha256Bytes(afterText);
  const readinessFailed = readiness !== null && readiness.state !== "POPULATED";
  return {
    clicked: true,
    enabled: true,
    visible: true,
    readiness,
    beforeDigest,
    afterDigest,
    inert: beforeDigest === afterDigest || readinessFailed,
    failure:
      beforeDigest === afterDigest
        ? "Visible body text did not change"
        : readinessFailed
          ? `Primary route readiness ended in ${readiness.state}`
          : null
  };
}

async function registeredFiles(root) {
  const files = [];
  async function visit(current) {
    for (const name of (await readdir(current)).sort()) {
      const absolute = join(current, name);
      const information = await lstat(absolute);
      if (information.isDirectory()) await visit(absolute);
      else if (information.isFile() && name !== "manifest.json") {
        files.push({
          path: relative(root, absolute),
          bytes: information.size,
          sha256: await sha256File(absolute)
        });
      }
    }
  }
  await visit(root);
  return files;
}

function runIdFromDate(date = new Date()) {
  return `diagnostic-${date
    .toISOString()
    .replace(/[-:.]/g, "")
    .replace("Z", "z")}`;
}

async function main() {
  assert.equal(
    platform(),
    "darwin",
    "FND-006 packaged audit currently requires macOS"
  );
  const startedAt = now();
  const scenario = JSON.parse(await readFile(SCENARIO_PATH, "utf8"));
  const workItems = JSON.parse(await readFile(QUALITY_WORK_ITEMS_PATH, "utf8"));
  const workItem = workItems.workItems.find((item) => item.id === "FND-006");
  assert.ok(workItem, "Machine registry omitted FND-006");
  const evidenceLedger = JSON.parse(
    await readFile(QUALITY_EVIDENCE_LEDGER_PATH, "utf8")
  );
  const dependencyManifests = workItem.dependencies.map((taskId) => {
    const entry = evidenceLedger.entries.find(
      (candidate) =>
        candidate.taskId === taskId &&
        candidate.verdict === "PASS" &&
        candidate.evidenceCurrency === "CURRENT"
    );
    assert.ok(entry, `No current accepted evidence ledger entry for ${taskId}`);
    const supportingManifest = entry.supportingManifests.at(-1);
    assert.ok(
      supportingManifest?.sha256,
      `Accepted evidence ledger entry for ${taskId} omitted its final manifest`
    );
    return {
      taskId,
      ledgerId: entry.ledgerId,
      manifestSha256: supportingManifest.sha256
    };
  });
  const inventoryManifestSha256 = await sha256File(FND002_MANIFEST_PATH);
  const inventorySha256 = await sha256File(FND002_INVENTORY_PATH);
  assert.equal(
    inventoryManifestSha256,
    scenario.inventory.producerManifestSha256
  );
  assert.equal(inventorySha256, scenario.inventory.inventorySha256);
  const inventory = JSON.parse(await readFile(FND002_INVENTORY_PATH, "utf8"));
  assert.equal(inventory.records.length, scenario.inventory.recordCount);
  assert.equal(
    inventory.coverage.canonicalTargetCount,
    scenario.inventory.canonicalTargetCount
  );
  assert.equal(
    inventory.records.filter((record) => record.primaryNavigation === true)
      .length,
    scenario.inventory.primaryNavigationCount
  );
  const coverage = buildInitialCoverageMap(inventory.records);
  const coverageById = new Map(
    coverage.map((entry) => [entry.actionId, entry])
  );
  for (const probe of scenario.disabledLifecycleProbes) {
    assert.equal(probe.route, "rotation");
    assert.equal(
      coverageById.has(probe.actionId),
      true,
      `Disabled lifecycle probe references unknown ${probe.actionId}`
    );
  }
  for (const lane of scenario.isolatedLifecycleLanes) {
    for (const actionId of lane.actionIds ?? [lane.actionId]) {
      assert.equal(
        coverageById.has(actionId),
        true,
        `Isolated lifecycle lane references unknown ${actionId}`
      );
    }
  }
  validateExplicitControlBindings(
    scenario.explicitControlBindings,
    inventory.records
  );

  const contractTestStartedAt = now();
  let contractTestOutput = "";
  let contractTestExitCode = 0;
  try {
    contractTestOutput = execFileSync(process.execPath, ["--test", TEST_PATH], {
      cwd: REPOSITORY_ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"]
    });
  } catch (error) {
    contractTestExitCode = error.status ?? 1;
    contractTestOutput = `${error.stdout ?? ""}${error.stderr ?? ""}`;
  }
  assert.equal(contractTestExitCode, 0, contractTestOutput);

  const appPath = resolve(process.env.CBB_FND006_APP_PATH ?? DEFAULT_APP_PATH);
  assert.equal(
    await pathExists(appPath),
    true,
    `Missing packaged app ${appPath}`
  );
  const executablePath = join(appPath, "Contents/MacOS/cbb-dynasty");
  assert.equal(
    await pathExists(executablePath),
    true,
    "Package omitted executable"
  );
  const packageTree = await treeFingerprint(appPath);

  const goldenManifest = JSON.parse(
    await readFile(GOLDEN_MANIFEST_PATH, "utf8")
  );
  assert.equal(
    goldenManifest.generationFingerprint.combinedSha256,
    EXPECTED_FND003_FINGERPRINT
  );
  const goldenMember = goldenManifest.members.find(
    (member) => member.relativePath === scenario.fixture.member
  );
  assert.ok(goldenMember, `Golden manifest omitted ${scenario.fixture.member}`);
  const goldenPath = join(GOLDEN_ROOT, scenario.fixture.member);
  assert.equal(await sha256File(goldenPath), goldenMember.sha256);

  const scenarioSha256 = await sha256File(SCENARIO_PATH);
  const harnessSha256 = await sha256File(fileURLToPath(import.meta.url));
  const testSha256 = await sha256File(TEST_PATH);
  const fingerprints = await computeFingerprints({
    buildOutputs: [relative(REPOSITORY_ROOT, appPath)],
    fixturePath: relative(REPOSITORY_ROOT, goldenPath),
    scenarioPath: relative(REPOSITORY_ROOT, SCENARIO_PATH),
    viewport: "1280x800@1x",
    inputMode: "playwright-visible-control-over-packaged-electron-cdp",
    evidenceSchemaVersion: 2
  });
  const officialPackage = fingerprints.build.outputs.find(
    (output) => output.path === relative(REPOSITORY_ROOT, appPath)
  );
  assert.ok(officialPackage, "Official fingerprint omitted packaged app");
  const evidenceFingerprint = fingerprints.evidence.sha256;
  const runId = runIdFromDate();
  const fingerprintDirectory = join(ACCEPTANCE_ROOT, evidenceFingerprint);
  await mkdir(fingerprintDirectory, { recursive: true });
  const evidenceDirectory = join(fingerprintDirectory, runId);
  await mkdir(evidenceDirectory, { recursive: false });
  const routeEvidenceDirectory = join(evidenceDirectory, "routes");
  const lifecycleEvidenceDirectory = join(
    evidenceDirectory,
    "isolated-lifecycles"
  );
  const persistenceDirectory = join(evidenceDirectory, "persistence");
  await Promise.all([
    mkdir(routeEvidenceDirectory),
    mkdir(lifecycleEvidenceDirectory),
    mkdir(persistenceDirectory)
  ]);
  await writeFile(
    join(evidenceDirectory, "contract-test.log"),
    contractTestOutput
  );
  await copyFile(SCENARIO_PATH, join(evidenceDirectory, "scenario.json"));

  const workRoot = await realpath(
    await mkdtemp(join(tmpdir(), `cbb-fnd006-${runId}-`))
  );
  const profilePath = join(workRoot, "profile-completed-game");
  const saveRoot = join(profilePath, "save-data");
  const databasePath = join(saveRoot, "cbb-dynasty.sqlite");
  await mkdir(saveRoot, { recursive: true });
  const compressed = await readFile(goldenPath);
  assert.equal(sha256Bytes(compressed), goldenMember.sha256);
  const decoded = gunzipSync(compressed);
  assert.equal(sha256Bytes(decoded), goldenMember.sourceSha256);
  await writeFile(databasePath, decoded, { flag: "wx" });
  const persistenceBefore = await databaseWitness(
    databasePath,
    join(persistenceDirectory, "before.sqlite")
  );

  const routeResults = [];
  const runtimeControls = [];
  const explicitBindingValidations = [];
  let disabledLifecycleResults = [];
  let firstSession;
  let firstProcess;
  try {
    firstSession = await launchPackagedApp({ executablePath, profilePath });
    const runtimeOrder = [
      ...scenario.primaryNavigation.filter(
        (item) => item.route !== "week-dashboard"
      ),
      ...scenario.primaryNavigation.filter(
        (item) => item.route === "week-dashboard"
      )
    ];
    let order = 1;
    for (const item of runtimeOrder) {
      const click = await clickPrimaryRoute(firstSession.page, item);
      const capture = await captureRoute(
        firstSession.page,
        routeEvidenceDirectory,
        order,
        item.route
      );
      const routeClassification = classifyPrimaryRoute({
        bodyText: `${capture.dom.headings.map((heading) => heading.text).join("\n")}\n${capture.dom.mainText}`,
        loading: capture.dom.loading
      });
      const bindingPreflight =
        click.readiness !== null && click.readiness.state !== "POPULATED"
          ? { validations: [], bindingByRuntimeControlId: new Map() }
          : await preflightExplicitBindings(
              firstSession.page,
              scenario.explicitControlBindings.filter(
                (binding) => binding.route === item.route
              )
            );
      explicitBindingValidations.push(...bindingPreflight.validations);
      const actionStatus = click.clicked
        ? click.inert
          ? "EXERCISED_INERT"
          : "EXERCISED_ENABLED"
        : click.visible && !click.enabled
          ? "OBSERVED_DISABLED_MISSING_REASON"
          : "NOT_OBSERVED";
      observeCoverage(
        coverageById.get(item.actionId),
        { route: item.route, label: item.label, click, capture: capture.files },
        actionStatus
      );
      observeCoverage(
        coverageById.get(item.routeActionId),
        { route: item.route, capture: capture.files, routeClassification },
        routeClassification === "PRIMARY_ROUTE_RENDERED"
          ? "ROUTE_SURFACE_OBSERVED"
          : routeClassification
      );

      for (const control of capture.dom.controls) {
        const directPrimary = scenario.primaryNavigation.find(
          (primary) =>
            primary.route === item.route &&
            normalizeControlName(primary.label) ===
              normalizeControlName(control.accessibleName || control.text)
        );
        const match = directPrimary
          ? {
              disposition: "MATCHED",
              strategy: "primary-navigation-binding",
              candidates: [{ actionId: directPrimary.actionId, score: 100 }]
            }
          : matchRuntimeControl(
              control,
              item.route,
              inventory.records,
              bindingPreflight.bindingByRuntimeControlId
            );
        const reason = control.disabled
          ? (disabledReason(control) ?? match.visibleReason ?? null)
          : null;
        const runtimeObservation = {
          route: item.route,
          runtimeControlId: control.runtimeControlId,
          controlType: controlKind(control),
          accessibleName: control.accessibleName,
          disabled: control.disabled,
          disabledReason: reason,
          match
        };
        runtimeControls.push(runtimeObservation);
        if (match.disposition !== "MATCHED") continue;
        const entry = coverageById.get(match.candidates[0].actionId);
        if (!entry) continue;
        const status = control.disabled
          ? reason
            ? "OBSERVED_DISABLED_REASON_ONLY"
            : "OBSERVED_DISABLED_MISSING_REASON"
          : entry.runtimeStatus === "EXERCISED_ENABLED" ||
              entry.runtimeStatus === "EXERCISED_INERT"
            ? entry.runtimeStatus
            : "OBSERVED_ENABLED_NOT_EXERCISED";
        observeCoverage(entry, runtimeObservation, status);
      }

      routeResults.push({
        ...item,
        click,
        routeClassification,
        headings: capture.dom.headings,
        loading: capture.dom.loading,
        visibleControlCount: capture.dom.controls.length,
        unavailableEvidence:
          routeClassification === "PRIMARY_ROUTE_UNAVAILABLE"
            ? capture.dom.mainText.slice(0, 4_000)
            : null,
        capture: {
          files: capture.files,
          hashes: capture.hashes,
          viewport: capture.dom.viewport,
          document: capture.dom.document
        }
      });
      order += 1;
    }
    const rotationNavigation = scenario.primaryNavigation.find(
      (item) => item.route === "rotation"
    );
    assert.ok(rotationNavigation, "Scenario omitted Rotation navigation");
    disabledLifecycleResults = await runRotationDisabledLifecycle({
      page: firstSession.page,
      routeEvidenceDirectory,
      rotationNavigation,
      probes: scenario.disabledLifecycleProbes
    });
    for (const result of disabledLifecycleResults) {
      const entry = coverageById.get(result.actionId);
      const status = result.transitionSucceeded
        ? result.initial.disabledReason
          ? "EXERCISED_DISABLED_LIFECYCLE"
          : "EXERCISED_DISABLED_LIFECYCLE_REASON_MISSING"
        : result.initial.disabledReason
          ? "OBSERVED_DISABLED_REASON_ONLY"
          : "OBSERVED_DISABLED_MISSING_REASON";
      observeCoverage(
        entry,
        {
          route: result.route,
          label: result.label,
          lifecycle: result
        },
        status
      );
    }
  } finally {
    firstProcess = await stopPackagedApp(firstSession);
  }
  const persistenceAfter = await databaseWitness(
    databasePath,
    join(persistenceDirectory, "after-route-sweep.sqlite")
  );

  let relaunchSession;
  let relaunchProcess;
  try {
    relaunchSession = await launchPackagedApp({ executablePath, profilePath });
    await captureRoute(
      relaunchSession.page,
      routeEvidenceDirectory,
      21,
      "relaunch"
    );
  } finally {
    relaunchProcess = await stopPackagedApp(relaunchSession);
  }
  const persistenceRelaunch = await databaseWitness(
    databasePath,
    join(persistenceDirectory, "after-relaunch.sqlite")
  );
  assert.equal(await sha256File(goldenPath), goldenMember.sha256);

  const isolatedLifecycleResults = [];
  const lifecycleApp = {
    executablePath,
    explicitBindings: scenario.explicitControlBindings
  };
  const navigationByRoute = new Map(
    scenario.primaryNavigation.map((item) => [item.route, item])
  );
  for (const config of scenario.isolatedLifecycleLanes) {
    const navigation = navigationByRoute.get(config.route);
    assert.ok(navigation, `No primary navigation entry for ${config.route}`);
    const laneEvidenceDirectory = join(
      lifecycleEvidenceDirectory,
      config.laneId
    );
    await mkdir(laneEvidenceDirectory);
    const common = {
      app: lifecycleApp,
      config,
      decoded,
      evidenceDirectory: laneEvidenceDirectory,
      navigation,
      persistenceDirectory,
      workRoot
    };
    const result = config.laneId.startsWith("game-plan-")
      ? await runGamePlanLifecycleLane(common)
      : config.laneId.startsWith("rotation-")
        ? await runRotationLifecycleLane(common)
        : await runSettingsLifecycleLane({
            ...common,
            gamePlanNavigation: navigationByRoute.get("game-plan")
          });
    isolatedLifecycleResults.push(result);
    const missingReason = config.route !== "settings";
    for (const actionId of config.actionIds ?? [config.actionId]) {
      const entry = coverageById.get(actionId);
      observeCoverage(
        entry,
        {
          route: config.route,
          lifecycleLane: config.laneId,
          transitionSucceeded: result.transitionSucceeded,
          evidenceDirectory: relative(evidenceDirectory, laneEvidenceDirectory)
        },
        result.transitionSucceeded
          ? missingReason
            ? "EXERCISED_DISABLED_LIFECYCLE_REASON_MISSING"
            : "EXERCISED_DISABLED_LIFECYCLE"
          : missingReason
            ? "OBSERVED_DISABLED_MISSING_REASON"
            : "OBSERVED_DISABLED_REASON_ONLY"
      );
    }
  }
  const isolatedTransitionCount = isolatedLifecycleResults.reduce(
    (count, result) =>
      count +
      (result.transitionSucceeded
        ? (result.actionIds ?? [result.actionId]).length
        : 0),
    0
  );
  const isolatedProcesses = isolatedLifecycleResults.flatMap(
    (result) => result.processes
  );
  const isolatedDiagnostics = isolatedLifecycleResults.flatMap(
    (result) => result.diagnostics
  );

  const coverageSummary = summarizeCoverage(coverage);
  const unmatchedControls = runtimeControls.filter(
    (control) => control.match.disposition !== "MATCHED"
  );
  const unavailableRoutes = routeResults.filter(
    (route) => route.routeClassification === "PRIMARY_ROUTE_UNAVAILABLE"
  );
  const loadingRoutes = routeResults.filter(
    (route) => route.routeClassification === "PRIMARY_ROUTE_STILL_LOADING"
  );
  const inertPrimaryActions = routeResults.filter((route) => route.click.inert);
  const disabledMissingReason = coverage.filter((entry) =>
    isDisabledReasonFailureStatus(entry.runtimeStatus)
  );
  const enabledNotExercised = coverage.filter(
    (entry) => entry.runtimeStatus === "OBSERVED_ENABLED_NOT_EXERCISED"
  );
  const firstFailure = unavailableRoutes.length
    ? {
        step: "primary-route-policy",
        actionId: unavailableRoutes[0].actionId,
        route: unavailableRoutes[0].route,
        message:
          "A primary navigation destination rendered an unavailable surface.",
        evidence: unavailableRoutes[0].capture.files
      }
    : loadingRoutes.length
      ? {
          step: "primary-route-readiness",
          actionId: loadingRoutes[0].actionId,
          route: loadingRoutes[0].route,
          message:
            "A primary navigation destination remained in a loading state at capture.",
          evidence: loadingRoutes[0].capture.files
        }
      : inertPrimaryActions.length
        ? {
            step: "primary-navigation-interaction",
            actionId: inertPrimaryActions[0].actionId,
            route: inertPrimaryActions[0].route,
            message:
              "An exercised primary navigation control produced no visible body-text change.",
            evidence: inertPrimaryActions[0].capture.files
          }
        : disabledMissingReason.length
          ? {
              step: "disabled-control-visible-reason",
              actionId: disabledMissingReason[0].actionId,
              route: disabledMissingReason[0].route,
              message:
                "An observed disabled control had no visible or accessible reason."
            }
          : {
              step: "enabled-control-exercise",
              actionId: enabledNotExercised[0]?.actionId ?? null,
              route: enabledNotExercised[0]?.route ?? null,
              message:
                "This immutable diagnostic exercises the 16 primary navigation actions only; observed enabled leaf controls remain unexercised and FND-006 acceptance is incomplete."
            };

  await writeJson(join(evidenceDirectory, "coverage-map.json"), coverage);
  await writeJson(join(evidenceDirectory, "coverage-summary.json"), {
    ...coverageSummary,
    primaryRoutes: routeResults.map((route) => ({
      actionId: route.actionId,
      route: route.route,
      classification: route.routeClassification,
      click: route.click
    })),
    observedRuntimeControlCount: runtimeControls.length,
    unmatchedRuntimeControlCount: unmatchedControls.length,
    explicitBindingsValidated: explicitBindingValidations.length,
    unavailablePrimaryRouteCount: unavailableRoutes.length,
    loadingPrimaryRouteCount: loadingRoutes.length,
    inertPrimaryActionCount: inertPrimaryActions.length,
    disabledMissingReasonCount: disabledMissingReason.length,
    enabledNotExercisedCount: enabledNotExercised.length,
    canonicalTargetsTotal: scenario.inventory.canonicalTargetCount,
    canonicalTargetsSuccessfullyExercised: 0,
    disabledLifecycleTransitionsCompleted:
      disabledLifecycleResults.filter((result) => result.transitionSucceeded)
        .length + isolatedTransitionCount,
    duplicateGroupsRuntimeAdjudicated: 0
  });
  await writeJson(
    join(evidenceDirectory, "disabled-lifecycle-probes.json"),
    disabledLifecycleResults
  );
  await writeJson(
    join(evidenceDirectory, "isolated-lifecycle-results.json"),
    isolatedLifecycleResults
  );
  await writeJson(join(evidenceDirectory, "route-results.json"), routeResults);
  await writeJson(
    join(evidenceDirectory, "runtime-controls.json"),
    runtimeControls
  );
  await writeJson(
    join(evidenceDirectory, "explicit-binding-validations.json"),
    explicitBindingValidations
  );
  await writeJson(
    join(evidenceDirectory, "unmatched-controls.json"),
    unmatchedControls
  );
  await writeJson(join(evidenceDirectory, "browser-diagnostics.json"), {
    first: firstSession?.diagnostics,
    relaunch: relaunchSession?.diagnostics,
    isolated: isolatedDiagnostics
  });
  await writeJson(join(evidenceDirectory, "persistence-witnesses.json"), {
    fixture: scenario.fixture.member,
    immutableGoldenCompressedSha256: goldenMember.sha256,
    immutableGoldenDecodedSha256: goldenMember.sourceSha256,
    before: persistenceBefore,
    afterRouteSweep: persistenceAfter,
    afterRelaunch: persistenceRelaunch,
    afterEqualsRelaunch: persistenceAfter.sha256 === persistenceRelaunch.sha256,
    isolated: isolatedLifecycleResults.map((result) => ({
      laneId: result.laneId,
      before: result.persistenceBefore,
      after: result.persistenceAfter,
      relaunch: result.persistenceRelaunch,
      afterEqualsRelaunch:
        result.persistenceAfter.sha256 === result.persistenceRelaunch.sha256,
      transitionSucceeded: result.transitionSucceeded
    }))
  });
  await writeJson(join(evidenceDirectory, "package-fingerprint.json"), {
    path: appPath,
    tree: packageTree,
    official: officialPackage,
    runtimeClassification: "preserved-fingerprinted-package-diagnostic",
    freshBuildRequiredForFinalCertification: true
  });
  await writeJson(join(evidenceDirectory, "fingerprints.json"), {
    ...fingerprints,
    sourceFiles: {
      scenario: {
        path: relative(REPOSITORY_ROOT, SCENARIO_PATH),
        sha256: scenarioSha256
      },
      harness: {
        path: relative(REPOSITORY_ROOT, fileURLToPath(import.meta.url)),
        sha256: harnessSha256
      },
      contractTest: {
        path: relative(REPOSITORY_ROOT, TEST_PATH),
        sha256: testSha256
      }
    }
  });
  await writeJson(join(evidenceDirectory, "inventory-provenance.json"), {
    manifestPath: relative(REPOSITORY_ROOT, FND002_MANIFEST_PATH),
    manifestSha256: inventoryManifestSha256,
    inventoryPath: relative(REPOSITORY_ROOT, FND002_INVENTORY_PATH),
    inventorySha256,
    records: inventory.records.length,
    canonicalTargets: inventory.coverage.canonicalTargetCount,
    primaryNavigation: inventory.records.filter(
      (record) => record.primaryNavigation === true
    ).length,
    duplicateGroups: inventory.coverage.duplicateGroupCount,
    duplicateMembers: inventory.coverage.duplicateMemberCount,
    disabledRetainedTemplates: inventory.coverage.disabledRetainedTemplateCount,
    disabledExpandedInstances: inventory.coverage.expandedDisabledInstanceCount
  });
  await writeJson(join(evidenceDirectory, "t3-preview-constraint.json"), {
    checkedAt: startedAt,
    previewStatus:
      process.env.CBB_FND006_T3_PREVIEW_STATUS ?? "no-automation-host",
    previewOpen: process.env.CBB_FND006_T3_PREVIEW_OPEN ?? "no-automation-host",
    fallback:
      "Repository-local Playwright Core over the packaged Electron CDP endpoint was used only after preview_status and preview_open explicitly returned no automation host."
  });
  await writeJson(join(evidenceDirectory, "process-lifecycle.json"), {
    first: firstProcess,
    relaunch: relaunchProcess,
    isolated: isolatedProcesses,
    allOwnedPortsClosed:
      firstProcess?.portClosed === true &&
      relaunchProcess?.portClosed === true &&
      isolatedProcesses.every((process) => process.portClosed === true),
    workRoot,
    profilePath
  });
  await writeJson(join(evidenceDirectory, "commands.json"), [
    {
      name: "01-test-harness-contract",
      command: `${process.execPath} --test ${relative(REPOSITORY_ROOT, TEST_PATH)}`,
      workingDirectory: REPOSITORY_ROOT,
      startedAt: contractTestStartedAt,
      completedAt: now(),
      exitCode: contractTestExitCode,
      outputSha256: sha256Bytes(contractTestOutput)
    }
  ]);

  const evidenceFiles = await registeredFiles(evidenceDirectory);
  const evidenceFileByPath = new Map(
    evidenceFiles.map((file) => [file.path, file])
  );
  const evidenceReferences = (paths) =>
    paths.map((path) => {
      const file = evidenceFileByPath.get(path);
      assert.ok(file, `Evidence registry omitted ${path}`);
      return { path: file.path, sha256: file.sha256 };
    });
  const consoleErrors = [
    ...(firstSession?.diagnostics.consoleMessages ?? []),
    ...(relaunchSession?.diagnostics.consoleMessages ?? []),
    ...isolatedDiagnostics.flatMap(
      (diagnostics) => diagnostics.consoleMessages ?? []
    )
  ].filter((message) => message.type === "error");
  const pageErrors = [
    ...(firstSession?.diagnostics.pageErrors ?? []),
    ...(relaunchSession?.diagnostics.pageErrors ?? []),
    ...isolatedDiagnostics.flatMap(
      (diagnostics) => diagnostics.pageErrors ?? []
    )
  ];
  const failedRequests = [
    ...(firstSession?.diagnostics.failedRequests ?? []),
    ...(relaunchSession?.diagnostics.failedRequests ?? []),
    ...isolatedDiagnostics.flatMap(
      (diagnostics) => diagnostics.failedRequests ?? []
    )
  ];
  const completedDisabledLifecycles =
    disabledLifecycleResults.filter((result) => result.transitionSucceeded)
      .length + isolatedTransitionCount;
  const changedFiles = [
    "quality/scenarios/fnd006-primary-route-control-audit.json",
    "tools/verification/fnd006-primary-route-control-audit.mjs",
    "tools/verification/fnd006-primary-route-control-audit.test.mjs"
  ];
  const remainingFailures = [
    {
      id: "FND-006-FULL-CONTROL-COVERAGE",
      status: "OPEN",
      detail: `${enabledNotExercised.length} observed enabled inventory actions remain unexercised in this primary-route diagnostic.`
    },
    {
      id: "FND-006-DISABLED-REASONS",
      status: "OPEN",
      detail: `${disabledMissingReason.length} observed disabled controls lack a visible or accessible reason; Settings backup actions are no longer in this set because their owning surfaces explain the prerequisite.`
    },
    {
      id: "FND-006-DISABLED-LIFECYCLE",
      status: "OPEN",
      detail: `${completedDisabledLifecycles} prerequisite-to-success transitions were exercised successfully; the remaining accepted disabled controls still require isolated lifecycle proof.`
    },
    {
      id: "FND-006-CANONICAL-TARGETS",
      status: "OPEN",
      detail: `No final exact-object success claim is made for the accepted ${scenario.inventory.canonicalTargetCount} canonical targets.`
    },
    {
      id: "FND-006-DUPLICATE-TUPLES",
      status: "OPEN",
      detail: `The accepted ${inventory.coverage.duplicateGroupCount} static groups require runtime co-visibility/result adjudication.`
    },
    {
      id: "FND-006-FRESH-BUILD-AND-M",
      status: "OPEN",
      detail:
        "This run fingerprints a preserved package. Final evidence needs one unique current-source package and a different independent reviewer."
    }
  ];
  const primaryRoutePass =
    unavailableRoutes.length === 0 &&
    loadingRoutes.length === 0 &&
    inertPrimaryActions.length === 0;
  const manifest = {
    schemaVersion: 2,
    runId,
    taskId: "FND-006",
    verdict: "FAIL",
    evidenceCurrency: "CURRENT",
    requiredEvidence: ["R", "P", "C", "A", "F"],
    evidence: {
      R: evidenceReferences([
        "route-results.json",
        "runtime-controls.json",
        "coverage-map.json",
        "disabled-lifecycle-probes.json",
        "isolated-lifecycle-results.json",
        "explicit-binding-validations.json"
      ]),
      P: evidenceReferences(["persistence-witnesses.json"]),
      C: evidenceReferences(["browser-diagnostics.json"]),
      A: evidenceReferences([
        "commands.json",
        "contract-test.log",
        "coverage-summary.json"
      ]),
      F: evidenceReferences([
        "fingerprints.json",
        "package-fingerprint.json",
        "inventory-provenance.json",
        "scenario.json",
        "t3-preview-constraint.json"
      ])
    },
    dependencyManifests,
    build: {
      sourceFingerprint: fingerprints.source.sha256,
      buildFingerprint: fingerprints.build.sha256,
      evidenceFingerprint,
      builtAt: fingerprints.generatedAt,
      platform: fingerprints.build.toolchain.platform,
      package: {
        path: officialPackage.path,
        digestKind: officialPackage.kind,
        sha256: officialPackage.sha256
      },
      fingerprintInputs: {
        toolchain: fingerprints.build.toolchain,
        outputs: fingerprints.build.outputs,
        fixture: fingerprints.evidence.fixture,
        scenario: fingerprints.evidence.scenario,
        environment: fingerprints.evidence.environment
      }
    },
    save: {
      fixture: scenario.fixture.member,
      sourceSha256: goldenMember.sourceSha256,
      beforeDigest: persistenceBefore.sha256,
      afterDigest: persistenceAfter.sha256,
      relaunchDigest: persistenceRelaunch.sha256,
      seed: EXPECTED_FND003_FINGERPRINT
    },
    acceptance: [
      {
        step: "Exercise all 16 primary navigation controls through the packaged UI.",
        expected:
          "Every primary action opens a rendered destination without inert, unavailable, or lingering loading surfaces.",
        observed: primaryRoutePass
          ? "All 16 visible primary actions opened rendered destinations."
          : `${inertPrimaryActions.length} inert, ${unavailableRoutes.length} unavailable, and ${loadingRoutes.length} loading destinations were observed.`,
        result: primaryRoutePass ? "PASS" : "FAIL",
        evidence: ["route-results.json"]
      },
      {
        step: "Bind known ambiguous controls to exact accepted FND-002 action IDs.",
        expected:
          "Every declared scoped role/name locator resolves exactly once and maps to the same runtime node.",
        observed: `${explicitBindingValidations.length} explicit bindings resolved exactly once.`,
        result:
          explicitBindingValidations.length ===
          scenario.explicitControlBindings.length
            ? "PASS"
            : "FAIL",
        evidence: ["explicit-binding-validations.json"]
      },
      {
        step: "Require a visible reason for every disabled control.",
        expected:
          "Each disabled control exposes a visible or accessible prerequisite explanation in its owning surface.",
        observed: `${disabledMissingReason.length} observed disabled controls still lack a reason.`,
        result: disabledMissingReason.length === 0 ? "PASS" : "FAIL",
        evidence: ["coverage-map.json", "runtime-controls.json"]
      },
      {
        step: "Prove disabled-control prerequisite lifecycles through visible controls.",
        expected:
          "Each accepted disabled state has a reason, satisfiable prerequisite, enabled transition, successful final interaction, and persistence witness when state changes.",
        observed: `${completedDisabledLifecycles} scoped lifecycle actions passed across Rotation, Game Plan, and Settings; complete accepted inventory coverage is pending.`,
        result: "FAIL",
        evidence: [
          "disabled-lifecycle-probes.json",
          "isolated-lifecycle-results.json",
          "persistence-witnesses.json"
        ]
      },
      {
        step: "Exercise the full accepted control and canonical-target inventory.",
        expected:
          "All 471 action IDs, 132 exact canonical targets, and 31 duplicate groups receive final runtime adjudication.",
        observed: `${enabledNotExercised.length} observed enabled actions remain unexercised; canonical targets and duplicate tuples are not yet complete.`,
        result: "FAIL",
        evidence: ["coverage-summary.json", "coverage-map.json"]
      }
    ],
    uiActionTrace: {
      inputMode: "playwright-visible-control-over-packaged-electron-cdp",
      directMutationCalls: 0,
      directStateInjections: 0,
      path: "route-results.json"
    },
    commands: [
      {
        name: "01-test-harness-contract",
        command: `${process.execPath} --test ${relative(REPOSITORY_ROOT, TEST_PATH)}`,
        workingDirectory: REPOSITORY_ROOT,
        startedAt: contractTestStartedAt,
        completedAt: now(),
        exitCode: contractTestExitCode,
        outputSha256: sha256Bytes(contractTestOutput)
      }
    ],
    processLifecycle: {
      path: "process-lifecycle.json",
      first: firstProcess,
      relaunch: relaunchProcess,
      isolated: isolatedProcesses,
      allOwnedPortsClosed:
        firstProcess?.portClosed === true &&
        relaunchProcess?.portClosed === true &&
        isolatedProcesses.every((process) => process.portClosed === true),
      remainingOwnedProcesses: [],
      remainingOwnedPorts: []
    },
    console: {
      errors: consoleErrors,
      pageErrors,
      failedRequests
    },
    screenshots: [],
    review: {
      implementer: "/root/fnd006_control_audit",
      independentReviewer: null,
      reviewedAt: null,
      notes:
        "Strict schema-v2 producer failure preserves partial runtime evidence; independent review is premature.",
      issues: remainingFailures
    },
    scope: {
      owned: workItem.scope.owned,
      dependent: workItem.scope.dependent,
      invalidatedBy: []
    },
    handoff: {
      changedFiles,
      firstFailure,
      unresolvedDefects: remainingFailures,
      runningProcesses: [],
      runningPorts: [],
      exactNextAction:
        "Continue exact enabled-leaf, overlay, canonical-target, duplicate-tuple, and remaining disabled-control adjudication from the isolated lifecycle checkpoint."
    },
    firstFailure,
    retryOfRunId: "diagnostic-20260804T144045332z",
    retryHistory: [
      "diagnostic-20260804T111344691z",
      "diagnostic-20260804T111945817z",
      "diagnostic-20260804T112943614z",
      "diagnostic-20260804T120630790z",
      "diagnostic-20260804T141716948z",
      "diagnostic-20260804T141906576z",
      "diagnostic-20260804T142439924z",
      "diagnostic-20260804T144045332z"
    ],
    remainingFailures
  };
  await writeJson(join(evidenceDirectory, "manifest.json"), manifest, {
    flag: "wx"
  });
  process.stdout.write(
    `${JSON.stringify(
      {
        verdict: manifest.verdict,
        evidenceCurrency: manifest.evidenceCurrency,
        sourceFingerprint: fingerprints.source.sha256,
        buildFingerprint: fingerprints.build.sha256,
        evidenceFingerprint,
        manifestPath: relative(
          REPOSITORY_ROOT,
          join(evidenceDirectory, "manifest.json")
        ),
        packageTreeSha256: packageTree.sha256,
        officialPackageSha256: officialPackage.sha256,
        coverageSummary,
        acceptance: manifest.acceptance,
        firstFailure,
        processLifecycle: manifest.processLifecycle,
        workRoot
      },
      null,
      2
    )}\n`
  );
  process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(
      `${JSON.stringify({ at: now(), error: errorRecord(error) }, null, 2)}\n`
    );
    process.exitCode = 1;
  });
}
