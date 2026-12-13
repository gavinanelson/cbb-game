import { app, type BrowserWindow } from "electron";
import { writeFile } from "node:fs/promises";
import { isAbsolute } from "node:path";

const SMOKE_TIMEOUT_MILLISECONDS = 15_000;
const DEV_SHELL_HMR_TRIGGER_PATH = "/__cbb-dev-shell-hmr";
const EMPTY_DASHBOARD_HEADING = "Season operations start here.";
const REQUIRED_PRELOAD_METHODS = [
  "advanceCalendar",
  "advanceRecruitingWeek",
  "advanceLiveGameSession",
  "applyLiveGameCommand",
  "addToRecruitingBoard",
  "allocateRecruitingAttention",
  "cancelSimulation",
  "closeLiveGameSession",
  "configureDynastyControl",
  "createSaveBackup",
  "createDynasty",
  "finishLiveGameSession",
  "completeRecruitingVisit",
  "getGameAnalytics",
  "getProgramRoster",
  "initializeRecruiting",
  "listPrograms",
  "listSaveBackups",
  "loadDynastySummary",
  "loadGamePlan",
  "loadLeagueSnapshot",
  "loadPostseasonHistory",
  "loadPlayerSeasonStatistics",
  "loadRecruitingBoard",
  "loadWeekDashboard",
  "onSimulationProgress",
  "previewSaveRestore",
  "removeFromRecruitingBoard",
  "requestRecruitingOffer",
  "restoreLatestSaveBackup",
  "scanSaveRecovery",
  "saveGamePlan",
  "scheduleRecruitingVisit",
  "scoutRecruitingProspect",
  "setRecruitingPriority",
  "simulateGame",
  "simulateGameBatch",
  "startLiveGameSession",
  "updateProgramRotation",
  "verifySaveBackup"
] as const;

interface RendererSnapshot {
  bodyHeight: number;
  bodyTextLength: number;
  bodyWidth: number;
  currentRoute: string | null;
  heading: string | null;
  nodeIntegrationAbsent: boolean;
  preambleInstalled: boolean;
  preloadMethods: string[];
  rootChildren: number;
}

interface CaptureMetrics {
  height: number;
  pngBytes: number;
  sampledColors: number;
  width: number;
}

interface ConsoleEntry {
  level: string;
  lineNumber: number;
  message: string;
  sourceId: string;
}

interface FailureEntry {
  errorCode: number;
  errorDescription: string;
  isMainFrame: boolean;
  url: string;
}

interface LifecycleEntry {
  event: string;
  timestamp: string;
  url: string;
}

interface GoneEntry {
  exitCode: number;
  reason: string;
}

interface FocusSnapshot {
  ariaLabel: string | null;
  className: string;
  id: string;
  role: string | null;
  tagName: string;
  text: string;
}

interface ZoomSnapshot {
  documentClientWidth: number;
  documentScrollWidth: number;
  horizontalOverflow: number;
  rail: {
    lowerItemFullyVisible: boolean;
    lowerItemSettingsOverlap: number;
    navClientHeight: number;
    navScrollHeight: number;
    navScrollTop: number;
    settingsFocusLabel: string | null;
    settingsFullyVisible: boolean;
    statusDisplay: string;
    statusFullyVisible: boolean;
  };
  tableRegions: Array<{
    caption: string;
    clientWidth: number;
    scrollWidth: number;
    tableClassName: string;
  }>;
  workboardClientWidth: number;
  workboardScrollWidth: number;
}

interface ContrastAudit {
  checkedTextRuns: number;
  failures: Array<{
    background: string;
    color: string;
    contrast: number;
    fontSize: number;
    required: number;
    text: string;
  }>;
  skippedImageBackgrounds: number;
}

interface AccessibilityNode {
  ignored?: boolean;
  name?: { value?: string };
  role?: { value?: string };
}

function timestamp(): string {
  return new Date().toISOString();
}

function focusedElementScript(): string {
  return `(() => {
    const element = document.activeElement;
    if (!(element instanceof HTMLElement)) return null;
    return {
      ariaLabel: element.getAttribute("aria-label"),
      className: element.className,
      id: element.id,
      role: element.getAttribute("role"),
      tagName: element.tagName,
      text: element.textContent?.trim().replaceAll(/\\s+/g, " ").slice(0, 120) ?? ""
    };
  })()`;
}

async function focusedElement(
  window: BrowserWindow
): Promise<FocusSnapshot | null> {
  return (await window.webContents.executeJavaScript(
    focusedElementScript(),
    true
  )) as FocusSnapshot | null;
}

