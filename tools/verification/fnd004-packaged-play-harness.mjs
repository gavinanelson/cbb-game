import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  readlink,
  realpath,
  stat,
  writeFile
} from "node:fs/promises";
import { createServer } from "node:net";
import { arch, hostname, platform, release, tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

import { chromium } from "playwright-core";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPOSITORY_ROOT = resolve(HERE, "../..");
const DESKTOP_ROOT = join(REPOSITORY_ROOT, "apps/desktop");
const SCENARIO_PATH = join(
  REPOSITORY_ROOT,
  "quality/scenarios/fnd004-packaged-play.json"
);
const GOLDEN_ROOT = join(REPOSITORY_ROOT, "packages/test-fixtures/golden/v1");
const GOLDEN_MANIFEST_PATH = join(GOLDEN_ROOT, "manifest.json");
const ACCEPTANCE_ROOT = join(REPOSITORY_ROOT, "artifacts/acceptance/FND-004");
const TRANSITION_TIMEOUT_MILLISECONDS = Number.parseInt(
  process.env.CBB_FND004_TRANSITION_TIMEOUT_MS ?? "20000",
  10
);
const PAGE_TIMEOUT_MILLISECONDS = 60_000;
const MAX_CAPTURED_TEXT = 80_000;
const EXPECTED_FND003_FINGERPRINT =
  "4c5b743e1872e09b36764c0307500fe9e63297a6d99bc2a9b692a9f650802c3d";
const FND003_DEPENDENCY_MANIFEST = join(
  REPOSITORY_ROOT,
  "artifacts/acceptance/FND-003",
  EXPECTED_FND003_FINGERPRINT,
  "independent-review-certification-20260804t073648z/manifest.json"
);

const DEFECT_TARGET_CONTRACTS = Object.freeze([
  {
    caseId: "reported-play-failure-instant",
    expectation: "defect-target",
    mode: "instant",
    label: "Instant",
    member: "reported-play-failure/primary.sqlite.gz"
  },
  {
    caseId: "reported-play-failure-watch",
    expectation: "defect-target",
    mode: "watch",
    label: "Watch",
    member: "reported-play-failure/primary.sqlite.gz"
  },
  {
    caseId: "reported-play-failure-live-coach",
    expectation: "defect-target",
    mode: "liveCoach",
    label: "Live Coach",
    member: "reported-play-failure/primary.sqlite.gz"
  }
]);
const POSITIVE_CONTROL_CONTRACT = Object.freeze({
  caseId: "generated-due-game-positive-control",
  expectation: "positive-control",
  mode: "instant",
  label: "Instant",
  member: "regular-season-due-game/mode-instant.sqlite.gz"
});
const CASE_CONTRACTS = Object.freeze([
  ...DEFECT_TARGET_CONTRACTS,
  POSITIVE_CONTROL_CONTRACT
]);

const EXCLUDED_SOURCE_PREFIXES = Object.freeze([
  ".git/",
  ".playwright-cli/",
  "node_modules/",
  "target/",
  "output/",
  "artifacts/",
  "apps/desktop/.cbb-preview/",
  "apps/desktop/artifacts/",
  "apps/desktop/build/",
  "apps/desktop/dist/",
  "apps/desktop/dist-electron/",
  "apps/desktop/release/",
  "packages/contracts/dist/",
  "packages/data-packs/dist/",
  "packages/test-fixtures/dist/"
]);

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

export function fingerprintValue(domain, value) {
  return sha256Bytes(`${domain}\0${canonicalJson(value)}`);
}

export function includeSourcePath(path) {
  const normalized = path.split(sep).join("/");
  if (
    normalized.endsWith("/.DS_Store") ||
    normalized === ".DS_Store" ||
    normalized.endsWith(".log")
  ) {
    return false;
  }
  return !EXCLUDED_SOURCE_PREFIXES.some((prefix) =>
    normalized.startsWith(prefix)
  );
}

export function packageOutputRelativePath(sourceDigest, runId) {
  assert.match(sourceDigest, /^[a-f0-9]{64}$/);
  assert.match(runId, /^producer-[0-9]{8}t[0-9]{9}z$/);
  return `release/fnd004-${sourceDigest.slice(0, 16)}-${runId}`;
}

export function modeMember(mode) {
  const contract = DEFECT_TARGET_CONTRACTS.find(
    (candidate) => candidate.mode === mode
  );
  assert.ok(contract, `Unknown FND-004 game mode: ${mode}`);
  return contract.member;
}

export function positiveControlMember() {
  return POSITIVE_CONTROL_CONTRACT.member;
}

export function classifyCaseOutcome({
  expectation,
  reachedStartControl,
  clickedStartControl,
  gameSessionStarted,
  visibleFailureRecorded,
  relaunchInspected
}) {
  assert.ok(
    expectation === "defect-target" || expectation === "positive-control",
    `Unknown FND-004 case expectation: ${expectation}`
  );
  if (!relaunchInspected) {
    return {
      harnessVerdict: "FAIL",
      productFlowVerdict: gameSessionStarted ? "PASS" : "FAIL",
      classification: "RELAUNCH_NOT_PROVED"
    };
  }
  if (expectation === "positive-control") {
    if (reachedStartControl && clickedStartControl && gameSessionStarted) {
      return {
        harnessVerdict: "PASS",
        productFlowVerdict: "PASS",
        classification: "POSITIVE_CONTROL_STARTED"
      };
    }
    return {
      harnessVerdict: "FAIL",
      productFlowVerdict: "FAIL",
      classification: "POSITIVE_CONTROL_FAILED"
    };
  }
  if (gameSessionStarted) {
    return {
      harnessVerdict: "FAIL",
      productFlowVerdict: "PASS",
      classification: "DEFECT_TARGET_UNEXPECTEDLY_STARTED"
    };
  }
  if (!visibleFailureRecorded) {
    return {
      harnessVerdict: "FAIL",
      productFlowVerdict: "FAIL",
      classification: "DEFECT_TARGET_FAILURE_NOT_PROVED"
    };
  }
  return {
    harnessVerdict: "PASS",
    productFlowVerdict: "FAIL",
    classification: "CAUGHT_REPORTED_PLAY_FAILURE"
  };
}

function commandVersion(command, args) {
  try {
    return execFileSync(command, args, {
      cwd: REPOSITORY_ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"]
    }).trim();
  } catch (error) {
    return `unavailable: ${error instanceof Error ? error.message : String(error)}`;
  }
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

async function sourceFingerprint() {
  const output = execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
    {
      cwd: REPOSITORY_ROOT,
      encoding: "buffer",
      maxBuffer: 32 * 1024 * 1024
    }
  );
  const paths = output
    .toString("utf8")
    .split("\0")
    .filter(Boolean)
    .filter(includeSourcePath)
    .sort();
  const hash = createHash("sha256");
  let bytes = 0;
  const inventory = [];
  for (const path of paths) {
    const absolutePath = join(REPOSITORY_ROOT, path);
    const metadata = await lstat(absolutePath);
    let payload;
    let type;
    if (metadata.isSymbolicLink()) {
      payload = Buffer.from(await readlink(absolutePath));
      type = "symlink";
    } else if (metadata.isFile()) {
      payload = await readFile(absolutePath);
      type = "file";
    } else {
      continue;
    }
    const pathBytes = Buffer.from(path);
    hash.update(pathBytes);
    hash.update("\0");
    hash.update(type);
    hash.update("\0");
    hash.update(payload);
    hash.update("\0");
    bytes += payload.length;
    inventory.push({ path, type, bytes: payload.length });
  }
  return {
    algorithm: "sha256(path+NUL+type+NUL+bytes+NUL)",
    sha256: hash.digest("hex"),
    fileCount: inventory.length,
    bytes,
    inventory
  };
}

async function treeFingerprint(root) {
  const hash = createHash("sha256");
  const entries = [];
  async function visit(directory, relativeDirectory = "") {
    const names = (await readdir(directory)).sort();
    for (const name of names) {
      const path = join(directory, name);
      const relativePath = join(relativeDirectory, name).split(sep).join("/");
      const metadata = await lstat(path);
      const mode = metadata.mode & 0o777;
      if (metadata.isDirectory()) {
        const entry = { path: relativePath, type: "directory", mode, bytes: 0 };
        entries.push(entry);
        hash.update(`${relativePath}\0directory\0${mode}\0`);
        await visit(path, relativePath);
      } else if (metadata.isSymbolicLink()) {
        const target = await readlink(path);
        const entry = {
          path: relativePath,
          type: "symlink",
          mode,
          bytes: Buffer.byteLength(target),
          target
        };
        entries.push(entry);
        hash.update(`${relativePath}\0symlink\0${mode}\0${target}\0`);
      } else if (metadata.isFile()) {
        const payload = await readFile(path);
        const entry = {
          path: relativePath,
          type: "file",
          mode,
          bytes: payload.length,
          sha256: sha256Bytes(payload)
        };
        entries.push(entry);
        hash.update(`${relativePath}\0file\0${mode}\0${payload.length}\0`);
        hash.update(payload);
        hash.update("\0");
      }
    }
  }
  await visit(root);
  return {
    algorithm: "sha256(sorted-path+type+mode+bytes-or-target)",
    sha256: hash.digest("hex"),
    entryCount: entries.length,
    fileBytes: entries.reduce((total, entry) => total + entry.bytes, 0),
    entries
  };
}

async function runCommand({ command, args, cwd, name, logDirectory }) {
  const stdoutPath = join(logDirectory, `${name}.stdout.log`);
  const stderrPath = join(logDirectory, `${name}.stderr.log`);
  const stdout = await open(stdoutPath, "wx");
  const stderr = await open(stderrPath, "wx");
  const startedAt = now();
  let child;
  try {
    child = spawn(command, args, {
      cwd,
      env: { ...process.env },
      shell: false,
      stdio: ["ignore", stdout.fd, stderr.fd]
    });
    const execution = await new Promise((resolveExecution, rejectExecution) => {
      child.once("error", rejectExecution);
      child.once("exit", (code, signal) =>
        resolveExecution({ exitCode: code, signal })
      );
    });
    const record = {
      name,
      command,
      args,
      displayCommand: [command, ...args].join(" "),
      cwd: relative(REPOSITORY_ROOT, cwd) || ".",
      startedAt,
      completedAt: now(),
      pid: child.pid,
      ...execution,
      stdoutPath,
      stderrPath,
      stdoutSha256: await sha256File(stdoutPath),
      stderrSha256: await sha256File(stderrPath),
      stdoutBytes: (await stat(stdoutPath)).size,
      stderrBytes: (await stat(stderrPath)).size
    };
    if (record.exitCode !== 0) {
      const error = new Error(
        `Command failed (${record.exitCode ?? record.signal}): ${record.displayCommand}`
      );
      error.commandRecord = record;
      throw error;
    }
    return record;
  } finally {
    await Promise.all([stdout.close(), stderr.close()]);
  }
}

async function findAppBundles(root) {
  const bundles = [];
  async function visit(directory) {
    for (const name of (await readdir(directory)).sort()) {
      const path = join(directory, name);
      const metadata = await lstat(path);
      if (metadata.isDirectory() && name.endsWith(".app")) {
        bundles.push(path);
      } else if (metadata.isDirectory()) {
        await visit(path);
      }
    }
  }
  await visit(root);
  return bundles;
}

async function reservePort() {
  const server = createServer();
  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  await new Promise((resolveClose, rejectClose) => {
    server.close((error) =>
      error === undefined ? resolveClose() : rejectClose(error)
    );
  });
  return address.port;
}

function processSnapshot(filter) {
  const output = execFileSync("ps", ["-axo", "pid=,ppid=,command="], {
    encoding: "utf8",
    maxBuffer: 4 * 1024 * 1024
  });
  return output
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => (filter === undefined ? true : filter(line)));
}