async function sendKey(window: BrowserWindow, keyCode: string): Promise<void> {
  const electronKeyCode =
    {
      ArrowDown: "Down",
      ArrowLeft: "Left",
      ArrowRight: "Right",
      ArrowUp: "Up"
    }[keyCode] ?? keyCode;
  window.webContents.sendInputEvent({
    keyCode: electronKeyCode,
    type: "keyDown"
  });
  window.webContents.sendInputEvent({
    keyCode: electronKeyCode,
    type: "keyUp"
  });
  await new Promise((resolve) => setTimeout(resolve, 60));
}

async function captureAccessibilityTree(
  window: BrowserWindow
): Promise<Record<string, unknown>> {
  const debuggerApi = window.webContents.debugger;
  debuggerApi.attach("1.3");
  try {
    await debuggerApi.sendCommand("Accessibility.enable");
    const response = (await debuggerApi.sendCommand(
      "Accessibility.getFullAXTree"
    )) as { nodes?: AccessibilityNode[] };
    const exposedNodes = (response.nodes ?? []).filter(
      (node) => node.ignored !== true
    );
    const interactiveRoles = new Set([
      "button",
      "checkbox",
      "combobox",
      "link",
      "radio",
      "searchbox",
      "slider",
      "spinbutton",
      "switch",
      "tab",
      "textbox"
    ]);
    const unnamedInteractive = exposedNodes
      .filter((node) => interactiveRoles.has(node.role?.value ?? ""))
      .filter((node) => (node.name?.value ?? "").trim().length === 0)
      .map((node) => node.role?.value ?? "unknown");
    const roles = exposedNodes.reduce<Record<string, number>>(
      (counts, node) => {
        const role = node.role?.value;
        if (role !== undefined) {
          counts[role] = (counts[role] ?? 0) + 1;
        }
        return counts;
      },
      {}
    );
    for (const requiredRole of [
      "button",
      "heading",
      "link",
      "main",
      "navigation",
      "tab",
      "tabpanel"
    ]) {
      if ((roles[requiredRole] ?? 0) < 1) {
        throw new Error(
          `Accessibility tree is missing required role ${requiredRole}`
        );
      }
    }
    if (unnamedInteractive.length > 0) {
      throw new Error(
        `Accessibility tree contains unnamed controls: ${unnamedInteractive.join(", ")}`
      );
    }
    return {
      exposedNodeCount: exposedNodes.length,
      roles,
      unnamedInteractive
    };
  } finally {
    if (debuggerApi.isAttached()) {
      debuggerApi.detach();
    }
  }
}

async function captureContrastAudit(
  window: BrowserWindow
): Promise<ContrastAudit> {
  return (await window.webContents.executeJavaScript(
    `(() => {
      const parseColor = (value) => {
        const match = value.match(/^rgba?\\((\\d+(?:\\.\\d+)?)[, ]+(\\d+(?:\\.\\d+)?)[, ]+(\\d+(?:\\.\\d+)?)(?:[, /]+(\\d*\\.?\\d+))?\\)$/);
        return match === null
          ? null
          : [
              Number(match[1]),
              Number(match[2]),
              Number(match[3]),
              match[4] === undefined ? 1 : Number(match[4])
            ];
      };
      const composite = (foreground, background) => {
        const alpha = foreground[3] + background[3] * (1 - foreground[3]);
        if (alpha === 0) return [255, 255, 255, 1];
        return [
          (foreground[0] * foreground[3] + background[0] * background[3] * (1 - foreground[3])) / alpha,
          (foreground[1] * foreground[3] + background[1] * background[3] * (1 - foreground[3])) / alpha,
          (foreground[2] * foreground[3] + background[2] * background[3] * (1 - foreground[3])) / alpha,
          alpha
        ];
      };
      const luminance = (color) => {
        const linear = color.slice(0, 3).map((channel) => {
          const value = channel / 255;
          return value <= 0.04045
            ? value / 12.92
            : ((value + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
      };
      const contrast = (foreground, background) => {
        const foregroundLuminance = luminance(foreground);
        const backgroundLuminance = luminance(background);
        return (
          (Math.max(foregroundLuminance, backgroundLuminance) + 0.05) /
          (Math.min(foregroundLuminance, backgroundLuminance) + 0.05)
        );
      };
      const directText = (element) =>
        [...element.childNodes]
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent?.trim() ?? "")
          .filter(Boolean)
          .join(" ")
          .replaceAll(/\\s+/g, " ")
          .slice(0, 100);
      const effectiveBackground = (element) => {
        const lineage = [];
        let current = element;
        while (current instanceof HTMLElement) {
          lineage.unshift(current);
          current = current.parentElement;
        }
        let background = [255, 255, 255, 1];
        let hasImage = false;
        for (const ancestor of lineage) {
          const style = getComputedStyle(ancestor);
          hasImage ||= style.backgroundImage !== "none";
          const layer = parseColor(style.backgroundColor);
          if (layer !== null) background = composite(layer, background);
        }
        return { background, hasImage };
      };
      const candidates = [...document.querySelectorAll("body *")].filter((element) => {
        if (!(element instanceof HTMLElement)) return false;
        if (element.closest('[aria-hidden="true"]') !== null) return false;
        if (element.closest(":disabled") !== null) return false;
        const text = directText(element);
        if (text.length === 0) return false;
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return (
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          Number(style.opacity) > 0 &&
          rect.width > 0 &&
          rect.height > 0 &&
          rect.bottom > 0 &&
          rect.top < innerHeight
        );
      });
      const failures = [];
      let checkedTextRuns = 0;
      let skippedImageBackgrounds = 0;
      for (const element of candidates) {
        const text = directText(element);
        const style = getComputedStyle(element);
        const foreground = parseColor(style.color);
        const backgroundResult = effectiveBackground(element);
        if (foreground === null || backgroundResult.hasImage) {
          skippedImageBackgrounds += 1;
          continue;
        }
        const background = backgroundResult.background;
        const compositedForeground = composite(foreground, background);
        const ratio = contrast(compositedForeground, background);
        const fontSize = Number.parseFloat(style.fontSize);
        const fontWeight = Number.parseInt(style.fontWeight, 10) || 400;
        const required =
          fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700) ? 3 : 4.5;
        checkedTextRuns += 1;
        if (ratio + 0.01 < required) {
          failures.push({
            background: getComputedStyle(element).backgroundColor,
            color: style.color,
            contrast: Number(ratio.toFixed(2)),
            fontSize: Number(fontSize.toFixed(2)),
            required,
            text
          });
        }
      }
      return {
        checkedTextRuns,
        failures: failures
          .sort((left, right) => left.contrast - right.contrast)
          .slice(0, 25),
        skippedImageBackgrounds
      };
    })()`,
    true
  )) as ContrastAudit;
}