function forwardingProcesses() {
  return processSnapshot((line) => /serveo|cloudflared/i.test(line));
}

async function waitForExit(child, timeout = 8_000) {
  if (child.exitCode !== null || child.signalCode !== null) return true;
  await Promise.race([
    new Promise((resolveExit) => child.once("exit", resolveExit)),
    new Promise((resolveTimeout) => setTimeout(resolveTimeout, timeout))
  ]);
  return child.exitCode !== null || child.signalCode !== null;
}

async function portClosed(port) {
  try {
    await fetch(`http://127.0.0.1:${port}/json/version`, {
      signal: AbortSignal.timeout(500)
    });
    return false;
  } catch {
    return true;
  }
}

function errorRecord(error) {
  return error instanceof Error
    ? { name: error.name, message: error.message, stack: error.stack }
    : { message: String(error) };
}

async function launchPackagedApp({ executablePath, profilePath }) {
  const port = await reservePort();
  const launchArguments = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profilePath}`,
    "--no-first-run"
  ];
  const startedAt = now();
  let stdout = "";
  let stderr = "";
  const child = spawn(executablePath, launchArguments, {
    cwd: DESKTOP_ROOT,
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

  const deadline = Date.now() + PAGE_TIMEOUT_MILLISECONDS;
  let targets = [];
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(
        `Packaged Electron exited before exposing a renderer (${child.exitCode ?? child.signalCode})\n${stderr}`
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
    "Packaged renderer did not expose a CDP page target"
  );
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, {
    timeout: PAGE_TIMEOUT_MILLISECONDS
  });
  const page = browser.contexts().flatMap((context) => context.pages())[0];
  assert.ok(page, "Packaged renderer target had no attachable page");
  page.setDefaultTimeout(PAGE_TIMEOUT_MILLISECONDS);
  const diagnostics = {
    consoleMessages: [],
    pageErrors: [],
    failedRequests: [],
    errorResponses: [],
    crashes: []
  };
  page.on("console", (message) => {
    diagnostics.consoleMessages.push({
      at: now(),
      type: message.type(),
      text: message.text()
    });
  });
  page.on("pageerror", (error) => {
    diagnostics.pageErrors.push({ at: now(), ...errorRecord(error) });
  });
  page.on("requestfailed", (request) => {
    diagnostics.failedRequests.push({
      at: now(),
      method: request.method(),
      url: request.url(),
      failure: request.failure()
    });
  });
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
      (/Dynasty saved/i.test(text) ||
        /The dynasty could not be loaded/i.test(text))
    );
  });
  return {
    browser,
    child,
    diagnostics,
    page,
    port,
    process: {
      executablePath,
      arguments: launchArguments,
      pid: child.pid,
      startedAt
    },
    output: () => ({ stdout, stderr })
  };
}

async function stopPackagedApp(session) {
  if (session === undefined) return undefined;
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
    ...session.process,
    completedAt: now(),
    exitCode: session.child.exitCode,
    signal: session.child.signalCode,
    forced,
    port: session.port,
    portClosed: await portClosed(session.port),
    ...session.output()
  };
}

async function capturePageState(page, directory, label) {
  const domPath = join(directory, `${label}.dom.json`);
  const ariaPath = join(directory, `${label}.aria.txt`);
  const screenshotPath = join(directory, `${label}.png`);
  const dom = await page.evaluate((maximumText) => {
    const controls = [...document.querySelectorAll("button, input, a, [role]")]
      .slice(0, 500)
      .map((element) => ({
        tag: element.tagName.toLowerCase(),
        role: element.getAttribute("role"),
        text: (element.innerText ?? element.textContent ?? "").trim(),
        ariaLabel: element.getAttribute("aria-label"),
        ariaDescription: element.getAttribute("aria-description"),
        disabled: "disabled" in element ? Boolean(element.disabled) : undefined,
        checked: "checked" in element ? Boolean(element.checked) : undefined,
        value: element instanceof HTMLInputElement ? element.value : undefined
      }));
    return {
      capturedAt: new Date().toISOString(),
      url: location.href,
      title: document.title,
      bodyText: document.body.innerText.slice(0, maximumText),
      headings: [...document.querySelectorAll("h1,h2,h3")].map((heading) => ({
        level: heading.tagName.toLowerCase(),
        text: heading.textContent?.trim() ?? ""
      })),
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
  }, MAX_CAPTURED_TEXT);
  await writeJson(domPath, dom);
  let aria;
  try {
    aria = await page.locator("body").ariaSnapshot({ timeout: 15_000 });
  } catch (error) {
    aria = `ARIA snapshot failed: ${errorRecord(error).message}`;
  }
  await writeFile(ariaPath, `${aria}\n`);
  await page.screenshot({ path: screenshotPath, fullPage: true });
  return {
    label,
    capturedAt: now(),
    domPath,
    ariaPath,
    screenshotPath,
    viewport: dom.viewport,
    hashes: {
      domSha256: await sha256File(domPath),
      ariaSha256: await sha256File(ariaPath),
      screenshotSha256: await sha256File(screenshotPath)
    }
  };
}

async function inspectControl(locator, locatorDescription) {
  const count = await locator.count();
  if (count === 0) {
    return {
      locator: locatorDescription,
      count,
      visible: false,
      enabled: false,
      insideViewport: false,
      unobscured: false
    };
  }
  const candidate = locator.first();
  const visible = await candidate.isVisible().catch(() => false);
  const enabled = visible && (await candidate.isEnabled().catch(() => false));
  let state = {};
  if (visible) {
    state = await candidate.evaluate((element) => {
      const rectangle = element.getBoundingClientRect();
      const centerX = rectangle.left + rectangle.width / 2;
      const centerY = rectangle.top + rectangle.height / 2;
      const top = document.elementFromPoint(centerX, centerY);
      const describedBy = element.getAttribute("aria-describedby");
      const descriptionText = describedBy
        ?.split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent?.trim() ?? "")
        .filter(Boolean)
        .join(" ");
      return {
        text: (element.innerText ?? element.textContent ?? "").trim(),
        ariaLabel: element.getAttribute("aria-label"),
        ariaDescription: element.getAttribute("aria-description"),
        ariaDescribedBy: describedBy,
        descriptionText: descriptionText || undefined,
        title: element.getAttribute("title"),
        checked: "checked" in element ? Boolean(element.checked) : undefined,
        boundingBox: {
          x: rectangle.x,
          y: rectangle.y,
          width: rectangle.width,
          height: rectangle.height
        },
        insideViewport:
          rectangle.width > 0 &&
          rectangle.height > 0 &&
          rectangle.top >= 0 &&
          rectangle.left >= 0 &&
          rectangle.bottom <= window.innerHeight &&
          rectangle.right <= window.innerWidth,
        unobscured:
          top === element ||
          element.contains(top) ||
          (top !== null && top.contains(element))
      };
    });
  }
  return {
    locator: locatorDescription,
    count,
    visible,
    enabled,
    ...state
  };
}

async function visibleFailureEvidence(
  page,
  { step, message, controlState = undefined }
) {
  const statusMessages = await page
    .locator('[role="status"]:visible')
    .allInnerTexts()
    .catch(() => []);
  const alertMessages = await page
    .locator('[role="alert"]:visible')
    .allInnerTexts()
    .catch(() => []);
  const launchSurfaceText = await page
    .locator(".live-game-launch:visible")
    .first()
    .innerText()
    .catch(() => "");
  const pageStateMessages = statusMessages
    .map((text) => text.trim())
    .filter(
      (text) =>
        text.length > 0 &&
        !/^Dynasty saved$/i.test(text) &&
        !/^Game ready$/i.test(text)
    );
  const visibleReason = [
    controlState?.descriptionText,
    controlState?.ariaDescription,
    controlState?.title,
    ...alertMessages.map((text) => text.trim()),
    ...pageStateMessages,
    launchSurfaceText.trim()
  ].find((text) => typeof text === "string" && text.length > 0);
  return {
    step,
    message,
    visibleReason,
    controlState,
    alertMessages,
    statusMessages,
    launchSurfaceText: launchSurfaceText.trim(),
    bodyText: (await page.locator("body").innerText()).slice(
      0,
      MAX_CAPTURED_TEXT
    )
  };
}

async function tracedClick({ locator, locatorDescription, step, trace }) {
  const before = await inspectControl(locator, locatorDescription);
  trace.push({
    at: now(),
    step,
    action: "click",
    preconditions: before
  });
  if (!before.visible || !before.enabled) return before;
  await locator.first().click();
  return before;
}

async function ensureHome(page, trace) {
  const home = page.getByRole("button", { name: "Home", exact: true });
  const state = await inspectControl(home, "role=button[name='Home']");
  if (state.visible && state.enabled) {
    await tracedClick({
      locator: home,
      locatorDescription: "role=button[name='Home']",
      step: "home",
      trace
    });
  } else {
    trace.push({
      at: now(),
      step: "home",
      action: "inspect-current-route",
      preconditions: state
    });
  }
  await page.waitForTimeout(300);
}

async function openExactGame(page, trace, expectedAccessibleName = undefined) {
  let locator;
  let locatorDescription;
  if (expectedAccessibleName === undefined) {
    locator = page.getByRole("button", { name: /game preview/i });
    locatorDescription = "role=button[name~/game preview/i]";
  } else {
    locator = page.getByRole("button", {
      name: expectedAccessibleName,
      exact: true
    });
    locatorDescription = `role=button[name=${JSON.stringify(expectedAccessibleName)}]`;
  }
  const count = await locator.count();
  const candidates = [];
  let selected;
  for (let index = 0; index < count; index += 1) {
    const candidate = locator.nth(index);
    const state = await inspectControl(
      candidate,
      `${locatorDescription} >> nth=${index}`
    );
    candidates.push(state);
    if (selected === undefined && state.visible && state.enabled) {
      selected = { locator: candidate, state };
    }
  }
  trace.push({
    at: now(),
    step: "open-exact-game",
    action: "inventory",
    locator: locatorDescription,
    candidates
  });
  if (selected === undefined) {
    return { opened: false, candidates, locator: locatorDescription };
  }
  const accessibleName =
    selected.state.ariaLabel ?? selected.state.text ?? "unknown game preview";
  assert.match(
    accessibleName,
    /game preview/i,
    "Selected Home control did not identify a game preview"
  );
  await tracedClick({
    locator: selected.locator,
    locatorDescription: selected.state.locator,
    step: "open-exact-game",
    trace
  });
  await page.locator(".live-game-launch").waitFor({ state: "visible" });
  const heading = await page
    .locator(".live-game-launch h2")
    .first()
    .innerText()
    .catch(() => "");
  return {
    opened: true,
    accessibleName,
    heading: heading.trim(),
    candidates,
    locator: selected.state.locator
  };
}

async function selectMode(page, contract, trace) {
  const radio = page.getByRole("radio", {
    name: new RegExp(contract.label, "i")
  });
  const card = page
    .locator(".live-game-mode-picker label")
    .filter({ has: radio });
  const radioBefore = await inspectControl(
    radio,
    `role=radio[name~/${contract.label}/i]`
  );
  trace.push({
    at: now(),
    step: "choose-mode",
    action: "inspect-associated-radio",
    mode: contract.mode,
    preconditions: radioBefore
  });
  if (!radioBefore.visible || !radioBefore.enabled) {
    return { ...radioBefore, checked: false, associatedRadio: radioBefore };
  }
  const before = await tracedClick({
    locator: card,
    locatorDescription:
      `.live-game-mode-picker label:has(` +
      `role=radio[name~/${contract.label}/i])`,
    step: "choose-mode",
    trace
  });
  const checked =
    before.visible &&
    before.enabled &&
    (await radio
      .first()
      .isChecked()
      .catch(() => false));
  trace.push({
    at: now(),
    step: "choose-mode",
    action: "assert-checked",
    mode: contract.mode,
    checked
  });
  return { ...before, checked, associatedRadio: radioBefore };
}

async function clickStartAndObserve(page, trace) {
  const locator = page
    .locator(".live-game-launch__actions")
    .getByRole("button")
    .filter({ hasText: /^(Start|Play)/ });
  const before = await inspectControl(
    locator,
    ".live-game-launch__actions >> role=button[name~/^(Start|Play)/]"
  );
  trace.push({
    at: now(),
    step: "play",
    action: "inspect",
    preconditions: before
  });
  const reachedStartControl =
    before.visible &&
    before.enabled &&
    before.insideViewport === true &&
    before.unobscured === true;
  if (!reachedStartControl) {
    const failureEvidence = await visibleFailureEvidence(page, {
      step: "play",
      message:
        before.count === 0
          ? "No visible Start/Play control was rendered."
          : before.enabled
            ? "The visible Start/Play control was unreachable through normal pointer interaction."
            : "The visible Start/Play control was disabled.",
      controlState: before
    });
    return {
      reachedStartControl,
      clickedStartControl: false,
      gameSessionStarted: false,
      startControl: before,
      failureEvidence,
      observed: failureEvidence
    };
  }
  await locator.first().click();
  trace.push({
    at: now(),
    step: "play",
    action: "clicked-once",
    locator: before.locator,
    label: before.text
  });
  let terminalSignal = "timeout";
  try {
    await page.waitForFunction(
      () => {
        const text = document.body.innerText;
        return (
          document.querySelector(".game-scoreboard") !== null ||
          /Live game action failed/i.test(text)
        );
      },
      undefined,
      { timeout: TRANSITION_TIMEOUT_MILLISECONDS }
    );
    terminalSignal = "visible-terminal-signal";
  } catch {
    terminalSignal = "transition-timeout";
  }
  const scoreboard = page.locator(".game-scoreboard");
  const gameSessionStarted = await scoreboard.isVisible().catch(() => false);
  const bodyText = (await page.locator("body").innerText()).slice(
    0,
    MAX_CAPTURED_TEXT
  );
  const statusMessages = await page
    .locator('[role="status"]')
    .allInnerTexts()
    .catch(() => []);
  const failureEvidence = gameSessionStarted
    ? undefined
    : await visibleFailureEvidence(page, {
        step: "play",
        message:
          "The visible enabled Start/Play control was clicked once, but no real game scoreboard/session appeared.",
        controlState: before
      });
  return {
    reachedStartControl,
    clickedStartControl: true,
    gameSessionStarted,
    startControl: before,
    failureEvidence,
    observed: {
      terminalSignal,
      bodyText,
      statusMessages,
      launchSurfaceVisible: await page
        .locator(".live-game-launch")
        .isVisible()
        .catch(() => false),
      scoreboardVisible: gameSessionStarted,
      scoreboardState: gameSessionStarted
        ? await scoreboard.first().getAttribute("data-game-state")
        : undefined
    }
  };
}

async function digestSaveRoot(saveRoot) {
  if (!(await pathExists(saveRoot))) {
    return {
      path: saveRoot,
      exists: false,
      sha256: fingerprintValue("cbb-game/empty-save-root/v1", [])
    };
  }
  const tree = await treeFingerprint(saveRoot);
  const databasePath = join(saveRoot, "cbb-dynasty.sqlite");
  return {
    path: saveRoot,
    exists: true,
    treeSha256: tree.sha256,
    fileCount: tree.entries.filter((entry) => entry.type === "file").length,
    bytes: tree.fileBytes,
    databasePath,
    databaseSha256: await sha256File(databasePath),
    databaseBytes: (await stat(databasePath)).size,
    entries: tree.entries
  };
}

async function snapshotDatabase(databasePath, evidencePath) {
  await copyFile(databasePath, evidencePath);
  return {
    path: evidencePath,
    sha256: await sha256File(evidencePath),
    bytes: (await stat(evidencePath)).size
  };
}

async function inspectAfterRelaunch({
  contract,
  executablePath,
  expectedAccessibleName,
  modeDirectory,
  profilePath,
  trace
}) {
  let session;
  let process;
  try {
    session = await launchPackagedApp({ executablePath, profilePath });
    await ensureHome(session.page, trace);
    const homeCapture = await capturePageState(
      session.page,
      modeDirectory,
      "04-relaunch-home"
    );
    const reopened = await openExactGame(
      session.page,
      trace,
      expectedAccessibleName
    );
    let modeState;
    let startState;
    let previewCapture;
    if (reopened.opened) {
      modeState = await selectMode(session.page, contract, trace);
      startState = await inspectControl(
        session.page
          .locator(".live-game-launch__actions")
          .getByRole("button")
          .filter({ hasText: /^(Start|Play)/ }),
        ".live-game-launch__actions >> role=button[name~/^(Start|Play)/]"
      );
      previewCapture = await capturePageState(
        session.page,
        modeDirectory,
        "05-relaunch-preview"
      );
    }
    return {
      inspected: true,
      reopened,
      modeState,
      startState,
      captures: [homeCapture, previewCapture].filter(Boolean),
      diagnostics: session.diagnostics
    };
  } catch (error) {
    return {
      inspected: false,
      error: errorRecord(error),
      diagnostics: session?.diagnostics
    };
  } finally {
    process = await stopPackagedApp(session);
    if (process !== undefined) {
      trace.push({
        at: now(),
        step: "quit-relaunch",
        action: "terminate-relaunched-process",
        process
      });
    }
  }
}

async function runCase({
  contract,
  evidenceDirectory,
  executablePath,
  golden,
  profileRoot
}) {
  const modeDirectory = join(
    evidenceDirectory,
    contract.expectation === "defect-target"
      ? `mode-${contract.mode}`
      : `positive-control-${contract.mode}`
  );
  const persistenceDirectory = join(modeDirectory, "persistence");
  await mkdir(persistenceDirectory, { recursive: true });
  const profilePath = join(profileRoot, contract.caseId);
  const saveRoot = join(profilePath, "save-data");
  const databasePath = join(saveRoot, "cbb-dynasty.sqlite");
  await mkdir(saveRoot, { recursive: true });
  const compressed = await readFile(join(GOLDEN_ROOT, contract.member));
  assert.equal(sha256Bytes(compressed), golden.sha256);
  const decoded = gunzipSync(compressed);
  assert.equal(sha256Bytes(decoded), golden.sourceSha256);
  await writeFile(databasePath, decoded, { flag: "wx" });

  const trace = [];
  const captures = [];
  const before = await digestSaveRoot(saveRoot);
  const beforeSnapshot = await snapshotDatabase(
    databasePath,
    join(persistenceDirectory, "before.sqlite")
  );
  let firstSession;
  let firstProcess;
  let flow;
  let entry;
  let modeState;
  let flowError;
  try {
    firstSession = await launchPackagedApp({ executablePath, profilePath });
    await ensureHome(firstSession.page, trace);
    captures.push(
      await capturePageState(
        firstSession.page,
        modeDirectory,
        "01-home-before-open"
      )
    );
    entry = await openExactGame(firstSession.page, trace);
    if (!entry.opened) {
      const failureEvidence = await visibleFailureEvidence(firstSession.page, {
        step: "open-exact-game",
        message: "No visible enabled exact-game preview control was available."
      });
      flow = {
        reachedStartControl: false,
        clickedStartControl: false,
        gameSessionStarted: false,
        failureEvidence,
        prerequisiteFailure: {
          step: "open-exact-game",
          message:
            "No visible enabled exact-game preview control was available",
          visibleEvidence: failureEvidence
        }
      };
    } else {
      modeState = await selectMode(firstSession.page, contract, trace);
      captures.push(
        await capturePageState(
          firstSession.page,
          modeDirectory,
          "02-preview-selected-mode"
        )
      );
      if (!modeState.checked) {
        const failureEvidence = await visibleFailureEvidence(
          firstSession.page,
          {
            step: "choose-mode",
            message: `Visible ${contract.label} mode control did not become checked.`,
            controlState: modeState.associatedRadio ?? modeState
          }
        );
        flow = {
          reachedStartControl: false,
          clickedStartControl: false,
          gameSessionStarted: false,
          failureEvidence,
          prerequisiteFailure: {
            step: "choose-mode",
            message: `Visible ${contract.label} mode control did not become checked`,
            visibleEvidence: failureEvidence
          }
        };
      } else {
        flow = await clickStartAndObserve(firstSession.page, trace);
      }
    }
    captures.push(
      await capturePageState(
        firstSession.page,
        modeDirectory,
        "03-after-play-attempt"
      )
    );
  } catch (error) {
    flowError = errorRecord(error);
    flow ??= {
      reachedStartControl: false,
      clickedStartControl: false,
      gameSessionStarted: false,
      prerequisiteFailure: {
        step: "packaged-visible-flow",
        message: flowError.message
      }
    };
  } finally {
    firstProcess = await stopPackagedApp(firstSession);
    if (firstProcess !== undefined) {
      trace.push({
        at: now(),
        step: "quit-relaunch",
        action: "terminate-first-process",
        process: firstProcess
      });
    }
  }

  const after = await digestSaveRoot(saveRoot);
  const afterSnapshot = await snapshotDatabase(
    databasePath,
    join(persistenceDirectory, "after-play-attempt.sqlite")
  );
  const relaunch = await inspectAfterRelaunch({
    contract,
    executablePath,
    expectedAccessibleName: entry?.accessibleName,
    modeDirectory,
    profilePath,
    trace
  });
  const afterRelaunch = await digestSaveRoot(saveRoot);
  const relaunchSnapshot = await snapshotDatabase(
    databasePath,
    join(persistenceDirectory, "after-relaunch.sqlite")
  );
  const outcome = classifyCaseOutcome({
    expectation: contract.expectation,
    reachedStartControl: flow.reachedStartControl === true,
    clickedStartControl: flow.clickedStartControl === true,
    gameSessionStarted: flow.gameSessionStarted === true,
    visibleFailureRecorded:
      typeof flow.failureEvidence?.visibleReason === "string" &&
      flow.failureEvidence.visibleReason.length > 0,
    relaunchInspected: relaunch.inspected === true
  });
  let firstFailure = flow.failureEvidence ?? flow.prerequisiteFailure;
  if (outcome.classification === "DEFECT_TARGET_UNEXPECTEDLY_STARTED") {
    firstFailure = {
      step: "expected-current-failure",
      message:
        "The reported saved-dynasty defect target started a real game session, so the P0 was not reproduced."
    };
  } else if (outcome.classification === "POSITIVE_CONTROL_FAILED") {
    firstFailure ??= {
      step: "positive-control",
      message:
        "The generated due-game positive control did not start a real game session."
    };
  } else if (outcome.classification === "RELAUNCH_NOT_PROVED") {
    firstFailure ??= {
      step: "quit-relaunch",
      message: "The required full-process relaunch inspection failed."
    };
  }
  const result = {
    caseId: contract.caseId,
    expectation: contract.expectation,
    mode: contract.mode,
    modeLabel: contract.label,
    goldenMember: contract.member,
    goldenCompressedSha256: golden.sha256,
    goldenSourceSha256: golden.sourceSha256,
    profilePath,
    databasePath,
    entry,
    modeState,
    flow,
    flowError,
    relaunch,
    outcome,
    firstFailure,
    persistence: {
      sourceDecodedSha256: sha256Bytes(decoded),
      before,
      after,
      afterRelaunch,
      snapshots: {
        before: beforeSnapshot,
        after: afterSnapshot,
        relaunch: relaunchSnapshot
      }
    },
    processLifecycle: {
      first: firstProcess,
      relaunch: trace
        .filter((item) => item.action === "terminate-relaunched-process")
        .at(-1)?.process
    },
    diagnostics: {
      first: firstSession?.diagnostics,
      relaunch: relaunch.diagnostics
    },
    uiActionTrace: {
      inputMode: "playwright-visible-control-over-packaged-electron-cdp",
      directMutationCalls: 0,
      actions: trace
    },
    captures
  };
  await writeJson(join(modeDirectory, "result.json"), result);
  return result;
}

async function copyCommandLogs(commandRecords, evidenceDirectory) {
  const logsDirectory = join(evidenceDirectory, "command-logs");
  await mkdir(logsDirectory, { recursive: true });
  const copied = [];
  for (const record of commandRecords) {
    const stdoutPath = join(logsDirectory, `${record.name}.stdout.log`);
    const stderrPath = join(logsDirectory, `${record.name}.stderr.log`);
    await copyFile(record.stdoutPath, stdoutPath);
    await copyFile(record.stderrPath, stderrPath);
    copied.push({
      ...record,
      stdoutPath: relative(evidenceDirectory, stdoutPath),
      stderrPath: relative(evidenceDirectory, stderrPath)
    });
  }
  return copied;
}

async function registeredFiles(root) {
  const files = [];
  async function visit(directory) {
    for (const name of (await readdir(directory)).sort()) {
      const path = join(directory, name);
      const metadata = await lstat(path);
      if (metadata.isDirectory()) {
        await visit(path);
      } else if (metadata.isFile() && name !== "manifest.json") {
        files.push({
          path: relative(root, path).split(sep).join("/"),
          bytes: metadata.size,
          sha256: await sha256File(path)
        });
      }
    }
  }
  await visit(root);
  return files;
}

function runIdFromDate(date = new Date()) {
  return `producer-${date
    .toISOString()
    .replaceAll("-", "")
    .replaceAll(":", "")
    .replace(".", "")
    .toLowerCase()}`;
}

async function main() {
  assert.equal(
    platform(),
    "darwin",
    "FND-004 packaged truth run requires macOS"
  );
  assert.ok(Number.isFinite(TRANSITION_TIMEOUT_MILLISECONDS));
  assert.ok(TRANSITION_TIMEOUT_MILLISECONDS >= 1_000);
  const startedAt = now();
  const runId = runIdFromDate();
  const workRoot = await realpath(
    await mkdtemp(join(tmpdir(), `cbb-fnd004-${runId}-`))
  );
  const logDirectory = join(workRoot, "command-logs");
  const profileRoot = join(workRoot, "profiles");
  await Promise.all([
    mkdir(logDirectory, { recursive: true }),
    mkdir(profileRoot, { recursive: true })
  ]);
  const forwardingBefore = forwardingProcesses();
  const source = await sourceFingerprint();
  const packageOutputRelative = packageOutputRelativePath(source.sha256, runId);
  const packageOutputAbsolute = join(DESKTOP_ROOT, packageOutputRelative);
  assert.equal(
    await pathExists(packageOutputAbsolute),
    false,
    `Unique package output already exists: ${packageOutputAbsolute}`
  );

  const commandRecords = [];
  commandRecords.push(
    await runCommand({
      command: process.execPath,
      args: [
        "--test",
        "tools/verification/fnd004-packaged-play-harness.test.mjs"
      ],
      cwd: REPOSITORY_ROOT,
      name: "01-test-harness-contract",
      logDirectory
    })
  );
  commandRecords.push(
    await runCommand({
      command: "npm",
      args: ["run", "build:native:release"],
      cwd: REPOSITORY_ROOT,
      name: "02-build-native-release",
      logDirectory
    })
  );
  commandRecords.push(
    await runCommand({
      command: "npm",
      args: ["run", "build"],
      cwd: REPOSITORY_ROOT,
      name: "03-build-application",
      logDirectory
    })
  );
  commandRecords.push(
    await runCommand({
      command: "npm",
      args: [
        "run",
        "builder:dir",
        "--workspace",
        "@cbb/desktop",
        "--",
        `--config.directories.output=${packageOutputRelative}`
      ],
      cwd: REPOSITORY_ROOT,
      name: "04-build-unique-package",
      logDirectory
    })
  );
  const appBundles = await findAppBundles(packageOutputAbsolute);
  assert.equal(
    appBundles.length,
    1,
    `Expected exactly one fresh app bundle, found ${appBundles.length}`
  );
  const appPath = appBundles[0];
  commandRecords.push(
    await runCommand({
      command: "codesign",
      args: ["--verify", "--deep", "--strict", appPath],
      cwd: REPOSITORY_ROOT,
      name: "05-verify-package-signature",
      logDirectory
    })
  );
  const packageTree = await treeFingerprint(appPath);
  const executablePath = join(appPath, "Contents/MacOS/cbb-dynasty");
  const asarPath = join(appPath, "Contents/Resources/app.asar");
  const nativeRoot = join(appPath, "Contents/Resources/native");
  const nativeFiles = (await readdir(nativeRoot)).sort();
  const nativeBindingName = nativeFiles.find((name) => name.endsWith(".node"));
  assert.ok(nativeBindingName, "Fresh package omitted its native binding");
  const componentFingerprints = {
    executable: {
      path: executablePath,
      sha256: await sha256File(executablePath),
      bytes: (await stat(executablePath)).size
    },
    appAsar: {
      path: asarPath,
      sha256: await sha256File(asarPath),
      bytes: (await stat(asarPath)).size
    },
    nativeLoader: {
      path: join(nativeRoot, "index.cjs"),
      sha256: await sha256File(join(nativeRoot, "index.cjs")),
      bytes: (await stat(join(nativeRoot, "index.cjs"))).size
    },
    nativeBinding: {
      path: join(nativeRoot, nativeBindingName),
      sha256: await sha256File(join(nativeRoot, nativeBindingName)),
      bytes: (await stat(join(nativeRoot, nativeBindingName))).size
    }
  };
  const toolchain = {
    node: process.version,
    npm: commandVersion("npm", ["--version"]),
    rustc: commandVersion("rustc", ["--version"]),
    cargo: commandVersion("cargo", ["--version"]),
    electronBuilder: commandVersion(
      join(REPOSITORY_ROOT, "node_modules/.bin/electron-builder"),
      ["--version"]
    ),
    playwrightCore: "1.62.1",
    platform: platform(),
    arch: arch(),
    osRelease: release(),
    hostname: hostname()
  };
  const buildFingerprint = fingerprintValue(
    "cbb-game/fnd004-build-fingerprint/v1",
    {
      sourceSha256: source.sha256,
      packageTreeSha256: packageTree.sha256,
      components: componentFingerprints,
      toolchain
    }
  );

  const scenario = JSON.parse(await readFile(SCENARIO_PATH, "utf8"));
  assert.equal(scenario.taskId, "FND-004");
  assert.equal(
    scenario.fixture.generationFingerprint,
    EXPECTED_FND003_FINGERPRINT
  );
  assert.deepEqual(
    scenario.defectTarget.modes.map((mode) => mode.mode),
    DEFECT_TARGET_CONTRACTS.map((mode) => mode.mode)
  );
  assert.equal(
    scenario.positiveControl.goldenMember,
    POSITIVE_CONTROL_CONTRACT.member
  );
  const scenarioSha256 = await sha256File(SCENARIO_PATH);
  const goldenManifest = JSON.parse(
    await readFile(GOLDEN_MANIFEST_PATH, "utf8")
  );
  assert.equal(
    goldenManifest.generationFingerprint.combinedSha256,
    EXPECTED_FND003_FINGERPRINT
  );
  const goldenInputs = [];
  for (const contract of CASE_CONTRACTS) {
    const member = goldenManifest.members.find(
      (candidate) => candidate.relativePath === contract.member
    );
    assert.ok(member, `Golden manifest omitted ${contract.member}`);
    const path = join(GOLDEN_ROOT, contract.member);
    assert.equal(await sha256File(path), member.sha256);
    goldenInputs.push({ ...contract, ...member, path });
  }
  assert.equal(
    new Set(
      goldenInputs
        .filter((input) => input.expectation === "defect-target")
        .map((input) => input.sourceSha256)
    ).size,
    1,
    "The three defect-target modes do not use the same immutable reported save"
  );
  const saveInputsSha256 = fingerprintValue(
    "cbb-game/fnd004-save-inputs/v1",
    goldenInputs.map((input) => ({
      caseId: input.caseId,
      expectation: input.expectation,
      member: input.member,
      compressedSha256: input.sha256,
      sourceSha256: input.sourceSha256
    }))
  );
  const packageSaveFingerprint = fingerprintValue(
    "cbb-game/fnd004-package-save-fingerprint/v1",
    {
      buildFingerprint,
      packageTreeSha256: packageTree.sha256,
      saveInputsSha256,
      generationFingerprint: EXPECTED_FND003_FINGERPRINT,
      scenarioSha256
    }
  );

  const fingerprintRoot = join(ACCEPTANCE_ROOT, packageSaveFingerprint);
  await mkdir(fingerprintRoot, { recursive: true });
  const evidenceDirectory = join(fingerprintRoot, runId);
  await mkdir(evidenceDirectory, { recursive: false });
  const copiedCommands = await copyCommandLogs(
    commandRecords,
    evidenceDirectory
  );
  await writeJson(join(evidenceDirectory, "commands.json"), copiedCommands);
  await writeJson(join(evidenceDirectory, "source-fingerprint.json"), source);
  await writeJson(join(evidenceDirectory, "package-fingerprint.json"), {
    sourceSha256: source.sha256,
    buildFingerprint,
    packageSaveFingerprint,
    package: {
      path: appPath,
      outputDirectory: packageOutputAbsolute,
      treeSha256: packageTree.sha256,
      treeEntryCount: packageTree.entryCount,
      treeFileBytes: packageTree.fileBytes
    },
    components: componentFingerprints,
    toolchain,
    builtAt: commandRecords.find(
      (record) => record.name === "04-build-unique-package"
    )?.completedAt
  });
  await writeJson(join(evidenceDirectory, "package-tree.json"), packageTree);
  await writeJson(join(evidenceDirectory, "golden-inputs.json"), {
    manifestPath: GOLDEN_MANIFEST_PATH,
    manifestSha256: await sha256File(GOLDEN_MANIFEST_PATH),
    generationFingerprint: EXPECTED_FND003_FINGERPRINT,
    saveInputsSha256,
    defectTargetSourceSha256: goldenInputs.find(
      (input) => input.expectation === "defect-target"
    )?.sourceSha256,
    positiveControlSourceSha256: goldenInputs.find(
      (input) => input.expectation === "positive-control"
    )?.sourceSha256,
    inputs: goldenInputs
  });
  await copyFile(SCENARIO_PATH, join(evidenceDirectory, "scenario.json"));
  await writeJson(join(evidenceDirectory, "t3-preview-constraint.json"), {
    capturedAt: startedAt,
    status: process.env.CBB_FND004_T3_PREVIEW_STATUS ?? "not-recorded",
    open: process.env.CBB_FND004_T3_PREVIEW_OPEN ?? "not-recorded",
    authority:
      "T3 is a fast-feedback/shared handoff surface only; packaged Electron remains authoritative."
  });

  const caseResults = [];
  for (const contract of CASE_CONTRACTS) {
    caseResults.push(
      await runCase({
        contract,
        evidenceDirectory,
        executablePath,
        golden: goldenInputs.find((input) => input.caseId === contract.caseId),
        profileRoot
      })
    );
  }
  for (const input of goldenInputs) {
    assert.equal(
      await sha256File(input.path),
      input.sha256,
      `Golden input changed during the run: ${input.member}`
    );
  }
  const forwardingAfter = forwardingProcesses();
  const ownedProcessMatches = processSnapshot(
    (line) => line.includes(packageOutputAbsolute) || line.includes(profileRoot)
  );
  const processState = {
    capturedAt: now(),
    forwardingBefore,
    forwardingAfter,
    forwardingPreserved:
      canonicalJson(forwardingBefore) === canonicalJson(forwardingAfter),
    ownedProcessMatches,
    noOwnedProcessesRemain: ownedProcessMatches.length === 0,
    ports: caseResults.flatMap((result) => [
      {
        caseId: result.caseId,
        mode: result.mode,
        phase: "first",
        port: result.processLifecycle.first?.port,
        closed: result.processLifecycle.first?.portClosed
      },
      {
        caseId: result.caseId,
        mode: result.mode,
        phase: "relaunch",
        port: result.processLifecycle.relaunch?.port,
        closed: result.processLifecycle.relaunch?.portClosed
      }
    ])
  };
  await writeJson(join(evidenceDirectory, "process-state.json"), processState);
  await writeJson(join(evidenceDirectory, "ui-action-trace.json"), {
    inputMode: "playwright-visible-control-over-packaged-electron-cdp",
    directMutationCalls: 0,
    cases: caseResults.map((result) => ({
      caseId: result.caseId,
      expectation: result.expectation,
      mode: result.mode,
      actions: result.uiActionTrace.actions
    }))
  });
  await writeJson(join(evidenceDirectory, "persistence-witnesses.json"), {
    saveInputsSha256,
    cases: caseResults.map((result) => ({
      caseId: result.caseId,
      expectation: result.expectation,
      mode: result.mode,
      persistence: result.persistence
    }))
  });
  await writeJson(join(evidenceDirectory, "browser-diagnostics.json"), {
    collaborativePreview: {
      status: process.env.CBB_FND004_T3_PREVIEW_STATUS ?? "not-recorded",
      open: process.env.CBB_FND004_T3_PREVIEW_OPEN ?? "not-recorded"
    },
    cases: caseResults.map((result) => ({
      caseId: result.caseId,
      expectation: result.expectation,
      mode: result.mode,
      diagnostics: result.diagnostics
    }))
  });

  const harnessVerdict =
    caseResults.every((result) => result.outcome.harnessVerdict === "PASS") &&
    processState.noOwnedProcessesRemain &&
    processState.ports.every((item) => item.closed === true)
      ? "PASS"
      : "FAIL";
  const defectResults = caseResults.filter(
    (item) => item.expectation === "defect-target"
  );
  const firstHarnessFailure = caseResults.find(
    (item) => item.outcome.harnessVerdict !== "PASS"
  );
  const firstProductFailure = defectResults.find(
    (item) => item.outcome.productFlowVerdict !== "PASS"
  );
  const firstFailure = (firstHarnessFailure ?? firstProductFailure)
    ?.firstFailure;
  const result = {
    taskId: "FND-004",
    runId,
    harnessVerdict,
    productFlowVerdict: defectResults.every(
      (mode) => mode.outcome.productFlowVerdict === "PASS"
    )
      ? "PASS"
      : "FAIL",
    expectedCurrentProductVerdict: "FAIL",
    sourceFingerprint: source.sha256,
    buildFingerprint,
    packageSaveFingerprint,
    packagePath: appPath,
    packageSha256: packageTree.sha256,
    saveInputsSha256,
    scenarioSha256,
    startedAt,
    completedAt: now(),
    cases: caseResults.map((mode) => ({
      caseId: mode.caseId,
      expectation: mode.expectation,
      mode: mode.mode,
      outcome: mode.outcome,
      firstFailure: mode.firstFailure,
      beforeDatabaseSha256: mode.persistence.before.databaseSha256,
      afterDatabaseSha256: mode.persistence.after.databaseSha256,
      relaunchDatabaseSha256: mode.persistence.afterRelaunch.databaseSha256
    })),
    firstFailure,
    processState
  };
  await writeJson(join(evidenceDirectory, "result.json"), result);

  const dependencyManifestSha256 = await sha256File(FND003_DEPENDENCY_MANIFEST);
  const evidenceFiles = await registeredFiles(evidenceDirectory);
  const manifest = {
    schemaVersion: 1,
    taskId: "FND-004",
    runId,
    verdict: harnessVerdict,
    productFlowVerdict: result.productFlowVerdict,
    acceptanceMeaning:
      "PASS certifies that the harness reliably caught and reported the expected current product failure; it does not pass the product Play flow or close P0-GAME-START.",
    requiredEvidence: ["R", "P", "C", "A", "F"],
    evidence: {
      R: [
        "ui-action-trace.json",
        "mode-*/result.json",
        "mode-*/*.aria.txt",
        "positive-control-*/result.json"
      ],
      P: [
        "persistence-witnesses.json",
        "mode-*/persistence/*.sqlite",
        "positive-control-*/persistence/*.sqlite"
      ],
      C: ["browser-diagnostics.json", "process-state.json"],
      A: ["commands.json"],
      F: [
        "source-fingerprint.json",
        "package-fingerprint.json",
        "package-tree.json",
        "golden-inputs.json",
        "scenario.json"
      ]
    },
    dependencyManifests: [
      {
        taskId: "FND-003",
        buildFingerprint: EXPECTED_FND003_FINGERPRINT,
        path: relative(REPOSITORY_ROOT, FND003_DEPENDENCY_MANIFEST),
        sha256: dependencyManifestSha256
      }
    ],
    build: {
      commit: "uncommitted-no-head",
      sourceFingerprint: source.sha256,
      buildFingerprint,
      evidenceFingerprint: packageSaveFingerprint,
      builtAt: commandRecords.find(
        (record) => record.name === "04-build-unique-package"
      )?.completedAt,
      platform: `${platform()}/${arch()}`,
      packagePath: relative(REPOSITORY_ROOT, appPath),
      packageSha256: packageTree.sha256,
      packageTreeDigestAlgorithm: packageTree.algorithm,
      uniqueOutputDirectory: relative(REPOSITORY_ROOT, packageOutputAbsolute),
      playwrightCore: "1.62.1"
    },
    save: {
      defectTargetFixture: "reported-play-failure",
      positiveControlFixture: "regular-season-due-game",
      generationFingerprint: EXPECTED_FND003_FINGERPRINT,
      saveInputsSha256,
      isolatedUserDataDirectories: CASE_CONTRACTS.map((contract) =>
        join(profileRoot, contract.caseId)
      ),
      caseWitnesses: result.cases
    },
    acceptance: caseResults.map((mode) => ({
      caseId: mode.caseId,
      expectation: mode.expectation,
      mode: mode.mode,
      step: "Open exact game -> select mode -> press visible Start/Play",
      locator: mode.flow.startControl?.locator,
      preconditions: mode.flow.startControl,
      expected:
        mode.expectation === "defect-target"
          ? "The reported saved-dynasty target exposes its exact earliest visible failure and does not start a game session."
          : "The generated due-game positive control reaches, clicks, and starts a real game session.",
      observed: mode.flow.observed,
      result: mode.outcome.productFlowVerdict,
      harnessResult: mode.outcome.harnessVerdict,
      firstFailure: mode.firstFailure
    })),
    uiActionTrace: {
      inputMode: "playwright-visible-control-over-packaged-electron-cdp",
      directMutationCalls: 0,
      path: "ui-action-trace.json"
    },
    commands: copiedCommands,
    processLifecycle: processState,
    console: {
      path: "browser-diagnostics.json",
      caseSummaries: caseResults.map((mode) => ({
        caseId: mode.caseId,
        expectation: mode.expectation,
        mode: mode.mode,
        consoleErrors: [
          ...(mode.diagnostics.first?.consoleMessages ?? []),
          ...(mode.diagnostics.relaunch?.consoleMessages ?? [])
        ].filter((message) => message.type === "error").length,
        pageErrors:
          (mode.diagnostics.first?.pageErrors?.length ?? 0) +
          (mode.diagnostics.relaunch?.pageErrors?.length ?? 0),
        failedRequests:
          (mode.diagnostics.first?.failedRequests?.length ?? 0) +
          (mode.diagnostics.relaunch?.failedRequests?.length ?? 0)
      }))
    },
    firstFailure: result.firstFailure,
    retryOfRunId: null,
    retryHistory: [],
    changedFiles: [
      "package.json",
      "package-lock.json",
      "quality/scenarios/fnd004-packaged-play.json",
      "tools/verification/fnd004-packaged-play-harness.mjs",
      "tools/verification/fnd004-packaged-play-harness.test.mjs"
    ],
    evidenceFiles,
    runningProcesses: {
      owned: processState.ownedProcessMatches,
      unrelatedForwardingPreserved: processState.forwardingPreserved,
      unrelatedForwarding: processState.forwardingAfter
    },
    remainingFailures: [
      {
        id: "P0-GAME-START",
        status: "OPEN",
        detail:
          "The product Play flow remains failed; this task only makes the failure reproducible."
      }
    ],
    exactNextAction:
      "A different agent must run the same one-command wrapper on this source, verify all registered hashes and mode failures, and decide whether FND-004 itself passes as a defect-catching harness. Root must keep P0-GAME-START open and then continue to FND-005/FND-006 before LOOP-001 diagnosis."
  };
  await writeJson(join(evidenceDirectory, "manifest.json"), manifest, {
    flag: "wx"
  });
  process.stdout.write(
    `${JSON.stringify(
      {
        verdict: harnessVerdict,
        productFlowVerdict: result.productFlowVerdict,
        packageSaveFingerprint,
        packagePath: relative(REPOSITORY_ROOT, appPath),
        packageSha256: packageTree.sha256,
        manifestPath: relative(
          REPOSITORY_ROOT,
          join(evidenceDirectory, "manifest.json")
        ),
        workRoot,
        cases: result.cases
      },
      null,
      2
    )}\n`
  );
  process.exitCode = harnessVerdict === "PASS" ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(async (error) => {
    const failure = { at: now(), error: errorRecord(error) };
    process.stderr.write(`${JSON.stringify(failure, null, 2)}\n`);
    process.exitCode = 1;
  });
}