async function exerciseKeyboardAndZoom(
  window: BrowserWindow
): Promise<Record<string, unknown>> {
  await window.webContents.executeJavaScript(
    `(() => {
      document.body.tabIndex = -1;
      document.body.focus();
      return document.activeElement === document.body;
    })()`,
    true
  );
  await sendKey(window, "Tab");
  const skipLink = await focusedElement(window);
  if (!skipLink?.className.split(/\s+/).includes("skip-link")) {
    throw new Error(
      `First Tab did not reach the skip link: ${JSON.stringify(skipLink)}`
    );
  }
  await sendKey(window, "Enter");
  const skippedToMain = await poll(
    () => focusedElement(window),
    (snapshot) => snapshot?.id === "main-workspace"
  );

  await window.webContents.executeJavaScript(
    `document.querySelector('button[aria-label^="Week Dashboard"]')?.focus()`,
    true
  );
  await sendKey(window, "ArrowDown");
  const sidebarArrow = await focusedElement(window);
  if (!sidebarArrow?.ariaLabel?.startsWith("Inbox & News")) {
    throw new Error(
      `Sidebar ArrowDown moved to the wrong control: ${JSON.stringify(sidebarArrow)}`
    );
  }
  await sendKey(window, "End");
  const sidebarEnd = await focusedElement(window);
  if (sidebarEnd?.ariaLabel !== "Settings") {
    throw new Error(
      `Sidebar End did not reach Settings: ${JSON.stringify(sidebarEnd)}`
    );
  }
  await sendKey(window, "Home");
  const sidebarHome = await focusedElement(window);
  if (!sidebarHome?.ariaLabel?.startsWith("Week Dashboard")) {
    throw new Error(
      `Sidebar Home did not return to Week Dashboard: ${JSON.stringify(sidebarHome)}`
    );
  }

  await window.webContents.executeJavaScript(
    `document.querySelector('button[aria-label^="My Team"]')?.click()`,
    true
  );
  await poll(
    async () =>
      (await window.webContents.executeJavaScript(
        `document.querySelector("main h1")?.textContent?.trim() ?? null`,
        true
      )) as string | null,
    (heading) => heading === "My Team"
  );
  await window.webContents.executeJavaScript(
    `document.querySelector('[role="tab"][aria-selected="true"]')?.focus()`,
    true
  );
  await sendKey(window, "ArrowRight");
  const tabArrow = await focusedElement(window);
  if (tabArrow?.role !== "tab" || tabArrow.text !== "Rotations") {
    throw new Error(
      `Tab ArrowRight did not focus Rotations: ${JSON.stringify(tabArrow)}`
    );
  }
  await sendKey(window, "Enter");
  const rolesHeading = await poll(
    async () =>
      (await window.webContents.executeJavaScript(
        `document.querySelector("main h1")?.textContent?.trim() ?? null`,
        true
      )) as string | null,
    (heading) => heading === "Build the game before it tips."
  );

  await window.webContents.executeJavaScript(
    `document.querySelector('button[aria-label^="My Team"]')?.click()`,
    true
  );
  await poll(
    async () =>
      (await window.webContents.executeJavaScript(
        `document.querySelector("main h1")?.textContent?.trim() ?? null`,
        true
      )) as string | null,
    (heading) => heading === "My Team"
  );
  const hasPlayerDrawer = (await window.webContents.executeJavaScript(
    `document.querySelector("#player-detail-drawer") !== null`,
    true
  )) as boolean;
  let drawer: Record<string, unknown>;
  if (hasPlayerDrawer) {
    await window.webContents.executeJavaScript(
      `document.querySelector(".drawer-close")?.click()`,
      true
    );
    await poll(
      async () =>
        (await window.webContents.executeJavaScript(
          `document.querySelector("#player-detail-drawer") === null`,
          true
        )) as boolean,
      (closed) => closed
    );
    await window.webContents.executeJavaScript(
      `(() => {
        const trigger = document.querySelector(".team-player-button");
        if (!(trigger instanceof HTMLButtonElement)) return false;
        trigger.focus();
        trigger.click();
        return true;
      })()`,
      true
    );
    const drawerEntryFocus = await poll(
      () => focusedElement(window),
      (snapshot) => snapshot?.ariaLabel === "Close player details"
    );
    await sendKey(window, "Escape");
    const drawerReturnFocus = await poll(
      () => focusedElement(window),
      (snapshot) =>
        snapshot?.tagName === "BUTTON" &&
        snapshot.className.split(/\s+/).includes("team-player-button")
    );
    drawer = {
      entryFocus: drawerEntryFocus,
      returnFocus: drawerReturnFocus,
      status: "passed"
    };
  } else {
    drawer = {
      reason: "The isolated smoke profile has no authoritative dynasty.",
      status: "skipped-no-dynasty"
    };
  }

  await window.webContents.executeJavaScript(
    `document.querySelector('button[aria-label^="Recruiting"]')?.click()`,
    true
  );
  await poll(
    async () =>
      (await window.webContents.executeJavaScript(
        `document.querySelector("main h1")?.textContent?.trim() ?? null`,
        true
      )) as string | null,
    (heading) => heading === "Recruiting"
  );
  const recruitingState = await poll(
    async () =>
      (await window.webContents.executeJavaScript(
        `(() => {
          const board = document.querySelector(".recruiting-board-table");
          if (board instanceof HTMLTableElement) {
            return { kind: "ready", text: board.caption?.textContent?.trim() ?? "" };
          }
          const state = document.querySelector(
            ".recruiting-state, .route-tabpanel [data-route-state]"
          );
          if (
            state instanceof HTMLElement &&
            state.getAttribute("aria-busy") !== "true"
          ) {
            return {
              kind: "terminal-without-table",
              text: state.textContent?.trim().replaceAll(/\\s+/g, " ").slice(0, 180) ?? ""
            };
          }
          return { kind: "loading", text: "" };
        })()`,
        true
      )) as { kind: string; text: string },
    (state) => state.kind !== "loading"
  );

  await window.webContents.executeJavaScript(
    `document.querySelector('button[aria-label^="League Overview"]')?.click()`,
    true
  );
  await poll(
    async () =>
      (await window.webContents.executeJavaScript(
        `document.querySelector("main h1")?.textContent?.trim() ?? null`,
        true
      )) as string | null,
    (heading) => heading === "Know every program in the association."
  );
  const wideTable = await poll(
    async () =>
      (await window.webContents.executeJavaScript(
        `(() => {
          const table = document.querySelector(".program-table");
          const region = table?.closest(".table-scroll");
          const directory = document.querySelector(".program-directory");
          const terminalState = document.querySelector(
            "main [data-route-state], main .empty-state"
          );
          const demoReady =
            table instanceof HTMLTableElement &&
            region instanceof HTMLElement;
          const authoritativeReady = directory instanceof HTMLElement;
          const terminalReady =
            terminalState instanceof HTMLElement &&
            terminalState.getAttribute("aria-busy") !== "true";
          return {
            caption:
              demoReady
                ? table.caption?.textContent?.trim() ?? ""
                : authoritativeReady
                  ? directory.querySelector("h2")?.textContent?.trim() ?? ""
                  : terminalReady
                    ? terminalState.textContent?.trim().replaceAll(/\\s+/g, " ").slice(0, 180) ?? ""
                    : "",
            kind: demoReady
              ? "demo-table"
              : authoritativeReady
                ? "authoritative-directory"
                : terminalReady
                  ? "terminal-without-dynasty"
                : "",
            ready: demoReady || authoritativeReady || terminalReady
          };
        })()`,
        true
      )) as { caption: string; kind: string; ready: boolean },
    (state) => state.ready
  );
  const contrast = await captureContrastAudit(window);
  if (contrast.failures.length > 0) {
    throw new Error(
      `Visible text contrast audit failed: ${JSON.stringify(contrast)}`
    );
  }

  window.webContents.setZoomFactor(2);
  await new Promise((resolve) => setTimeout(resolve, 250));
  const zoom = (await window.webContents.executeJavaScript(
    `(() => {
      const documentElement = document.documentElement;
      const workboard = document.querySelector(".workboard");
      const rail = document.querySelector(".command-rail");
      const nav = rail?.querySelector("nav");
      const settings = rail?.querySelector(".sidebar-settings");
      const status = rail?.querySelector(".rail-status");
      const lowerItem = [...(nav?.querySelectorAll(".sidebar-link") ?? [])].find(
        (element) => element.getAttribute("data-tooltip") === "Leaderboards"
      );
      if (
        !(rail instanceof HTMLElement) ||
        !(nav instanceof HTMLElement) ||
        !(settings instanceof HTMLButtonElement) ||
        !(status instanceof HTMLElement) ||
        !(lowerItem instanceof HTMLButtonElement)
      ) {
        throw new Error("Responsive rail fixture is incomplete");
      }
      lowerItem.focus();
      lowerItem.scrollIntoView({ block: "nearest" });
      const railRect = rail.getBoundingClientRect();
      const navRect = nav.getBoundingClientRect();
      const lowerItemRect = lowerItem.getBoundingClientRect();
      const settingsRect = settings.getBoundingClientRect();
      const statusRect = status.getBoundingClientRect();
      settings.focus();
      return {
        documentClientWidth: documentElement.clientWidth,
        documentScrollWidth: documentElement.scrollWidth,
        horizontalOverflow:
          documentElement.scrollWidth - documentElement.clientWidth,
        rail: {
          lowerItemFullyVisible:
            lowerItemRect.top >= navRect.top &&
            lowerItemRect.bottom <= navRect.bottom,
          lowerItemSettingsOverlap: Math.max(
            0,
            Math.min(lowerItemRect.bottom, settingsRect.bottom) -
              Math.max(lowerItemRect.top, settingsRect.top)
          ),
          navClientHeight: nav.clientHeight,
          navScrollHeight: nav.scrollHeight,
          navScrollTop: nav.scrollTop,
          settingsFocusLabel: document.activeElement?.getAttribute("aria-label") ?? null,
          settingsFullyVisible:
            settingsRect.top >= railRect.top &&
            settingsRect.bottom <= railRect.bottom,
          statusDisplay: getComputedStyle(status).display,
          statusFullyVisible:
            statusRect.top >= railRect.top &&
            statusRect.bottom <= railRect.bottom
        },
        tableRegions: [...document.querySelectorAll(".table-scroll")].map((region) => {
          const table = region.querySelector("table");
          return {
            caption:
              table instanceof HTMLTableElement
                ? table.caption?.textContent?.trim() ?? ""
                : "",
            clientWidth: region.clientWidth,
            scrollWidth: region.scrollWidth,
            tableClassName:
              table instanceof HTMLTableElement ? table.className : ""
          };
        }),
        workboardClientWidth: workboard?.clientWidth ?? 0,
        workboardScrollWidth: workboard?.scrollWidth ?? 0
      };
    })()`,
    true
  )) as ZoomSnapshot;
  if (zoom.documentClientWidth > 740 || zoom.documentClientWidth < 400) {
    throw new Error(
      `2x zoom did not produce the expected narrow viewport: ${JSON.stringify(zoom)}`
    );
  }
  if (zoom.horizontalOverflow > 2) {
    throw new Error(
      `2x zoom caused document-level horizontal overflow: ${JSON.stringify(zoom)}`
    );
  }
  if (
    wideTable.kind === "demo-table" &&
    !zoom.tableRegions.some(
      (region) =>
        region.tableClassName.split(/\s+/).includes("program-table") &&
        region.clientWidth > 0 &&
        region.scrollWidth > region.clientWidth
    )
  ) {
    throw new Error(
      `2x zoom lost the internally scrollable semantic program table: ${JSON.stringify(zoom)}`
    );
  }
  if (
    zoom.rail.navScrollHeight <= zoom.rail.navClientHeight ||
    zoom.rail.navScrollTop <= 0 ||
    !zoom.rail.lowerItemFullyVisible ||
    zoom.rail.lowerItemSettingsOverlap > 0 ||
    !zoom.rail.settingsFullyVisible ||
    !zoom.rail.statusFullyVisible ||
    zoom.rail.statusDisplay === "none" ||
    zoom.rail.settingsFocusLabel !== "Settings"
  ) {
    throw new Error(
      `2x zoom lost responsive rail reachability: ${JSON.stringify(zoom)}`
    );
  }
  window.webContents.setZoomFactor(1);
  await new Promise((resolve) => setTimeout(resolve, 150));

  await window.webContents.executeJavaScript(
    `document.querySelector('button[aria-label^="Week Dashboard"]')?.click()`,
    true
  );
  await poll(
    async () =>
      (await window.webContents.executeJavaScript(
        `document.querySelector("main h1")?.textContent?.trim() ?? null`,
        true
      )) as string | null,
    (heading) => heading === EMPTY_DASHBOARD_HEADING
  );

  return {
    drawer,
    sidebar: {
      arrowDown: sidebarArrow,
      end: sidebarEnd,
      home: sidebarHome
    },
    skipLink: {
      focused: skipLink,
      target: skippedToMain
    },
    tabs: {
      focused: tabArrow,
      activatedHeading: rolesHeading
    },
    contrast,
    recruitingState,
    wideTable,
    zoom
  };
}

function rendererSnapshotScript(): string {
  return `(() => {
    const api = globalThis.cbb;
    const liveButton = document.querySelector('button[aria-label="Live Game"]');
    return {
      bodyHeight: document.body.getBoundingClientRect().height,
      bodyTextLength: document.body.innerText.length,
      bodyWidth: document.body.getBoundingClientRect().width,
      currentRoute: liveButton?.getAttribute("aria-current") ?? null,
      heading: document.querySelector("main h1")?.textContent?.trim() ?? null,
      nodeIntegrationAbsent:
        typeof globalThis.require === "undefined" &&
        typeof globalThis.process === "undefined",
      preambleInstalled:
        typeof globalThis.$RefreshReg$ === "function" &&
        typeof globalThis.$RefreshSig$ === "function",
      preloadMethods:
        api === undefined
          ? []
          : Object.keys(api)
              .filter((key) => typeof api[key] === "function")
              .sort(),
      rootChildren: document.querySelector("#root")?.childElementCount ?? 0
    };
  })()`;
}

function assertSnapshot(
  snapshot: RendererSnapshot,
  expectedHeading: string
): void {
  if (
    snapshot.rootChildren < 1 ||
    snapshot.bodyTextLength < 100 ||
    snapshot.bodyWidth < 900 ||
    snapshot.bodyHeight < 600
  ) {
    throw new Error(
      `Renderer was blank or undersized: ${JSON.stringify(snapshot)}`
    );
  }
  if (!snapshot.nodeIntegrationAbsent) {
    throw new Error("Renderer unexpectedly has Node integration globals");
  }
  if (!snapshot.preambleInstalled) {
    throw new Error("Vite React refresh preamble was not installed");
  }
  if (snapshot.heading !== expectedHeading) {
    throw new Error(
      `Expected heading ${expectedHeading}, received ${snapshot.heading ?? "none"}`
    );
  }
  const missingMethods = REQUIRED_PRELOAD_METHODS.filter(
    (method) => !snapshot.preloadMethods.includes(method)
  );
  if (missingMethods.length > 0) {
    throw new Error(
      `Preload API is missing methods: ${missingMethods.join(", ")}`
    );
  }
}

async function captureMetrics(window: BrowserWindow): Promise<CaptureMetrics> {
  const image = await window.webContents.capturePage();
  const size = image.getSize();
  const bitmap = image.toBitmap();
  const sampledColors = new Set<string>();
  const pixelCount = Math.floor(bitmap.length / 4);
  const pixelStep = Math.max(1, Math.floor(pixelCount / 20_000));

  for (
    let pixel = 0;
    pixel < pixelCount && sampledColors.size < 256;
    pixel += pixelStep
  ) {
    const offset = pixel * 4;
    sampledColors.add(
      `${bitmap[offset]}:${bitmap[offset + 1]}:${bitmap[offset + 2]}`
    );
  }

  const metrics = {
    height: size.height,
    pngBytes: image.toPNG().length,
    sampledColors: sampledColors.size,
    width: size.width
  };
  if (
    metrics.width < 900 ||
    metrics.height < 600 ||
    metrics.pngBytes < 5_000 ||
    metrics.sampledColors < 16
  ) {
    throw new Error(
      `Renderer capture did not contain a visibly painted UI: ${JSON.stringify(metrics)}`
    );
  }
  return metrics;
}

async function poll<T>(
  probe: () => Promise<T>,
  accepts: (value: T) => boolean
): Promise<T> {
  const deadline = Date.now() + SMOKE_TIMEOUT_MILLISECONDS;
  let value = await probe();
  while (!accepts(value) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    value = await probe();
  }
  if (!accepts(value)) {
    throw new Error("Timed out waiting for the renderer lifecycle");
  }
  return value;
}

async function waitForFinishedLoad(window: BrowserWindow): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error("Timed out waiting for the renderer reload"));
    }, SMOKE_TIMEOUT_MILLISECONDS);
    window.webContents.once("did-finish-load", () => {
      clearTimeout(timeout);
      resolve();
    });
    window.webContents.reloadIgnoringCache();
  });
}

async function runSmoke(
  window: BrowserWindow,
  resultPath: string,
  lifecycle: LifecycleEntry[],
  consoleEntries: ConsoleEntry[],
  loadFailures: FailureEntry[],
  rendererGone: GoneEntry[]
): Promise<void> {
  const result: Record<string, unknown> = {
    console: consoleEntries,
    lifecycle,
    loadFailures,
    process: {
      electron: process.versions.electron,
      node: process.version,
      processId: process.pid,
      userDataPath: app.getPath("userData")
    },
    rendererGone,
    startedAt: timestamp(),
    status: "running",
    window: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  };
  let exitCode = 0;

  try {
    await poll(
      async () => window.isVisible(),
      (visible) => visible
    );
    const dashboard = await poll(
      async () =>
        (await window.webContents.executeJavaScript(
          rendererSnapshotScript(),
          true
        )) as RendererSnapshot,
      (snapshot) => snapshot.heading === EMPTY_DASHBOARD_HEADING
    );
    assertSnapshot(dashboard, EMPTY_DASHBOARD_HEADING);
    const dashboardCapture = await captureMetrics(window);
    const keyboardAndZoom = await exerciseKeyboardAndZoom(window);
    const accessibilityTree = await captureAccessibilityTree(window);

    const clicked = (await window.webContents.executeJavaScript(
      `(() => {
        const button = document.querySelector('button[aria-label="Live Game"]');
        if (!(button instanceof HTMLButtonElement)) return false;
        button.click();
        return true;
      })()`,
      true
    )) as boolean;
    if (!clicked) {
      throw new Error("Could not find the Live Game navigation button");
    }

    const liveGame = await poll(
      async () =>
        (await window.webContents.executeJavaScript(
          rendererSnapshotScript(),
          true
        )) as RendererSnapshot,
      (snapshot) => snapshot.heading === "Live Game"
    );
    assertSnapshot(liveGame, "Live Game");
    if (liveGame.currentRoute !== "page") {
      throw new Error("Live Game navigation did not become current");
    }

    window.setSize(1180, 760);
    await new Promise((resolve) => setTimeout(resolve, 200));
    const resized = (await window.webContents.executeJavaScript(
      rendererSnapshotScript(),
      true
    )) as RendererSnapshot;
    assertSnapshot(resized, "Live Game");
    const resizedCapture = await captureMetrics(window);

    const hotModule = (await window.webContents.executeJavaScript(
      `import("/src/renderer/live-game-view.tsx?cbb-dev-shell-smoke=" + Date.now())
        .then((module) => ({
          exports: Object.keys(module).sort(),
          preambleInstalled:
            typeof globalThis.$RefreshReg$ === "function" &&
            typeof globalThis.$RefreshSig$ === "function"
        }))`,
      true
    )) as { exports: string[]; preambleInstalled: boolean };
    if (
      !hotModule.preambleInstalled ||
      !hotModule.exports.includes("LiveGameSkeletonView")
    ) {
      throw new Error(
        `Vite could not transform the Live Game React module after resize: ${JSON.stringify(hotModule)}`
      );
    }

    const hmrToken = process.env.CBB_DEV_SHELL_HMR_TOKEN;
    if (!/^[A-Za-z0-9_-]{32}$/.test(hmrToken ?? "")) {
      throw new Error("Dev shell HMR probe token was not configured");
    }
    const hmrProbeInstalled = (await window.webContents.executeJavaScript(
      `import("/@cbb-dev-shell-hmr-probe").then((module) => module.install())`,
      true
    )) as boolean;
    if (!hmrProbeInstalled) {
      throw new Error("Vite HMR probe could not register with the client");
    }
    const hmrResponse = await fetch(
      new URL(DEV_SHELL_HMR_TRIGGER_PATH, process.env.VITE_DEV_SERVER_URL),
      {
        headers: { "X-CBB-Dev-Shell-Token": hmrToken },
        method: "POST"
      }
    );
    if (hmrResponse.status !== 204) {
      throw new Error(`Vite HMR probe returned HTTP ${hmrResponse.status}`);
    }
    const receivedHmrToken = await poll(
      async () =>
        (await window.webContents.executeJavaScript(
          "globalThis.__cbbDevShellHmrToken ?? null",
          true
        )) as string | null,
      (candidate) => candidate === hmrToken
    );

    await waitForFinishedLoad(window);
    const reloaded = await poll(
      async () =>
        (await window.webContents.executeJavaScript(
          rendererSnapshotScript(),
          true
        )) as RendererSnapshot,
      (snapshot) => snapshot.heading === EMPTY_DASHBOARD_HEADING
    );
    assertSnapshot(reloaded, EMPTY_DASHBOARD_HEADING);
    const reloadCapture = await captureMetrics(window);

    const fatalConsole = consoleEntries.filter(
      (entry) =>
        entry.level === "error" ||
        /can't detect preamble|content security policy|uncaught/i.test(
          entry.message
        )
    );
    if (
      fatalConsole.length > 0 ||
      loadFailures.length > 0 ||
      rendererGone.length > 0
    ) {
      throw new Error(
        `Renderer emitted fatal lifecycle errors: ${JSON.stringify({
          fatalConsole,
          loadFailures,
          rendererGone
        })}`
      );
    }

    Object.assign(result, {
      completedAt: timestamp(),
      accessibility: {
        keyboardAndZoom,
        tree: accessibilityTree
      },
      renderer: {
        dashboard,
        hotModule,
        hmr: {
          probeInstalled: hmrProbeInstalled,
          received: receivedHmrToken === hmrToken
        },
        liveGame,
        reloaded,
        resized
      },
      screenshots: {
        dashboard: dashboardCapture,
        reloaded: reloadCapture,
        resized: resizedCapture
      },
      status: "passed",
      windowVisible: window.isVisible()
    });
  } catch (error) {
    exitCode = 1;
    Object.assign(result, {
      completedAt: timestamp(),
      error:
        error instanceof Error
          ? { message: error.message, stack: error.stack }
          : String(error),
      status: "failed"
    });
  }

  await writeFile(resultPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  process.exitCode = exitCode;
  app.quit();
}

export function installDevShellSmoke(window: BrowserWindow): void {
  const resultPath = process.env.CBB_DEV_SHELL_SMOKE_RESULT;
  if (resultPath === undefined || app.isPackaged) {
    return;
  }
  if (
    process.env.NODE_ENV !== "development" ||
    process.env.VITE_DEV_SERVER_URL === undefined ||
    !isAbsolute(resultPath)
  ) {
    throw new Error(
      "Dev shell smoke requires development mode, a Vite URL, and an absolute result path"
    );
  }

  const lifecycle: LifecycleEntry[] = [];
  const consoleEntries: ConsoleEntry[] = [];
  const loadFailures: FailureEntry[] = [];
  const rendererGone: GoneEntry[] = [];
  const record = (event: string): void => {
    lifecycle.push({
      event,
      timestamp: timestamp(),
      url: window.webContents.getURL()
    });
  };

  window.on("ready-to-show", () => record("ready-to-show"));
  window.on("show", () => record("show"));
  window.webContents.on("did-start-loading", () => record("did-start-loading"));
  window.webContents.on("dom-ready", () => record("dom-ready"));
  window.webContents.on("did-finish-load", () => record("did-finish-load"));
  window.webContents.on("console-message", (details) => {
    consoleEntries.push({
      level: details.level,
      lineNumber: details.lineNumber,
      message: details.message,
      sourceId: details.sourceId
    });
  });
  window.webContents.on(
    "did-fail-load",
    (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      loadFailures.push({
        errorCode,
        errorDescription,
        isMainFrame,
        url: validatedURL
      });
    }
  );
  window.webContents.on("render-process-gone", (_event, details) => {
    rendererGone.push({
      exitCode: details.exitCode,
      reason: details.reason
    });
  });

  window.webContents.once("did-finish-load", () => {
    void runSmoke(
      window,
      resultPath,
      lifecycle,
      consoleEntries,
      loadFailures,
      rendererGone
    );
  });
}
