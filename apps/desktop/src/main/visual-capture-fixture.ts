import { app, BrowserWindow, nativeImage } from "electron";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";

import { DEVELOPMENT_PREVIEW_VIEW } from "../renderer/development-preview.js";

const developmentRosterIdentities = [
  ["ply_00000001", "Marcus", "Cole", "pointGuard", "senior", 85],
  ["ply_00000002", "Tariq", "Benton", "pointGuard", "junior", 82],
  ["ply_00000003", "Jalen", "Okafor", "center", "sophomore", 83],
  ["ply_00000004", "Amir", "Bell", "shootingGuard", "sophomore", 79],
  ["ply_00000005", "DeShawn", "Price", "smallForward", "senior", 81],
  ["ply_00000006", "Malik", "Reed", "powerForward", "junior", 80],
  ["ply_00000007", "Theo", "Vaughn", "pointGuard", "freshman", 74]
] as const;

interface VisualCaptureEvidence {
  captures: Array<{
    file: string;
    height: number;
    logicalHeight: number;
    logicalWidth: number;
    route: string;
    width: number;
  }>;
  completedAt?: string;
  error?: string;
  status: "running" | "passed" | "failed";
}

// The authority save opens on day 48 of the 2026 calendar.
const fixtureWeekHeading = "Jul 12 · Conference play";
const captureDirectory = process.env.CBB_VISUAL_CAPTURE_DIR;
const developmentUrl = process.env.VITE_DEV_SERVER_URL;
const resultPath = process.env.CBB_VISUAL_CAPTURE_RESULT;

if (
  captureDirectory === undefined ||
  developmentUrl === undefined ||
  resultPath === undefined ||
  !isAbsolute(captureDirectory) ||
  !isAbsolute(resultPath)
) {
  throw new Error(
    "Visual capture requires absolute output/result paths and a Vite development URL"
  );
}
const verifiedCaptureDirectory: string = captureDirectory;
const verifiedDevelopmentUrl: string = developmentUrl;
const verifiedResultPath: string = resultPath;

// Visual evidence must not depend on optional Vulkan support in Wayland CI or
// local automation sessions. Software compositing is stable for static proof.
app.commandLine.appendSwitch("disable-features", "Vulkan");
app.commandLine.appendSwitch("disable-gpu");
app.disableHardwareAcceleration();
// Keep the fixture process alive long enough to persist a failed evidence
// record after its final hidden capture window is torn down.
app.on("window-all-closed", () => {});

const evidence: VisualCaptureEvidence = {
  captures: [],
  status: "running"
};

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function evaluate<T>(
  window: BrowserWindow,
  expression: string
): Promise<T> {
  const debuggerApi = window.webContents.debugger;
  if (!debuggerApi.isAttached()) {
    return (await window.webContents.executeJavaScript(expression, true)) as T;
  }
  const response = (await debuggerApi.sendCommand("Runtime.evaluate", {
    awaitPromise: true,
    expression,
    returnByValue: true,
    userGesture: true
  })) as {
    exceptionDetails?: { text?: string };
    result?: { value?: T };
  };
  if (response.exceptionDetails !== undefined) {
    throw new Error(
      response.exceptionDetails.text ?? "Visual capture evaluation failed"
    );
  }
  return response.result?.value as T;
}

async function pollHeading(
  window: BrowserWindow,
  expected: string
): Promise<void> {
  const deadline = Date.now() + 15_000;
  let heading = "";
  while (heading !== expected && Date.now() < deadline) {
    heading = await evaluate<string>(
      window,
      `document.querySelector("main h1")?.textContent?.trim() ?? ""`
    );
    if (heading !== expected) {
      await wait(60);
    }
  }
  if (heading !== expected) {
    throw new Error(`Expected heading "${expected}", received "${heading}"`);
  }
}

async function pollInitialHeading(window: BrowserWindow): Promise<void> {
  const deadline = Date.now() + 15_000;
  let heading = "";
  while (heading.length === 0 && Date.now() < deadline) {
    heading = await evaluate<string>(
      window,
      `document.querySelector("main h1")?.textContent?.trim() ?? ""`
    );
    if (heading.length === 0) {
      await wait(60);
    }
  }
  if (heading.length === 0) {
    throw new Error("Expected an initial main heading");
  }
}

async function pollText(
  window: BrowserWindow,
  expected: string,
  scope = "body"
): Promise<void> {
  const deadline = Date.now() + 15_000;
  let found = false;
  while (!found && Date.now() < deadline) {
    found = await evaluate<boolean>(
      window,
      `document.querySelector(${JSON.stringify(scope)})?.textContent?.includes(${JSON.stringify(expected)}) ?? false`
    );
    if (!found) {
      await wait(60);
    }
  }
  if (!found) {
    const visibleText = await evaluate<string>(
      window,
      `document.body.innerText?.replace(/\\s+/g, " ").trim().slice(0, 800) ?? ""`
    );
    throw new Error(
      `Expected visible text "${expected}"; current page begins: ${JSON.stringify(
        visibleText
      )}`
    );
  }
}

async function navigate(window: BrowserWindow, label: string): Promise<void> {
  if (label === "League News") {
    const openedInbox = await evaluate<boolean>(
      window,
      `(() => {
        const target = document.querySelector('button[aria-label="Open inbox"]');
        if (!(target instanceof HTMLButtonElement)) return false;
        target.click();
        return true;
      })()`
    );
    if (!openedInbox) {
      throw new Error("Could not open the Inbox from the season toolbar");
    }
    return;
  }

  const teamTabs: Readonly<Record<string, string>> = {
    "Game Plan": "Game Plan",
    "My Team": "Roster",
    Playbook: "Playbook",
    Practice: "Practice",
    Rotation: "Rotation"
  };
  const teamTab = teamTabs[label];
  if (teamTab !== undefined) {
    const enteredTeam = await evaluate<boolean>(
      window,
      `(() => {
        const target = document.querySelector(
          'aside[aria-label="Application navigation"] button[aria-label^="Team"]'
        );
        if (!(target instanceof HTMLButtonElement)) return false;
        target.click();
        return true;
      })()`
    );
    if (!enteredTeam) {
      throw new Error(`Could not navigate through Team for ${label}`);
    }

    const deadline = Date.now() + 15_000;
    let selectedTeamTab = false;
    while (!selectedTeamTab && Date.now() < deadline) {
      selectedTeamTab = await evaluate<boolean>(
        window,
        `(() => {
          const target = [...document.querySelectorAll('[role="tab"]')].find(
            (candidate) => candidate.textContent?.trim() === ${JSON.stringify(
              teamTab
            )}
          );
          if (!(target instanceof HTMLButtonElement)) return false;
          target.click();
          return true;
        })()`
      );
      if (!selectedTeamTab) await wait(60);
    }
    if (!selectedTeamTab) {
      throw new Error(`Could not select Team / ${teamTab}`);
    }
    return;
  }

  const programTabs: Readonly<Record<string, string>> = {
    "Coach's Office": "Staff & Career",
    Facilities: "Facilities",
    "Finances & Boosters": "Finance",
    "NIL & Retention": "Retention",
    "Program Overview": "Overview",
    Schedule: "Schedule"
  };
  const programTab = programTabs[label];
  if (programTab !== undefined) {
    const enteredProgram = await evaluate<boolean>(
      window,
      `(() => {
        const target = document.querySelector(
          'aside[aria-label="Application navigation"] button[aria-label^="Program"]'
        );
        if (!(target instanceof HTMLButtonElement)) return false;
        target.click();
        return true;
      })()`
    );
    if (!enteredProgram) {
      throw new Error(`Could not navigate through Program for ${label}`);
    }

    const deadline = Date.now() + 15_000;
    let selectedProgramTab = false;
    while (!selectedProgramTab && Date.now() < deadline) {
      selectedProgramTab = await evaluate<boolean>(
        window,
        `(() => {
          const target = [...document.querySelectorAll('[role="tab"]')].find(
            (candidate) => candidate.textContent?.trim() === ${JSON.stringify(
              programTab
            )}
          );
          if (!(target instanceof HTMLButtonElement)) return false;
          target.click();
          return true;
        })()`
      );
      if (!selectedProgramTab) await wait(60);
    }
    if (!selectedProgramTab) {
      throw new Error(`Could not select Program / ${programTab}`);
    }
    return;
  }

  const leagueTabs: Readonly<Record<string, string>> = {
    "National Tournament": "Tournament",
    Rankings: "Rankings",
    Scores: "Scores",
    Standings: "Standings",
    Statistics: "Statistics"
  };
  const leagueTab = leagueTabs[label];
  if (leagueTab !== undefined) {
    const enteredLeague = await evaluate<boolean>(
      window,
      `(() => {
        const target = document.querySelector(
          'aside[aria-label="Application navigation"] button[aria-label^="League"]'
        );
        if (!(target instanceof HTMLButtonElement)) return false;
        target.click();
        return true;
      })()`
    );
    if (!enteredLeague) {
      throw new Error(`Could not navigate through League for ${label}`);
    }

    const deadline = Date.now() + 15_000;
    let selectedLeagueTab = false;
    while (!selectedLeagueTab && Date.now() < deadline) {
      selectedLeagueTab = await evaluate<boolean>(
        window,
        `(() => {
          const target = [...document.querySelectorAll('[role="tab"]')].find(
            (candidate) => candidate.textContent?.trim() === ${JSON.stringify(
              leagueTab
            )}
          );
          if (!(target instanceof HTMLButtonElement)) return false;
          target.click();
          return true;
        })()`
      );
      if (!selectedLeagueTab) await wait(60);
    }
    if (!selectedLeagueTab) {
      throw new Error(`Could not select League / ${leagueTab}`);
    }
    return;
  }

  if (label === "Records") {
    const enteredHistory = await evaluate<boolean>(
      window,
      `(() => {
        const target = document.querySelector(
          'aside[aria-label="Application navigation"] button[aria-label^="History"]'
        );
        if (!(target instanceof HTMLButtonElement)) return false;
        target.click();
        return true;
      })()`
    );
    if (!enteredHistory) {
      throw new Error("Could not navigate through History for Records");
    }
    const deadline = Date.now() + 15_000;
    let openedRecords = false;
    while (!openedRecords && Date.now() < deadline) {
      openedRecords = await evaluate<boolean>(
        window,
        `(() => {
          const target = [...document.querySelectorAll('[role="tab"]')].find(
            (candidate) => candidate.textContent?.trim() === "Records"
          );
          if (!(target instanceof HTMLButtonElement)) return false;
          target.click();
          return true;
        })()`
      );
      if (!openedRecords) await wait(60);
    }
    if (!openedRecords) {
      throw new Error("Could not select History / Records");
    }
    return;
  }

  const clicked = await evaluate<boolean>(
    window,
    `(() => {
      const target = document.querySelector(${JSON.stringify(
        `button[aria-label^="${label}"]`
      )});
      if (!(target instanceof HTMLButtonElement)) return false;
      target.click();
      return true;
    })()`
  );
  if (!clicked) {
    throw new Error(`Could not navigate through ${label}`);
  }
}

function navigationWorkspaceLabel(label: string): string {
  if (label === "League News") return "Home";
  if (
    ["My Team", "Playbook", "Game Plan", "Practice", "Rotation"].includes(label)
  )
    return "Team";
  if (
    [
      "Facilities",
      "Finances & Boosters",
      "NIL & Retention",
      "Program Overview",
      "Coach's Office",
      "Schedule"
    ].includes(label)
  )
    return "Program";
  if (
    [
      "National Tournament",
      "Scores",
      "Standings",
      "Rankings",
      "Statistics"
    ].includes(label)
  )
    return "League";
  return label === "Records" ? "History" : label;
}

async function verifyActiveNavigation(
  window: BrowserWindow,
  expectedLabel: string
): Promise<void> {
  const result = await evaluate<{
    activeCount: number;
    activeLabel: string | null;
  }>(
    window,
    `(() => {
      const active = [...document.querySelectorAll(
        'aside[aria-label="Application navigation"] button[aria-current="page"]'
      )];
      return {
        activeCount: active.length,
        activeLabel:
          active[0] instanceof HTMLButtonElement
            ? active[0].getAttribute("aria-label")
            : null
      };
    })()`
  );
  if (
    result.activeCount !== 1 ||
    result.activeLabel === null ||
    !result.activeLabel.startsWith(expectedLabel)
  ) {
    throw new Error(
      `Expected one active "${expectedLabel}" destination, received ${JSON.stringify(
        result
      )}`
    );
  }
  console.log(`verified active navigation: ${expectedLabel}`);
}

async function verifyRouteTransition(window: BrowserWindow): Promise<void> {
  const result = await evaluate<{
    focusedHeading: boolean;
    labelledPanel: boolean;
    scrollTop: number | null;
  }>(
    window,
    `(() => {
      const heading = document.querySelector("main h1");
      const panel = document.querySelector(".route-tabpanel");
      const workboard = document.querySelector("main.workboard");
      const labelledBy = panel?.getAttribute("aria-labelledby");
      return {
        focusedHeading: document.activeElement === heading,
        labelledPanel:
          labelledBy !== null &&
          labelledBy !== undefined &&
          document.getElementById(labelledBy) !== null,
        scrollTop:
          workboard instanceof HTMLElement ? workboard.scrollTop : null
      };
    })()`
  );
  if (
    !result.focusedHeading ||
    !result.labelledPanel ||
    result.scrollTop !== 0
  ) {
    throw new Error(
      `Route transition focus/scroll contract failed: ${JSON.stringify(result)}`
    );
  }
  console.log(
    "verified route transition: named panel, focused heading, top scroll"
  );
}

async function verifyVisibleFocus(
  window: BrowserWindow,
  route: string
): Promise<void> {
  const prepared = await evaluate<boolean>(
    window,
    `(() => {
      const action = [...document.querySelectorAll(
        ".route-tabpanel button:not(:disabled), .route-tabpanel input:not(:disabled), .route-tabpanel select:not(:disabled)"
      )].find((candidate) => {
        if (!(candidate instanceof HTMLElement)) return false;
        const bounds = candidate.getBoundingClientRect();
        return bounds.width > 0 && bounds.height > 0;
      });
      if (!(action instanceof HTMLElement)) return false;
      action.setAttribute("data-focus-probe", "true");
      action.focus({ preventScroll: true });
      return true;
    })()`
  );
  if (!prepared) {
    throw new Error(`${route} has no enabled control for focus verification`);
  }
  const debuggerApi = window.webContents.debugger;
  if (!debuggerApi.isAttached()) {
    debuggerApi.attach("1.3");
  }
  await debuggerApi.sendCommand("Input.dispatchKeyEvent", {
    type: "rawKeyDown",
    key: "Shift",
    code: "ShiftLeft",
    modifiers: 8,
    windowsVirtualKeyCode: 16
  });
  await debuggerApi.sendCommand("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "Shift",
    code: "ShiftLeft",
    windowsVirtualKeyCode: 16
  });
  const result = await evaluate<{
    focusVisible: boolean;
    outlineStyle: string | null;
    outlineWidth: number | null;
  }>(
    window,
    `(() => {
      const action = document.querySelector("[data-focus-probe='true']");
      if (!(action instanceof HTMLElement)) {
        return {
          focusVisible: false,
          outlineStyle: null,
          outlineWidth: null
        };
      }
      const style = getComputedStyle(action);
      const result = {
        focusVisible: action.matches(":focus-visible"),
        outlineStyle: style.outlineStyle,
        outlineWidth: Number.parseFloat(style.outlineWidth)
      };
      action.removeAttribute("data-focus-probe");
      action.blur();
      return result;
    })()`
  );
  if (
    !result.focusVisible ||
    result.outlineStyle === null ||
    result.outlineStyle === "none" ||
    result.outlineWidth === null ||
    result.outlineWidth < 2
  ) {
    throw new Error(
      `${route} does not expose the shared visible focus ring: ${JSON.stringify(result)}`
    );
  }
  console.log(`verified ${route}: visible focus ring`);
}

async function verifyCommandStateRuntime(
  window: BrowserWindow,
  route: string
): Promise<void> {
  const result = await evaluate<{
    clipped: number;
    count: number;
    invalidRoles: number;
  }>(
    window,
    `(() => {
      const visible = (element) => {
        if (!(element instanceof HTMLElement)) return false;
        const style = getComputedStyle(element);
        const bounds = element.getBoundingClientRect();
        return (
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          bounds.width > 0 &&
          bounds.height > 0
        );
      };
      const states = [...document.querySelectorAll(
        ".route-tabpanel [data-command-state]"
      )].filter(visible);
      return {
        clipped: states.filter((state) => {
          if (!(state instanceof HTMLElement)) return true;
          return (
            state.scrollWidth > state.clientWidth + 1 ||
            state.scrollHeight > state.clientHeight + 1
          );
        }).length,
        count: states.length,
        invalidRoles: states.filter(
          (state) =>
            state.getAttribute("role") !== "status" &&
            state.getAttribute("role") !== "alert"
        ).length
      };
    })()`
  );
  if (result.count === 0 || result.clipped > 0 || result.invalidRoles > 0) {
    throw new Error(
      `${route} command-state contract failed: ${JSON.stringify(result)}`
    );
  }
  console.log(
    `verified ${route}: ${result.count} announced command state${result.count === 1 ? "" : "s"}`
  );
}

async function verifyDestructiveConfirmation(
  window: BrowserWindow,
  route: "recruiting" | "live-game"
): Promise<void> {
  const triggerText =
    route === "recruiting" ? "Remove from board" : "Cancel session";
  const cancelText = route === "recruiting" ? "Keep on board" : "Keep session";
  const opened = await evaluate<boolean>(
    window,
    `(() => {
      const trigger = [...document.querySelectorAll("button")].find(
        (button) => button.textContent?.trim() === ${JSON.stringify(triggerText)}
      );
      if (!(trigger instanceof HTMLButtonElement)) return false;
      trigger.focus({ preventScroll: true });
      trigger.click();
      return true;
    })()`
  );
  if (!opened) {
    throw new Error(
      `${route} destructive confirmation trigger was unavailable`
    );
  }
  await wait(80);
  const dialog = await evaluate<{
    activeLabel: string | null;
    labelled: boolean;
    modal: boolean;
    underlyingInert: boolean;
  }>(
    window,
    `(() => {
      const dialog = document.querySelector("[data-command-confirmation]");
      const labelledBy = dialog?.getAttribute("aria-labelledby");
      return {
        activeLabel: document.activeElement?.textContent?.trim() ?? null,
        labelled:
          labelledBy !== null &&
          labelledBy !== undefined &&
          document.getElementById(labelledBy) !== null,
        modal: dialog?.getAttribute("aria-modal") === "true",
        underlyingInert:
          document.querySelector(
            ${JSON.stringify(
              route === "recruiting"
                ? ".recruiting-workspace"
                : ".live-game-skeleton"
            )}
          )?.hasAttribute("inert") === true
      };
    })()`
  );
  if (
    dialog.activeLabel !== cancelText ||
    !dialog.labelled ||
    !dialog.modal ||
    !dialog.underlyingInert
  ) {
    throw new Error(
      `${route} destructive confirmation contract failed: ${JSON.stringify(dialog)}`
    );
  }
  await evaluate(
    window,
    `(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      );
      const workboard = document.querySelector("main.workboard");
      if (workboard instanceof HTMLElement) workboard.scrollTo(0, 0);
      window.scrollTo(0, 0);
      return true;
    })()`
  );
  await wait(80);
  const closed = await evaluate<{
    dialogClosed: boolean;
    focusReturned: boolean;
  }>(
    window,
    `(() => ({
      dialogClosed:
        document.querySelector("[data-command-confirmation]") === null,
      focusReturned:
        document.activeElement?.textContent?.trim() === ${JSON.stringify(triggerText)}
    }))()`
  );
  if (!closed.dialogClosed || !closed.focusReturned) {
    throw new Error(
      `${route} confirmation did not close and restore focus: ${JSON.stringify(closed)}`
    );
  }
  console.log(
    `verified ${route}: destructive confirmation traps, escapes, and restores focus`
  );
}

async function clickButtonText(
  window: BrowserWindow,
  text: string
): Promise<void> {
  const deadline = Date.now() + 15_000;
  let clicked = false;
  while (!clicked && Date.now() < deadline) {
    clicked = await evaluate<boolean>(
      window,
      `(() => {
        const target = [...document.querySelectorAll("button")].find(
          (button) => button.textContent?.trim() === ${JSON.stringify(text)}
        );
        if (!(target instanceof HTMLButtonElement)) return false;
        target.click();
        return true;
      })()`
    );
    if (!clicked) {
      await wait(60);
    }
  }
  if (!clicked) {
    const state = await evaluate<{
      buttons: string[];
      excerpt: string;
    }>(
      window,
      `({
        buttons: [...document.querySelectorAll("button")]
          .map((button) => button.textContent?.trim() ?? "")
          .filter(Boolean),
        excerpt: document.body.innerText.replace(/\\s+/g, " ").slice(-900)
      })`
    );
    throw new Error(
      `Could not activate button "${text}": ${JSON.stringify(state)}`
    );
  }
}

async function selectProgram(
  window: BrowserWindow,
  programId: string
): Promise<void> {
  const selected = await evaluate<boolean>(
    window,
    `(() => {
      const target = document.querySelector(
        ${JSON.stringify(`[data-program-id="${programId}"]`)}
      );
      if (!(target instanceof HTMLButtonElement)) return false;
      target.click();
      return target.getAttribute("aria-pressed") === "true";
    })()`
  );
  if (!selected) {
    await wait(60);
    const selection = await evaluate<{
      buttonText: string | null;
      selected: boolean;
    }>(
      window,
      `(() => {
        const target = document.querySelector(
          ${JSON.stringify(`[data-program-id="${programId}"]`)}
        );
        const commit = document.querySelector(
          ".dynasty-program-picker__commit button"
        );
        return {
          buttonText: commit?.textContent?.trim() ?? null,
          selected: target?.getAttribute("aria-pressed") === "true"
        };
      })()`
    );
    if (!selection.selected) {
      throw new Error(
        `Could not select appointment program ${programId}: ${JSON.stringify(
          selection
        )}`
      );
    }
  }
  await evaluate(
    window,
    `(() => {
      const workboard = document.querySelector("main.workboard");
      if (workboard instanceof HTMLElement) workboard.scrollTo(0, 0);
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      return true;
    })()`
  );
}

async function verifyAppointmentKeyboardFlow(
  window: BrowserWindow
): Promise<void> {
  await evaluate<boolean>(
    window,
    `(() => {
      const cards = [...document.querySelectorAll(
        ".dynasty-program-card"
      )].filter((card) => card instanceof HTMLButtonElement);
      const first = cards[0];
      const last = cards.at(-1);
      if (
        !(first instanceof HTMLButtonElement) ||
        !(last instanceof HTMLButtonElement)
      ) {
        return false;
      }
      first.focus({ preventScroll: true });
      first.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "End" })
      );
      return true;
    })()`
  );
  await wait(50);
  const result = await evaluate<{
    activeClass: string | null;
    activeId: string | null;
    activeProgramId: string | null;
    activeTag: string | null;
    currentSelected: boolean;
    focusedLast: boolean;
    tabStopCount: number;
  }>(
    window,
    `(() => {
      const cards = [...document.querySelectorAll(
        ".dynasty-program-card"
      )].filter((card) => card instanceof HTMLButtonElement);
      const last = cards.at(-1);
      const active =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      return {
        activeClass: active?.className || null,
        activeId: active?.id || null,
        activeProgramId: active?.getAttribute("data-program-id") ?? null,
        activeTag: active?.tagName ?? null,
        currentSelected: last?.getAttribute("aria-pressed") === "true",
        focusedLast: document.activeElement === last,
        tabStopCount: cards.filter(
          (card) => card.getAttribute("tabindex") === "0"
        ).length
      };
    })()`
  );
  if (
    !result.currentSelected ||
    !result.focusedLast ||
    result.tabStopCount !== 1
  ) {
    throw new Error(
      `Appointment keyboard flow failed: ${JSON.stringify(result)}`
    );
  }
  await evaluate<boolean>(
    window,
    `(() => {
      const last = [...document.querySelectorAll(
        ".dynasty-program-card"
      )].filter((card) => card instanceof HTMLButtonElement).at(-1);
      if (!(last instanceof HTMLButtonElement)) return false;
      last.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "Home" })
      );
      return true;
    })()`
  );
  await wait(50);
  const restored = await evaluate<{
    focusedFirst: boolean;
    firstSelected: boolean;
    tabStopCount: number;
  }>(
    window,
    `(() => {
      const cards = [...document.querySelectorAll(
        ".dynasty-program-card"
      )].filter((card) => card instanceof HTMLButtonElement);
      const first = cards[0];
      return {
        focusedFirst: document.activeElement === first,
        firstSelected: first?.getAttribute("aria-pressed") === "true",
        tabStopCount: cards.filter(
          (card) => card.getAttribute("tabindex") === "0"
        ).length
      };
    })()`
  );
  if (
    !restored.firstSelected ||
    !restored.focusedFirst ||
    restored.tabStopCount !== 1
  ) {
    throw new Error(
      `Appointment Home-key restoration failed: ${JSON.stringify(restored)}`
    );
  }
  console.log(
    "verified appointment: one roving program-card tab stop with Home/End navigation"
  );
}

async function verifyProgramsOperationsRoute(
  window: BrowserWindow,
  route: string
): Promise<void> {
  const expectedSection = route.startsWith("staff")
    ? "staff"
    : route.startsWith("facilities")
      ? "facilities"
      : "boosters";
  const initial = await evaluate<{
    abilityCount: number;
    boosterFormCount: number;
    boosterRequestCount: number;
    coachPrimaryName: string | null;
    facilityCount: number;
    markCount: number;
    projectCount: number;
    selectedId: string | null;
    selectedTabs: number;
    tabCount: number;
    tabStops: number;
  }>(
    window,
    `(() => {
      const selected = document.querySelector(
        ".programs-operations__tabs [aria-selected='true']"
      );
      return {
        abilityCount: document.querySelectorAll(
          ".programs-ability-grid > div"
        ).length,
        boosterFormCount: document.querySelectorAll(
          ".programs-booster-form"
        ).length,
        boosterRequestCount: document.querySelectorAll(
          ".programs-booster-list > li"
        ).length,
        coachPrimaryName:
          document.querySelector(
            ".programs-coach-card .coach-identity__copy strong"
          )?.textContent?.trim() ?? null,
        facilityCount: document.querySelectorAll(
          ".programs-facility-grid > li"
        ).length,
        markCount: document.querySelectorAll(
          ".programs-operations [data-program-mark-status]"
        ).length,
        projectCount: document.querySelectorAll(
          ".programs-project-grid > li"
        ).length,
        selectedId: selected?.id ?? null,
        selectedTabs: document.querySelectorAll(
          ".programs-operations__tabs [aria-selected='true']"
        ).length,
        tabCount: document.querySelectorAll(
          ".programs-operations__tabs [role='tab']"
        ).length,
        tabStops: document.querySelectorAll(
          ".programs-operations__tabs [tabindex='0']"
        ).length
      };
    })()`
  );
  const correctSection =
    initial.selectedId === `programs-operations-tab-${expectedSection}`;
  const correctContent =
    expectedSection === "staff"
      ? initial.abilityCount === 10 &&
        initial.coachPrimaryName === "Robin Hayes"
      : expectedSection === "facilities"
        ? initial.facilityCount === 6 && initial.projectCount === 1
        : initial.boosterRequestCount === 1 && initial.boosterFormCount === 1;
  if (initial.tabCount === 0 && correctContent) {
    console.log(
      `verified ${route}: embedded ${expectedSection} operations use the shared Program navigation`
    );
    return;
  }
  if (
    initial.tabCount !== 3 ||
    initial.selectedTabs !== 1 ||
    initial.tabStops !== 1 ||
    initial.markCount === 0 ||
    !correctSection ||
    !correctContent
  ) {
    throw new Error(
      `${route} Programs route contract failed: ${JSON.stringify(initial)}`
    );
  }

  await evaluate(
    window,
    `(() => {
      const active = document.querySelector(
        ".programs-operations__tabs [aria-selected='true']"
      );
      if (!(active instanceof HTMLButtonElement)) return false;
      active.focus({ preventScroll: true });
      active.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "End" })
      );
      return true;
    })()`
  );
  await wait(50);
  const endState = await evaluate<{
    focused: boolean;
    selected: boolean;
    tabStops: number;
  }>(
    window,
    `(() => {
      const tab = document.querySelector("#programs-operations-tab-boosters");
      return {
        focused: document.activeElement === tab,
        selected: tab?.getAttribute("aria-selected") === "true",
        tabStops: document.querySelectorAll(
          ".programs-operations__tabs [tabindex='0']"
        ).length
      };
    })()`
  );
  if (!endState.focused || !endState.selected || endState.tabStops !== 1) {
    throw new Error(
      `${route} Programs End-key contract failed: ${JSON.stringify(endState)}`
    );
  }

  await evaluate(
    window,
    `(() => {
      const active = document.querySelector(
        ".programs-operations__tabs [aria-selected='true']"
      );
      if (!(active instanceof HTMLButtonElement)) return false;
      active.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "Home" })
      );
      return true;
    })()`
  );
  await wait(50);
  const homeState = await evaluate<{
    focused: boolean;
    selected: boolean;
    tabStops: number;
  }>(
    window,
    `(() => {
      const tab = document.querySelector("#programs-operations-tab-staff");
      return {
        focused: document.activeElement === tab,
        selected: tab?.getAttribute("aria-selected") === "true",
        tabStops: document.querySelectorAll(
          ".programs-operations__tabs [tabindex='0']"
        ).length
      };
    })()`
  );
  if (!homeState.focused || !homeState.selected || homeState.tabStops !== 1) {
    throw new Error(
      `${route} Programs Home-key contract failed: ${JSON.stringify(homeState)}`
    );
  }

  await evaluate(
    window,
    `(() => {
      const expected = document.querySelector(
        ${JSON.stringify(`#programs-operations-tab-${expectedSection}`)}
      );
      if (!(expected instanceof HTMLButtonElement)) return false;
      expected.click();
      expected.blur();
      const workboard = document.querySelector("main.workboard");
      if (workboard instanceof HTMLElement) workboard.scrollTo(0, 0);
      return true;
    })()`
  );
  await wait(50);
  const restored = await evaluate<{
    selected: boolean;
    tabStops: number;
  }>(
    window,
    `(() => {
      const expected = document.querySelector(
        ${JSON.stringify(`#programs-operations-tab-${expectedSection}`)}
      );
      return {
        selected: expected?.getAttribute("aria-selected") === "true",
        tabStops: document.querySelectorAll(
          ".programs-operations__tabs [tabindex='0']"
        ).length
      };
    })()`
  );
  if (!restored.selected || restored.tabStops !== 1) {
    throw new Error(
      `${route} Programs tab restoration failed: ${JSON.stringify(restored)}`
    );
  }
  console.log(
    `verified ${route}: persisted ${expectedSection} operations with one roving tab stop`
  );
}

async function verifyInstitutionalDecisionDocket(
  window: BrowserWindow,
  route: string,
  docket: "capital" | "hire" | "separation"
): Promise<void> {
  const prepared = await evaluate<boolean>(
    window,
    `(() => {
      const docket = ${JSON.stringify(docket)};
      if (docket === "hire") {
        const surface = document.querySelector(
          '[data-institutional-docket="coach-hire"]'
        );
        const button = [...(surface?.querySelectorAll("button") ?? [])].find(
          (candidate) => candidate.textContent?.includes("Review funded hire")
        );
        if (
          !(surface instanceof HTMLElement) ||
          !(button instanceof HTMLButtonElement) ||
          button.disabled ||
          surface.querySelector(".coach-identity__copy strong")?.textContent?.trim() !==
            "Marion Hayes" ||
          !surface.querySelector("option:checked")?.textContent?.includes(
            "Marion Hayes"
          ) ||
          surface.querySelectorAll(".programs-coach-search__dossier").length !== 1 ||
          surface.querySelectorAll(".programs-coach-search__witness > div").length !== 4 ||
          !surface.textContent?.includes("Programs, Economy, and the selected candidate are ready")
        ) return false;
        button.click();
        return true;
      }
      if (docket === "capital") {
        const surface = document.querySelector(
          '[data-institutional-docket="facility-capital"]'
        );
        const buttons = [...(surface?.querySelectorAll("button") ?? [])];
        const project = buttons.find((candidate) =>
          candidate.textContent?.includes("Fund level")
        );
        const maintenance = buttons.find((candidate) =>
          candidate.textContent?.includes("Fund maintenance")
        );
        if (
          !(surface instanceof HTMLElement) ||
          !(project instanceof HTMLButtonElement) ||
          !(maintenance instanceof HTMLButtonElement) ||
          project.disabled ||
          maintenance.disabled ||
          surface.querySelectorAll(
            ".programs-capital-authorization__witness > div"
          ).length !== 4 ||
          !surface.textContent?.includes("Both authorities are current")
        ) return false;
        maintenance.click();
        return true;
      }
      const surface = document.querySelector(
        ".programs-decision-strip--danger"
      );
      const input = surface?.querySelector("input");
      if (
        !(surface instanceof HTMLElement) ||
        !(input instanceof HTMLInputElement) ||
        input.disabled
      ) return false;
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set;
      setter?.call(input, "Leadership transition after season review");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()`
  );
  if (!prepared) {
    throw new Error(`${route} institutional ${docket} docket is unavailable`);
  }
  if (docket === "separation") {
    await wait(80);
    const opened = await evaluate<boolean>(
      window,
      `(() => {
        const button = [...document.querySelectorAll(
          ".programs-decision-strip--danger button"
        )].find((candidate) =>
          candidate.textContent?.includes("Fire head coach")
        );
        if (!(button instanceof HTMLButtonElement) || button.disabled) return false;
        button.click();
        return true;
      })()`
    );
    if (!opened) {
      throw new Error(`${route} could not stage the funded separation`);
    }
  }
  await wait(80);
  const confirmation = await evaluate<{
    activeLabel: string;
    description: string;
    modal: boolean;
  }>(
    window,
    `(() => {
      const dialog = document.querySelector(".command-confirmation");
      return {
        activeLabel: document.activeElement?.textContent?.trim() ?? "",
        description: dialog?.querySelector("p")?.textContent?.trim() ?? "",
        modal: dialog?.getAttribute("aria-modal") === "true"
      };
    })()`
  );
  const validDescription =
    docket === "hire"
      ? confirmation.description.includes("Marion Hayes") &&
        confirmation.description.includes("4-year contract") &&
        confirmation.description.includes("will leave institutional cash")
      : docket === "capital"
        ? confirmation.description.includes("will leave Institutional cash") &&
          confirmation.description.includes("restore the condition")
        : confirmation.description.includes(
            "current-season employment obligation"
          ) &&
          (confirmation.description.includes("settle the buyout") ||
            confirmation.description.includes("No buyout payment is due"));
  if (
    !confirmation.modal ||
    !confirmation.activeLabel.includes("Keep current Programs state") ||
    !validDescription
  ) {
    throw new Error(
      `${route} institutional ${docket} confirmation failed: ${JSON.stringify(confirmation)}`
    );
  }
  await evaluate(
    window,
    `document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`
  );
  await wait(80);
  await evaluate(
    window,
    `(() => {
      const selector =
        ${JSON.stringify(docket)} === "hire"
          ? '[data-institutional-docket="coach-hire"]'
          : ${JSON.stringify(docket)} === "capital"
            ? '[data-institutional-docket="facility-capital"]'
            : ".programs-decision-strip--danger";
      const surface = document.querySelector(selector);
      surface?.scrollIntoView({ block: "start" });
      return surface instanceof HTMLElement;
    })()`
  );
  console.log(
    `verified ${route}: ${docket} authority witness, enabled action, and reversible confirmation staging`
  );
}

async function verifyCoachingCarousel(
  window: BrowserWindow,
  route: string,
  expectsWithheldCommand = true
): Promise<void> {
  const initial = await evaluate<{
    coachBeforeCarousel: boolean;
    coachPrimaryName: string | null;
    dangerAfterCarousel: boolean;
    role: string | null;
    selectedOfferId: string | null;
    selectorCount: number;
    selectedTabs: number;
    tabStops: number;
  }>(
    window,
    `(() => {
      const coach = document.querySelector(".programs-coach-card");
      const carousel = document.querySelector(".programs-job-offers");
      const danger = document.querySelector(
        ".programs-decision-strip--danger"
      );
      const detail = document.querySelector(".programs-offer-detail");
      return {
        coachBeforeCarousel:
          coach instanceof HTMLElement &&
          carousel instanceof HTMLElement &&
          coach.getBoundingClientRect().top < carousel.getBoundingClientRect().top,
        coachPrimaryName:
          coach?.querySelector(".coach-identity__copy strong")?.textContent?.trim() ??
          null,
        dangerAfterCarousel:
          danger instanceof HTMLElement &&
          carousel instanceof HTMLElement &&
          danger.getBoundingClientRect().top > carousel.getBoundingClientRect().top,
        role: coach?.getAttribute("data-coach-role") ?? null,
        selectedOfferId: detail?.getAttribute("data-offer-id") ?? null,
        selectorCount: document.querySelectorAll(
          ".programs-offer-carousel [role='tab']"
        ).length,
        selectedTabs: document.querySelectorAll(
          ".programs-offer-carousel [aria-selected='true']"
        ).length,
        tabStops: document.querySelectorAll(
          ".programs-offer-carousel [tabindex='0']"
        ).length
      };
    })()`
  );
  if (
    initial.selectorCount !== 2 ||
    initial.selectedTabs !== 1 ||
    initial.tabStops !== 1 ||
    initial.selectedOfferId !== "offer-dawn-bend" ||
    initial.role !== "head-coach" ||
    initial.coachPrimaryName !== "Robin Hayes" ||
    !initial.coachBeforeCarousel ||
    !initial.dangerAfterCarousel
  ) {
    throw new Error(
      `${route} coaching hierarchy contract failed: ${JSON.stringify(initial)}`
    );
  }

  await evaluate(
    window,
    `(() => {
      const selected = document.querySelector(
        ".programs-offer-carousel [aria-selected='true']"
      );
      if (!(selected instanceof HTMLButtonElement)) return false;
      selected.focus({ preventScroll: true });
      selected.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "ArrowRight" })
      );
      return true;
    })()`
  );
  await wait(80);
  const next = await evaluate<{
    actionDisabled: boolean;
    describedByAuthority: boolean;
    destinationVisible: boolean;
    focused: boolean;
    selectedOfferId: string | null;
    selectedTabs: number;
    tabStops: number;
  }>(
    window,
    `(() => {
      const tabs = [
        ...document.querySelectorAll(
          ".programs-offer-carousel [role='tab']"
        )
      ];
      const selected = tabs.find(
        (tab) => tab.getAttribute("aria-selected") === "true"
      );
      const detail = document.querySelector(".programs-offer-detail");
      const action = detail?.querySelector(".programs-offer-action");
      return {
        actionDisabled:
          action instanceof HTMLButtonElement && action.disabled,
        describedByAuthority:
          action instanceof HTMLButtonElement &&
          (action.getAttribute("aria-describedby") ?? "").startsWith(
            "programs-offer-authority-"
          ),
        destinationVisible:
          detail?.textContent?.includes("Summit Coast 03") === true,
        focused: document.activeElement === selected,
        selectedOfferId: detail?.getAttribute("data-offer-id") ?? null,
        selectedTabs: tabs.filter(
          (tab) => tab.getAttribute("aria-selected") === "true"
        ).length,
        tabStops: tabs.filter(
          (tab) => tab.getAttribute("tabindex") === "0"
        ).length
      };
    })()`
  );
  if (
    next.selectedOfferId !== "offer-summit-coast-03" ||
    next.selectedTabs !== 1 ||
    next.tabStops !== 1 ||
    !next.focused ||
    !next.destinationVisible ||
    (expectsWithheldCommand
      ? !next.actionDisabled || !next.describedByAuthority
      : next.actionDisabled || next.describedByAuthority)
  ) {
    throw new Error(
      `${route} coaching carousel keyboard contract failed: ${JSON.stringify(next)}`
    );
  }
  console.log(
    `verified ${route}: authoritative two-offer carousel, roving keyboard selection, and ${expectsWithheldCommand ? "withheld unsafe commands" : "connected atomic command"}`
  );
}

async function verifyFinanceWorkspace(
  window: BrowserWindow,
  route: string,
  expectedSection: "booster-operations" | "player-ledger"
): Promise<void> {
  const expectedLabel =
    expectedSection === "player-ledger"
      ? "Player ledger"
      : "Booster operations";
  const initial = await evaluate<{
    agreementCount: number;
    boosterFormCount: number;
    boosterRequestCount: number;
    capitalCurrentCount: number;
    capitalTabStops: number;
    coachChangeSelectCount: number;
    coachClauseVisible: boolean;
    dueSummary: string;
    economyVisible: boolean;
    lifecycleRouteCount: number;
    selectedLabel: string;
    selectedTabs: number;
    tabCount: number;
    tabStops: number;
  }>(
    window,
    `(() => {
      const visible = (element) => {
        if (!(element instanceof HTMLElement)) return false;
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return (
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          Number(style.opacity) !== 0 &&
          rect.width > 0 &&
          rect.height > 0
        );
      };
      const workspace = document.querySelector(
        "[data-route-workspace='finance']"
      );
      const tabs = [...(workspace?.querySelectorAll(
        ".route-workspace__tabs [role='tab']"
      ) ?? [])];
      const selected = tabs.find(
        (tab) => tab.getAttribute("aria-selected") === "true"
      );
      return {
        agreementCount: [...document.querySelectorAll(
          ".economy-obligation-list > li"
        )].filter(visible).length,
        boosterFormCount: [...document.querySelectorAll(
          ".programs-booster-form"
        )].filter(visible).length,
        boosterRequestCount: [...document.querySelectorAll(
          ".programs-booster-list > li"
        )].filter(visible).length,
        capitalCurrentCount: document.querySelectorAll(
          ".capital-planning-loop__routes [aria-current='page']"
        ).length,
        capitalTabStops: document.querySelectorAll(
          ".capital-planning-loop__routes [tabindex='0']"
        ).length,
        coachChangeSelectCount: [...document.querySelectorAll(
          ".economy-proposal label"
        )].filter((label) =>
          label.textContent?.includes("Coach-change protection")
        ).length,
        coachClauseVisible:
          document.querySelector(".economy-obligation-list")?.textContent
            ?.includes("Robin Hayes departure sets 25.00% buyout") ?? false,
        dueSummary:
          document.querySelector(".economy-due-summary")?.textContent
            ?.replace(/\\s+/g, " ")
            .trim() ?? "",
        economyVisible: [...document.querySelectorAll(
          ".economy-workbench"
        )].some(visible),
        lifecycleRouteCount: [...document.querySelectorAll(
          ".economy-boundaries .text-button:not(:disabled)"
        )].filter(visible).length,
        selectedLabel:
          selected?.querySelector("strong")?.textContent?.trim() ?? "",
        selectedTabs: tabs.filter(
          (tab) => tab.getAttribute("aria-selected") === "true"
        ).length,
        tabCount: tabs.length,
        tabStops: tabs.filter(
          (tab) => tab.getAttribute("tabindex") === "0"
        ).length
      };
    })()`
  );
  const expectedContent =
    expectedSection === "player-ledger"
      ? initial.economyVisible &&
        initial.agreementCount === 3 &&
        initial.coachChangeSelectCount === 1 &&
        initial.coachClauseVisible &&
        initial.lifecycleRouteCount === 3 &&
        initial.dueSummary.includes("3 due now") &&
        initial.dueSummary.includes("$2,850,000 scheduled")
      : initial.boosterRequestCount === 1 && initial.boosterFormCount === 1;
  if (
    initial.tabCount !== 2 ||
    initial.selectedTabs !== 1 ||
    initial.tabStops !== 1 ||
    initial.selectedLabel !== expectedLabel ||
    initial.capitalCurrentCount !== 1 ||
    initial.capitalTabStops !== 1 ||
    !expectedContent
  ) {
    throw new Error(
      `${route} finance workspace contract failed: ${JSON.stringify(initial)}`
    );
  }

  if (expectedSection === "player-ledger") {
    const payment = await evaluate<{
      dialogCount: number;
      dialogFocus: string | null;
      focusedPayment: boolean;
      restoredFocus: string | null;
    }>(
      window,
      `(async () => {
        const byText = (label) => [...document.querySelectorAll("button")]
          .find((button) => button.textContent?.trim() === label);
        const review = byText("Review next payment");
        if (review instanceof HTMLButtonElement) review.click();
        await new Promise((resolve) => setTimeout(resolve, 50));
        const payment = byText("Pay current year");
        const focusedPayment = document.activeElement === payment;
        if (payment instanceof HTMLButtonElement) payment.click();
        for (let attempt = 0; attempt < 30; attempt += 1) {
          if (document.querySelector("[data-command-confirmation]")) break;
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        const dialogCount = document.querySelectorAll(
          "[data-command-confirmation]"
        ).length;
        const dialogFocus = document.activeElement?.textContent?.trim() ?? null;
        document.activeElement?.dispatchEvent(
          new KeyboardEvent("keydown", { bubbles: true, key: "Escape" })
        );
        for (let attempt = 0; attempt < 30; attempt += 1) {
          if (!document.querySelector("[data-command-confirmation]")) break;
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        return {
          dialogCount,
          dialogFocus,
          focusedPayment,
          restoredFocus: document.activeElement?.textContent?.trim() ?? null
        };
      })()`
    );
    if (
      !payment.focusedPayment ||
      payment.dialogCount !== 1 ||
      payment.dialogFocus !== "Keep current ledger" ||
      payment.restoredFocus !== "Pay current year"
    ) {
      throw new Error(
        `${route} payment confirmation focus contract failed: ${JSON.stringify(payment)}`
      );
    }
  }

  const dispatched = await evaluate<boolean>(
    window,
    `(() => {
      const workspace = document.querySelector(
        "[data-route-workspace='finance']"
      );
      const active = workspace?.querySelector(
        ".route-workspace__tabs [aria-selected='true']"
      );
      if (!(active instanceof HTMLButtonElement)) return false;
      active.focus({ preventScroll: true });
      active.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          key: "ArrowRight"
        })
      );
      return true;
    })()`
  );
  if (!dispatched) {
    throw new Error(`${route} could not dispatch finance keyboard navigation`);
  }
  await wait(50);
  const keyboard = await evaluate<{
    focused: boolean;
    selectedLabel: string;
    tabStops: number;
  }>(
    window,
    `(() => {
      const workspace = document.querySelector(
        "[data-route-workspace='finance']"
      );
      const selected = workspace?.querySelector(
        ".route-workspace__tabs [aria-selected='true']"
      );
      return {
        focused: document.activeElement === selected,
        selectedLabel:
          selected?.querySelector("strong")?.textContent?.trim() ?? "",
        tabStops: workspace?.querySelectorAll(
          ".route-workspace__tabs [tabindex='0']"
        ).length ?? 0
      };
    })()`
  );
  const toggledLabel =
    expectedSection === "player-ledger"
      ? "Booster operations"
      : "Player ledger";
  if (
    !keyboard.focused ||
    keyboard.selectedLabel !== toggledLabel ||
    keyboard.tabStops !== 1
  ) {
    throw new Error(
      `${route} finance keyboard contract failed: ${JSON.stringify(keyboard)}`
    );
  }

  await evaluate(
    window,
    `(() => {
      const workspace = document.querySelector(
        "[data-route-workspace='finance']"
      );
      const expected = [...(workspace?.querySelectorAll(
        ".route-workspace__tabs [role='tab']"
      ) ?? [])].find(
        (tab) =>
          tab.querySelector("strong")?.textContent?.trim() ===
          ${JSON.stringify(expectedLabel)}
      );
      if (!(expected instanceof HTMLButtonElement)) return false;
      expected.click();
      expected.blur();
      return true;
    })()`
  );
  await wait(50);
  console.log(
    `verified ${route}: capital summary, authoritative ${expectedSection}, and roving finance tabs`
  );
}

async function verifyConnectedSeasonRoute(
  window: BrowserWindow,
  route: string
): Promise<void> {
  if (route.startsWith("national-tournament")) {
    const selection = await evaluate<{
      controlledCount: number;
      entryCount: number;
      markCount: number;
      selectedTabs: number;
      tabStops: number;
    }>(
      window,
      `(() => ({
        controlledCount: document.querySelectorAll(
          ".resume-board .is-controlled"
        ).length,
        entryCount: document.querySelectorAll(".resume-board > li").length,
        markCount: document.querySelectorAll(
          ".resume-board [data-program-mark-status]"
        ).length,
        selectedTabs: document.querySelectorAll(
          ".connected-season-tabs [aria-selected='true']"
        ).length,
        tabStops: document.querySelectorAll(
          ".connected-season-tabs [tabindex='0']"
        ).length
      }))()`
    );
    if (
      selection.entryCount !== 25 ||
      selection.markCount !== 25 ||
      selection.controlledCount !== 1 ||
      selection.selectedTabs !== 1 ||
      selection.tabStops !== 1
    ) {
      throw new Error(
        `${route} selection-watch contract failed: ${JSON.stringify(selection)}`
      );
    }
    await evaluate(
      window,
      `(() => {
        const first = document.querySelector(
          "#tournament-tab-selection"
        );
        if (!(first instanceof HTMLButtonElement)) return false;
        first.focus({ preventScroll: true });
        first.dispatchEvent(
          new KeyboardEvent("keydown", { bubbles: true, key: "End" })
        );
        return true;
      })()`
    );
    await wait(50);
    await pollText(window, "No bracket is published");
    const bracket = await evaluate<{
      focused: boolean;
      selected: boolean;
      state: string | null;
      tabStops: number;
    }>(
      window,
      `(() => {
        const selected = document.querySelector(
          "#tournament-tab-bracket"
        );
        return {
          focused: document.activeElement === selected,
          selected: selected?.getAttribute("aria-selected") === "true",
          state: document.querySelector(
            "#tournament-panel-bracket [data-route-state]"
          )?.getAttribute("data-route-state") ?? null,
          tabStops: document.querySelectorAll(
            ".connected-season-tabs [tabindex='0']"
          ).length
        };
      })()`
    );
    if (
      !bracket.focused ||
      !bracket.selected ||
      bracket.state !== "unavailable" ||
      bracket.tabStops !== 1
    ) {
      throw new Error(
        `${route} bracket-boundary contract failed: ${JSON.stringify(bracket)}`
      );
    }
    await evaluate(
      window,
      `(() => {
        const last = document.querySelector("#tournament-tab-bracket");
        if (!(last instanceof HTMLButtonElement)) return false;
        last.dispatchEvent(
          new KeyboardEvent("keydown", { bubbles: true, key: "Home" })
        );
        return true;
      })()`
    );
    await wait(50);
    await pollText(window, "Published top 25");
    console.log(`verified ${route}: résumé top 25 and honest bracket boundary`);
    return;
  }

  const history = await evaluate<{
    commandStates: number;
    currentTabs: number;
    resultCount: number;
    routeState: string | null;
    selectedTabs: number;
    tabStops: number;
  }>(
    window,
    `(() => ({
      commandStates: document.querySelectorAll(
        ".history-workspace [data-command-state]"
      ).length,
      currentTabs: document.querySelectorAll(
        ".history-season-picker [role='tab']"
      ).length,
      resultCount: document.querySelectorAll(
        ".history-result-list > li"
      ).length,
      routeState: document.querySelector(
        ".history-workspace [data-route-state]"
      )?.getAttribute("data-route-state") ?? null,
      selectedTabs: document.querySelectorAll(
        ".history-season-picker [aria-selected='true']"
      ).length,
      tabStops: document.querySelectorAll(
        ".history-season-picker [tabindex='0']"
      ).length
    }))()`
  );
  if (
    history.currentTabs !== 2 ||
    history.selectedTabs !== 1 ||
    history.tabStops !== 1 ||
    history.commandStates < 1 ||
    history.resultCount < 1 ||
    (history.routeState !== null && history.routeState !== "unavailable")
  ) {
    throw new Error(
      `${route} current-season ledger contract failed: ${JSON.stringify(history)}`
    );
  }
  console.log(
    `verified ${route}: current season ledger and honest archive availability boundary`
  );
}

async function verifyRecapDiscovery(
  window: BrowserWindow,
  route: string
): Promise<void> {
  if (route.startsWith("scores-recaps")) {
    const scoreRows = await evaluate<{
      labels: string[];
      minimumHeight: number;
      rows: number;
    }>(
      window,
      `(() => {
        const rows = [...document.querySelectorAll(
          ".league-score-ledger__game:not(:disabled)"
        )].filter((button) => {
          const bounds = button.getBoundingClientRect();
          return bounds.width > 0 && bounds.height > 0;
        });
        return {
          labels: rows.map((button) => button.getAttribute("aria-label") ?? ""),
          minimumHeight: rows.length === 0
            ? 0
            : Math.min(...rows.map((button) => button.getBoundingClientRect().height)),
          rows: rows.length
        };
      })()`
    );
    if (
      scoreRows.rows < 1 ||
      scoreRows.minimumHeight < 40 ||
      scoreRows.labels.some((label) => !label.startsWith("Open box score for "))
    ) {
      throw new Error(
        `${route} score-row recap contract failed: ${JSON.stringify(scoreRows)}`
      );
    }
    console.log(
      `verified ${route}: ${scoreRows.rows} exact-game box-score rows with 40px targets`
    );
    return;
  }
  const state = await evaluate<{
    labels: string[];
    latestActionCount: number;
    minimumHeight: number;
    perResultCount: number;
    recapIconCount: number;
  }>(
    window,
    `(() => {
      const perResult = [
        ...document.querySelectorAll(
          ".season-game-recap, .history-game-recap"
        )
      ].filter((button) => {
        const bounds = button.getBoundingClientRect();
        return bounds.width > 0 && bounds.height > 0;
      });
      return {
        labels: perResult.map(
          (button) => button.getAttribute("aria-label") ?? ""
        ),
        latestActionCount: document.querySelectorAll(
          ".season-latest-result__recap:not(:disabled)"
        ).length,
        minimumHeight:
          perResult.length === 0
            ? 0
            : Math.min(
                ...perResult.map(
                  (button) => button.getBoundingClientRect().height
                )
              ),
        perResultCount: perResult.length,
        recapIconCount: perResult.filter(
          (button) => button.querySelector("svg") !== null
        ).length
      };
    })()`
  );
  if (
    state.perResultCount < 1 ||
    state.recapIconCount !== state.perResultCount ||
    state.minimumHeight < 28 ||
    state.labels.some((label) => !label.startsWith("Open "))
  ) {
    throw new Error(
      `${route} recap discovery contract failed: ${JSON.stringify(state)}`
    );
  }
  console.log(
    `verified ${route}: ${state.perResultCount} result recap controls with icons and 28px targets`
  );
}

async function verifyInboxLeagueMemory(
  window: BrowserWindow,
  route: string
): Promise<void> {
  const state = await evaluate<{
    directRoutes: number;
    engineeringCopy: boolean;
    inventedUnreadCopy: boolean;
    memorySurfaces: number;
    states: number;
    updates: number;
  }>(
    window,
    `(() => {
      const text = document.querySelector(
        ".connected-overview--inbox"
      )?.textContent ?? "";
      return {
        directRoutes: document.querySelectorAll(
          ".connected-overview--inbox .connected-action-list button"
        ).length,
        engineeringCopy:
          /authoritative|evidence trail|memory wire|persisted|indexed|filing|dispatch/i.test(text),
        inventedUnreadCopy: /unread messages|message inbox|mark as read/i.test(text),
        memorySurfaces: document.querySelectorAll(
          ".connected-overview--inbox [data-league-memory]"
        ).length,
        states: document.querySelectorAll(
          ".connected-overview--inbox [data-dispatch-state]"
        ).length,
        updates: document.querySelectorAll(
          ".connected-overview--inbox .connected-feed > li"
        ).length
      };
    })()`
  );
  if (
    state.directRoutes !== 3 ||
    state.engineeringCopy ||
    state.inventedUnreadCopy ||
    state.memorySurfaces !== 1 ||
    state.states !== 4 ||
    state.updates !== 4
  ) {
    throw new Error(
      `${route} operational inbox contract failed: ${JSON.stringify(state)}`
    );
  }
  console.log(
    `verified ${route}: four operational updates, three direct routes, and no engineering copy`
  );
}

async function verifyScoreboardIndex(
  window: BrowserWindow,
  route: string
): Promise<void> {
  const prepared = await evaluate<boolean>(
    window,
    `(() => {
      const team = document.querySelector(
        "select[aria-label='Filter scores by team']"
      );
      const week = document.querySelector(
        "input[aria-label='Choose score week']"
      );
      if (!(team instanceof HTMLSelectElement) || !(week instanceof HTMLInputElement)) {
        return false;
      }
      const controlledOption = [...team.options].find((option) =>
        option.textContent?.includes("Quartz Falls")
      );
      if (controlledOption === undefined) return false;
      team.value = controlledOption.value;
      team.dispatchEvent(new Event("change", { bubbles: true }));
      return document.querySelectorAll(".league-score-filters select").length === 4;
    })()`
  );
  if (!prepared) {
    throw new Error(`${route} league score filters are unavailable`);
  }
  await wait(80);
  const filtered = await evaluate<{
    affiliatedRows: number;
    allRowsAffiliated: boolean;
    visibleRows: number;
  }>(
    window,
    `(() => ({
      affiliatedRows: document.querySelectorAll(
        ".league-score-ledger > li[data-user-affiliation='true']"
      ).length,
      allRowsAffiliated: [...document.querySelectorAll(
        ".league-score-ledger > li"
      )].every((row) => row.getAttribute("data-user-affiliation") === "true"),
      visibleRows: document.querySelectorAll(".league-score-ledger > li").length
    }))()`
  );
  if (
    filtered.visibleRows < 1 ||
    filtered.affiliatedRows !== filtered.visibleRows ||
    !filtered.allRowsAffiliated
  ) {
    throw new Error(
      `${route} controlled-program score filter failed: ${JSON.stringify(filtered)}`
    );
  }
  const exactGameAction = await evaluate<boolean>(
    window,
    `(() => {
      const row = document.querySelector(".league-score-ledger__game:not(:disabled)");
      if (!(row instanceof HTMLButtonElement)) return false;
      row.focus();
      return true;
    })()`
  );
  if (!exactGameAction) {
    throw new Error(`${route} has no exact-game box-score action`);
  }
  await evaluate(
    window,
    `(() => {
      const team = document.querySelector(
        "select[aria-label='Filter scores by team']"
      );
      if (!(team instanceof HTMLSelectElement)) return false;
      team.value = "all";
      team.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    })()`
  );
  await wait(80);
  console.log(
    `verified ${route}: league filters, week scope, user-team highlighting, and exact-game actions`
  );
}

async function verifyTeamRecordBook(
  window: BrowserWindow,
  route: string
): Promise<void> {
  const initial = await evaluate<{
    rank: string | null;
    variant: string | null;
  }>(
    window,
    `(() => {
      const active = document.querySelector(
        ".team-statistics__table tbody tr.is-active-program"
      );
      return {
        rank: active?.querySelector(".team-statistics__rank")?.textContent?.trim() ?? null,
        variant: document.querySelector(
          ".team-statistics"
        )?.getAttribute("data-team-statistics-variant") ?? null
      };
    })()`
  );
  const expectedVariant = route.startsWith("leaderboards")
    ? "leaderboards"
    : "statistics";
  if (initial.rank === null || initial.variant !== expectedVariant) {
    throw new Error(
      `${route} record-book identity failed: ${JSON.stringify(initial)}`
    );
  }
  const searched = await evaluate<boolean>(
    window,
    `(() => {
      const input = document.querySelector(
        ".team-statistics__search-row input[type='search']"
      );
      if (!(input instanceof HTMLInputElement)) return false;
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set;
      setter?.call(input, "Quartz Falls");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()`
  );
  if (!searched) {
    throw new Error(`${route} national ledger search is unavailable`);
  }
  await wait(80);
  const filtered = await evaluate<{
    count: string;
    rank: string | null;
    rows: number;
  }>(
    window,
    `(() => ({
      count: document.querySelector(
        ".team-statistics__result-count"
      )?.textContent?.replace(/\\s+/g, " ").trim() ?? "",
      rank: document.querySelector(
        ".team-statistics__table tbody tr .team-statistics__rank"
      )?.textContent?.trim() ?? null,
      rows: document.querySelectorAll(
        ".team-statistics__table tbody tr:not(:has(.team-statistics__empty))"
      ).length
    }))()`
  );
  if (
    !filtered.count.startsWith("1") ||
    filtered.rank !== initial.rank ||
    filtered.rows !== 1
  ) {
    throw new Error(
      `${route} ledger search renumbered or leaked rows: ${JSON.stringify({ filtered, initial })}`
    );
  }
  if (expectedVariant === "leaderboards") {
    const selectedWins = await evaluate<boolean>(
      window,
      `(() => {
        const wins = [...document.querySelectorAll(
          ".team-statistics__metrics button"
        )].find((button) => button.textContent?.trim() === "Wins");
        if (!(wins instanceof HTMLButtonElement)) return false;
        wins.click();
        return true;
      })()`
    );
    if (!selectedWins) {
      throw new Error(`${route} could not select the wins record category`);
    }
    await wait(80);
    await pollText(window, "Total wins");
  }
  await evaluate(
    window,
    `(() => {
      const input = document.querySelector(
        ".team-statistics__search-row input[type='search']"
      );
      const margin = [...document.querySelectorAll(
        ".team-statistics__metrics button"
      )].find((button) => button.textContent?.trim() === "Margin");
      if (input instanceof HTMLInputElement) {
        const setter = Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value"
        )?.set;
        setter?.call(input, "");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
      if (margin instanceof HTMLButtonElement) margin.click();
    })()`
  );
  await wait(80);
  console.log(
    `verified ${route}: searchable current ledger, preserved national rank, and distinct route category`
  );
}

async function verifyLeagueInformationRoute(
  window: BrowserWindow,
  route: string
): Promise<void> {
  if (route.startsWith("schedule-ledger")) {
    const state = await evaluate<{
      actionableRows: number;
      namedOpponents: number;
      progression: boolean;
      rawPrimaryIds: number;
      rowCount: number;
      saved: boolean;
    }>(
      window,
      `(() => {
        const rows = [...document.querySelectorAll(".season-games-list > li")];
        return {
          actionableRows: rows.filter((row) =>
            Boolean(row.querySelector(".season-game-recap"))
          ).length,
          namedOpponents: rows.filter((row) =>
            Boolean(row.querySelector(".season-game-opponent strong")?.textContent?.trim())
          ).length,
          progression: document.querySelector(".season-flow-panel") !== null,
          rawPrimaryIds: rows.filter((row) =>
            /^(prg|program)[_-]/i.test(
              row.querySelector(".season-game-opponent strong")?.textContent?.trim() ?? ""
            )
          ).length,
          rowCount: rows.length,
          saved: document.body.textContent?.includes("Dynasty saved") ?? false
        };
      })()`
    );
    if (
      !state.saved ||
      !state.progression ||
      state.rowCount < 2 ||
      state.actionableRows !== state.rowCount ||
      state.namedOpponents !== state.rowCount ||
      state.rawPrimaryIds !== 0
    ) {
      throw new Error(
        `${route} schedule identity/authority contract failed: ${JSON.stringify(state)}`
      );
    }
    console.log(
      `verified ${route}: saved schedule, exact game actions, named opponents, and season progression`
    );
    return;
  }

  if (route.startsWith("standings-table")) {
    const state = await evaluate<{
      activePrograms: number;
      conferenceOptions: number;
      namedPrograms: number;
      rawPrimaryIds: number;
      rows: number;
    }>(
      window,
      `(() => {
        const rows = [...document.querySelectorAll(".league-table tbody tr")];
        const names = rows.map(
          (row) => row.querySelector(".league-program strong")?.textContent?.trim() ?? ""
        );
        return {
          activePrograms: rows.filter((row) => row.classList.contains("is-active-program")).length,
          conferenceOptions: document.querySelectorAll(".league-select option").length,
          namedPrograms: names.filter(Boolean).length,
          rawPrimaryIds: names.filter((name) => /^(prg|program)[_-]/i.test(name)).length,
          rows: rows.length
        };
      })()`
    );
    if (
      state.rows < 2 ||
      state.namedPrograms !== state.rows ||
      state.rawPrimaryIds !== 0 ||
      state.conferenceOptions < 1 ||
      state.activePrograms !== 1
    ) {
      throw new Error(
        `${route} standings hierarchy contract failed: ${JSON.stringify(state)}`
      );
    }
    console.log(
      `verified ${route}: conference navigation and human-first program identity`
    );
    return;
  }

  if (route.startsWith("rankings-polls")) {
    const before = await evaluate<{
      panels: number;
      selected: string;
      tabStops: number;
      tabs: number;
    }>(
      window,
      `(() => ({
        panels: document.querySelectorAll(".league-table-card [role='tabpanel']").length,
        selected: document.querySelector(".league-poll-tabs [aria-selected='true']")?.textContent?.trim() ?? "",
        tabStops: document.querySelectorAll(".league-poll-tabs [tabindex='0']").length,
        tabs: document.querySelectorAll(".league-poll-tabs [role='tab']").length
      }))()`
    );
    const moved = await evaluate<boolean>(
      window,
      `(() => {
        const active = document.querySelector(".league-poll-tabs [aria-selected='true']");
        if (!(active instanceof HTMLButtonElement)) return false;
        active.focus();
        active.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "ArrowRight" }));
        return true;
      })()`
    );
    await wait(60);
    const after = await evaluate<{
      focusMatches: boolean;
      namedPrograms: number;
      rawPrimaryIds: number;
      selected: string;
      tabStops: number;
    }>(
      window,
      `(() => {
        const active = document.querySelector(".league-poll-tabs [aria-selected='true']");
        const names = [...document.querySelectorAll(".league-table .league-program strong")]
          .map((node) => node.textContent?.trim() ?? "");
        return {
          focusMatches: active === document.activeElement,
          namedPrograms: names.filter(Boolean).length,
          rawPrimaryIds: names.filter((name) => /^(prg|program)[_-]/i.test(name)).length,
          selected: active?.textContent?.trim() ?? "",
          tabStops: document.querySelectorAll(".league-poll-tabs [tabindex='0']").length
        };
      })()`
    );
    if (
      before.tabs !== 4 ||
      before.panels !== 1 ||
      before.tabStops !== 1 ||
      !moved ||
      before.selected === after.selected ||
      !after.focusMatches ||
      after.tabStops !== 1 ||
      after.namedPrograms !== 25 ||
      after.rawPrimaryIds !== 0
    ) {
      throw new Error(
        `${route} ranking keyboard/identity contract failed: ${JSON.stringify({ before, after, moved })}`
      );
    }
    await evaluate(
      window,
      `(() => {
        const active = document.querySelector(".league-poll-tabs [aria-selected='true']");
        if (active instanceof HTMLButtonElement) {
          active.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Home" }));
        }
      })()`
    );
    await wait(60);
    console.log(
      `verified ${route}: four-poll roving keyboard and human-first top 25`
    );
    return;
  }

  if (route.startsWith("statistics-players")) {
    const state = await evaluate<{
      archiveOptions: number;
      namedPlayers: number;
      provenance: boolean;
      rawPrimaryIds: number;
      selectedTabs: number;
      tabStops: number;
    }>(
      window,
      `(() => {
        const names = [...document.querySelectorAll(".player-statistics__player .player-identity strong")]
          .map((node) => node.textContent?.trim() ?? "");
        return {
          archiveOptions: document.querySelectorAll("#statistics-player-season option").length,
          namedPlayers: names.filter(Boolean).length,
          provenance: document.querySelector(".player-statistics__provenance") !== null,
          rawPrimaryIds: names.filter((name) => /^ply[_-]/i.test(name)).length,
          selectedTabs: document.querySelectorAll("[data-route-workspace='statistics'] [aria-selected='true']").length,
          tabStops: document.querySelectorAll("[data-route-workspace='statistics'] .route-workspace__tabs [tabindex='0']").length
        };
      })()`
    );
    if (
      state.archiveOptions < 2 ||
      state.namedPlayers < 1 ||
      state.rawPrimaryIds !== 0 ||
      !state.provenance ||
      state.selectedTabs !== 1 ||
      state.tabStops !== 1
    ) {
      throw new Error(
        `${route} player record-book contract failed: ${JSON.stringify(state)}`
      );
    }
    console.log(
      `verified ${route}: season navigation, provenance, and human-first player rows`
    );
  }
}

async function verifyRecapInteraction(
  window: BrowserWindow,
  route: string
): Promise<void> {
  const recapSelector = route.startsWith("scores-recaps")
    ? "[data-game-id='game-visual-1'] .league-score-ledger__game:not(:disabled)"
    : ".season-game-recap, .history-game-recap";
  const clicked = await evaluate<boolean>(
    window,
    `(() => {
      const button = document.querySelector(${JSON.stringify(recapSelector)});
      if (!(button instanceof HTMLButtonElement)) return false;
      button.click();
      return true;
    })()`
  );
  if (!clicked) {
    throw new Error(`${route} has no per-result recap action to activate`);
  }
  const deadline = Date.now() + 15_000;
  let opened = false;
  while (!opened && Date.now() < deadline) {
    opened = await evaluate<boolean>(
      window,
      `(() => {
        const scoreboard = document.querySelector(
          ".game-scoreboard[data-game-state='persisted'][data-game-id='game-visual-1']"
        );
        const liveRoute = document.querySelector(
          'aside[aria-label="Application navigation"] .sidebar-link[aria-label^="Home"][aria-current="page"]'
        );
        return scoreboard !== null && liveRoute !== null;
      })()`
    );
    if (!opened) await wait(60);
  }
  if (!opened) {
    throw new Error(`${route} recap action did not open persisted analytics`);
  }
  console.log(`verified ${route}: per-result recap opens final analytics`);
}

async function verifyOffseasonReviewHierarchy(
  window: BrowserWindow,
  route: string
): Promise<void> {
  const state = await evaluate<{
    championCount: number;
    championMarkCount: number;
    commitActionCount: number;
    missingCount: number;
    retainedCount: number;
    witnessCount: number;
  }>(
    window,
    `(() => ({
      championCount: document.querySelectorAll(
        ".offseason-review-seal__champions article"
      ).length,
      championMarkCount: document.querySelectorAll(
        ".offseason-review-seal__champions [data-program-mark-status]"
      ).length,
      commitActionCount: [...document.querySelectorAll("button")].filter(
        (button) =>
          button.textContent?.includes("Start 2027")
      ).length,
      missingCount: document.querySelectorAll(
        '.offseason-review-seal [data-authority-state="not-initialized"]'
      ).length,
      retainedCount: document.querySelectorAll(
        '.offseason-review-seal [data-authority-state="retained"]'
      ).length,
      witnessCount: document.querySelectorAll(
        ".offseason-review-seal dl > div"
      ).length
    }))()`
  );
  if (
    state.championCount !== 2 ||
    state.championMarkCount !== 2 ||
    state.commitActionCount !== 1 ||
    state.missingCount !== 2 ||
    state.retainedCount !== 3 ||
    state.witnessCount !== 5
  ) {
    throw new Error(
      `${route} offseason hierarchy contract failed: ${JSON.stringify(state)}`
    );
  }
  console.log(
    `verified ${route}: champion identities, five exact witnesses, and one explicit commit action`
  );
}

async function verifyOffseasonDecisionReturn(
  window: BrowserWindow,
  route: string,
  decisionLabel: string,
  decisionHeading: string
): Promise<void> {
  const initial = await evaluate<{
    currentSteps: number;
    returnButtons: number;
    routeAvailable: boolean;
    stepCount: number;
  }>(
    window,
    `(() => ({
      currentSteps: document.querySelectorAll(
        ".offseason-decision-rail [aria-current='step']"
      ).length,
      returnButtons: document.querySelectorAll(
        ".offseason-decision-rail__return"
      ).length,
      routeAvailable:
        document.querySelector(
          "[data-offseason-return='available']"
        ) !== null,
      stepCount: document.querySelectorAll(
        ".offseason-decision-rail li"
      ).length
    }))()`
  );
  if (
    !initial.routeAvailable ||
    initial.currentSteps !== 1 ||
    initial.returnButtons !== 1 ||
    initial.stepCount !== 3
  ) {
    throw new Error(
      `${route} offseason return contract failed: ${JSON.stringify(initial)}`
    );
  }
  const returned = await evaluate<boolean>(
    window,
    `(() => {
      const button = document.querySelector(
        ".offseason-decision-rail__return"
      );
      if (!(button instanceof HTMLButtonElement)) return false;
      button.click();
      return true;
    })()`
  );
  if (!returned) {
    throw new Error(`${route} could not activate the offseason return`);
  }
  await pollHeading(window, "Team Schedule");
  await pollText(window, "2026 season review");
  await navigate(window, decisionLabel);
  await pollHeading(window, decisionHeading);
  await pollText(window, "Back to offseason review");
  console.log(
    `verified ${route}: retained review return and decision re-entry`
  );
}

// Switching perspectives remounts the archive disclosure. Exercise the
// visible control before inspecting or focusing its search toolbar.
async function openArchiveSearch(
  window: BrowserWindow,
  route: string
): Promise<void> {
  await pollText(window, "Search ", ".book-index > summary");
  const opened = await evaluate<boolean>(
    window,
    `(() => {
      const details = document.querySelector(".book-index");
      const summary = details?.querySelector("summary");
      if (!(details instanceof HTMLDetailsElement) ||
          !(summary instanceof HTMLElement) || !summary.getClientRects().length) return false;
      if (!details.open) summary.click();
      const search = details.querySelector(".archive-record-index input[type='search']");
      return details.open && !!search?.getClientRects().length;
    })()`
  );
  if (!opened) throw new Error(`${route} archive search did not open`);
}

async function verifyArchivedHonors(
  window: BrowserWindow,
  route: string
): Promise<void> {
  const state = await evaluate<{
    awardCount: number;
    championCount: number;
    honorsLabel: string | null;
    recapCount: number;
    recordCount: number;
    selectedSeason: string | null;
  }>(
    window,
    `(() => {
      const honors = document.querySelector(".archive-honors");
      return {
        awardCount: document.querySelectorAll(
          ".archive-honors > article:first-child li"
        ).length,
        championCount: document.querySelectorAll(
          ".archive-season__champions article"
        ).length,
        honorsLabel: honors?.getAttribute("aria-label") ?? null,
        recapCount: document.querySelectorAll(
          ".history-result-list--archive .history-game-recap"
        ).length,
        recordCount: document.querySelectorAll(
          ".archive-honors > article:last-child li"
        ).length,
        selectedSeason:
          document.querySelector(
            ".history-season-picker [aria-selected='true']"
          )?.textContent?.trim() ?? null
      };
    })()`
  );
  if (
    state.awardCount !== 4 ||
    state.recordCount !== 4 ||
    state.championCount !== 2 ||
    state.recapCount !== 0 ||
    state.honorsLabel !== "2025 awards and records" ||
    !state.selectedSeason?.startsWith("2025")
  ) {
    throw new Error(
      `${route} archived honors contract failed: ${JSON.stringify(state)}`
    );
  }
  const exactCopy = await evaluate<boolean>(
    window,
    `(() => {
      const honors = document.querySelector(".archive-honors");
      const text = honors?.textContent ?? "";
      return (
        text.includes("Robin Hayes") &&
        text.includes("Coach of the year") &&
        text.includes("884") &&
        text.includes("Marcus Cole") &&
        text.includes("National player of the year") &&
        text.includes("Season wins") &&
        text.includes("Dawn Bend University") &&
        text.includes("35") &&
        text.includes("lowest mark")
      );
    })()`
  );
  if (!exactCopy) {
    throw new Error(`${route} archived honors exact copy contract failed`);
  }
  const keyboardScopeDispatched = await evaluate<boolean>(
    window,
    `(() => {
      const buttons = [...document.querySelectorAll(
        ".archive-record-index [role='toolbar'] button"
      )];
      const current = buttons.find(
        (button) => button.getAttribute("aria-pressed") === "true"
      );
      if (!(current instanceof HTMLButtonElement)) return false;
      current.focus();
      current.dispatchEvent(new KeyboardEvent("keydown", {
        bubbles: true,
        key: "ArrowRight"
      }));
      const next = buttons[1];
      return next instanceof HTMLButtonElement && document.activeElement === next;
    })()`
  );
  if (!keyboardScopeDispatched) {
    throw new Error(`${route} archive scope toolbar keyboard flow failed`);
  }
  await wait(80);
  const keyboardScope = await evaluate<boolean>(
    window,
    `(() => {
      const buttons = [...document.querySelectorAll(
        ".archive-record-index [role='toolbar'] button"
      )];
      return (
        buttons[1]?.getAttribute("aria-pressed") === "true" &&
        buttons.filter((button) => button.tabIndex === 0).length === 1
      );
    })()`
  );
  if (!keyboardScope) {
    throw new Error(`${route} archive scope toolbar state did not settle`);
  }
  await evaluate(
    window,
    `(() => {
      const all = [...document.querySelectorAll(
        ".archive-record-index [role='toolbar'] button"
      )].find((button) => button.textContent?.trim() === "All entries");
      if (all instanceof HTMLButtonElement) all.click();
    })()`
  );
  await wait(80);
  const indexed = await evaluate<boolean>(
    window,
    `(() => {
      const input = document.querySelector(
        ".archive-record-index input[type='search']"
      );
      if (!(input instanceof HTMLInputElement)) return false;
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set;
      setter?.call(input, "season wins");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      return document.querySelectorAll(
        ".archive-record-index [aria-pressed='true']"
      ).length === 1;
    })()`
  );
  if (!indexed) {
    throw new Error(`${route} archive record-room index is unavailable`);
  }
  await wait(80);
  const recordSearch = await evaluate<{
    count: string;
    records: number;
  }>(
    window,
    `(() => ({
      count: document.querySelector(
        ".archive-record-index__count"
      )?.textContent?.replace(/\\s+/g, " ").trim() ?? "",
      records: document.querySelectorAll(
        ".archive-honors > article:last-child li"
      ).length
    }))()`
  );
  if (!recordSearch.count.startsWith("1") || recordSearch.records !== 1) {
    throw new Error(
      `${route} archive record query failed: ${JSON.stringify(recordSearch)}`
    );
  }
  const openedProgramHistory = await evaluate<boolean>(
    window,
    `(() => {
      const tab = document.querySelector("#history-perspective-tab-program");
      if (!(tab instanceof HTMLButtonElement)) return false;
      tab.click();
      return true;
    })()`
  );
  if (!openedProgramHistory) {
    throw new Error(`${route} could not open My Program archive history`);
  }
  await wait(80);
  await openArchiveSearch(window, route);
  const gamesSelected = await evaluate<boolean>(
    window,
    `(() => {
      const input = document.querySelector(
        ".archive-record-index input[type='search']"
      );
      const games = [...document.querySelectorAll(
        ".archive-record-index [role='toolbar'] button"
      )].find((button) => button.textContent?.trim() === "Games");
      if (!(input instanceof HTMLInputElement) || !(games instanceof HTMLButtonElement)) {
        return false;
      }
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set;
      setter?.call(input, "");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      games.click();
      return true;
    })()`
  );
  if (!gamesSelected) {
    throw new Error(`${route} could not select archived games`);
  }
  await wait(80);
  const gameSearch = await evaluate<number>(
    window,
    `document.querySelectorAll(
      ".history-result-list--archive > li"
    ).length`
  );
  if (gameSearch !== 1) {
    throw new Error(`${route} archived game filter returned ${gameSearch}`);
  }
  await evaluate(
    window,
    `(() => {
      const national = document.querySelector("#history-perspective-tab-national");
      if (national instanceof HTMLButtonElement) national.click();
    })()`
  );
  await wait(80);
  await openArchiveSearch(window, route);
  await evaluate(
    window,
    `(() => {
      const active = document.activeElement;
      if (active instanceof HTMLElement) active.blur();
      const honors = document.querySelector(".archive-honors");
      if (!(honors instanceof HTMLElement)) return false;
      honors.scrollIntoView({ block: "center" });
      return true;
    })()`
  );
  await wait(80);
  console.log(
    `verified ${route}: separated national honors and My Program archived recap`
  );
}

async function verifyAppointmentFlow(window: BrowserWindow): Promise<void> {
  const before = await evaluate<{
    currentStep: string | null;
    footerClearOfPrograms: boolean;
    selectedProgram: string | null;
    submitDisabled: boolean | null;
    submitText: string | null;
  }>(
    window,
    `(() => {
      const current = document.querySelector(".first-run-progress .is-current");
      const selected = document.querySelector(
        ".dynasty-program-card[aria-pressed='true']"
      );
      const submit = document.querySelector(
        ".dynasty-program-picker__commit button"
      );
      const grid = document.querySelector(".dynasty-program-picker__grid");
      const footer = document.querySelector(".dynasty-program-picker__commit");
      return {
        footerClearOfPrograms: !!grid && !!footer &&
          grid.getBoundingClientRect().bottom <= footer.getBoundingClientRect().top,
        currentStep: current?.textContent?.replace(/\\s+/g, " ").trim() ?? null,
        selectedProgram: selected?.textContent?.replace(/\\s+/g, " ").trim() ?? null,
        submitDisabled:
          submit instanceof HTMLButtonElement ? submit.disabled : null,
        submitText: submit?.textContent?.trim() ?? null
      };
    })()`
  );
  if (
    !before.currentStep?.startsWith("02") ||
    !before.currentStep.includes("Sign appointment") ||
    !before.footerClearOfPrograms ||
    !before.selectedProgram?.includes("Quartz Falls University") ||
    before.submitDisabled !== false ||
    before.submitText !== "Accept Quartz Falls control"
  ) {
    throw new Error(
      `Appointment selection did not reach a valid commit state: ${JSON.stringify(
        before
      )}`
    );
  }
  await clickButtonText(window, "Accept Quartz Falls control");
  await wait(80);
  const confirmation = await evaluate<{
    activeLabel: string | null;
    description: string;
    modal: boolean;
    subject: string;
    title: string;
    underlyingInert: boolean;
  }>(
    window,
    `(() => {
      const dialog = document.querySelector("[data-command-confirmation]");
      const descriptionId = dialog?.getAttribute("aria-describedby");
      return {
        activeLabel: document.activeElement?.textContent?.trim() ?? null,
        description:
          (descriptionId === null || descriptionId === undefined
            ? null
            : document.getElementById(descriptionId)
          )?.textContent?.replace(/\\s+/g, " ").trim() ?? "",
        modal: dialog?.getAttribute("aria-modal") === "true",
        subject: dialog?.getAttribute("data-command-confirmation") ?? "",
        title:
          dialog?.querySelector("h2")?.textContent?.replace(/\\s+/g, " ").trim() ??
          "",
        underlyingInert:
          document.querySelector(".dynasty-program-picker")?.hasAttribute("inert") ===
          true
      };
    })()`
  );
  if (
    confirmation.activeLabel !== "Keep choosing" ||
    !confirmation.modal ||
    !confirmation.underlyingInert ||
    !confirmation.title.includes("Accept the Quartz Falls appointment") ||
    !confirmation.subject.includes("Program director") ||
    !confirmation.subject.includes("Quartz Falls University") ||
    !confirmation.description.includes("Week Dashboard")
  ) {
    throw new Error(
      `Appointment confirmation contract failed: ${JSON.stringify(confirmation)}`
    );
  }
  await clickButtonText(window, "Confirm appointment");
  await pollHeading(window, fixtureWeekHeading);
  await pollText(window, fixtureWeekHeading);
  console.log(
    "verified first-run appointment: consequence confirmation opened the authoritative Week Dashboard"
  );
}

async function verifyRecoveryCustody(window: BrowserWindow): Promise<void> {
  const before = await evaluate<{
    candidate: string;
    chain: string[];
    restoreDisabled: boolean | null;
    restoreText: string | null;
    selected: string;
  }>(
    window,
    `(() => {
      const restore = [...document.querySelectorAll("button")].find(
        (button) => button.textContent?.trim() === "Restore latest backup"
      );
      return {
        candidate:
          document.querySelector(".recovery-replacement-candidate")?.textContent
            ?.replace(/\\s+/g, " ")
            .trim() ?? "",
        chain: [...document.querySelectorAll(".recovery-custody li")].map(
          (item) => item.textContent?.replace(/\\s+/g, " ").trim() ?? ""
        ),
        restoreDisabled:
          restore instanceof HTMLButtonElement ? restore.disabled : null,
        restoreText: restore?.textContent?.trim() ?? null,
        selected:
          document.querySelector(".recovery-selected__number")?.textContent
            ?.replace(/\\s+/g, " ")
            .trim() ?? ""
      };
    })()`
  );
  if (
    before.chain.length !== 0 ||
    !before.selected.includes("#5") ||
    !before.candidate.includes("Restore target") ||
    !before.candidate.includes("Restore point #5") ||
    before.restoreDisabled !== false ||
    before.restoreText !== "Restore latest backup"
  ) {
    throw new Error(
      `Recovery custody rail did not identify a safe explicit restore: ${JSON.stringify(
        before
      )}`
    );
  }

  await clickButtonText(window, "Restore latest backup");
  await pollText(window, "Replace the active dynasty save?");
  const dialog = await evaluate<{
    activeLabel: string | null;
    description: string;
    inert: boolean;
    modal: boolean;
  }>(
    window,
    `(() => {
      const dialog = document.querySelector("[data-recovery-dialog]");
      const descriptionId = dialog?.getAttribute("aria-describedby");
      return {
        activeLabel: document.activeElement?.textContent?.trim() ?? null,
        description:
          (descriptionId === null || descriptionId === undefined
            ? null
            : document.getElementById(descriptionId)
          )?.textContent?.replace(/\\s+/g, " ").trim() ?? "",
        inert:
          document.querySelector(".recovery-settings__content")?.hasAttribute(
            "inert"
          ) === true,
        modal: dialog?.getAttribute("aria-modal") === "true"
      };
    })()`
  );
  if (
    dialog.activeLabel !== "Keep current save" ||
    !dialog.description.toLowerCase().includes("backup #5") ||
    !dialog.description.includes("newest backup that passes verification") ||
    !dialog.inert ||
    !dialog.modal
  ) {
    throw new Error(
      `Recovery confirmation did not preserve the safe initial action: ${JSON.stringify(
        dialog
      )}`
    );
  }
  await clickButtonText(window, "Keep current save");
  console.log(
    "verified recovery custody: latest verified evidence opens an explicit replacement confirmation"
  );
}

async function verifyLivePeopleFlow(window: BrowserWindow): Promise<void> {
  const result = await evaluate<{
    controlledDetailCount: number;
    focusableSubstitution: boolean;
    lineupIdentityCount: number;
    substitutionIdentityCount: number;
    substitutionLabel: string | null;
  }>(
    window,
    `(() => {
      const substitution = [...document.querySelectorAll("button")].find(
        (button) => button.textContent?.trim().startsWith("Sub ")
      );
      substitution?.focus({ preventScroll: true });
      return {
        controlledDetailCount: [...document.querySelectorAll(
          ".on-floor-list .player-identity__copy small"
        )].filter((node) => node.textContent?.trim() === "Quartz Falls").length,
        focusableSubstitution: document.activeElement === substitution,
        lineupIdentityCount: document.querySelectorAll(
          ".on-floor-list .player-identity"
        ).length,
        substitutionIdentityCount: document.querySelectorAll(
          ".substitution-identity .player-identity"
        ).length,
        substitutionLabel: substitution?.textContent?.trim() ?? null
      };
    })()`
  );
  if (
    result.lineupIdentityCount !== 10 ||
    result.controlledDetailCount !== 5 ||
    result.substitutionIdentityCount !== 2 ||
    result.focusableSubstitution !== true ||
    result.substitutionLabel !== "Sub Theo Vaughn for Amir Bell"
  ) {
    throw new Error(
      `Live-game people identity contract failed: ${JSON.stringify(result)}`
    );
  }
  console.log(
    "verified live-game people: two lineups, team context, and focusable named substitution"
  );
}

async function verifyLiveGameLaunch(
  window: BrowserWindow,
  route: string
): Promise<void> {
  const initial = await evaluate<{
    checkedMode: string | null;
    disabledCount: number;
    globalAdvanceCount: number;
    modeCount: number;
    modes: string[];
    selectedCount: number;
    statusText: string;
  }>(
    window,
    `(() => {
      const labels = [...document.querySelectorAll(
        ".live-game-mode-picker [data-mode]"
      )];
      const checked = document.querySelector(
        ".live-game-mode-picker input:checked"
      );
      return {
        checkedMode: checked?.getAttribute("value") ?? null,
        disabledCount: document.querySelectorAll(
          ".live-game-mode-picker input:disabled"
        ).length,
        globalAdvanceCount: document.querySelectorAll(
          ".season-bar .season-advance"
        ).length,
        modeCount: labels.length,
        modes: labels.map((label) => label.getAttribute("data-mode") ?? ""),
        selectedCount: document.querySelectorAll(
          ".live-game-mode-picker [data-selected='true']"
        ).length,
        statusText:
          document.querySelector(".season-bar .season-decision")?.textContent
            ?.replace(/\\s+/g, " ")
            .trim() ?? ""
      };
    })()`
  );
  if (
    initial.checkedMode !== "liveCoach" ||
    initial.disabledCount !== 0 ||
    initial.globalAdvanceCount !== 0 ||
    initial.modeCount !== 3 ||
    initial.selectedCount !== 1 ||
    initial.modes.join(",") !== "instant,watch,liveCoach" ||
    !initial.statusText.includes("Game preview")
  ) {
    throw new Error(
      `${route} mode-selection contract failed: ${JSON.stringify(initial)}`
    );
  }
  await evaluate(
    window,
    `(() => {
      const selected = document.querySelector(
        ".live-game-mode-picker input:checked"
      );
      if (!(selected instanceof HTMLInputElement)) return false;
      selected.focus({ preventScroll: true });
      return true;
    })()`
  );
  window.webContents.sendInputEvent({ type: "keyDown", keyCode: "Left" });
  window.webContents.sendInputEvent({ type: "keyUp", keyCode: "Left" });
  await wait(80);
  const changed = await evaluate<{
    checkedMode: string | null;
    focused: boolean;
    messageUpdated: boolean;
    selectedCount: number;
  }>(
    window,
    `(() => {
      const checked = document.querySelector(
        ".live-game-mode-picker input:checked"
      );
      return {
        checkedMode: checked?.getAttribute("value") ?? null,
        focused: document.activeElement === checked,
        messageUpdated:
          document.body.textContent?.includes("watch mode selected.") === true,
        selectedCount: document.querySelectorAll(
          ".live-game-mode-picker [data-selected='true']"
        ).length
      };
    })()`
  );
  if (
    changed.checkedMode !== "watch" ||
    !changed.focused ||
    !changed.messageUpdated ||
    changed.selectedCount !== 1
  ) {
    throw new Error(
      `${route} keyboard mode change failed: ${JSON.stringify(changed)}`
    );
  }
  window.webContents.sendInputEvent({ type: "keyDown", keyCode: "Right" });
  window.webContents.sendInputEvent({ type: "keyUp", keyCode: "Right" });
  await wait(80);
  const restored = await evaluate<{
    checkedMode: string | null;
    selectedCount: number;
  }>(
    window,
    `(() => {
      const checked = document.querySelector(
        ".live-game-mode-picker input:checked"
      );
      const workboard = document.querySelector("main.workboard");
      if (workboard instanceof HTMLElement) workboard.scrollTo(0, 0);
      const heading = document.querySelector("main h1");
      if (heading instanceof HTMLElement) heading.focus({ preventScroll: true });
      return {
        checkedMode: checked?.getAttribute("value") ?? null,
        selectedCount: document.querySelectorAll(
          ".live-game-mode-picker [data-selected='true']"
        ).length
      };
    })()`
  );
  if (restored.checkedMode !== "liveCoach" || restored.selectedCount !== 1) {
    throw new Error(
      `${route} mode restoration failed: ${JSON.stringify(restored)}`
    );
  }
  console.log(
    `verified ${route}: three real modes with keyboard selection and visible focus`
  );
}

async function verifyLiveGamePresentation(
  window: BrowserWindow,
  route: string,
  width: number,
  state: "active" | "analytics"
): Promise<void> {
  const result = await evaluate<{
    actionCount: number;
    tacticLabels: string[];
    analyticsLedger: boolean;
    boxScoreTeams: number;
    cancelCount: number;
    coachIdentityCount: number;
    persistedFinal: boolean;
    linkedPrograms: number;
    controlledTeams: number;
    courtLineCount: number;
    currentFlowSteps: number;
    latestPlayCount: number;
    markerCount: number;
    pageActionLabels: string[];
    pagePrimaryActionCount: number;
    possessionTeams: number;
    recapSummaryCount: number;
    recapReturnCount: number;
    scoreText: string;
    seasonAdvanceActionCount: number;
    seasonStatusText: string;
    strategyCount: number;
    teamCount: number;
    winnerCount: number;
  }>(
    window,
    `(() => {
      const scoreboard = document.querySelector(".game-scoreboard");
      const actions = [
        ...document.querySelectorAll(
          ".game-controls-preview__actions button"
        )
      ];
      return {
        actionCount: actions.length,
        tacticLabels: [...document.querySelectorAll(
          ".game-controls-preview__actions .live-tactic-choice select"
        )].map(select => select.getAttribute("aria-label") ?? ""),
        analyticsLedger:
          document.body.textContent?.includes("Official game book") === true &&
          document.body.textContent?.includes("Box score") === true &&
          document.body.textContent?.includes("Saved final") === true,
        boxScoreTeams: document.querySelectorAll(
          ".game-box-score .live-game-team-box"
        ).length,
        cancelCount: actions.filter(
          (button) => button.textContent?.trim() === "Cancel session"
        ).length,
        coachIdentityCount: document.querySelectorAll(
          ".game-controls-preview .live-game-coach-identity"
        ).length,
        persistedFinal:
          scoreboard?.getAttribute("data-game-state") === "persisted",
        linkedPrograms: new Set(
          [...document.querySelectorAll(
            ".game-scoreboard button.game-program-link:enabled[data-program-id]"
          )].map(link => link.getAttribute("data-program-id"))
        ).size,
        controlledTeams: document.querySelectorAll(
          ".game-scoreboard__team.is-controlled"
        ).length,
        courtLineCount: document.querySelectorAll(
          ".half-court-linework > *"
        ).length,
        currentFlowSteps: document.querySelectorAll(
          ".live-game-flow-track [aria-current='step']"
        ).length,
        latestPlayCount: document.querySelectorAll(
          ".play-by-play-preview li[aria-current='true']"
        ).length,
        markerCount: document.querySelectorAll(
          ".preview-court > .court-shot-marker"
        ).length,
        pageActionLabels: [
          ...document.querySelectorAll(".workspace-actions button")
        ].map((button) => button.textContent?.trim() ?? ""),
        pagePrimaryActionCount: document.querySelectorAll(
          ".workspace-actions .header-action--primary"
        ).length,
        possessionTeams: document.querySelectorAll(
          ".game-scoreboard__team[data-possession='true']"
        ).length,
        recapSummaryCount: document.querySelectorAll(
          ".live-game-recap-summary"
        ).length,
        recapReturnCount: actions.filter(
          (button) => button.textContent?.trim().startsWith("Return to ") === true
        ).length,
        scoreText:
          scoreboard?.textContent?.replace(/\\s+/g, " ").trim() ?? "",
        seasonAdvanceActionCount: document.querySelectorAll(
          ".season-bar .season-advance"
        ).length,
        seasonStatusText:
          document.querySelector(".season-bar .season-decision")?.textContent
            ?.replace(/\\s+/g, " ")
            .trim() ?? "",
        strategyCount: document.querySelectorAll(
          ".live-game-strategy > div"
        ).length,
        teamCount: document.querySelectorAll(
          ".game-scoreboard__team"
        ).length,
        winnerCount: document.querySelectorAll(
          ".game-scoreboard__winner"
        ).length
      };
    })()`
  );
  const validState =
    state === "active"
      ? !result.persistedFinal &&
        result.controlledTeams === 1 &&
        result.coachIdentityCount === 1 &&
        result.boxScoreTeams === 0 &&
        result.courtLineCount === 12 &&
        result.currentFlowSteps === 1 &&
        result.latestPlayCount === 1 &&
        result.possessionTeams === 1 &&
        result.recapSummaryCount === 0 &&
        result.winnerCount === 0 &&
        result.strategyCount === 3 &&
        result.actionCount === 4 &&
        result.tacticLabels.length === 2 &&
        result.tacticLabels.includes("Defensive coverage") &&
        result.tacticLabels.includes("Tempo") &&
        result.cancelCount === 1 &&
        result.markerCount === 1 &&
        result.pagePrimaryActionCount === 0 &&
        result.pageActionLabels.length === 0 &&
        result.seasonAdvanceActionCount === 0 &&
        result.seasonStatusText.includes("Game in progress") &&
        result.seasonStatusText.includes("Use the game controls below")
      : result.persistedFinal &&
        result.analyticsLedger &&
        result.boxScoreTeams === 2 &&
        result.courtLineCount === 12 &&
        result.currentFlowSteps === 1 &&
        result.latestPlayCount === 1 &&
        result.possessionTeams === 0 &&
        result.recapSummaryCount === 1 &&
        result.winnerCount === 1 &&
        result.controlledTeams === 1 &&
        result.strategyCount === 0 &&
        result.actionCount === 1 &&
        result.tacticLabels.length === 0 &&
        result.cancelCount === 0 &&
        result.pageActionLabels.length === 0 &&
        result.pagePrimaryActionCount === 0 &&
        result.recapReturnCount === 1 &&
        result.seasonAdvanceActionCount === 0 &&
        result.seasonStatusText.includes("Reviewing final") &&
        result.seasonStatusText.includes("Return to the dashboard") &&
        result.markerCount === 16 &&
        result.scoreText.includes("69") &&
        result.scoreText.includes("76");
  if (result.teamCount !== 2 || result.linkedPrograms !== 2 || !validState) {
    throw new Error(
      `${route} ${state} presentation contract failed: ${JSON.stringify(result)}`
    );
  }

  const responsive = await evaluate<{
    contextBelowCourt: boolean;
    contextRightOfCourt: boolean;
    controlsClipped: boolean;
    panelWidths: number[];
    playByPlayLeftOfCourt: boolean;
    playByPlayRightOfCourt: boolean;
  }>(
    window,
    `(() => {
      const court = document.querySelector(".gamecast-preview");
      const context = document.querySelector(".game-context-preview");
      const playByPlay = document.querySelector(".play-by-play-preview");
      const controls = document.querySelector(".game-controls-preview");
      if (
        !(court instanceof HTMLElement) ||
        !(context instanceof HTMLElement) ||
        !(playByPlay instanceof HTMLElement) ||
        !(controls instanceof HTMLElement)
      ) {
        return {
          contextBelowCourt: false,
          contextRightOfCourt: false,
          controlsClipped: true,
          panelWidths: [],
          playByPlayLeftOfCourt: false,
          playByPlayRightOfCourt: false
        };
      }
      const courtBounds = court.getBoundingClientRect();
      const contextBounds = context.getBoundingClientRect();
      const playByPlayBounds = playByPlay.getBoundingClientRect();
      return {
        contextBelowCourt:
          contextBounds.top >=
          Math.min(courtBounds.bottom, playByPlayBounds.bottom) - 1,
        contextRightOfCourt:
          contextBounds.left >= courtBounds.right - 1,
        controlsClipped: controls.scrollWidth > controls.clientWidth + 1,
        panelWidths: [
          courtBounds.width,
          contextBounds.width,
          playByPlayBounds.width
        ],
        playByPlayLeftOfCourt:
          playByPlayBounds.right <= courtBounds.left + 1 &&
          Math.abs(playByPlayBounds.top - courtBounds.top) <= 2,
        playByPlayRightOfCourt:
          playByPlayBounds.left >= courtBounds.right - 1 ||
          playByPlayBounds.top >= courtBounds.bottom - 1
      };
    })()`
  );
  if (
    responsive.controlsClipped ||
    (width === 1024 &&
      (!responsive.contextBelowCourt ||
        !responsive.playByPlayRightOfCourt ||
        responsive.panelWidths.some((panelWidth) => panelWidth < 300))) ||
    (width > 1024 &&
      (!responsive.playByPlayRightOfCourt || !responsive.contextRightOfCourt))
  ) {
    throw new Error(
      `${route} responsive broadcast contract failed: ${JSON.stringify(responsive)}`
    );
  }

  await evaluate(
    window,
    `(() => {
      const target =
        document.querySelector(".live-game-control-primary:not(:disabled)") ??
        document.querySelector(
          ".game-controls-preview__actions button:not(:disabled)"
        );
      if (!(target instanceof HTMLButtonElement)) return false;
      target.scrollIntoView({ block: "center" });
      target.focus({ preventScroll: true });
      return true;
    })()`
  );
  await wait(80);
  const debuggerApi = window.webContents.debugger;
  if (!debuggerApi.isAttached()) {
    debuggerApi.attach("1.3");
  }
  await debuggerApi.sendCommand("Input.dispatchKeyEvent", {
    type: "rawKeyDown",
    key: "Shift",
    code: "ShiftLeft",
    modifiers: 8,
    windowsVirtualKeyCode: 16
  });
  await debuggerApi.sendCommand("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "Shift",
    code: "ShiftLeft",
    windowsVirtualKeyCode: 16
  });
  const focus = await evaluate<{
    focusVisible: boolean;
    outlineWidth: number;
    visible: boolean;
  }>(
    window,
    `(() => {
      const target = document.activeElement;
      const workboard = document.querySelector("main.workboard");
      if (
        !(target instanceof HTMLElement) ||
        !(workboard instanceof HTMLElement)
      ) {
        return { focusVisible: false, outlineWidth: 0, visible: false };
      }
      const targetBounds = target.getBoundingClientRect();
      const workboardBounds = workboard.getBoundingClientRect();
      const style = getComputedStyle(target);
      return {
        focusVisible:
          target.matches(":focus-visible") && style.outlineStyle !== "none",
        outlineWidth: Number.parseFloat(style.outlineWidth),
        visible:
          targetBounds.top >= workboardBounds.top - 1 &&
          targetBounds.bottom <= workboardBounds.bottom + 1
      };
    })()`
  );
  if (!focus.focusVisible || focus.outlineWidth < 2 || !focus.visible) {
    throw new Error(
      `${route} control focus contract failed: ${JSON.stringify(focus)}`
    );
  }
  await evaluate(
    window,
    `(() => {
      const workboard = document.querySelector("main.workboard");
      if (workboard instanceof HTMLElement) workboard.scrollTo(0, 0);
      window.scrollTo(0, 0);
      if (document.scrollingElement !== null) {
        document.scrollingElement.scrollTop = 0;
      }
      const heading = document.querySelector("main h1");
      if (heading instanceof HTMLElement) heading.focus({ preventScroll: true });
      return true;
    })()`
  );
  console.log(
    `verified ${route}: ${state} broadcast hierarchy, responsive panels, and focused control deck`
  );
}

async function verifyStrategyPresentation(
  window: BrowserWindow,
  route: string,
  width: number,
  section: "game-plan" | "schemes"
): Promise<void> {
  const initial = await evaluate<{
    activeTab: string | null;
    clearActionCount: number;
    clearActionEnabled: boolean;
    identityDetail: string;
    identityName: string;
    idRenderedAsPrimary: boolean;
    planPanelCount: number;
    revisionText: string;
    schemeCardCount: number;
    schemePanelCount: number;
    scopeButtonCount: number;
    selectedScope: string | null;
    selectedSchemeCount: number;
    sourceText: string;
  }>(
    window,
    `(() => {
      const activeTab = document.querySelector(
        '.page-tabs [role="tab"][aria-selected="true"]'
      );
      const clearAction = document.querySelector(
        ".strategy-clear-override"
      );
      const identity = document.querySelector(
        ".strategy-source-ledger__identity"
      );
      const selectedScope = document.querySelector(
        '.strategy-scope-selector button[aria-pressed="true"]'
      );
      return {
        activeTab: activeTab?.textContent?.trim() ?? null,
        clearActionCount: document.querySelectorAll(
          ".strategy-clear-override"
        ).length,
        clearActionEnabled:
          clearAction instanceof HTMLButtonElement && !clearAction.disabled,
        identityDetail: identity?.querySelector("small")?.textContent?.trim() ?? "",
        identityName: identity?.querySelector("strong")?.textContent?.trim() ?? "",
        idRenderedAsPrimary:
          identity?.querySelector("strong")?.textContent?.includes(
            "game-visual-2"
          ) ?? false,
        planPanelCount: document.querySelectorAll(
          "[data-strategy-game-plan]"
        ).length,
        revisionText:
          document.querySelector(".strategy-source-ledger")?.textContent
            ?.replace(/\\s+/g, " ")
            .trim() ?? "",
        schemeCardCount: document.querySelectorAll(
          ".strategy-scheme-card"
        ).length,
        schemePanelCount: document.querySelectorAll(
          "[data-strategy-schemes]"
        ).length,
        scopeButtonCount: document.querySelectorAll(
          ".strategy-scope-selector button"
        ).length,
        selectedScope: selectedScope?.textContent?.trim() ?? null,
        selectedSchemeCount: document.querySelectorAll(
          '.strategy-scheme-card[data-selected="true"]'
        ).length,
        sourceText:
          document.querySelector(".strategy-matchup")?.textContent
            ?.replace(/\\s+/g, " ")
            .trim() ?? ""
      };
    })()`
  );
  const validSection =
    section === "game-plan"
      ? initial.activeTab === "Game Plan" &&
        initial.planPanelCount === 1 &&
        initial.schemePanelCount === 0
      : initial.activeTab === "Playbook" &&
        initial.planPanelCount === 0 &&
        initial.schemePanelCount === 1 &&
        initial.schemeCardCount === 20 &&
        initial.selectedSchemeCount === 2;
  if (
    !validSection ||
    !initial.revisionText.includes("Matchup plan") ||
    !initial.revisionText.includes("Dawn Bend University") ||
    !initial.revisionText.includes("Away · Day 51") ||
    !initial.revisionText.includes("Opponent override") ||
    !initial.revisionText.includes("This matchup only") ||
    initial.revisionText.includes("Game ID") ||
    initial.revisionText.includes("game-visual-2") ||
    initial.revisionText.includes("r4") ||
    initial.identityName !== "Dawn Bend University" ||
    initial.identityDetail !== "Away · Day 51" ||
    initial.idRenderedAsPrimary ||
    initial.scopeButtonCount !== 2 ||
    initial.selectedScope !== "This matchup" ||
    initial.clearActionCount !== 1 ||
    !initial.clearActionEnabled ||
    !initial.sourceText.includes("Quartz Falls") ||
    !initial.sourceText.includes("Dawn Bend")
  ) {
    throw new Error(
      `${route} strategy source contract failed: ${JSON.stringify(initial)}`
    );
  }

  if (section === "game-plan") {
    const confirmation = await evaluate<{
      clearRemovedAfterConfirm: boolean;
      confirmResultText: string;
      escapeFocus: string | null;
      escapeSourceUnchanged: boolean;
      keepFocus: string | null;
      keepSourceUnchanged: boolean;
      openCount: number;
      openFocus: string | null;
    }>(
      window,
      `(async () => {
        const buttonByText = (label) => [...document.querySelectorAll(
          "button"
        )].find((button) => button.textContent?.trim() === label);
        const waitFor = async (predicate) => {
          for (let attempt = 0; attempt < 60; attempt += 1) {
            if (predicate()) return true;
            await new Promise((resolve) => setTimeout(resolve, 50));
          }
          return false;
        };
        const open = async () => {
          const trigger = buttonByText("Use season default");
          if (!(trigger instanceof HTMLButtonElement)) return false;
          trigger.focus();
          trigger.click();
          return waitFor(
            () => document.querySelector("[data-override-confirmation='open']") !== null
          );
        };
        await open();
        const openCount = document.querySelectorAll(
          "[data-override-confirmation='open']"
        ).length;
        const openFocus = document.activeElement?.textContent?.trim() ?? null;
        const keepForEscape = buttonByText("Keep override");
        keepForEscape?.dispatchEvent(
          new KeyboardEvent("keydown", { bubbles: true, key: "Escape" })
        );
        await waitFor(() => buttonByText("Use season default") !== undefined);
        const escapeFocus = document.activeElement?.textContent?.trim() ?? null;
        const escapeSourceUnchanged =
          document.querySelector(".strategy-source-ledger")?.textContent
            ?.includes("Opponent override") ?? false;

        await open();
        const keep = buttonByText("Keep override");
        if (keep instanceof HTMLButtonElement) keep.click();
        await waitFor(() => buttonByText("Use season default") !== undefined);
        const keepFocus = document.activeElement?.textContent?.trim() ?? null;
        const keepSourceUnchanged =
          document.querySelector(".strategy-source-ledger")?.textContent
            ?.includes("Opponent override") ?? false;

        await open();
        const confirm = buttonByText("Confirm clear");
        if (confirm instanceof HTMLButtonElement) confirm.click();
        await waitFor(
          () => document.querySelector(".strategy-source-ledger")?.textContent
            ?.includes("Inherited season default") ?? false
        );
        return {
          clearRemovedAfterConfirm:
            buttonByText("Use season default") === undefined,
          confirmResultText:
            document.querySelector(".strategy-source-ledger")?.textContent
              ?.replace(/\\s+/g, " ")
              .trim() ?? "",
          escapeFocus,
          escapeSourceUnchanged,
          keepFocus,
          keepSourceUnchanged,
          openCount,
          openFocus
        };
      })()`
    );
    if (
      confirmation.openCount !== 1 ||
      confirmation.openFocus !== "Keep override" ||
      confirmation.escapeFocus !== "Use season default" ||
      !confirmation.escapeSourceUnchanged ||
      confirmation.keepFocus !== "Use season default" ||
      !confirmation.keepSourceUnchanged ||
      !confirmation.clearRemovedAfterConfirm ||
      !confirmation.confirmResultText.includes("Inherited season default")
    ) {
      throw new Error(
        `${route} inline clear confirmation contract failed: ${JSON.stringify(confirmation)}`
      );
    }

    const scope = await evaluate<{
      matchupDetail: string;
      matchupFocused: boolean;
      matchupName: string;
      matchupSelected: string | null;
      seasonClearActionCount: number;
      seasonDetail: string;
      seasonFocused: boolean;
      seasonName: string;
      seasonSelected: string | null;
      seasonSourceText: string;
    }>(
      window,
      `(async () => {
        const byText = (label) => [...document.querySelectorAll(
          ".strategy-scope-selector button"
        )].find((button) => button.textContent?.trim() === label);
        const waitForIdentity = async (label) => {
          for (let attempt = 0; attempt < 40; attempt += 1) {
            const current = document.querySelector(
              ".strategy-source-ledger__identity dt"
            )?.textContent?.trim();
            if (current === label) return true;
            await new Promise((resolve) => setTimeout(resolve, 50));
          }
          return false;
        };
        const season = byText("Season default");
        if (!(season instanceof HTMLButtonElement)) {
          return {
            matchupDetail: "",
            matchupFocused: false,
            matchupName: "",
            matchupSelected: null,
            seasonClearActionCount: -1,
            seasonDetail: "",
            seasonFocused: false,
            seasonName: "",
            seasonSelected: null,
            seasonSourceText: ""
          };
        }
        season.focus();
        season.click();
        await waitForIdentity("Season plan");
        const currentSeason = byText("Season default");
        if (currentSeason instanceof HTMLButtonElement) currentSeason.focus();
        const seasonIdentity = document.querySelector(
          ".strategy-source-ledger__identity"
        );
        const seasonSelected = document.querySelector(
          '.strategy-scope-selector button[aria-pressed="true"]'
        );
        const seasonResult = {
          seasonClearActionCount: document.querySelectorAll(
            ".strategy-clear-override"
          ).length,
          seasonDetail:
            seasonIdentity?.querySelector("small")?.textContent?.trim() ?? "",
          seasonFocused:
            document.activeElement?.textContent?.trim() === "Season default",
          seasonName:
            seasonIdentity?.querySelector("strong")?.textContent?.trim() ?? "",
          seasonSelected: seasonSelected?.textContent?.trim() ?? null,
          seasonSourceText:
            document.querySelector(".strategy-source-ledger")?.textContent
              ?.replace(/\\s+/g, " ")
              .trim() ?? ""
        };
        const matchup = byText("This matchup");
        if (matchup instanceof HTMLButtonElement) {
          matchup.focus();
          matchup.click();
        }
        await waitForIdentity("Matchup plan");
        const currentMatchup = byText("This matchup");
        if (currentMatchup instanceof HTMLButtonElement) currentMatchup.focus();
        const matchupIdentity = document.querySelector(
          ".strategy-source-ledger__identity"
        );
        const matchupSelected = document.querySelector(
          '.strategy-scope-selector button[aria-pressed="true"]'
        );
        return {
          ...seasonResult,
          matchupDetail:
            matchupIdentity?.querySelector("small")?.textContent?.trim() ?? "",
          matchupFocused:
            document.activeElement?.textContent?.trim() === "This matchup",
          matchupName:
            matchupIdentity?.querySelector("strong")?.textContent?.trim() ?? "",
          matchupSelected: matchupSelected?.textContent?.trim() ?? null
        };
      })()`
    );
    if (
      scope.seasonSelected !== "Season default" ||
      scope.seasonName !== "Quartz Falls University" ||
      scope.seasonDetail !== "Season 2026 · program baseline" ||
      !scope.seasonSourceText.includes("Season default") ||
      !scope.seasonSourceText.includes("Every matchup") ||
      scope.seasonSourceText.includes("Program ID") ||
      scope.seasonClearActionCount !== 0 ||
      !scope.seasonFocused ||
      scope.matchupSelected !== "This matchup" ||
      scope.matchupName !== "Dawn Bend University" ||
      scope.matchupDetail !== "Away · Day 51" ||
      !scope.matchupFocused
    ) {
      throw new Error(
        `${route} strategy scope contract failed: ${JSON.stringify(scope)}`
      );
    }
  }

  const keyboard = await evaluate<{
    movedTo: string | null;
    returnedTo: string | null;
  }>(
    window,
    `(async () => {
      const active = document.querySelector(
        '.page-tabs [role="tab"][aria-selected="true"]'
      );
      if (!(active instanceof HTMLButtonElement)) {
        return { movedTo: null, returnedTo: null };
      }
      active.focus();
      active.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          key: ${JSON.stringify(section === "game-plan" ? "ArrowRight" : "ArrowLeft")}
        })
      );
      document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter" }));
      await new Promise((resolve) => setTimeout(resolve, 80));
      const moved = document.querySelector(
        '.page-tabs [role="tab"][aria-selected="true"]'
      );
      const movedTo = moved?.textContent?.trim() ?? null;
      if (moved instanceof HTMLButtonElement) {
        moved.focus();
        moved.dispatchEvent(
          new KeyboardEvent("keydown", {
            bubbles: true,
            key: ${JSON.stringify(section === "game-plan" ? "ArrowLeft" : "ArrowRight")}
          })
        );
      }
      document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter" }));
      await new Promise((resolve) => setTimeout(resolve, 80));
      return {
        movedTo,
        returnedTo:
          document.querySelector(
            '.page-tabs [role="tab"][aria-selected="true"]'
          )?.textContent?.trim() ?? null
      };
    })()`
  );
  const expectedCurrent = section === "game-plan" ? "Game Plan" : "Playbook";
  const expectedOther = section === "game-plan" ? "Playbook" : "Game Plan";
  if (
    keyboard.movedTo !== expectedOther ||
    keyboard.returnedTo !== expectedCurrent
  ) {
    throw new Error(
      `${route} strategy tab keyboard contract failed: ${JSON.stringify(keyboard)}`
    );
  }

  if (section === "game-plan") {
    const edited = await evaluate<{
      clearDisabled: boolean;
      dirty: boolean;
      rangeCount: number;
      saveEnabled: boolean;
      value: string | null;
    }>(
      window,
      `(() => {
        const range = document.querySelector(
          '.strategy-emphasis input[type="range"]'
        );
        if (!(range instanceof HTMLInputElement)) {
          return {
            clearDisabled: false,
            dirty: false,
            rangeCount: 0,
            saveEnabled: false,
            value: null
          };
        }
        const setter = Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value"
        )?.set;
        setter?.call(range, "72");
        range.dispatchEvent(new Event("input", { bubbles: true }));
        const save = [...document.querySelectorAll("button")].find(
          (button) => button.textContent?.trim() === "Save game plan"
        );
        const clear = [...document.querySelectorAll("button")].find(
          (button) => button.textContent?.trim() === "Use season default"
        );
        return {
          clearDisabled:
            clear instanceof HTMLButtonElement && clear.disabled === true,
          dirty:
            document
              .querySelector(".strategy-command-deck")
              ?.getAttribute("data-save-state") === "dirty",
          rangeCount: document.querySelectorAll(
            '.strategy-emphasis input[type="range"]'
          ).length,
          saveEnabled:
            save instanceof HTMLButtonElement && save.disabled === false,
          value: range.value
        };
      })()`
    );
    if (
      !edited.clearDisabled ||
      !edited.dirty ||
      edited.rangeCount !== 3 ||
      !edited.saveEnabled ||
      edited.value !== "72"
    ) {
      throw new Error(
        `${route} strategy edit contract failed: ${JSON.stringify(edited)}`
      );
    }
  } else {
    const edited = await evaluate<{
      dirty: boolean;
      newSelection: boolean;
      saveEnabled: boolean;
    }>(
      window,
      `(async () => {
        const target = [...document.querySelectorAll(
          ".strategy-scheme-card button"
        )].find((button) =>
          button.textContent?.trim() === "Install Five Out"
        );
        if (!(target instanceof HTMLButtonElement)) {
          return { dirty: false, newSelection: false, saveEnabled: false };
        }
        target.click();
        await new Promise((resolve) => setTimeout(resolve, 80));
        const save = [...document.querySelectorAll("button")].find(
          (button) => button.textContent?.trim() === "Save game plan"
        );
        return {
          dirty:
            document
              .querySelector(".strategy-command-deck")
              ?.getAttribute("data-save-state") === "dirty",
          newSelection:
            document
              .querySelector(
                '.strategy-scheme-card[data-scheme-id="fiveOut"]'
              )
              ?.getAttribute("data-selected") === "true",
          saveEnabled:
            save instanceof HTMLButtonElement && save.disabled === false
        };
      })()`
    );
    if (!edited.dirty || !edited.newSelection || !edited.saveEnabled) {
      throw new Error(
        `${route} scheme edit contract failed: ${JSON.stringify(edited)}`
      );
    }
  }

  const responsive = await evaluate<{
    commandClipped: boolean;
    panelWidth: number;
    sideReadBelow: boolean;
  }>(
    window,
    `(() => {
      const panel = document.querySelector(".strategy-panel");
      const command = document.querySelector(".strategy-command-deck");
      const priorities = document.querySelector(".strategy-priorities");
      const sideReads = document.querySelector(".strategy-side-reads");
      const panelBounds = panel?.getBoundingClientRect();
      const prioritiesBounds = priorities?.getBoundingClientRect();
      const sideReadBounds = sideReads?.getBoundingClientRect();
      return {
        commandClipped:
          command instanceof HTMLElement &&
          command.scrollWidth > command.clientWidth + 1,
        panelWidth: panelBounds?.width ?? 0,
        sideReadBelow:
          prioritiesBounds !== undefined &&
          sideReadBounds !== undefined &&
          sideReadBounds.top >= prioritiesBounds.bottom - 1
      };
    })()`
  );
  if (
    responsive.commandClipped ||
    responsive.panelWidth < 300 ||
    (width === 1024 && section === "game-plan" && !responsive.sideReadBelow)
  ) {
    throw new Error(
      `${route} strategy responsive contract failed: ${JSON.stringify(responsive)}`
    );
  }
  if (section === "game-plan") {
    const finalConfirmation = await evaluate<{
      commandClipped: boolean;
      focus: string | null;
      openCount: number;
    }>(
      window,
      `(async () => {
        const buttonByText = (label) => [...document.querySelectorAll(
          "button"
        )].find((button) => button.textContent?.trim() === label);
        const reset = buttonByText("Reset changes");
        if (reset instanceof HTMLButtonElement) reset.click();
        for (let attempt = 0; attempt < 40; attempt += 1) {
          const trigger = buttonByText("Use season default");
          if (trigger instanceof HTMLButtonElement && !trigger.disabled) {
            trigger.focus();
            trigger.click();
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        for (let attempt = 0; attempt < 40; attempt += 1) {
          if (document.querySelector("[data-override-confirmation='open']")) {
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        const command = document.querySelector(".strategy-command-deck");
        return {
          commandClipped:
            command instanceof HTMLElement &&
            command.scrollWidth > command.clientWidth + 1,
          focus: document.activeElement?.textContent?.trim() ?? null,
          openCount: document.querySelectorAll(
            "[data-override-confirmation='open']"
          ).length
        };
      })()`
    );
    if (
      finalConfirmation.openCount !== 1 ||
      finalConfirmation.focus !== "Keep override" ||
      finalConfirmation.commandClipped
    ) {
      throw new Error(
        `${route} final inline confirmation presentation failed: ${JSON.stringify(finalConfirmation)}`
      );
    }
  }
  console.log(
    `verified ${route}: opponent identity · exact scope · keyboard tabs · dirty state · responsive layout`
  );
}

async function verifyRosterIdentityKeyboard(
  window: BrowserWindow
): Promise<void> {
  const initialPlayerName = await evaluate<string | null>(
    window,
    `(() => {
      const current =
        document.querySelector(
          ".roster-player-button[aria-current='true']"
        ) ??
        document.querySelector(".roster-player-button");
      if (!(current instanceof HTMLButtonElement)) return null;
      const name =
        current.querySelector(".player-identity__copy strong")?.textContent?.trim() ??
        null;
      current.focus();
      current.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "ArrowDown" })
      );
      return name;
    })()`
  );
  if (initialPlayerName === null) {
    throw new Error("Could not start roster keyboard identity verification");
  }
  await wait(80);
  const moraleByName = Object.fromEntries(
    developmentRosterIdentities.map(([, first, last], index) => [
      first + " " + last,
      Math.round(DEVELOPMENT_PREVIEW_VIEW.players[index]!.morale / 10) + "%"
    ])
  );
  const result = await evaluate<{
    described: boolean;
    matchesDevelopment: boolean;
    drawerHasAuthoritativeFields: boolean;
    drawerHasExactStatus: boolean;
    focusedCurrent: boolean;
    leakedPreviewFields: boolean;
  }>(
    window,
    `(() => {
      const focused = document.activeElement;
      const drawer = document.querySelector(".player-drawer");
      const drawerText = drawer?.textContent ?? "";
      const name = focused?.querySelector(".player-identity__copy strong")?.textContent?.trim();
      const expected = ${JSON.stringify(moraleByName)}[name];
      const morale = [...document.querySelectorAll(".player-drawer dt")].filter(term => term.textContent === "Morale");
      return {
        matchesDevelopment:
          !!expected && morale.length === 1 &&
          morale[0].closest(".player-facts details") !== null &&
          morale[0].nextElementSibling?.textContent === expected,
        described:
          focused?.getAttribute("aria-describedby") ===
          "roster-identity-keyboard-help",
        drawerHasAuthoritativeFields:
          drawerText.includes("Assigned") &&
          drawerText.includes("Eligible positions"),
        drawerHasExactStatus:
          drawerText.includes("Availability") &&
          drawerText.includes("Eligibility") &&
          drawerText.includes("Game-night status") &&
          (drawerText.includes("Can compete") ||
            drawerText.includes("Cannot compete")),
        focusedCurrent:
          focused instanceof HTMLButtonElement &&
          focused.getAttribute("aria-current") === "true",
        leakedPreviewFields:
          drawerText.includes("NIL estimate") ||
          drawerText.includes("Chemistry") ||
          drawerText.includes("Authoritative player model")
      };
    })()`
  );
  if (
    !result.described ||
    !result.matchesDevelopment ||
    !result.drawerHasAuthoritativeFields ||
    !result.drawerHasExactStatus ||
    !result.focusedCurrent ||
    result.leakedPreviewFields
  ) {
    throw new Error(
      `Roster people keyboard contract failed: ${JSON.stringify(result)}`
    );
  }
  const restored = await evaluate<boolean>(
    window,
    `(async () => {
      const initialPlayerName = ${JSON.stringify(initialPlayerName)};
      const original = [...document.querySelectorAll(
        ".roster-player-button"
      )].find(
        (candidate) =>
          candidate.querySelector(".player-identity__copy strong")?.textContent?.trim() ===
          initialPlayerName
      );
      if (!(original instanceof HTMLButtonElement)) return false;
      original.click();
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      );
      const restoredCurrent = document.querySelector(
        ".roster-player-button[aria-current='true']"
      );
      if (!(restoredCurrent instanceof HTMLButtonElement)) return false;
      restoredCurrent.focus({ preventScroll: true });
      return (
        restoredCurrent.querySelector(".player-identity__copy strong")?.textContent?.trim() ===
        initialPlayerName
      );
    })()`
  );
  if (!restored) {
    throw new Error(
      "Roster keyboard verification did not restore the selected player"
    );
  }
  await evaluate(
    window,
    `(() => {
      const close = document.querySelector(
        '#player-detail-drawer [aria-label="Close player details"]'
      );
      if (close instanceof HTMLButtonElement) close.click();
      return true;
    })()`
  );
  await wait(80);
  console.log(
    "verified roster people: arrow-key focus, current selection, saved morale, exact authoritative status fields, and selection restoration"
  );
}

async function verifyPlayerStatisticsDossier(
  window: BrowserWindow,
  route: string
): Promise<void> {
  const movementStarted = await evaluate<boolean>(
    window,
    `(() => {
      const current =
        document.querySelector(
          ".player-statistics__player-button[aria-current='true']"
        ) ?? document.querySelector(".player-statistics__player-button");
      if (!(current instanceof HTMLButtonElement)) {
        return false;
      }
      current.focus();
      current.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "ArrowDown" })
      );
      return true;
    })()`
  );
  await wait(80);
  const moved = await evaluate<{
    described: boolean;
    focusedCurrent: boolean;
    playerName: string | null;
  }>(
    window,
    `(() => {
      const focused = document.activeElement;
      return {
        described:
          focused?.getAttribute("aria-describedby") ===
          "player-statistics-keyboard-help",
        focusedCurrent:
          focused instanceof HTMLButtonElement &&
          focused.getAttribute("aria-current") === "true",
        playerName:
          focused
            ?.querySelector(".player-identity__copy strong")
            ?.textContent?.trim() ?? null
      };
    })()`
  );
  const opened = await evaluate<boolean>(
    window,
    `(() => {
      const current = document.querySelector(
        ".player-statistics__player-button[aria-current='true']"
      );
      if (!(current instanceof HTMLButtonElement)) return false;
      current.click();
      return true;
    })()`
  );
  await wait(100);
  const dossier = await evaluate<{
    closeFocused: boolean;
    contentComplete: boolean;
    modal: boolean;
    sharedShell: boolean;
  }>(
    window,
    `(() => {
      const dialog = document.querySelector(
        "#player-statistics-detail-drawer"
      );
      const text = dialog?.textContent ?? "";
      return {
        closeFocused:
          document.activeElement ===
          dialog?.querySelector('[aria-label="Close player details"]'),
        contentComplete:
          text.includes("Program") &&
          text.includes("Games") &&
          text.includes("Per-game production") &&
          text.includes("FG") &&
          text.includes("Close profile"),
        modal: dialog?.getAttribute("aria-modal") === "true",
        sharedShell:
          dialog?.classList.contains("player-drawer") === true &&
          dialog?.closest("[data-player-dossier='open']") !== null
      };
    })()`
  );
  if (
    !movementStarted ||
    !moved.described ||
    !moved.focusedCurrent ||
    moved.playerName === null ||
    !opened ||
    !dossier.closeFocused ||
    !dossier.contentComplete ||
    !dossier.modal ||
    !dossier.sharedShell
  ) {
    throw new Error(
      `${route} player dossier contract failed: ${JSON.stringify({ movementStarted, moved, opened, dossier })}`
    );
  }
  const openerLabel = await evaluate<string | null>(
    window,
    `document.querySelector(
      ".player-statistics__player-button[aria-current='true']"
    )?.getAttribute("aria-label") ?? null`
  );
  window.webContents.sendInputEvent({ type: "keyDown", keyCode: "Escape" });
  window.webContents.sendInputEvent({ type: "keyUp", keyCode: "Escape" });
  await wait(100);
  const restored = await evaluate<{
    dossierClosed: boolean;
    exactOpenerFocused: boolean;
    routeStayedStatistics: boolean;
  }>(
    window,
    `(() => {
      const current = document.querySelector(
        ".player-statistics__player-button[aria-current='true']"
      );
      return {
        dossierClosed:
          document.querySelector("#player-statistics-detail-drawer") === null,
        exactOpenerFocused:
          current instanceof HTMLButtonElement &&
          current === document.activeElement &&
          current.getAttribute("aria-label") === ${JSON.stringify(openerLabel)} &&
          current.querySelector(".player-identity__copy strong")?.textContent?.trim() ===
            ${JSON.stringify(moved.playerName)},
        routeStayedStatistics:
          document.querySelector(
            '[aria-label="Statistics"][aria-current="page"]'
          ) !== null &&
          document.querySelector(".player-statistics__table") !== null
      };
    })()`
  );
  if (
    !restored.dossierClosed ||
    !restored.exactOpenerFocused ||
    !restored.routeStayedStatistics
  ) {
    throw new Error(
      `${route} player dossier Escape integration failed: ${JSON.stringify(restored)}`
    );
  }
  console.log(
    `verified ${route}: shared player dossier, keyboard row movement, physical Escape route retention, and exact focus restoration`
  );
}

async function openPlayerDossierForCapture(
  window: BrowserWindow,
  route: string,
  kind: "my-team" | "statistics"
): Promise<void> {
  const selector =
    kind === "my-team"
      ? ".roster-player-button[aria-current='true'], .roster-player-button"
      : ".player-statistics__player-button[aria-current='true'], .player-statistics__player-button";
  const opened = await evaluate<boolean>(
    window,
    `(() => {
      const trigger = document.querySelector(${JSON.stringify(selector)});
      if (!(trigger instanceof HTMLButtonElement)) return false;
      trigger.click();
      return true;
    })()`
  );
  if (!opened) {
    throw new Error(`${route} could not open a player dossier for capture`);
  }
  await wait(100);
  const presentation = await evaluate<{
    contentComplete: boolean;
    dialogInsideViewport: boolean;
    dialogOpen: boolean;
    horizontalClip: boolean;
  }>(
    window,
    `(() => {
      const dialog = document.querySelector("[data-player-dossier='open'] .player-drawer");
      if (!(dialog instanceof HTMLElement)) {
        return {
          contentComplete: false,
          dialogInsideViewport: false,
          dialogOpen: false,
          horizontalClip: true
        };
      }
      const text = dialog.textContent ?? "";
      const rect = dialog.getBoundingClientRect();
      return {
        contentComplete:
          text.includes(${JSON.stringify(
            kind === "my-team" ? "Game-night status" : "Per-game production"
          )}) && text.includes("Close profile"),
        dialogInsideViewport:
          rect.left >= 0 &&
          rect.right <= window.innerWidth + 1 &&
          rect.top >= 0 &&
          rect.bottom <= window.innerHeight + 1,
        dialogOpen: dialog.getAttribute("aria-modal") === "true",
        horizontalClip: dialog.scrollWidth > dialog.clientWidth + 1
      };
    })()`
  );
  if (
    !presentation.contentComplete ||
    !presentation.dialogInsideViewport ||
    !presentation.dialogOpen ||
    presentation.horizontalClip
  ) {
    throw new Error(
      `${route} open player dossier presentation failed: ${JSON.stringify(presentation)}`
    );
  }
  await verifyRouteVisualContracts(window, `${route}-open-dossier`);
  console.log(`opened ${route}: ${kind} player dossier ready for capture`);
}

async function verifyCoreLoopSelectionArrival(
  window: BrowserWindow,
  route: string
): Promise<void> {
  const result = await evaluate<{
    actual: string | null;
    expected: string | null;
  }>(
    window,
    `(() => ({
      actual:
        document.querySelector(
          ".rotation-context__identity h2, .roster-player-button[aria-current='true'] .player-identity__copy strong, .rotation-player-card__select[aria-current='true'] .player-identity__copy strong"
        )?.textContent?.trim() ?? null,
      expected:
        typeof globalThis.__cbbCoreLoopSelectedName === "string"
          ? globalThis.__cbbCoreLoopSelectedName
          : null
    }))()`
  );
  if (result.expected !== null && result.actual !== result.expected) {
    throw new Error(
      `${route} did not preserve the selected player identity: ${JSON.stringify(result)}`
    );
  }
  console.log(
    `verified ${route}: selected player arrived from the prior core-loop workspace`
  );
}

async function storeCoreLoopSelection(window: BrowserWindow): Promise<void> {
  await evaluate(
    window,
    `(() => {
      const name =
        document.querySelector(
          ".rotation-context__identity h2, .roster-player-button[aria-current='true'] .player-identity__copy strong, .rotation-player-card__select[aria-current='true'] .player-identity__copy strong"
        )?.textContent?.trim();
      if (typeof name === "string" && name.length > 0) {
        globalThis.__cbbCoreLoopSelectedName = name;
      }
      return name ?? null;
    })()`
  );
}

async function verifySelectedIdentityContrast(
  window: BrowserWindow,
  route: string,
  selector: string
): Promise<void> {
  const result = await evaluate<{
    background: string;
    color: string;
    contrast: number;
    text: string;
  }>(
    window,
    `(() => {
      const target = document.querySelector(${JSON.stringify(selector)});
      if (!(target instanceof HTMLElement)) {
        return { background: "missing", color: "missing", contrast: 0, text: "" };
      }
      const colorCanvas = document.createElement("canvas");
      colorCanvas.width = 1;
      colorCanvas.height = 1;
      const colorContext = colorCanvas.getContext("2d", {
        willReadFrequently: true
      });
      const parse = (value) => {
        if (colorContext === null) {
          return { red: 0, green: 0, blue: 0, alpha: 0 };
        }
        colorContext.clearRect(0, 0, 1, 1);
        colorContext.fillStyle = value;
        colorContext.fillRect(0, 0, 1, 1);
        const channels = colorContext.getImageData(0, 0, 1, 1).data;
        return {
          red: channels[0] ?? 0,
          green: channels[1] ?? 0,
          blue: channels[2] ?? 0,
          alpha: (channels[3] ?? 0) / 255
        };
      };
      const composite = (foreground, background) => {
        const alpha = foreground.alpha + background.alpha * (1 - foreground.alpha);
        if (alpha <= 0) return { red: 0, green: 0, blue: 0, alpha: 0 };
        return {
          red:
            (foreground.red * foreground.alpha +
              background.red * background.alpha * (1 - foreground.alpha)) /
            alpha,
          green:
            (foreground.green * foreground.alpha +
              background.green * background.alpha * (1 - foreground.alpha)) /
            alpha,
          blue:
            (foreground.blue * foreground.alpha +
              background.blue * background.alpha * (1 - foreground.alpha)) /
            alpha,
          alpha
        };
      };
      const layers = [];
      let ancestor = target.parentElement;
      while (ancestor !== null) {
        layers.push(parse(getComputedStyle(ancestor).backgroundColor));
        ancestor = ancestor.parentElement;
      }
      let background = { red: 0, green: 0, blue: 0, alpha: 1 };
      for (const layer of layers.reverse()) {
        if (layer.alpha > 0) background = composite(layer, background);
      }
      const foreground = composite(parse(getComputedStyle(target).color), background);
      const luminance = (color) => {
        const channel = (value) => {
          const normalized = value / 255;
          return normalized <= 0.04045
            ? normalized / 12.92
            : ((normalized + 0.055) / 1.055) ** 2.4;
        };
        return (
          0.2126 * channel(color.red) +
          0.7152 * channel(color.green) +
          0.0722 * channel(color.blue)
        );
      };
      const foregroundLuminance = luminance(foreground);
      const backgroundLuminance = luminance(background);
      return {
        background:
          "rgb(" +
          Math.round(background.red) +
          ", " +
          Math.round(background.green) +
          ", " +
          Math.round(background.blue) +
          ")",
        color: getComputedStyle(target).color,
        contrast:
          Math.round(
            ((Math.max(foregroundLuminance, backgroundLuminance) + 0.05) /
              (Math.min(foregroundLuminance, backgroundLuminance) + 0.05)) *
              100
          ) / 100,
        text: target.textContent?.trim() ?? ""
      };
    })()`
  );
  if (result.text.length === 0 || result.contrast < 4.5) {
    throw new Error(
      `${route} selected identity contrast failed: ${JSON.stringify(result)}`
    );
  }
  console.log(
    `verified ${route}: selected identity ${result.text} contrast ${result.contrast}:1`
  );
}

async function verifyRotationCommitConfirmation(
  window: BrowserWindow,
  route: string
): Promise<void> {
  const opened = await evaluate<boolean>(
    window,
    `(() => {
      const button = [...document.querySelectorAll("button")].find(
        (candidate) => candidate.textContent?.trim() === "Save rotation"
      );
      if (!(button instanceof HTMLButtonElement) || button.disabled) return false;
      button.focus({ preventScroll: true });
      button.click();
      return true;
    })()`
  );
  if (!opened) {
    throw new Error(`${route} did not expose a changed rotation to confirm`);
  }
  await wait(80);
  const confirmation = await evaluate<{
    activeLabel: string | null;
    description: string;
    modal: boolean;
    title: string;
    underlyingInert: boolean;
  }>(
    window,
    `(() => {
      const dialog = document.querySelector("[data-command-confirmation]");
      const descriptionId = dialog?.getAttribute("aria-describedby");
      return {
        activeLabel: document.activeElement?.textContent?.trim() ?? null,
        description:
          (descriptionId === null || descriptionId === undefined
            ? null
            : document.getElementById(descriptionId)
          )?.textContent?.replace(/\\s+/g, " ").trim() ?? "",
        modal: dialog?.getAttribute("aria-modal") === "true",
        title: dialog?.querySelector("h2")?.textContent?.trim() ?? "",
        underlyingInert:
          document
            .querySelector(
              "[data-my-team-view], [data-rotation-management-workspace]"
            )
            ?.hasAttribute("inert") === true
      };
    })()`
  );
  if (
    confirmation.activeLabel !== "Keep editing" ||
    !confirmation.modal ||
    !confirmation.underlyingInert ||
    confirmation.title !== "Commit this 200-minute rotation?" ||
    !confirmation.description.includes("regulation minutes") ||
    !confirmation.description.includes("saved rotation")
  ) {
    throw new Error(
      `${route} rotation confirmation contract failed: ${JSON.stringify(confirmation)}`
    );
  }
  await evaluate(
    window,
    `document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`
  );
  await wait(80);
  console.log(
    `verified ${route}: 200-minute consequence confirmation and focus return`
  );
}

async function verifyRecruitingIdentityKeyboard(
  window: BrowserWindow
): Promise<void> {
  const before = await evaluate<string | null>(
    window,
    `(() => {
      const current =
        document.querySelector(
          ".recruiting-prospect-identity[aria-current='true']"
        ) ??
        document.querySelector(".recruiting-prospect-identity");
      if (!(current instanceof HTMLButtonElement)) return null;
      const name =
        current.querySelector(".player-identity__copy strong")?.textContent ??
        null;
      current.focus();
      current.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "ArrowDown" })
      );
      return name;
    })()`
  );
  if (before === null) {
    throw new Error("Could not start recruiting identity verification");
  }
  await wait(80);
  const after = await evaluate<{
    focusedCurrent: boolean;
    inspectorName: string | null;
    name: string | null;
    portraitCount: number;
  }>(
    window,
    `(() => {
      const focused = document.activeElement;
      const name =
        focused?.querySelector(".player-identity__copy strong")?.textContent ??
        null;
      return {
        focusedCurrent:
          focused instanceof HTMLButtonElement &&
          focused.getAttribute("aria-current") === "true",
        inspectorName:
          document.querySelector(
            ".rc-profile .player-identity__copy strong"
          )?.textContent ?? null,
        name,
        portraitCount: document.querySelectorAll(
          ".recruiting-board-table .character-avatar--prospect"
        ).length
      };
    })()`
  );
  if (
    after.name === null ||
    after.name === before ||
    after.inspectorName !== after.name ||
    after.focusedCurrent !== true ||
    after.portraitCount < 8
  ) {
    throw new Error(
      `Recruiting people keyboard contract failed: ${JSON.stringify({
        after,
        before
      })}`
    );
  }
  await verifySelectedIdentityContrast(
    window,
    "recruiting",
    ".recruiting-board-table tr.is-selected .player-identity__copy strong"
  );
  const dossier = await evaluate<{
    closeLabel: string | null;
    inViewport: boolean;
    modal: boolean;
    noOverlap: boolean;
    role: string | null;
    scrollReachable: boolean;
    selectedIndex: number;
  }>(
    window,
    `(() => {
      const inspector = document.querySelector(".rc-dossier");
      const close = inspector?.querySelector(".rc-close");
      const regions = [
        ".rc-profile",
        ".rc-details"
      ].map((selector) => inspector?.querySelector(selector));
      const rects = regions.map((region) => region?.getBoundingClientRect());
      const rect = inspector?.getBoundingClientRect();
      const body = inspector?.querySelector(".rc-details");
      const buttons = [
        ...document.querySelectorAll(".recruiting-prospect-identity")
      ];
      return {
        closeLabel: close?.getAttribute("aria-label") ?? null,
        inViewport:
          rect !== undefined &&
          rect !== null &&
          rect.top >= 0 &&
          rect.left >= 0 &&
          rect.right <= window.innerWidth + 1 &&
          rect.bottom <= window.innerHeight + 1,
        modal: inspector?.getAttribute("aria-modal") === "true",
        noOverlap: rects.every((region, index) =>
          index === 0 ||
          region === undefined ||
          rects[index - 1] === undefined ||
          region.top >= rects[index - 1].bottom - 1
        ),
        role: inspector?.getAttribute("role") ?? null,
        scrollReachable:
          body !== null &&
          body !== undefined &&
          (body.scrollHeight <= body.clientHeight + 1 ||
            ["auto", "scroll"].includes(getComputedStyle(body).overflowY)),
        selectedIndex: buttons.findIndex(
          (button) => button.getAttribute("aria-current") === "true"
        )
      };
    })()`
  );
  if (
    dossier.closeLabel !== "Close prospect dossier" ||
    !dossier.inViewport ||
    dossier.modal ||
    !dossier.noOverlap ||
    dossier.role !== "complementary" ||
    !dossier.scrollReachable ||
    dossier.selectedIndex < 0
  ) {
    throw new Error(
      `Recruiting dossier layout contract failed: ${JSON.stringify(dossier)}`
    );
  }
  await evaluate(window, `document.querySelector(".rc-close")?.click()`);
  await wait(60);
  const dossierClosed = await evaluate<boolean>(
    window,
    `document.querySelector(".rc-dossier") === null`
  );
  if (!dossierClosed) {
    throw new Error("Recruiting dossier close control did not dismiss it");
  }
  await evaluate(
    window,
    `document.querySelectorAll(".recruiting-prospect-identity")[${dossier.selectedIndex}]?.click()`
  );
  await wait(60);
  console.log(
    "verified recruiting people: keyboard selection, readable dossier, close, and reopen"
  );
}

async function verifyRecruitingDecisionFlow(
  window: BrowserWindow
): Promise<void> {
  const hierarchy = await evaluate<{
    budgetOnboarding: boolean;
    classPositions: number;
    dossierHasDeadline: boolean;
    deskCount: number;
    noFinanceDetour: boolean;
    offerDescribed: boolean;
    offerDisabled: boolean;
    offerMessage: string;
    pageWindow: string;
  }>(
    window,
    `(() => {
      const offer = [...document.querySelectorAll("button")].find(
        (button) => button.textContent?.trim() === "Make offer"
      );
      const descriptionId = offer?.getAttribute("aria-describedby");
      const description =
        descriptionId === null || descriptionId === undefined
          ? null
          : document.getElementById(descriptionId);
      const dossier =
        document.querySelector(".rc-dossier")?.textContent ?? "";
      return {
        budgetOnboarding:
          document.querySelector("[data-recruiting-onboarding]") !== null,
        classPositions: document.querySelectorAll(
          ".rc-plan > button"
        ).length,
        dossierHasDeadline:
          dossier.includes("Signs W5") &&
          dossier.includes("Decision priorities") &&
          dossier.includes("Recruiting race") &&
          document.querySelectorAll(".rc-dossier .rc-race .rc-school").length === 3 &&
          document.querySelector(".rc-dossier .rc-school.rc-us")?.textContent.includes(" · You") === true,
        deskCount: document.querySelectorAll(
          ".rc-tabs button"
        ).length,
        noFinanceDetour:
          document.querySelector("[data-recruiting-onboarding]")?.textContent
            ?.includes("Your current board will remain intact") === true,
        offerDescribed: description !== null,
        offerDisabled:
          offer instanceof HTMLButtonElement ? offer.disabled : false,
        offerMessage: description?.textContent?.replace(/\\s+/g, " ").trim() ?? "",
        pageWindow:
          document.querySelector(".recruiting-page-window")?.textContent
            ?.replace(/\\s+/g, " ").trim() ?? ""
      };
    })()`
  );
  if (
    !hierarchy.budgetOnboarding ||
    hierarchy.classPositions !== 5 ||
    !hierarchy.dossierHasDeadline ||
    hierarchy.deskCount !== 6 ||
    !hierarchy.noFinanceDetour ||
    !hierarchy.offerDescribed ||
    !hierarchy.offerDisabled ||
    !hierarchy.offerMessage.includes("Enable the recruiting budget") ||
    !hierarchy.pageWindow.includes("Rows 1–50 of 1,547")
  ) {
    throw new Error(
      `Recruiting decision hierarchy contract failed: ${JSON.stringify(hierarchy)}`
    );
  }

  await clickButtonText(window, "Enable recruiting budget");
  await pollText(window, "Recruiting budget prepared");
  const activated = await evaluate<{
    advanceEnabled: boolean;
    gateRemoved: boolean;
    offerEnabled: boolean;
  }>(
    window,
    `(() => {
      const advance = [...document.querySelectorAll("button")].find(
        (button) => button.textContent?.trim() === "Advance recruiting week"
      );
      const offer = [...document.querySelectorAll("button")].find(
        (button) => button.textContent?.trim() === "Make offer"
      );
      return {
        advanceEnabled:
          advance instanceof HTMLButtonElement && advance.disabled === false,
        gateRemoved:
          document.querySelector("[data-recruiting-onboarding]") === null,
        offerEnabled:
          offer instanceof HTMLButtonElement && offer.disabled === false
      };
    })()`
  );
  if (
    !activated.advanceEnabled ||
    !activated.gateRemoved ||
    !activated.offerEnabled
  ) {
    throw new Error(
      `Recruiting budget activation contract failed: ${JSON.stringify(activated)}`
    );
  }

  await clickButtonText(window, "Load next 50");
  await pollText(window, "The next prospect page was loaded from the save");
  const paging = await evaluate<{
    loaded: string;
    rows: number;
    terminal: boolean;
  }>(
    window,
    `(() => ({
      loaded:
        document.querySelector(".recruiting-page-window")?.textContent
          ?.replace(/\\s+/g, " ").trim() ?? "",
      rows: document.querySelectorAll(".recruiting-board-table tbody tr").length,
      terminal:
        document.querySelector(".recruiting-page-window")?.textContent
          ?.includes("Every prospect is loaded") === true
    }))()`
  );
  if (
    !paging.loaded.includes("Rows 1–100 of 1,547") ||
    paging.rows !== 100 ||
    paging.terminal
  ) {
    throw new Error(
      `Recruiting page-window contract failed: ${JSON.stringify(paging)}`
    );
  }

  await clickButtonText(window, "Advance recruiting week");
  await wait(80);
  const confirmation = await evaluate<{
    activeLabel: string | null;
    description: string;
    modal: boolean;
    title: string;
    underlyingInert: boolean;
  }>(
    window,
    `(() => {
      const dialog = document.querySelector("[data-command-confirmation]");
      const descriptionId = dialog?.getAttribute("aria-describedby");
      return {
        activeLabel: document.activeElement?.textContent?.trim() ?? null,
        description:
          (descriptionId === null || descriptionId === undefined
            ? null
            : document.getElementById(descriptionId)
          )?.textContent?.replace(/\\s+/g, " ").trim() ?? "",
        modal: dialog?.getAttribute("aria-modal") === "true",
        title:
          dialog?.querySelector("h2")?.textContent?.replace(/\\s+/g, " ").trim() ??
          "",
        underlyingInert:
          document.querySelector(".recruiting-workspace")?.hasAttribute("inert") ===
          true
      };
    })()`
  );
  if (
    confirmation.activeLabel !== "Keep current recruiting state" ||
    !confirmation.modal ||
    !confirmation.underlyingInert ||
    confirmation.title !== "Advance the recruiting week?" ||
    !confirmation.description.includes("week 3 to week 4") ||
    !confirmation.description.includes("visits, commitments") ||
    !confirmation.description.includes("every other program") ||
    !confirmation.description.includes("50 unused points expire on Jul 16.")
  ) {
    throw new Error(
      `Recruiting week confirmation contract failed: ${JSON.stringify(confirmation)}`
    );
  }
  await evaluate(
    window,
    `document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`
  );
  await wait(80);
  const restored = await evaluate<boolean>(
    window,
    `(() => {
      const active = document.activeElement;
      return (
        document.querySelector("[data-command-confirmation]") === null &&
        active instanceof HTMLButtonElement &&
        active.textContent?.trim() === "Advance recruiting week"
      );
    })()`
  );
  if (!restored) {
    throw new Error(
      "Recruiting week confirmation did not close and restore focus"
    );
  }
  console.log(
    "verified recruiting decisions: inline budget activation, 1,547-prospect paging, pool deadline, and seven-day week confirmation"
  );
}

async function verifyDevelopmentCoreLoop(
  window: BrowserWindow,
  route: string
): Promise<void> {
  const moved = await evaluate<boolean>(
    window,
    `(() => {
      const current = document.querySelector(
        ".development-player-button[aria-pressed='true']"
      );
      if (!(current instanceof HTMLButtonElement)) return false;
      current.focus({ preventScroll: true });
      current.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "ArrowDown" })
      );
      return true;
    })()`
  );
  if (!moved) {
    throw new Error(`${route} could not start development identity continuity`);
  }
  await wait(80);
  const identity = await evaluate<{
    exactSignals: boolean;
    focused: boolean;
    profileCount: number;
    profileName: string | null;
    rowName: string | null;
    routeActions: boolean;
  }>(
    window,
    `(() => {
      const focused = document.activeElement;
      const row = document.querySelector(
        ".development-player-button[aria-pressed='true']"
      );
      const rowName =
        row?.querySelector(".player-identity__copy strong")?.textContent?.trim() ??
        null;
      const profileName =
        document.querySelector(
          ".development-profile .player-identity__copy strong"
        )?.textContent?.trim() ?? null;
      const profileCount = document.querySelectorAll(
        ".development-workspace .player-identity--profile"
      ).length;
      const text =
        document.querySelector(".development-workspace")?.textContent ?? "";
      if (rowName !== null) globalThis.__cbbCoreLoopSelectedName = rowName;
      return {
        exactSignals:
          text.includes("Game-night status") &&
          text.includes("Eligibility & load") &&
          text.includes("fatigue") &&
          text.includes("workload") &&
          text.includes("active injury"),
        focused: focused === row,
        profileCount,
        profileName,
        rowName,
        routeActions: [...document.querySelectorAll(".page-tabs [role=tab]")].some(
          (button) => button.textContent?.trim() === "Rotation" && !button.disabled
        )
      };
    })()`
  );
  if (
    identity.rowName === null ||
    identity.profileCount !== 1 ||
    identity.profileName !== identity.rowName ||
    !identity.focused ||
    !identity.exactSignals ||
    !identity.routeActions
  ) {
    throw new Error(
      `${route} development continuity contract failed: ${JSON.stringify(identity)}`
    );
  }
  await verifySelectedIdentityContrast(
    window,
    route,
    ".development-player-button[aria-pressed='true'] .player-identity__copy strong"
  );

  await clickButtonText(window, "Run weekly checkpoint");
  await wait(80);
  const confirmation = await evaluate<{
    activeLabel: string | null;
    description: string;
    modal: boolean;
    underlyingInert: boolean;
  }>(
    window,
    `(() => {
      const dialog = document.querySelector("[data-command-confirmation]");
      const descriptionId = dialog?.getAttribute("aria-describedby");
      return {
        activeLabel: document.activeElement?.textContent?.trim() ?? null,
        description:
          (descriptionId === null || descriptionId === undefined
            ? null
            : document.getElementById(descriptionId)
          )?.textContent?.replace(/\\s+/g, " ").trim() ?? "",
        modal: dialog?.getAttribute("aria-modal") === "true",
        underlyingInert:
          document.querySelector(".development-workspace")?.hasAttribute("inert") ===
          true
      };
    })()`
  );
  if (
    confirmation.activeLabel !== "Keep current development state" ||
    !confirmation.modal ||
    !confirmation.underlyingInert ||
    !confirmation.description.includes("Run one week") ||
    !confirmation.description.includes("no rating gain is guaranteed")
  ) {
    throw new Error(
      `${route} development checkpoint confirmation failed: ${JSON.stringify(confirmation)}`
    );
  }
  await evaluate(
    window,
    `document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`
  );
  await wait(80);
  await evaluate(
    window,
    `(() => {
      const workboard = document.querySelector("main.workboard");
      if (workboard instanceof HTMLElement) workboard.scrollTo(0, 0);
      window.scrollTo(0, 0);
      return true;
    })()`
  );
  console.log(
    `verified ${route}: player continuity, exact health signals, and checkpoint confirmation`
  );
}

function createInitialFixturePreload(
  fixture:
    | "authority"
    | "empty"
    | "institutional-incumbent"
    | "institutional-vacancy"
    | "needs-control"
    | "offseason-review"
): string {
  const developmentFixtureSource = JSON.stringify(DEVELOPMENT_PREVIEW_VIEW);
  const authoritySource = `(() => {
    const offseasonReviewFixture = ${
      fixture === "offseason-review" ? "true" : "false"
    };
    const institutionalIncumbentFixture = ${
      fixture === "institutional-incumbent" ? "true" : "false"
    };
    const institutionalVacancyFixture = ${
      fixture === "institutional-vacancy" ? "true" : "false"
    };
    const freezeStaticPayload = (value, path = "payload", depth = 0) => {
      if (
        value === null ||
        typeof value === "string" ||
        typeof value === "boolean"
      ) {
        return value;
      }
      if (typeof value === "number") {
        if (!Number.isFinite(value)) {
          throw new TypeError(path + " contains a non-finite number");
        }
        return value;
      }
      if (depth > 16) {
        throw new TypeError(path + " exceeds the fixture depth limit");
      }
      if (Array.isArray(value)) {
        value.forEach((entry, index) => {
          freezeStaticPayload(entry, path + "[" + index + "]", depth + 1);
        });
        return Object.freeze(value);
      }
      if (
        typeof value !== "object" ||
        Object.getPrototypeOf(value) !== Object.prototype
      ) {
        throw new TypeError(path + " is not static plain data");
      }
      for (const [key, entry] of Object.entries(value)) {
        if (
          key === "__proto__" ||
          key === "constructor" ||
          key === "prototype"
        ) {
          throw new TypeError(path + " contains a prohibited key");
        }
        freezeStaticPayload(entry, path + "." + key, depth + 1);
      }
      return Object.freeze(value);
    };
    const digestA = "a".repeat(64);
    const digestB = "b".repeat(64);
    const program = {
      id: "prg_00000144",
      displayName: "Quartz Falls University",
      shortName: "Quartz Falls",
      locationName: "Quartz Falls",
      nickname: "Comets",
      primaryColor: "#4D161A",
      secondaryColor: "#F9ECFA",
      conferenceId: "conf_00000001",
      conferenceName: "Summit Coast",
      arenaId: "arena_00000144",
      arenaName: "Comet Fieldhouse",
      arenaLocation: "Quartz Falls, Oregon",
      arenaCapacity: 9400,
      rosterCount: 7,
      prestige: 82
    };
    const opponentProgram = {
      id: "prg_00000215",
      displayName: "Dawn Bend University",
      shortName: "Dawn Bend",
      locationName: "Dawn Bend",
      nickname: "Pilots",
      primaryColor: "#633138",
      secondaryColor: "#F4ECE2",
      conferenceId: "conf_00000001",
      conferenceName: "Summit Coast",
      arenaId: "arena_00000215",
      arenaName: "Dawn Bend Pavilion",
      arenaLocation: "Dawn Bend, Idaho",
      arenaCapacity: 10200,
      rosterCount: 7,
      prestige: 76
    };
    const summary = {
      saveId: "save-visual-authority",
      seed: "20260729",
      worldRevision: 8,
      basketballRevision: 5,
      seasonRevision: 3,
      seasonId: "season-2026",
      seasonYear: 2026,
      day: offseasonReviewFixture ? 350 : 48,
      phase: offseasonReviewFixture ? "seasonArchive" : "conference",
      rulesHash: digestA,
      authoritativeDigest: digestB,
      programCount: 364,
      defaultProgramId: program.id,
      control: {
        configured: true,
        mode: "program",
        programId: program.id
      }
    };
    const developmentSource = ${developmentFixtureSource};
    const developmentRosterIdentities = ${JSON.stringify(developmentRosterIdentities)};
    const development = {
      ...developmentSource,
      seasonId: summary.seasonId,
      programId: program.id,
      players: developmentSource.players
        .slice(0, developmentRosterIdentities.length)
        .map((player, index) => {
          const [
            playerId,
            firstName,
            lastName,
            primaryPosition,
            classYear,
            overall
          ] = developmentRosterIdentities[index];
          return {
            ...player,
            playerId,
            firstName,
            lastName,
            primaryPosition,
            classYear,
            overall,
            availability:
              index === 3
                ? {
                    shortTermFatigue: 610,
                    longTermWorkload: 680,
                    injury: {
                      bodyArea: "left ankle",
                      severity: 360,
                      daysRemaining: 5,
                      medicalConfidence: 820,
                      recurrenceRisk: 210,
                      playingThrough: false
                    },
                    available: false
                  }
                : {
                    ...player.availability,
                    shortTermFatigue:
                      index === 1 ? 470 : player.availability.shortTermFatigue
                  }
          };
        })
    };
    const playerStatisticsPlayers = development.players.map((player, index) => {
      const games = 28 - index;
      const fieldGoalsAttempted = 310 - index * 19;
      const threePointersAttempted = 118 - index * 8;
      const freeThrowsAttempted = 96 - index * 6;
      return {
        assists: 148 - index * 11,
        blocks: 18 + index * 4,
        fieldGoalsAttempted,
        fieldGoalsMade: Math.round(fieldGoalsAttempted * (0.51 - index * 0.012)),
        freeThrowsAttempted,
        freeThrowsMade: Math.round(freeThrowsAttempted * (0.82 - index * 0.01)),
        games,
        minutes: games * (31 - index),
        playerId: player.playerId,
        playerName: player.firstName + " " + player.lastName,
        points: 486 - index * 38,
        position: ["PG", "PG", "C", "SG", "SF", "PF", "PG"][index],
        program: {
          displayName: program.displayName,
          programId: program.id,
          shortName: program.shortName
        },
        rebounds: 172 + index * 13,
        steals: 42 - index * 3,
        threePointersAttempted,
        threePointersMade: Math.round(threePointersAttempted * (0.39 - index * 0.009)),
        turnovers: 64 - index * 4
      };
    });
    const dashboard = {
      summary,
      program,
      wins: 22,
      losses: 6,
      conferenceWins: 13,
      conferenceLosses: 3,
      rank: 9,
      recentGames: [
        {
          gameId: "game-visual-1",
          day: 45,
          opponentProgramId: opponentProgram.id,
          opponentName: opponentProgram.shortName,
          venue: "away",
          status: "final",
          teamScore: 76,
          opponentScore: 69
        }
      ],
      upcomingGames: offseasonReviewFixture
        ? []
        : [
            {
              gameId: "game-visual-2",
              day: 51,
              opponentProgramId: "prg_00000215",
              opponentName: "Dawn Bend",
              venue: "away",
              status: "scheduled"
            }
          ],
      ...(offseasonReviewFixture
        ? {}
        : {
            nextGame: {
              gameId: "game-visual-2",
              day: 51,
              opponentProgramId: "prg_00000215",
              opponentName: "Dawn Bend",
              venue: "away",
              status: "scheduled"
            },
            advanceBlockedByGameId: "game-visual-2"
          })
    };
    const offseasonReview = {
      seasonId: summary.seasonId,
      seasonYear: summary.seasonYear,
      nationalChampionProgramId: program.id,
      secondaryChampionProgramId: opponentProgram.id,
      postseasonGamesSimulated: 132,
      domainRefs: {
        recruiting: { revision: 7, digest: digestA },
        economy: null,
        development: { revision: 9, digest: digestB },
        careers: null,
        programs: { revision: 6, digest: digestA }
      },
      readyToCommit: true
    };
    const leaguePrograms = Array.from({ length: 25 }, (_, index) =>
      index === 0
        ? program
        : index === 1
          ? opponentProgram
        : {
            id: "prg_visual_" + String(index + 1).padStart(2, "0"),
            displayName: "Summit Coast " + String(index + 1).padStart(2, "0"),
            shortName: "Summit " + String(index + 1).padStart(2, "0"),
            locationName: "Summit Coast",
            primaryColor: index % 2 === 0 ? "#2F789D" : "#A64332",
            secondaryColor: "#F4ECE2",
            conferenceId: "conf_00000001",
            conferenceName: "Summit Coast",
            arenaId: "arena_visual_" + String(index + 1).padStart(2, "0"),
            arenaName: "Summit Pavilion",
            arenaLocation: "Summit Coast",
            arenaCapacity: 9000 + index * 200,
            rosterCount: 15
          }
    );
    const leagueStandings = leaguePrograms.map((team, index) => ({
      seed: index + 1,
      programId: team.id,
      wins: Math.max(5, 22 - index),
      losses: 6 + index,
      conferenceWins: Math.max(2, 13 - Math.floor(index / 2)),
      conferenceLosses: 3 + Math.floor(index / 2),
      pointsFor: 2100 - index * 19,
      pointsAgainst: 1760 + index * 16
    }));
    const leaguePoll = leagueStandings.map((standing, index) => ({
      rank: index + 1,
      programId: standing.programId,
      scoreBasisPoints: 40000 - index * 850
    }));
    const league = {
      summary,
      asOfDay: summary.day,
      conferences: [
        {
          conferenceId: "conf_00000001",
          conferenceName: "Summit Coast",
          conferenceShortName: "SUM",
          entries: leagueStandings
        }
      ],
      polls: {
        media: leaguePoll,
        coaches: leaguePoll,
        analytics: leaguePoll,
        tournamentResume: leaguePoll
      }
    };
    const leagueMemoryEvents = Array.from({ length: 24 }, (_, index) => {
      const homeIndex = index === 0 ? 0 : (index * 2 + 3) % leaguePrograms.length;
      let awayIndex = (homeIndex + 1 + (index % 5)) % leaguePrograms.length;
      if (awayIndex === homeIndex) {
        awayIndex = (awayIndex + 1) % leaguePrograms.length;
      }
      const home = index === 0 ? opponentProgram : leaguePrograms[homeIndex];
      const away = index === 0 ? program : leaguePrograms[awayIndex];
      const sourceId = index === 0 ? "game-visual-1" : "game-score-visual-" + String(index + 1).padStart(2, "0");
      return {
        eventId: "lm-score-visual-" + String(index + 1).padStart(2, "0"),
        kind: "final",
        seasonId: summary.seasonId,
        seasonYear: summary.seasonYear,
        day: index === 0 ? 45 : 36 + (index % 13),
        sourceId,
        primaryProgramId: home.id,
        secondaryProgramId: away.id,
        homeScore: index === 0 ? 69 : 64 + ((index * 7 + homeIndex) % 24),
        awayScore: index === 0 ? 76 : 59 + ((index * 9 + awayIndex) % 27),
        poll: null,
        rank: null,
        scoreBasisPoints: null,
        programEvent: null,
        explanations: [],
        sourceDigest: digestA
      };
    });
    const leagueMemoryAuthority = {
      schemaVersion: 1,
      revision: 3,
      authoritativeDigest: digestB,
      currentSeasonId: summary.seasonId,
      currentSeasonYear: summary.seasonYear,
      sourceSeasonRevision: summary.seasonRevision,
      sourceSeasonDigest: digestA,
      seasons: [
        {
          seasonId: summary.seasonId,
          seasonYear: summary.seasonYear,
          totalEventCount: leagueMemoryEvents.length,
          unreadEventCount: 0,
          finalCount: leagueMemoryEvents.length,
          rankingCount: 0,
          programCount: 0
        }
      ]
    };
    const historyIndex = {
      seasons: [
        {
          seasonId: summary.seasonId,
          seasonYear: summary.seasonYear,
          status: "current",
          controlledProgram: {
            programId: program.id,
            wins: dashboard.wins,
            losses: dashboard.losses
          }
        },
        {
          seasonId: "season-2025",
          seasonYear: 2025,
          status: "archived",
          championProgramId: opponentProgram.id,
          secondaryChampionProgramId: leaguePrograms[2].id,
          controlledProgram: {
            programId: program.id,
            wins: 27,
            losses: 8,
            conferenceWins: 15,
            conferenceLosses: 3
          },
          postseasonGames: 67
        }
      ]
    };
    const archivedSeason = {
      seasonId: "season-2025",
      seasonYear: 2025,
      championProgramId: opponentProgram.id,
      secondaryChampionProgramId: leaguePrograms[2].id,
      controlledProgram: {
        programId: program.id,
        wins: 27,
        losses: 8,
        conferenceWins: 15,
        conferenceLosses: 3
      },
      games: [
        {
          id: "archive-final-2025",
          opponentProgramId: leaguePrograms[3].id,
          neutralSite: true,
          status: "final",
          teamScore: 76,
          opponentScore: 70,
          result: "win",
          phase: "National postseason",
          roundLabel: "Sweet 16"
        }
      ],
      awards: [
        {
          awardId: "award-national-coach-2025",
          kind: "coachOfYear",
          place: 1,
          winner: {
            entityType: "coach",
            entityId: "coach-visual-rivera",
            displayName: "Robin Hayes"
          },
          voteScore: 884
        },
        {
          awardId: "award-national-player-2025",
          kind: "nationalPlayerOfYear",
          place: 1,
          winner: {
            entityType: "player",
            entityId: "ply_00000001",
            displayName: "Marcus Cole"
          },
          voteScore: 932
        },
        {
          awardId: "award-national-defender-2025",
          kind: "defensivePlayerOfYear",
          place: 1,
          winner: {
            entityType: "player",
            entityId: "ply_00000003",
            displayName: "Jalen Okafor"
          },
          voteScore: 816
        },
        {
          awardId: "award-all-america-first-2025",
          kind: "allAmericaFirstTeam",
          place: 2,
          winner: {
            entityType: "player",
            entityId: "ply_00000005",
            displayName: "DeShawn Price"
          },
          voteScore: 768
        }
      ],
      records: [
        {
          recordId: "record-national-season-wins",
          category: "Season wins",
          scope: "national",
          holder: {
            entityType: "program",
            entityId: opponentProgram.id,
            displayName: opponentProgram.displayName
          },
          value: 35,
          higherIsBetter: true
        },
        {
          recordId: "record-national-single-game-points",
          category: "Single game points",
          scope: "singleGame",
          holder: {
            entityType: "player",
            entityId: "ply_00000001",
            displayName: "Marcus Cole"
          },
          value: 49,
          higherIsBetter: true
        },
        {
          recordId: "record-program-career-rebounds",
          category: "Career rebounds",
          scope: "program",
          holder: {
            entityType: "player",
            entityId: "ply_00000003",
            displayName: "Jalen Okafor"
          },
          value: 1248,
          higherIsBetter: true
        },
        {
          recordId: "record-national-fewest-turnovers",
          category: "Season turnovers",
          scope: "national",
          holder: {
            entityType: "program",
            entityId: program.id,
            displayName: program.displayName
          },
          value: 221,
          higherIsBetter: false
        }
      ]
    };
    const roster = {
      summary,
      program,
      basketballRevision: 5,
      regulationMinutes: 200,
      players: [
        {
          id: "ply_00000001",
          firstName: "Marcus",
          lastName: "Cole",
          jerseyNumber: "03",
          primaryPosition: "pointGuard",
          secondaryPositions: ["shootingGuard"],
          classYear: "senior",
          heightInches: 74,
          weightPounds: 188,
          overall: 85,
          eligibility: "eligible",
          availability: "available",
          canCompete: true
        },
        {
          id: "ply_00000002",
          firstName: "Tariq",
          lastName: "Benton",
          jerseyNumber: "12",
          primaryPosition: "pointGuard",
          secondaryPositions: ["shootingGuard"],
          classYear: "junior",
          heightInches: 77,
          weightPounds: 204,
          overall: 82,
          eligibility: "eligible",
          availability: "limited",
          canCompete: true
        },
        {
          id: "ply_00000003",
          firstName: "Jalen",
          lastName: "Okafor",
          jerseyNumber: "24",
          primaryPosition: "center",
          secondaryPositions: ["powerForward"],
          classYear: "sophomore",
          heightInches: 82,
          weightPounds: 236,
          overall: 83,
          eligibility: "eligible",
          availability: "available",
          canCompete: true
        },
        {
          id: "ply_00000004",
          firstName: "Amir",
          lastName: "Bell",
          jerseyNumber: "05",
          primaryPosition: "shootingGuard",
          secondaryPositions: ["smallForward"],
          classYear: "sophomore",
          heightInches: 76,
          weightPounds: 198,
          overall: 79,
          eligibility: "eligible",
          availability: "limited",
          canCompete: true
        },
        {
          id: "ply_00000005",
          firstName: "DeShawn",
          lastName: "Price",
          jerseyNumber: "21",
          primaryPosition: "smallForward",
          secondaryPositions: ["powerForward"],
          classYear: "senior",
          heightInches: 79,
          weightPounds: 218,
          overall: 81,
          eligibility: "eligible",
          availability: "available",
          canCompete: true
        },
        {
          id: "ply_00000006",
          firstName: "Malik",
          lastName: "Reed",
          jerseyNumber: "32",
          primaryPosition: "powerForward",
          secondaryPositions: ["center"],
          classYear: "junior",
          heightInches: 81,
          weightPounds: 229,
          overall: 80,
          eligibility: "eligible",
          availability: "available",
          canCompete: true
        },
        {
          id: "ply_00000007",
          firstName: "Theo",
          lastName: "Vaughn",
          jerseyNumber: "44",
          primaryPosition: "pointGuard",
          secondaryPositions: ["shootingGuard"],
          classYear: "freshman",
          heightInches: 73,
          weightPounds: 183,
          overall: 74,
          eligibility: "eligible",
          availability: "available",
          canCompete: true
        }
      ],
      assignments: [
        {
          playerId: "ply_00000001",
          totalMinutes: 30,
          positionMinutes: [{ position: "pointGuard", minutes: 30 }]
        },
        {
          playerId: "ply_00000002",
          totalMinutes: 20,
          positionMinutes: [
            { position: "pointGuard", minutes: 10 },
            { position: "shootingGuard", minutes: 10 }
          ]
        },
        {
          playerId: "ply_00000004",
          totalMinutes: 30,
          positionMinutes: [{ position: "shootingGuard", minutes: 30 }]
        },
        {
          playerId: "ply_00000005",
          totalMinutes: 40,
          positionMinutes: [{ position: "smallForward", minutes: 40 }]
        },
        {
          playerId: "ply_00000006",
          totalMinutes: 40,
          positionMinutes: [{ position: "powerForward", minutes: 40 }]
        },
        {
          playerId: "ply_00000003",
          totalMinutes: 40,
          positionMinutes: [{ position: "center", minutes: 40 }]
        }
      ]
    };
    const liveStrategy = {
      pace: "balanced",
      offense: "motion",
      defense: "standardMan",
      threePointEmphasis: 52,
      rimPressure: 58,
      defensivePressure: 46
    };
    const seasonGamePlan = {
      seasonId: summary.seasonId,
      seasonYear: summary.seasonYear,
      programId: program.id,
      gameId: null,
      revision: 4,
      persisted: true,
      strategySource: "season-default",
      strategy: {
        pace: "balanced",
        offense: "motion",
        defense: "packLine",
        threePointEmphasis: 58,
        rimPressure: 67,
        defensivePressure: 54
      }
    };
    const gamePlan = {
      ...seasonGamePlan,
      gameId: "game-visual-2",
      persisted: true,
      strategySource: "game-override"
    };
    const opponentPlayers = [
      ["ply_dawn_01", "Isaiah Bell", "02"],
      ["ply_dawn_02", "Nolan Price", "05"],
      ["ply_dawn_03", "Devin Cross", "11"],
      ["ply_dawn_04", "Omar Willis", "23"],
      ["ply_dawn_05", "Grant Silva", "35"],
      ["ply_dawn_06", "Andre Webb", "04"],
      ["ply_dawn_07", "Micah Boone", "14"]
    ];
    const livePlayers = [
      ...opponentPlayers.map(([playerId, displayName, jerseyNumber], index) => ({
        playerId,
        programId: opponentProgram.id,
        displayName,
        jerseyNumber,
        fatigue: 26 + index * 4,
        personalFouls: index % 3,
        onFloor: index < 5
      })),
      ...roster.players.map((player, index) => ({
        playerId: player.id,
        programId: program.id,
        displayName: player.firstName + " " + player.lastName,
        jerseyNumber: player.jerseyNumber,
        fatigue: [34, 42, 29, 61, 47, 18, 12][index],
        personalFouls: index % 4,
        onFloor: index < 5
      }))
    ];
    const liveSession = {
      sessionId: "live_visual_0001",
      mode: "liveCoach",
      status: "awaitingCommand",
      snapshotDigest: digestA,
      revealedEventCount: 3,
      checkpoint: { kind: "afterPossession", possessionId: 52 },
      game: {
        gameId: "game-visual-2",
        seasonId: summary.seasonId,
        seasonYear: summary.seasonYear,
        day: 51,
        arenaName: opponentProgram.arenaName,
        home: opponentProgram,
        away: program
      },
      controlledProgramId: program.id,
      period: 2,
      gameClockSeconds: 698,
      shotClockSeconds: 24,
      possessionTeamId: opponentProgram.id,
      home: {
        programId: opponentProgram.id,
        points: 39,
        possessions: 51,
        currentPeriodFouls: 4,
        lineup: opponentPlayers.slice(0, 5).map(([playerId]) => playerId),
        strategy: liveStrategy
      },
      away: {
        programId: program.id,
        points: 42,
        possessions: 52,
        currentPeriodFouls: 5,
        lineup: roster.players.slice(0, 5).map((player) => player.id),
        strategy: liveStrategy
      },
      players: livePlayers,
      commandCount: 0,
      persisted: false
    };
    const liveEvents = [
      {
        sequence: 101,
        period: 2,
        gameClockSeconds: 724,
        kind: "shot",
        description: "Marcus Cole makes a pull-up jumper.",
        teamId: program.id,
        playerId: "ply_00000001",
        points: 2,
        made: true,
        xTenths: 118,
        yTenths: 204
      },
      {
        sequence: 102,
        period: 2,
        gameClockSeconds: 706,
        kind: "rebound",
        description: "Grant Silva secures the defensive rebound.",
        teamId: opponentProgram.id,
        playerId: "ply_dawn_05"
      },
      {
        sequence: 103,
        period: 2,
        gameClockSeconds: 698,
        kind: "possession",
        description: "Dawn Bend calls timeout before possession 52.",
        teamId: opponentProgram.id
      }
    ];
    const liveBoxScore = (players, pointBase) =>
      players.map((player, index) => ({
        playerId: player.playerId,
        displayName: player.displayName,
        minutesSeconds: Math.max(480, 1860 - index * 150),
        points: Math.max(2, pointBase - index * 2),
        fieldGoalsMade: Math.max(1, 7 - index),
        fieldGoalsAttempted: Math.max(2, 13 - index),
        threePointersMade: index % 3,
        threePointersAttempted: 2 + (index % 3),
        freeThrowsMade: 1 + (index % 2),
        freeThrowsAttempted: 2 + (index % 2),
        offensiveRebounds: index % 3,
        defensiveRebounds: 2 + (index % 4),
        assists: 1 + (index % 5),
        turnovers: index % 3,
        personalFouls: index % 4,
        finalFatigue: Math.min(96, 62 + index * 4),
        effectiveFieldGoalPermille: 520 + index * 6,
        trueShootingPermille: 555 + index * 5,
        assistTurnoverRatioMilli: 1100 + index * 180,
        plusMinus: pointBase === 18 ? 7 - index * 2 : -7 + index * 2
      }));
    const gameAnalytics = {
      game: liveSession.game,
      gameDigest: digestA,
      packageDigest: digestB,
      overtimePeriods: 0,
      home: {
        programId: opponentProgram.id,
        points: 69,
        possessions: 68,
        teamFouls: [8, 9],
        offensiveRatingMilli: 101470,
        defensiveRatingMilli: 111760,
        netRatingMilli: -10290,
        effectiveFieldGoalPermille: 492,
        trueShootingPermille: 531,
        turnoverRatePermille: 162,
        offensiveReboundRatePermille: 278,
        freeThrowRatePermille: 265,
        assistRatePermille: 574,
        players: liveBoxScore(
          livePlayers.filter(
            (player) => player.programId === opponentProgram.id
          ),
          16
        )
      },
      away: {
        programId: program.id,
        points: 76,
        possessions: 68,
        teamFouls: [7, 8],
        offensiveRatingMilli: 111760,
        defensiveRatingMilli: 101470,
        netRatingMilli: 10290,
        effectiveFieldGoalPermille: 548,
        trueShootingPermille: 586,
        turnoverRatePermille: 132,
        offensiveReboundRatePermille: 314,
        freeThrowRatePermille: 294,
        assistRatePermille: 618,
        players: liveBoxScore(
          livePlayers.filter((player) => player.programId === program.id),
          18
        )
      },
      shotChart: Array.from({ length: 16 }, (_, index) => {
        const teamId = index % 2 === 0 ? program.id : opponentProgram.id;
        const teamPlayers = livePlayers.filter(
          (player) => player.programId === teamId
        );
        return {
          eventSequence: 180 + index,
          possessionId: 60 + index,
          teamId,
          playerId: teamPlayers[index % teamPlayers.length].playerId,
          action: index % 3 === 0 ? "threePoint" : "jumpShot",
          zone:
            index % 3 === 0
              ? "threePoint"
              : index % 3 === 1
                ? "midrange"
                : "rim",
          xTenths: -210 + ((index * 67) % 420),
          yTenths: 36 + ((index * 83) % 390),
          made: index % 3 !== 1,
          points: index % 3 === 0 ? 3 : 2,
          lineup: teamPlayers.slice(0, 5).map((player) => player.playerId)
        };
      }),
      lineupStatistics: [
        {
          teamId: opponentProgram.id,
          playerIds: opponentPlayers
            .slice(0, 5)
            .map(([playerId]) => playerId),
          seconds: 812,
          offensivePossessions: 27,
          defensivePossessions: 28,
          pointsFor: 31,
          pointsAgainst: 34,
          fieldGoalsAttempted: 24,
          fieldGoalsMade: 11
        },
        {
          teamId: program.id,
          playerIds: roster.players
            .slice(0, 5)
            .map((player) => player.id),
          seconds: 845,
          offensivePossessions: 29,
          defensivePossessions: 28,
          pointsFor: 36,
          pointsAgainst: 30,
          fieldGoalsAttempted: 25,
          fieldGoalsMade: 13
        }
      ],
      playByPlay: [
        {
          eventSequence: 196,
          period: 2,
          gameClockSeconds: 0,
          description: "Quartz Falls closes out a 76–69 road win."
        },
        {
          eventSequence: 195,
          period: 2,
          gameClockSeconds: 18,
          description: "Marcus Cole makes both free throws."
        },
        {
          eventSequence: 194,
          period: 2,
          gameClockSeconds: 31,
          description: "Dawn Bend misses a contested three-point attempt."
        },
        {
          eventSequence: 193,
          period: 2,
          gameClockSeconds: 54,
          description: "Theo Vaughn secures the defensive rebound."
        },
        {
          eventSequence: 192,
          period: 2,
          gameClockSeconds: 78,
          description: "Quartz Falls forces a late shot-clock turnover."
        },
        {
          eventSequence: 191,
          period: 2,
          gameClockSeconds: 104,
          description: "Grant Silva cuts the lead with a finish at the rim."
        }
      ],
      playByPlayOffset: 0,
      playByPlayTotal: 6,
      recap: {
        winnerId: program.id,
        homeScore: 69,
        awayScore: 76,
        overtimePeriods: 0,
        leadChanges: 9,
        largestHomeLead: 8,
        largestAwayLead: 11,
        topScorerId: roster.players[0].id,
        topScorerName:
          roster.players[0].firstName + " " + roster.players[0].lastName,
        topScorerPoints: 18
      },
      persistedSeasonRevision: 4
    };
    const recruitingPools = [
      "high-school",
      "transfer-portal",
      "junior-college",
      "international"
    ];
    const recruitingFirstNames = [
      "Caleb",
      "Malik",
      "Jace",
      "Eli",
      "Trey",
      "Calvin",
      "Noah",
      "Andres",
      "Darius",
      "Marcus",
      "Luca",
      "Jordan"
    ];
    const recruitingLastNames = [
      "Rivers",
      "Townsend",
      "Holloway",
      "Mercer",
      "Nolan",
      "Redd",
      "Serrano",
      "Reyes",
      "Ellison",
      "Cole",
      "Wynn",
      "Fields"
    ];
    const recruitingPositions = ["SF", "PG", "C", "SG", "PF"];
    const recruitingProspects = Array.from(
      { length: 1547 },
      (_, index) => ({
        playerId: "ply_rfixture" + String(index).padStart(8, "0"),
        firstName: recruitingFirstNames[index % recruitingFirstNames.length],
        lastName:
          recruitingLastNames[(index * 5) % recruitingLastNames.length],
        position: recruitingPositions[index % recruitingPositions.length],
        pool: recruitingPools[index % recruitingPools.length],
        originRegion:
          ["Pacific", "Atlantic", "Midwest", "International"][index % 4],
        heightInches: 74 + (index % 8),
        weightPounds: 175 + (index % 12) * 6,
        classLabel: "2027",
        archetype: [
          "3-and-D wing",
          "Table-setting creator",
          "Rim protector",
          "Movement shooter"
        ][index % 4],
        nationalRank: index + 1,
        positionRank: 3 + index,
        stars: index < 3 ? 4 : 3,
        publicGrade: 770 - (index % 30) * 8,
        marketCents: 21_000_000 - (index % 30) * 600_000,
        minimumCents: 10_500_000 - (index % 30) * 300_000,
        overallLow: 580 + (index % 30) * 4,
        overallHigh: 760 + (index % 30) * 4,
        overallEstimate: 670 + (index % 30) * 4,
        scoutingConfidence: 28 + (index % 18) * 4,
        scoutingUncertainty: 180,
        onBoard: index < 9,
        priority:
          index === 0 ? "must-have" : index < 4 ? "priority" : "watch",
        attentionThisWeek: index < 5 ? 14 - index * 2 : 0,
        totalAttention: index < 5 ? 34 + index * 8 : 0,
        interestScore: 880 - (index % 3) * 80,
        standing: 1 + (index % 3),
        topSchools: [
          {
            programId: program.id,
            programName: program.shortName,
            score: 880 - (index % 3) * 80
          },
          {
            programId: "prg_00000314",
            programName: "Northstar Mesa",
            score: 820
          },
          {
            programId: "prg_00000215",
            programName: "Dawn Bend",
            score: 760
          }
        ].sort((a, b) => b.score - a.score),
        priorityFits: [670, 760, 820],
        scouted: true,
        topPriorities: ["Playing time", "Winning", "Development"],
        commitmentStatus:
          index === 2
            ? "Top group"
            : index === 4
              ? "Firm verbal"
              : "Open",
        scheduledVisits:
          index === 0
            ? [
                {
                  visitId: "visit-campus-1",
                  week: 4,
                  status: "scheduled"
                }
              ]
            : [],
        completedVisits: []
      })
    );
    let recruitingBudgetReady = false;
    const recruitingResult = (request) => {
      const pageStart = request.cursor === undefined ? 0 : recruitingProspects.findIndex((player) => player.playerId === request.cursor) + 1;
      return {
        contractVersion: 1,
        requestId: request.requestId,
        status: recruitingBudgetReady ? "loaded" : "blocked",
        idempotentReplay: false,
        board: {
          revision: 7,
          digest: digestA,
          checkpointDigest: digestB,
          ...(recruitingBudgetReady
            ? { economyRevision: 14, economyDigest: digestA }
            : {}),
          week: 3,
          day: 48,
          weekPlan: { resetDay: 52, open: true, visitsDue: 0, finalOffers: 0 },
          seasonYear: 2026,
          phase: "offseason",
          program: {
            id: program.id,
            name: program.displayName,
            shortName: program.shortName,
            primaryColor: program.primaryColor,
            secondaryColor: program.secondaryColor
          },
          weeklyAttentionBudget: 100,
          attentionUsed: 50,
          attentionRemaining: 50,
          visitsRemaining: 5,
          availableCents: 32500000, reservedCents: 0, vacancies: 4,
          totalProspectCount: 1547,
          pageLimit: 50,
          ...(pageStart + 50 < recruitingProspects.length
            ? { nextCursor: recruitingProspects[pageStart + 49].playerId }
            : {}),
          prospects: recruitingProspects.slice(pageStart, pageStart + 50)
        },
        ...(recruitingBudgetReady
          ? {}
          : {
              blocker: {
                code: "economy-ledger-required",
                message:
                  "Offers and NIL terms remain locked until the economy ledger is integrated."
              }
            })
      };
    };
    const agreements = [
      {
        buyout: { basis_points: 5000, clause: "remaining-percent" },
        coach_change_clause: {
          basis_points: 2500,
          clause: "set-percent-if-named-coach-leaves",
          coach_id: "coach-visual-rivera"
        },
        guaranteed: true,
        history: [],
        id: "agreement-visual-1",
        liability_suspended_on_transfer: 0,
        paid_year_indices: [],
        player_id: "ply_00000001",
        program_id: program.id,
        schema_version: 1,
        start_season: 2026,
        status: "active",
        terms: {
          institutional_annual: [85000000, 85000000],
          collective_annual: [45000000, 45000000]
        }
      },
      {
        buyout: { clause: "none" },
        coach_change_clause: { clause: "none" },
        guaranteed: true,
        history: [],
        id: "agreement-visual-2",
        liability_suspended_on_transfer: 0,
        paid_year_indices: [],
        player_id: "ply_00000002",
        program_id: program.id,
        schema_version: 1,
        start_season: 2026,
        status: "active",
        terms: {
          institutional_annual: [60000000],
          collective_annual: [30000000]
        }
      },
      {
        buyout: { amount: 30000000, clause: "fixed" },
        coach_change_clause: { clause: "none" },
        guaranteed: false,
        history: [],
        id: "agreement-visual-3",
        liability_suspended_on_transfer: 0,
        paid_year_indices: [],
        player_id: "ply_00000003",
        program_id: program.id,
        schema_version: 1,
        start_season: 2026,
        status: "active",
        terms: {
          institutional_annual: [40000000],
          collective_annual: [25000000]
        }
      }
    ];
    const economy = {
      programId: program.id,
      currentSeason: 2026,
      revision: 14,
      digest: digestA,
      checkpointDigest: digestB,
      checkpointSequence: 9,
      cash: {
        institutional: 420000000,
        collective: 185000000,
        operating: 76000000
      },
      liabilities: {
        institutional: 160000000,
        collective: 85000000,
        operating: 0
      },
      budgets: [
        {
          season: 2026,
          institutional_allocation: 325000000,
          collective_allocation: 175000000,
          recruiting_reserve: 75000000,
          retention_reserve: 85000000
        }
      ],
      agreements,
      capCharges: [
        {
          agreement_id: agreements[0].id,
          amount: 130000000,
          explanation: "Guaranteed first-year player obligation.",
          id: "cap-1",
          kind: "agreement-guarantee",
          locked: true,
          season: 2026,
          source: "institutional"
        },
        {
          agreement_id: agreements[1].id,
          amount: 90000000,
          explanation: "Guaranteed first-year player obligation.",
          id: "cap-2",
          kind: "agreement-guarantee",
          locked: true,
          season: 2026,
          source: "institutional"
        },
        {
          agreement_id: agreements[2].id,
          amount: 65000000,
          explanation: "Current player obligation.",
          id: "cap-3",
          kind: "agreement-guarantee",
          locked: false,
          season: 2026,
          source: "collective"
        }
      ],
      endorsementMarket: {
        base_annual_potential: 510000000,
        current_annual_potential: 645000000,
        history: [],
        schema_version: 1,
        signed_deals: {
          "deal-visual-1": {
            annual_value: 115000000,
            category: "social-content",
            id: "deal-visual-1",
            player_id: "ply_00000001",
            portability: "program-market-dependent",
            schema_version: 1,
            signed: true,
            term_years: 2
          },
          "deal-visual-2": {
            annual_value: 72000000,
            category: "local-advertising",
            id: "deal-visual-2",
            player_id: "ply_00000002",
            portability: "portable-national",
            schema_version: 1,
            signed: true,
            term_years: 1
          }
        },
        drivers: {
          fan_engagement: 78,
          exposure: 74,
          recent_success: 81,
          marketing_quality: 69,
          reputation: 76,
          star_power: 83
        }
      },
      recentLedgerEntries: [
        {
          event_key: "agreement:agreement-visual-1",
          id: "ledger-1",
          narrative: "Recorded the first-year player obligation.",
          postings: [
            {
              account_id: "institutional-liability",
              amount: 85000000,
              side: "debit"
            },
            {
              account_id: "institutional-cash",
              amount: 85000000,
              side: "credit"
            }
          ],
          season: 2026
        }
      ]
    };
    const programsQuote = {
      schema_version: 1,
      source_quote_id: "quote-facility-2026",
      source_revision: 14,
      source_state_digest: digestA,
      payload_hash: digestB,
      amount: 350000000,
      purpose: "Expand the development analytics center",
      valid_through_day: 118
    };
    const programsContract = {
      schema_version: 1,
      id: "contract-visual-2026",
      coach_id: "coach-visual-rivera",
      program_id: program.id,
      start_season: 2026,
      term_years: 5,
      annual_salary_quote: 240000000,
      buyout_quote: 600000000,
      baseline_job_security: 680,
      expectations: [
        {
          metric: "wins",
          target: 24,
          promise_weight: 600,
          explanation: "Win at least 24 games during the 2026 season."
        },
        {
          metric: "postseason-round",
          target: 3,
          promise_weight: 700,
          explanation: "Reach the third national postseason round."
        }
      ],
      resource_commitments: [programsQuote],
      status: "active"
    };
    const programs = {
      revision: 14,
      digest: digestA,
      orchestrationRefsHash: digestB,
      checkpointDigest: digestA,
      checkpointSequence: 9,
      season: summary.seasonYear,
      day: summary.day,
      mode: "program",
      controlledProgram: {
        schema_version: 1,
        id: program.id,
        region: "Pacific Northwest",
        preferred_style: "Motion offense",
        head_coach_id: "coach-visual-rivera",
        active_contract_id: programsContract.id,
        reputation: {
          historical_prestige: 735,
          momentum: 84,
          donor_confidence: 710,
          institutional_reputation: 760,
          financial_consequence_points: 215
        },
        facilities: {
          analytics: {
            category: "development-analytics",
            level: 6,
            condition: 845,
            annual_operating_cost_quote: 85000000
          },
          medicine: {
            category: "sports-medicine",
            level: 7,
            condition: 910,
            annual_operating_cost_quote: 105000000
          },
          strength: {
            category: "strength-conditioning",
            level: 8,
            condition: 885,
            annual_operating_cost_quote: 125000000
          },
          arena: {
            category: "arena",
            level: 7,
            condition: 790,
            annual_operating_cost_quote: 215000000
          },
          practice: {
            category: "practice-facility",
            level: 8,
            condition: 925,
            annual_operating_cost_quote: 180000000
          },
          academics: {
            category: "academic-support",
            level: 6,
            condition: 860,
            annual_operating_cost_quote: 72000000
          }
        },
        projects: {
          "analytics-expansion": {
            schema_version: 1,
            id: "analytics-expansion",
            program_id: program.id,
            category: "development-analytics",
            from_level: 6,
            target_level: 7,
            stage: "construction",
            authorization: programsQuote,
            stage_started_day: 42,
            minimum_stage_days: 21,
            history: []
          }
        },
        booster_requests: {
          "request-postseason": {
            request: {
              schema_version: 1,
              id: "request-postseason",
              program_id: program.id,
              requesting_coach_id: "coach-visual-rivera",
              requested_amount: 125000000,
              purpose: "postseason-push",
              coach_credibility: 760,
              fundraising_ability: 82,
              estimated_probability_low_basis_points: 5500,
              estimated_probability_high_basis_points: 7500,
              expectation: {
                metric: "postseason-round",
                target: 3,
                promise_weight: 700,
                explanation: "Reach the third national postseason round."
              },
              submitted_day: 38,
              resolution_day: 52
            },
            status: "funded",
            support_quote: {
              ...programsQuote,
              source_quote_id: "quote-postseason-2026",
              amount: 100000000,
              purpose: "Postseason travel and scouting support"
            },
            resolution: null,
            expectation_outcome: {
              season: 2026,
              met: true,
              job_security_contribution: 40,
              donor_confidence_contribution: 30,
              explanation: "The postseason-round promise was met."
            }
          }
        },
        coach_relationships: { "coach-visual-rivera": 880 },
        external_resource_quotes: [programsQuote],
        season_evaluations: {},
        history: []
      },
      controlledCoach: {
        schema_version: 1,
        id: "coach-visual-rivera",
        current_program_id: program.id,
        abilities: {
          recruiting: 82,
          evaluation: 78,
          development: 88,
          offense: 91,
          defense: 74,
          game_management: 86,
          adaptability: 79,
          motivation_culture: 84,
          fundraising: 82,
          media_management: 76
        },
        reputation: 790,
        donor_reputation: 740,
        preferred_style: "Motion offense",
        preferred_region: "Pacific Northwest",
        career_history: []
      },
      controlledContract: programsContract,
      currentJobSecurity: 742,
      coachIdentities: {
        "coach-visual-rivera": {
          coachId: "coach-visual-rivera",
          displayName: "Robin Hayes",
          firstName: "Robin",
          lastName: "Hayes"
        },
        "coach-available-hayes": {
          coachId: "coach-available-hayes",
          displayName: "Marion Hayes",
          firstName: "Marion",
          lastName: "Hayes"
        },
        "coach-available-okafor": {
          coachId: "coach-available-okafor",
          displayName: "Nia Okafor",
          firstName: "Nia",
          lastName: "Okafor"
        },
        "coach-available-chen": {
          coachId: "coach-available-chen",
          displayName: "Evelyn Chen",
          firstName: "Evelyn",
          lastName: "Chen"
        }
      },
      relevantJobOffers: [
        {
          schema_version: 1,
          id: "offer-dawn-bend",
          coach_id: "coach-visual-rivera",
          program_id: opponentProgram.id,
          contract: {
            ...programsContract,
            id: "contract-dawn-bend",
            program_id: opponentProgram.id,
            status: "offered"
          },
          resource_commitment: programsQuote,
          total_fit: 815,
          interest_probability_basis_points: 6750,
          valid_through_day: 62,
          status: "open",
          factors: []
        },
        {
          schema_version: 1,
          id: "offer-summit-coast-03",
          coach_id: "coach-visual-rivera",
          program_id: "prg_visual_03",
          contract: {
            ...programsContract,
            id: "contract-summit-coast-03",
            program_id: "prg_visual_03",
            term_years: 6,
            annual_salary_quote: 310000000,
            buyout_quote: 720000000,
            status: "offered"
          },
          resource_commitment: {
            ...programsQuote,
            source_quote_id: "quote-summit-coast-03",
            amount: 425000000,
            purpose: "Staff expansion and recruiting operations"
          },
          total_fit: 774,
          interest_probability_basis_points: 5925,
          valid_through_day: 58,
          status: "open",
          factors: []
        }
      ]
    };
    const institutionalCandidates = [
      {
        ...programs.controlledCoach,
        id: "coach-available-hayes",
        current_program_id: null,
        reputation: 812,
        donor_reputation: 775,
        preferred_style: "Pressure and pace",
        preferred_region: "Southeast"
      },
      {
        ...programs.controlledCoach,
        id: "coach-available-okafor",
        current_program_id: null,
        reputation: 768,
        donor_reputation: 821,
        preferred_style: "Motion offense",
        preferred_region: "Midwest"
      },
      {
        ...programs.controlledCoach,
        id: "coach-available-chen",
        current_program_id: null,
        reputation: 744,
        donor_reputation: 702,
        preferred_style: "Pack-line defense",
        preferred_region: "Pacific Northwest"
      }
    ];
    const renderedPrograms = institutionalVacancyFixture
      ? {
          ...programs,
          controlledProgram: {
            ...programs.controlledProgram,
            head_coach_id: null,
            active_contract_id: null
          },
          controlledCoach: null,
          controlledContract: null,
          currentJobSecurity: null,
          eligibleCoaches: institutionalCandidates,
          relevantJobOffers: []
        }
      : institutionalIncumbentFixture
        ? {
            ...programs,
            controlledProgram: {
              ...programs.controlledProgram,
              projects: {}
            },
            controlledContract: {
              ...programs.controlledContract,
              resource_commitments: []
            },
            eligibleCoaches: []
          }
        : programs;
    const renderedEconomy =
      institutionalVacancyFixture || institutionalIncumbentFixture
        ? {
            ...economy,
            checkpointDigest: renderedPrograms.checkpointDigest,
            cash: {
              ...economy.cash,
              institutional: 1200000000
            }
          }
        : economy;
    const careersPlayer = {
      schema_version: 1,
      player_revision: 4,
      player_id: roster.players[0].id,
      original_program_id: program.id,
      current_program_id: program.id,
      eligibility: {
        remaining_seasons: 1,
        academically_eligible: true,
        transfer_eligible: true,
        draft_test_return_available: true,
        college_eligible: true
      },
      retention_credit: 730,
      portal_state: { state: "not-in-portal" },
      contacts: {},
      offers: {},
      mock_draft: {
        evaluation_id: "visual-draft-evaluation-1",
        player_id: roster.players[0].id,
        board_estimate: 24,
        board_low: 18,
        board_high: 37,
        draft_probability_basis_points: 7100,
        tier: "first-round",
        confidence: 780,
        expected_return_value: 645,
        strengths: ["Transition pace", "Point-of-attack defense"],
        concerns: ["Half-court creation"],
        contributions: [
          {
            factor: "Two-way impact",
            explanation: "Scouts trust the defensive floor and transition play."
          }
        ]
      },
      mock_draft_history: [],
      draft_state: {
        state: "testing",
        declaration_day: 48,
        preserve_eligibility: true
      },
      history: [
        {
          sequence: 1,
          day: 48,
          player_id: roster.players[0].id,
          program_id: program.id,
          counterparty_program_id: null,
          event: "Draft feedback requested",
          explanations: ["Player retained college eligibility."]
        }
      ]
    };
    const careersIndex = {
      schemaVersion: 11,
      simulationVersion: "careers-1",
      revision: 4,
      day: 100,
      calendar: {
        portal_open_day: 95,
        portal_close_day: 125,
        portal_commitment_deadline: 135,
        enrollment_deadline: 150,
        draft_declaration_deadline: 105,
        draft_withdrawal_deadline: 125,
        draft_day: 160
      },
      controlledProgramId: program.id,
      authorityMode: "program",
      playerCount: roster.players.length,
      programCount: 364
    };
    const careers = {
      index: careersIndex,
      player: careersPlayer,
      checkpointSequence: 12
    };
    const careersRisk = {
      displayedEstimate: 420,
      displayedLow: 330,
      displayedHigh: 520,
      informationConfidence: 760,
      tier: "watch",
      retentionCredit: 730,
      contributions: [
        {
          factor: "Role security",
          explanation: "Current usage and a clear closing role support retention."
        },
        {
          factor: "Professional ambition",
          explanation: "Draft feedback keeps the player's options active."
        },
        {
          factor: "Program relationship",
          explanation: "Staff trust has remained stable throughout conference play."
        }
      ]
    };
    const backups = [
      {
        backupId: "5",
        createdAt: "2026-07-29T17:30:00.000Z",
        byteLength: "12582912",
        fileDigest: digestB,
        schemaVersion: 9,
        authoritativeDigest: digestB,
        metadata: {
          schemaVersion: 9,
          contractVersion: 1,
          simulationVersion: "sim-1",
          rulesetVersion: "rules-1",
          rngVersion: "rng-1",
          packSchemaVersion: 1,
          generatedUniverseVersion: "universe-1"
        }
      },
      {
        backupId: "4",
        createdAt: "2026-07-28T21:15:00.000Z",
        byteLength: "12378112",
        fileDigest: digestA,
        schemaVersion: 9,
        authoritativeDigest: digestA,
        metadata: {
          schemaVersion: 9,
          contractVersion: 1,
          simulationVersion: "sim-1",
          rulesetVersion: "rules-1",
          rngVersion: "rng-1",
          packSchemaVersion: 1,
          generatedUniverseVersion: "universe-1"
        }
      }
    ];
    const scan = {
      contractVersion: 1,
      requestId: "visual-recovery-scan",
      kind: "save-recovery-scanned",
      primaryStatus: "valid",
      primaryAuthoritativeDigest: digestB,
      rejectedBackupIds: [],
      cleanupRequired: false,
      restoreRequired: false
    };
    const preview = {
      contractVersion: 1,
      requestId: "visual-restore-preview",
      kind: "save-restore-previewed",
      backup: backups[0],
      targetExists: true,
      alreadyRestored: false
    };
    const editorPackAuthority = {
      revision: 0,
      stateDigest: digestA,
      historyDigest: digestB,
      assetCatalogDigest: digestA,
      sourceTopologyDigest: digestB,
      currentParentPackId: "pck_visualbase",
      appliedPackIds: ["pck_visualbase"],
      receiptCount: 0,
      auditDigest: ""
    };
    freezeStaticPayload({
      backups,
      careers,
      careersRisk,
      dashboard,
      editorPackAuthority,
      economy: renderedEconomy,
      development,
      gameAnalytics,
      gamePlan,
      archivedSeason,
      historyIndex,
      league,
      leagueMemoryAuthority,
      leagueMemoryEvents,
      leaguePrograms,
      liveEvents,
      liveSession,
      opponentProgram,
      preview,
      program,
      programs: renderedPrograms,
      recruiting: recruitingResult({ requestId: "visual-freeze" }),
      roster,
      scan,
      summary,
      ...(offseasonReviewFixture ? { offseasonReview } : {})
    });
    let activeCareers = careers;
    const cbb = Object.freeze({
      loadDynastySummary: async () => ({ summary }),
      loadWeekDashboard: async () => ({ dashboard }),
      advanceCalendar: async (request) => ({
        contractVersion: 1,
        requestId: request.requestId,
        advanced: false,
        fromDay: summary.day,
        toDay: summary.day,
        stoppedFor: offseasonReviewFixture
          ? "offseason-review"
          : "scheduled-game",
        dashboard,
        ...(offseasonReviewFixture ? { offseasonReview } : {})
      }),
      loadLeagueSnapshot: async () => ({ league }),
      loadLeagueMemoryPage: async (request) => ({
        contractVersion: 1,
        requestId: request.requestId,
        page: {
          authority: leagueMemoryAuthority,
          selectedSeasonId: request.seasonId,
          kind: request.kind ?? null,
          events: leagueMemoryEvents.filter(
            (event) => request.kind === undefined || event.kind === request.kind
          ),
          readEventIds: [],
          totalEventCount: leagueMemoryEvents.length,
          unreadEventCount: 0,
          nextCursor: null
        }
      }),
      loadPostseasonHistory: async (request) => ({
        contractVersion: 1,
        requestId: request.requestId,
        tournament: {
          currentSeason: {
            seasonId: summary.seasonId,
            seasonYear: summary.seasonYear,
            phase: summary.phase,
            weekIndex: summary.weekIndex
          },
          controlledProgramId: program.id
        },
        historyIndex,
        ...(request.seasonId === archivedSeason.seasonId
          ? { selectedSeason: archivedSeason }
          : {})
      }),
      loadPlayerSeasonStatistics: async (request) => ({
        contractVersion: 1,
        requestId: request.requestId,
        statistics: {
          minimumGames: request.minimumGames,
          players: playerStatisticsPlayers,
          provenance: {
            asOfDay: summary.day,
            authority: "basketball",
            checkpointSequence: 0,
            datasetId:
              "player-season-statistics:" +
              request.scope +
              ":" +
              summary.seasonId,
            revision: summary.seasonRevision
          },
          scope: request.scope,
          season: request.season
        }
      }),
      getProgramRoster: async () => ({ roster }),
      listPrograms: async () => ({ programs: leaguePrograms }),
      loadGamePlan: async (request) => ({
        contractVersion: 1,
        requestId: request.requestId,
        gamePlan: request.gameId === undefined ? seasonGamePlan : gamePlan
      }),
      saveGamePlan: async (request) => {
        const operation = request.operation ?? "save";
        const scopedPlan =
          request.gameId === undefined ? seasonGamePlan : gamePlan;
        const clearedPlan = Object.freeze({
          ...seasonGamePlan,
          gameId: request.gameId ?? null,
          persisted: request.gameId === undefined,
          strategySource: "season-default"
        });
        return {
          contractVersion: 1,
          requestId: request.requestId,
          gamePlan:
            operation === "clear"
              ? request.disposition === "cancel"
                ? gamePlan
                : clearedPlan
              : Object.freeze({
                  ...scopedPlan,
                  revision: scopedPlan.revision + 1,
                  persisted: true,
                  strategySource:
                    request.gameId === undefined
                      ? "season-default"
                      : "game-override",
                  strategy: Object.freeze({ ...request.strategy })
                })
        };
      },
      startLiveGameSession: async (request) => ({
        contractVersion: 1,
        requestId: request.requestId,
        session: Object.freeze({ ...liveSession, mode: request.mode }),
        events: liveEvents
      }),
      resumeLiveGameSession: async (request) => ({
        contractVersion: 1,
        requestId: request.requestId,
        session: liveSession,
        events: []
      }),
      getGameAnalytics: async (request) => ({
        contractVersion: 1,
        requestId: request.requestId,
        analytics: request.gameId === "game-visual-1"
          ? {
              ...gameAnalytics,
              game: { ...gameAnalytics.game, gameId: "game-visual-1", day: 45 }
            }
          : gameAnalytics
      }),
      loadRecruitingBoard: async (request) => recruitingResult(request),
      initializeEconomy: async (request) => {
        recruitingBudgetReady = true;
        return {
          contractVersion: 1,
          requestId: request.requestId,
          kind: "economy-initialized",
          idempotentReplay: false,
          economy: renderedEconomy
        };
      },
      loadCareers: async (request) => ({
        contractVersion: 1,
        requestId: request.requestId,
        status: "loaded",
        idempotentReplay: false,
        careers:
          request.playerId === undefined
            ? {
                index: activeCareers.index,
                checkpointSequence: activeCareers.checkpointSequence
              }
            : activeCareers
      }),
      evaluateTransferRisk: async (request) => ({
        contractVersion: 1,
        requestId: request.requestId,
        status: "evaluated",
        idempotentReplay: false,
        risk: careersRisk
      }),
      applyCareersAction: async (request) => {
        const action = request.action;
        const currentPlayer = activeCareers.player;
        let nextPlayer = { ...currentPlayer };
        switch (action.action) {
          case "apply-retention":
            nextPlayer.retention_credit = Math.min(
              1000,
              currentPlayer.retention_credit +
                Math.round(action.quality * 0.08)
            );
            break;
          case "resolve-portal-choice":
            nextPlayer.portal_state = {
              state: "exploring",
              entered_day: activeCareers.index.day,
              return_possible: true
            };
            break;
          case "enter-portal":
            nextPlayer.portal_state = {
              state: "entered",
              entered_day: activeCareers.index.day,
              intent: action.intent
            };
            break;
          case "return-to-original-program":
            nextPlayer.current_program_id = nextPlayer.original_program_id;
            nextPlayer.portal_state = {
              state: "withdrawn",
              returned_to_original: true,
              program_id: nextPlayer.original_program_id,
              withdrawal_day: activeCareers.index.day
            };
            break;
          case "declare-for-draft":
            nextPlayer.draft_state = action.preserve_eligibility
              ? {
                  state: "testing",
                  declaration_day: activeCareers.index.day,
                  preserve_eligibility: true
                }
              : {
                  state: "declared-final",
                  declaration_day: activeCareers.index.day
                };
            break;
          case "withdraw-from-draft":
            nextPlayer.draft_state = {
              state: "withdrawn-to-college",
              withdrawal_day: activeCareers.index.day
            };
            break;
          case "finalize-draft-declaration":
            nextPlayer.draft_state = {
              state: "declared-final",
              declaration_day: activeCareers.index.day
            };
            break;
          case "update-mock-draft":
            nextPlayer.mock_draft = {
              ...currentPlayer.mock_draft,
              evaluation_id: action.evaluation_id,
              board_estimate: 21,
              board_low: 15,
              board_high: 31
            };
            break;
        }
        nextPlayer.player_revision = currentPlayer.player_revision + 1;
        activeCareers = Object.freeze({
          index: Object.freeze({
            ...activeCareers.index,
            revision: activeCareers.index.revision + 1
          }),
          player: Object.freeze(nextPlayer),
          checkpointSequence: activeCareers.checkpointSequence + 1
        });
        return {
          contractVersion: 1,
          requestId: request.requestId,
          status: "applied",
          idempotentReplay: false,
          careers: activeCareers
        };
      },
      loadEconomy: async () => ({
        contractVersion: 1,
        requestId: "visual-economy",
        kind: "economy-loaded",
        idempotentReplay: false,
        economy: renderedEconomy
      }),
      loadPrograms: async (request) => ({
        contractVersion: 1,
        requestId: request.requestId,
        status: "loaded",
        idempotentReplay: false,
        programs: renderedPrograms
      }),
      submitBoosterRequest: async (request) => ({
        contractVersion: 1,
        requestId: request.requestId,
        status: request.checkpointAction === "cancel" ? "cancelled" : "applied",
        idempotentReplay: false,
        programs: renderedPrograms,
        actionResult: {
          result:
            request.checkpointAction === "cancel" ? "cancelled" : "applied"
        }
      }),
      applyProgramsAction: async (request) => ({
        contractVersion: 1,
        requestId: request.requestId,
        status: request.checkpointAction === "cancel" ? "cancelled" : "applied",
        idempotentReplay: false,
        programs: renderedPrograms,
        ...(request.checkpointAction === "cancel"
          ? {}
          : { actionResult: { result: "applied" } })
      }),
      applyInstitutionalAction: async (request) => ({
        contractVersion: 1,
        requestId: request.requestId,
        status: request.checkpointAction === "cancel" ? "cancelled" : "applied",
        idempotentReplay: false,
        programs: renderedPrograms,
        economy: {
          revision: renderedEconomy.revision,
          digest: renderedEconomy.digest,
          checkpointDigest: renderedEconomy.checkpointDigest,
          checkpointSequence: renderedEconomy.checkpointSequence
        }
      }),
      loadDevelopment: async (request) => ({
        contractVersion: 1,
        requestId: request.requestId,
        status: "loaded",
        idempotentReplay: false,
        development
      }),
      initializeDevelopment: async (request) => ({
        contractVersion: 1,
        requestId: request.requestId,
        status: "applied",
        idempotentReplay: false,
        development
      }),
      setDevelopmentTrainingPlan: async (request) => ({
        contractVersion: 1,
        requestId: request.base.requestId,
        status: "applied",
        idempotentReplay: false,
        development
      }),
      runDevelopmentCheckpoint: async (request) => ({
        contractVersion: 1,
        requestId: request.base.requestId,
        status: "applied",
        idempotentReplay: false,
        development
      }),
      recordDevelopmentSharedFloor: async (request) => ({
        contractVersion: 1,
        requestId: request.base.requestId,
        status: "applied",
        idempotentReplay: false,
        development
      }),
      runDevelopmentPeopleCheckpoint: async (request) => ({
        contractVersion: 1,
        requestId: request.base.requestId,
        status: "applied",
        idempotentReplay: false,
        development
      }),
      runDevelopmentRecoveryCheckpoint: async (request) => ({
        contractVersion: 1,
        requestId: request.base.requestId,
        status: "applied",
        idempotentReplay: false,
        development
      }),
      loadEditorPackAuthority: async (request) => ({
        contractVersion: 1,
        requestId: request.requestId,
        authority: editorPackAuthority
      }),
      previewEditorPack: async (request) => ({
        contractVersion: 1,
        requestId: request.requestId,
        preview: {
          requestId: request.requestId,
          authority: editorPackAuthority,
          jsonCompatibility: {
            status: "invalid",
            declaredSchemaVersion: null,
            supportedSchemaVersion: 1,
            packId: null,
            payloadBytes: request.packJson.length,
            payloadDigest: null,
            diagnostics: [
              {
                severity: "warning",
                code: "visual-fixture-preview",
                message: "Visual fixture preview keeps identity state unchanged.",
                entityIds: []
              }
            ]
          },
          manifest: null,
          compatibilityStatus: null,
          changes: [],
          diagnostics: [
            {
              severity: "warning",
              code: "visual-fixture-preview",
              message: "Visual fixture preview keeps identity state unchanged.",
              entityIds: []
            }
          ],
          previewDigest: null,
          canApply: false,
          canReject: false
        }
      }),
      decideEditorPack: async (request) => ({
        contractVersion: 1,
        requestId: request.requestId,
        decision: {
          requestId: request.requestId,
          receiptSequence: 1,
          idempotentReplay: false,
          authority: editorPackAuthority,
          application: {
            schemaVersion: 1,
            outcome: "rejected",
            snapshot: null,
            planDigest: digestA,
            authoritativeDigest: digestA
          }
        }
      }),
      listSaveBackups: async () => ({ backups }),
      scanSaveRecovery: async () => scan,
      verifySaveBackup: async () => ({ backup: backups[0] }),
      previewSaveRestore: async () => preview
    });
    return cbb;
  })();`;
  const emptySource = `(() => {
    const notFound = () => {
      throw Object.freeze({
        name: "SimulationBoundaryError",
        code: "not-found",
        message: "No dynasty save exists yet.",
        envelope: Object.freeze({
          errorVersion: 1,
          contractVersion: 1,
          requestId: "visual-empty-summary",
          code: "not-found",
          message: "No dynasty save exists yet.",
          retryable: false
        })
      });
    };
    return { loadDynastySummary: async () => notFound() };
  })();`;
  const needsControlSource = `(() => {
    const authority = ${authoritySource};
    let assignedControl;
    const withCurrentControl = async () => {
      const result = await authority.loadDynastySummary();
      return {
        ...result,
        summary: {
          ...result.summary,
          control: assignedControl ?? { configured: false }
        }
      };
    };
    return Object.freeze({
      ...authority,
      loadDynastySummary: async () => withCurrentControl(),
      configureDynastyControl: async (request) => {
        assignedControl = Object.freeze({
          configured: true,
          mode: request.mode,
          programId: request.programId
        });
        return withCurrentControl();
      }
    });
  })();`;
  const fixtureSource =
    fixture === "authority" ||
    fixture === "institutional-incumbent" ||
    fixture === "institutional-vacancy" ||
    fixture === "offseason-review"
      ? authoritySource
      : fixture === "needs-control"
        ? needsControlSource
        : emptySource;
  return `"use strict";
const { contextBridge } = require("electron");
const fixture = ${fixtureSource};
contextBridge.exposeInMainWorld("cbb", fixture);
`;
}

async function verifyRouteVisualContracts(
  window: BrowserWindow,
  route: string
): Promise<void> {
  const result = await evaluate<{
    partialBorders: string[];
    shapeViolations: string[];
    bodyOverflow: number;
    clippedText: Array<{ selector: string; text: string }>;
    horizontalScrollers: Array<{ overflow: number; selector: string }>;
    mainOverflow: number;
    minimumTextSize: number;
    tinyText: Array<{ selector: string; size: number; text: string }>;
    wideElements: Array<{ overflow: number; selector: string }>;
  }>(
    window,
    `(() => {
      const bodyOverflow = Math.max(
        0,
        document.documentElement.scrollWidth - innerWidth,
        document.body.scrollWidth - innerWidth
      );
      const main = document.querySelector("main.workboard");
      const mainOverflow =
        main instanceof HTMLElement
          ? Math.max(0, main.scrollWidth - main.clientWidth)
          : 0;
      const partialBorders = new Set();
      const shapeViolations = new Set();
      const tinyText = [];
      const clippedText = [];
      const horizontalScrollers = [];
      const wideElements = [];
      let minimumTextSize = Number.POSITIVE_INFINITY;
      const selectorFor = (element) =>
        element.id !== ""
          ? "#" + element.id
          : element.tagName.toLowerCase() +
            (element.className
              ? "." + String(element.className).trim().replace(/\\s+/g, ".")
              : "");
      for (const element of document.querySelectorAll(".ia-shell *")) {
        if (!(element instanceof HTMLElement)) continue;
        if (element.matches(".sr-only, [aria-hidden='true']")) continue;
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        if (
          style.display === "none" ||
          style.visibility === "hidden" ||
          Number(style.opacity) === 0 ||
          rect.width <= 0 ||
          rect.height <= 0
        ) {
          continue;
        }
        const name = selectorFor(element);
        const radii = [style.borderTopLeftRadius, style.borderTopRightRadius,
          style.borderBottomRightRadius, style.borderBottomLeftRadius];
        const rounded = radii.some(value => parseFloat(value) > 0);
        // Limit this contract to UI primitives. Court artwork, marks, avatars,
        // and status dots have their own geometry and are not work surfaces.
        const graphic = element.closest("svg, canvas, .basketball-court, .player-avatar, .program-mark, .status-dot");
        const row = element.matches("tr, th, td, [role=row]") ||
          Array.from(element.classList).some(token => /(?:-|__)row$/.test(token));
        const tab = element.matches("[role=tab], [role=tablist] > button, [class$='-tabs'] > button, [class$='__tabs'] > button, .strategy-scope-selector button, .rotation-workspace__views button");
        const rating = element.matches(".rating-badge");
        const primitive = element.matches("button, input, select, textarea, [role=button], [role=dialog], dialog, article, section, aside, details, [class$='-surface'], [class$='-drawer'], [class$='-modal']");
        const visibleEdges = (computed) => ["Top", "Right", "Bottom", "Left"].map(side => {
          const key = "border" + side;
          return parseFloat(computed[key + "Width"]) > 0 && computed[key + "Color"] !== "rgba(0, 0, 0, 0)"
            ? computed[key] : "none";
        });
        if (!graphic && rounded) {
          if (row || tab || rating) {
            shapeViolations.add(name + " must be flat (" + radii.join(" / ") + ")");
          } else if (primitive && (new Set(radii).size !== 1 || !["8px", "12px", "16px", "50%"].includes(radii[0]))) {
            shapeViolations.add(name + " has an unapproved radius (" + radii.join(" / ") + ")");
          }
          const edges = visibleEdges(style);
          if (new Set(edges).size > 1) {
            partialBorders.add(selectorFor(element.parentElement) + " > " + name + " (" + edges.join(", ") + ")");
          }
        }
        if (!graphic && rating && (style.backgroundImage !== "none" ||
            style.backgroundColor !== "rgba(0, 0, 0, 0)" || visibleEdges(style).some(edge => edge !== "none"))) {
          shapeViolations.add(name + " has a rating frame");
        }
        if (!graphic && (row || tab || rating) && style.boxShadow !== "none" && !element.matches(":focus-visible")) {
          shapeViolations.add(name + " has a shadow");
        }
        if (!graphic && tab) {
          for (const pseudo of [null, "::before", "::after"]) {
            const tabStyle = pseudo ? getComputedStyle(element, pseudo) : style;
            if (pseudo && (tabStyle.content === "none" || tabStyle.content === "normal")) continue;
            if (visibleEdges(tabStyle).some(edge => edge !== "none")) {
              shapeViolations.add(name + (pseudo ?? "") + " has a tab border");
            }
            if (pseudo && tabStyle.backgroundColor !== "rgba(0, 0, 0, 0)" &&
                parseFloat(tabStyle.height) > 0 && parseFloat(tabStyle.height) <= 3) {
              shapeViolations.add(name + pseudo + " has a tab accent line");
            }
          }
        }
        const horizontalOverflow = element.scrollWidth - element.clientWidth;
        if (
          main instanceof HTMLElement &&
          main.contains(element) &&
          horizontalOverflow > 2
        ) {
          wideElements.push({
            overflow: horizontalOverflow,
            selector: selectorFor(element)
          });
        }
        if (
          element !== main &&
          horizontalOverflow > 2 &&
          (style.overflowX === "auto" || style.overflowX === "scroll")
        ) {
          horizontalScrollers.push({
            overflow: horizontalOverflow,
            selector: selectorFor(element)
          });
        }
        const directText = [...element.childNodes]
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent ?? "")
          .join(" ")
          .replace(/\\s+/g, " ")
          .trim();
        if (directText.length === 0) continue;
        const clipsOverflow =
          style.overflowX === "hidden" ||
          style.overflowX === "clip" ||
          style.overflowY === "hidden" ||
          style.overflowY === "clip";
        if (
          clipsOverflow &&
          (element.scrollWidth - element.clientWidth > 1 ||
            element.scrollHeight - element.clientHeight > 1)
        ) {
          clippedText.push({
            selector: selectorFor(element),
            text: directText.slice(0, 80)
          });
        }
        const size = Number.parseFloat(style.fontSize);
        if (!Number.isFinite(size)) continue;
        minimumTextSize = Math.min(minimumTextSize, size);
        if (size < 11) {
          tinyText.push({
            selector: selectorFor(element),
            size,
            text: directText.slice(0, 80)
          });
        }
      }
      return {
        partialBorders: Array.from(partialBorders).slice(0, 12),
        shapeViolations: Array.from(shapeViolations).slice(0, 12),
        bodyOverflow,
        clippedText: clippedText.slice(0, 12),
        horizontalScrollers: horizontalScrollers.slice(0, 12),
        mainOverflow,
        minimumTextSize:
          minimumTextSize === Number.POSITIVE_INFINITY ? 0 : minimumTextSize,
        tinyText: tinyText.slice(0, 12),
        wideElements: wideElements
          .toSorted((left, right) => right.overflow - left.overflow)
          .slice(0, 8)
      };
    })()`
  );
  if (result.partialBorders.length > 0) {
    throw new Error(
      `${route} has uneven borders on rounded surfaces. Use a flat divider or a uniform outline. ${result.partialBorders.join("; ")}`
    );
  }
  if (result.shapeViolations.length > 0) {
    throw new Error(
      `${route} violates the shared shape rules: ${result.shapeViolations.join("; ")}`
    );
  }
  if (result.bodyOverflow > 1 || result.mainOverflow > 1) {
    throw new Error(
      `${route} overflows horizontally: page ${result.bodyOverflow}px, main ${result.mainOverflow}px; ${JSON.stringify(result.wideElements)}`
    );
  }
  if (result.horizontalScrollers.length > 0) {
    throw new Error(
      `${route} contains a nested horizontal scroller: ${JSON.stringify(result.horizontalScrollers)}`
    );
  }
  if (result.clippedText.length > 0) {
    throw new Error(
      `${route} clips visible direct text: ${JSON.stringify(result.clippedText)}`
    );
  }
  if (result.tinyText.length > 0) {
    throw new Error(
      `${route} renders visible text below 11px: ${JSON.stringify(result.tinyText)}`
    );
  }
  console.log(
    `verified ${route}: no page overflow · minimum visible direct text ${result.minimumTextSize.toFixed(2)}px`
  );
}

async function verifyDeboxVisualContracts(
  window: BrowserWindow,
  route: string
): Promise<void> {
  const result = await evaluate<{
    boxedCommandCenters: Array<{ selector: string; style: string }>;
    boxedPlayerCards: Array<{ selector: string; style: string }>;
    boxedUtilityActions: Array<{ selector: string; style: string }>;
    possessionRibbonCount: number;
    saturatedSurfaceColors: Array<{ color: string; selector: string }>;
    tiledSidebarIcons: Array<{ selector: string; style: string }>;
    unexpectedContainers: Array<{ selector: string; style: string }>;
  }>(
    window,
    `(() => {
      const visible = (element) => {
        if (!(element instanceof Element)) return false;
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return (
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          Number(style.opacity) !== 0 &&
          rect.width > 0 &&
          rect.height > 0
        );
      };
      const selectorFor = (element) =>
        element.id !== ""
          ? "#" + element.id
          : element.tagName.toLowerCase() +
            (element.className && typeof element.className === "string"
              ? "." + element.className.trim().replace(/\\s+/g, ".")
              : "");
      const parseColor = (value) => {
        const channels = value.match(/[\\d.]+/g)?.map(Number) ?? [];
        if (channels.length < 3) return { alpha: 0, blue: 0, green: 0, red: 0 };
        return {
          alpha: channels[3] ?? 1,
          blue: channels[2] ?? 0,
          green: channels[1] ?? 0,
          red: channels[0] ?? 0
        };
      };
      const visibleBorderSides = (style) =>
        [
          ["Top", style.borderTopWidth, style.borderTopStyle, style.borderTopColor],
          [
            "Right",
            style.borderRightWidth,
            style.borderRightStyle,
            style.borderRightColor
          ],
          [
            "Bottom",
            style.borderBottomWidth,
            style.borderBottomStyle,
            style.borderBottomColor
          ],
          ["Left", style.borderLeftWidth, style.borderLeftStyle, style.borderLeftColor]
        ].filter(
          ([, width, borderStyle, color]) =>
            Number.parseFloat(width) > 0.5 &&
            borderStyle !== "none" &&
            borderStyle !== "hidden" &&
            parseColor(color).alpha > 0.08
        ).length;
      const hasRestingFill = (style) =>
        parseColor(style.backgroundColor).alpha > 0.045 ||
        style.backgroundImage !== "none";
      const hasFourSidedFrame = (style) => visibleBorderSides(style) === 4;
      const containedStyle = (element) => {
        const style = getComputedStyle(element);
        let ancestor = element.parentElement;
        let ancestorColor = { alpha: 0, blue: 0, green: 0, red: 0 };
        while (ancestor !== null) {
          const candidate = parseColor(getComputedStyle(ancestor).backgroundColor);
          if (candidate.alpha > 0.1) {
            ancestorColor = candidate;
            break;
          }
          ancestor = ancestor.parentElement;
        }
        const ownColor = parseColor(style.backgroundColor);
        const colorDistance = Math.hypot(
          ownColor.red - ancestorColor.red,
          ownColor.green - ancestorColor.green,
          ownColor.blue - ancestorColor.blue
        );
        const distinctFill =
          ownColor.alpha > 0.12 &&
          (ancestorColor.alpha <= 0.1 || colorDistance > 14);
        return {
          contained:
            distinctFill ||
            style.backgroundImage !== "none" ||
            hasFourSidedFrame(style),
          summary:
            style.backgroundColor +
            " · " +
            visibleBorderSides(style) +
            " bordered sides"
        };
      };
      const styleViolations = (selector, skipStateful = false) =>
        [...document.querySelectorAll(selector)]
          .filter((element) => {
            if (!visible(element)) return false;
            if (
              skipStateful &&
              element.matches(
                ".is-selected, .is-minute-target, .is-minute-redistributed"
              )
            ) {
              return false;
            }
            const style = getComputedStyle(element);
            return hasRestingFill(style) || hasFourSidedFrame(style);
          })
          .map((element) => {
            const style = getComputedStyle(element);
            return {
              selector: selectorFor(element),
              style:
                style.backgroundColor +
                " · " +
                visibleBorderSides(style) +
                " bordered sides"
            };
          });

      const utilitySelector = [
        "button.button--secondary",
        "button.text-button",
        "button.icon-button",
        "button.table-action",
        "button.drawer-close",
        "button.header-action--text",
        "button.header-action--icon",
        "button.recruiting-action--secondary",
        "button.recruiting-action--remove"
      ].join(",");
      const boxedUtilityActions = [...document.querySelectorAll(utilitySelector)]
        .filter(visible)
        .filter((element) => {
          const style = getComputedStyle(element);
          return hasRestingFill(style) || hasFourSidedFrame(style);
        })
        .map((element) => {
          const style = getComputedStyle(element);
          return {
            selector: selectorFor(element),
            style:
              style.backgroundColor +
              " · " +
              visibleBorderSides(style) +
              " bordered sides"
          };
        });

      const tiledSidebarIcons = [
        ...document.querySelectorAll(
          ".sidebar-link svg.sidebar-link__icon, .sidebar-link .sidebar-link__icon svg"
        )
      ]
        .filter(visible)
        .flatMap((icon) => {
          const offenders = [icon];
          const link = icon.closest(".sidebar-link");
          let wrapper = icon.parentElement;
          while (wrapper !== null && wrapper !== link) {
            offenders.push(wrapper);
            wrapper = wrapper.parentElement;
          }
          return offenders;
        })
        .filter((element, index, all) => all.indexOf(element) === index)
        .filter((element) => {
          const style = getComputedStyle(element);
          return hasRestingFill(style) || visibleBorderSides(style) > 0;
        })
        .map((element) => {
          const style = getComputedStyle(element);
          return {
            selector: selectorFor(element),
            style:
              style.backgroundColor +
              " · " +
              visibleBorderSides(style) +
              " bordered sides"
          };
        });

      const allowedContainerSelector = [
        ".player-drawer",
        ".rotation-audit",
        ".prospect-inspector",
        ".recruiting-inspector",
        ".game-scoreboard",
        ".placeholder-scoreboard",
        ".next-game-panel",
        "dialog",
        "[role=dialog]"
      ].join(",");
      const explicitOpenSurfaces = [
        ".lineup-group",
        ".recruiting-ledger",
        ".recruiting-board",
        ".recruiting-profile",
        ".recruiting-facts",
        ".economy-account",
        ".economy-market",
        ".economy-market-row",
        ".placeholder-grid",
        ".placeholder-grid > article"
      ];
      const surfaceCandidates = [
        ...document.querySelectorAll(".ia-shell *")
      ].filter((element) => {
        if (!(element instanceof HTMLElement) || !visible(element)) return false;
        if (element.closest(allowedContainerSelector) !== null) return false;
        if (
          element.matches(
            ".is-selected, .is-minute-target, .is-minute-redistributed"
          )
        ) {
          return false;
        }
        if (
          element.matches(
            ".team-mark, .program-mark, .character-avatar, img, svg, canvas, progress, meter"
          )
        ) {
          return false;
        }
        if (
          [...element.classList].some((name) =>
            /(?:^|[-_])(status|badge|pill|tag|rating|logo|mark|avatar|progress)(?:$|[-_])/.test(
              name
            )
          )
        ) {
          return false;
        }
        return (
          explicitOpenSurfaces.some((selector) => element.matches(selector)) ||
          [...element.classList].some((name) =>
            /(?:card|panel|tile|board|surface)$/.test(name)
          )
        );
      });
      const unexpectedContainers = surfaceCandidates
        .map((element) => ({ element, ...containedStyle(element) }))
        .filter(({ contained }) => contained)
        .map(({ element, summary }) => ({
          selector: selectorFor(element),
          style: summary
        }));

      const neutralSurfaceSelector = [
        "html",
        "body",
        "#root",
        ".ia-shell",
        ".workspace",
        "main.workboard",
        ".command-rail",
        ".team-command-center",
        ".rotation-player-card:not(.is-selected):not(.is-minute-target):not(.is-minute-redistributed)",
        ".player-identity",
        ".economy-player-identity",
        ".recruiting-prospect-identity",
        ".development-player-list li > button"
      ].join(",");
      const saturatedSurfaceColors = [
        ...document.querySelectorAll(neutralSurfaceSelector)
      ]
        .filter(visible)
        .filter((element) => {
          const style = getComputedStyle(element);
          if (style.backgroundImage !== "none") return true;
          const color = parseColor(style.backgroundColor);
          if (color.alpha <= 0.08) return false;
          const maximum = Math.max(color.red, color.green, color.blue);
          const minimum = Math.min(color.red, color.green, color.blue);
          const chroma = maximum - minimum;
          const saturation = maximum === 0 ? 0 : chroma / maximum;
          const nearBlackOrGray =
            (color.red + color.green + color.blue) / 3 <= 70 &&
            !(color.blue >= color.red + 6 &&
              color.green >= color.red + 3 &&
              chroma >= 8 &&
              saturation >= 0.28);
          return !nearBlackOrGray;
        })
        .map((element) => ({
          color: getComputedStyle(element).backgroundColor,
          selector: selectorFor(element)
        }));

      return {
        boxedCommandCenters: styleViolations(
          ".team-command-center:not(:has(.roster-ledger-table))"
        ),
        boxedPlayerCards: styleViolations(".rotation-player-card", true),
        boxedUtilityActions,
        possessionRibbonCount:
          document.querySelectorAll(".possession-ribbon").length,
        saturatedSurfaceColors,
        tiledSidebarIcons,
        unexpectedContainers
      };
    })()`
  );

  if (result.possessionRibbonCount !== 0) {
    throw new Error(
      `${route} still renders a possession ribbon (${result.possessionRibbonCount})`
    );
  }
  if (
    result.boxedCommandCenters.length > 0 ||
    result.boxedPlayerCards.length > 0
  ) {
    throw new Error(
      `${route} restores resting boxes around the rotation workspace: ${JSON.stringify(
        {
          commandCenters: result.boxedCommandCenters,
          playerCards: result.boxedPlayerCards
        }
      )}`
    );
  }
  if (result.tiledSidebarIcons.length > 0) {
    throw new Error(
      `${route} renders sidebar icons as tiles: ${JSON.stringify(result.tiledSidebarIcons)}`
    );
  }
  if (result.boxedUtilityActions.length > 0) {
    throw new Error(
      `${route} permanently boxes secondary, text, or icon actions: ${JSON.stringify(result.boxedUtilityActions)}`
    );
  }
  console.log(
    `verified ${route}: restrained management surfaces · unboxed utilities · untiled navigation icons`
  );
}

async function verifyRotationWorkspaceExperience(
  window: BrowserWindow,
  route: string,
  viewportWidth: number
): Promise<void> {
  const result = await evaluate<{
    inside: boolean;
    starters: string[];
    selectedChanged: boolean;
    projected: boolean;
    groupAdded: boolean;
    adjusted: boolean;
    total: string;
    canCommit: boolean;
  }>(
    window,
    `(async () => {
      const root = document.querySelector("[data-rotation-management-workspace]");
      if (!(root instanceof HTMLElement)) throw new Error("Rotation workspace is missing");
      const rect = root.getBoundingClientRect();
      const settle = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const click = async (name) => {
        const button = [...root.querySelectorAll("button")].find(b => b.textContent.trim() === name);
        if (!button || button.disabled) throw new Error("Missing rotation control " + name);
        button.click();
        await settle();
      };
      const fill = async (input,value) => {
        input.focus({ preventScroll: true });
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,value);
        input.dispatchEvent(new Event("input",{ bubbles:true }));
        await settle();
        input.blur();
        await settle();
      };
      const starters = [...root.querySelectorAll("select[aria-label^='Starting ']")].map(s => s.value);
      const selected = () => root.querySelector(".rotation-context__identity h2")?.textContent;
      const before = selected();
      const row = [...root.querySelectorAll(".rp-ledger li")].find(item =>
        item.querySelector("button[aria-pressed='false']") && Number(item.querySelector('input[type="number"]')?.value) > 1);
      row.querySelector("button").click();
      await settle();
      const selectedChanged = selected() !== before;
      await click("Projected fives");
      const projected = root.querySelector(".rp-fives > div") !== null;
      await click("Plan");
      await click("Add group");
      await fill(root.querySelector(".rp-editor input[maxlength]"),"Guard duty");
      const instruction = root.querySelector(".rp-editor select");
      instruction.value = "anchor";
      instruction.dispatchEvent(new Event("change",{bubbles:true}));
      await settle();
      await click("Apply group");
      const groupAdded = root.querySelector(".rp-group")?.textContent.includes("Guard duty") === true;
      const target = root.querySelector('.rp-ledger li.is-selected input[type="number"]');
      const previous = Number(target.value);
      await fill(target,String(previous-1));
      return {
        inside:rect.left>=-1 && rect.right<=innerWidth+1 && root.scrollWidth<=root.clientWidth+1,
        starters, selectedChanged, projected, groupAdded,
        adjusted:Number(target.value)===previous-1 && root.querySelector(".rp-feedback [role=status]").textContent.includes("-1"),
        total:root.querySelector("[data-team-minutes]").textContent,
        canCommit:["Save rotation","Undo"].every(name=>[...root.querySelectorAll("button")].some(b=>b.textContent.trim()===name&&!b.disabled))
      };
    })()`
  );
  if (
    !result.inside ||
    result.starters.length !== 5 ||
    new Set(result.starters).size !== 5 ||
    !result.selectedChanged ||
    !result.projected ||
    !result.groupAdded ||
    !result.adjusted ||
    !/200\s*\/\s*200/.test(result.total) ||
    !result.canCommit
  ) {
    throw new Error(
      `${route} rotation plan interaction failed at ${viewportWidth}px: ${JSON.stringify(result)}`
    );
  }
  console.log(
    `verified ${route}: five starters · projected groups · 200-minute transfer`
  );
}

async function verifyMyTeamExperience(
  window: BrowserWindow,
  route: string,
  viewportWidth: number
): Promise<void> {
  await verifyCoreLoopSelectionArrival(window, route);
  const usesRotationWorkspace = await evaluate<boolean>(
    window,
    `document.querySelector("[data-rotation-management-workspace]") !== null`
  );
  await verifySelectedIdentityContrast(
    window,
    route,
    usesRotationWorkspace
      ? ".rotation-context__identity h2"
      : ".roster-ledger-table tr.is-selected .player-identity__copy strong"
  );
  if (usesRotationWorkspace) {
    await verifyRotationWorkspaceExperience(window, route, viewportWidth);
    return;
  }
  const structure = await evaluate<{
    clippedText: Array<{ selector: string; text: string }>;
    enabledRangeCount: number;
    groupHeadings: Record<
      "backups" | "bench" | "development" | "startingFive",
      { inViewport: boolean; text: string; visible: boolean }
    >;
    horizontalScrollers: Array<{ selector: string; overflow: number }>;
    minuteControlCount: number;
    numberMinuteControlCount: number;
    rangeCount: number;
    readableRangeCount: number;
    readOnlyMinuteCount: number;
    rotationEditorActionCount: number;
    tableCount: number;
    truncatedLabels: Array<{ selector: string; text: string }>;
  }>(
    window,
    `(() => {
      const root =
        document.querySelector("[data-my-team-view]") ??
        document.querySelector("main.workboard");
      if (!(root instanceof HTMLElement)) {
        throw new Error("My Team workboard is missing");
      }
      const visible = (element) => {
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return (
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          Number(style.opacity) !== 0 &&
          rect.width > 0 &&
          rect.height > 0
        );
      };
      const selectorFor = (element) =>
        element.id !== ""
          ? "#" + element.id
          : element.tagName.toLowerCase() +
            (element.className
              ? "." + String(element.className).trim().replace(/\\s+/g, ".")
              : "");
      const normalizedText = (element) =>
        (element.textContent ?? "").replace(/\\s+/g, " ").trim();
      const headings = [...root.querySelectorAll("h2, h3, h4, [role=heading]")]
        .filter((element) => element instanceof HTMLElement && visible(element));
      const findHeading = (predicate) => {
        const heading = headings.find((element) =>
          predicate(normalizedText(element).toLowerCase())
        );
        if (!(heading instanceof HTMLElement)) {
          return { inViewport: false, text: "", visible: false };
        }
        const rect = heading.getBoundingClientRect();
        return {
          inViewport:
            rect.top >= 0 &&
            rect.left >= 0 &&
            rect.bottom <= innerHeight &&
            rect.right <= innerWidth,
          text: normalizedText(heading),
          visible: true
        };
      };
      const minuteControls = [
        ...root.querySelectorAll(
          'input[aria-label*="minute" i], input[name*="minute" i]'
        )
      ].filter((element) => element instanceof HTMLInputElement);
      const ranges = minuteControls.filter(
        (element) =>
          element instanceof HTMLInputElement && element.type === "range"
      );
      const enabledRanges = ranges.filter(
        (element) =>
          element instanceof HTMLInputElement &&
          !element.disabled &&
          element.getAttribute("aria-disabled") !== "true"
      );
      const horizontalScrollers = [];
      const clippedText = [];
      const truncatedLabels = [];
      for (const element of root.querySelectorAll("*")) {
        if (
          !(element instanceof HTMLElement) ||
          element.closest(".sr-only") !== null ||
          !visible(element)
        ) {
          continue;
        }
        const style = getComputedStyle(element);
        const overflowX = style.overflowX;
        const overflowY = style.overflowY;
        const horizontalOverflow = element.scrollWidth - element.clientWidth;
        const verticalOverflow = element.scrollHeight - element.clientHeight;
        const directText = [...element.childNodes]
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent ?? "")
          .join(" ")
          .replace(/\\s+/g, " ")
          .trim();
        if (
          horizontalOverflow > 1 &&
          (overflowX === "auto" || overflowX === "scroll")
        ) {
          horizontalScrollers.push({
            selector: selectorFor(element),
            overflow: horizontalOverflow
          });
        }
        if (
          directText.length > 0 &&
          ((horizontalOverflow > 1 &&
            (overflowX === "hidden" || overflowX === "clip")) ||
            (verticalOverflow > 1 &&
              (overflowY === "hidden" || overflowY === "clip")))
        ) {
          clippedText.push({
            selector: selectorFor(element),
            text: directText.slice(0, 80)
          });
        }
        if (
          directText.length > 0 &&
          style.textOverflow === "ellipsis" &&
          horizontalOverflow > 1
        ) {
          truncatedLabels.push({
            selector: selectorFor(element),
            text: directText.slice(0, 80)
          });
        }
      }
      return {
        clippedText: clippedText.slice(0, 12),
        enabledRangeCount: enabledRanges.length,
        groupHeadings: {
          startingFive: findHeading((text) => text === "starting five"),
          bench: findHeading((text) => text === "bench"),
          backups: findHeading((text) => text === "backups"),
          development: findHeading(
            (text) => text.includes("development") && text.includes("unavailable")
          )
        },
        horizontalScrollers: horizontalScrollers.slice(0, 12),
        minuteControlCount: minuteControls.length,
        numberMinuteControlCount: minuteControls.filter(
          (element) =>
            element instanceof HTMLInputElement && element.type === "number"
        ).length,
        rangeCount: ranges.length,
        readableRangeCount: enabledRanges.filter((element) => {
          const rect = element.getBoundingClientRect();
          return rect.width >= 96 && rect.height >= 12;
        }).length,
        readOnlyMinuteCount: root.querySelectorAll(".rotation-minute-read").length,
        rotationEditorActionCount: [...root.querySelectorAll("button")].filter(
          (button) => button.textContent?.trim() === "Open Rotation editor"
        ).length,
        tableCount: root.querySelectorAll("table").length,
        truncatedLabels: truncatedLabels.slice(0, 12)
      };
    })()`
  );

  if (structure.tableCount !== 1) {
    throw new Error(`${route} must render one roster comparison table`);
  }
  if (
    structure.minuteControlCount !== 0 ||
    structure.rangeCount !== 0 ||
    structure.numberMinuteControlCount !== 0 ||
    structure.enabledRangeCount !== 0 ||
    structure.readOnlyMinuteCount === 0 ||
    structure.rotationEditorActionCount !== 1
  ) {
    throw new Error(
      `${route} does not preserve the read-only Roster / editable Rotation boundary: ${JSON.stringify(structure)}`
    );
  }
  if (structure.horizontalScrollers.length > 0) {
    throw new Error(
      `${route} contains an inner horizontal scroller: ${JSON.stringify(structure.horizontalScrollers)}`
    );
  }
  if (structure.clippedText.length > 0) {
    throw new Error(
      `${route} clips visible roster text: ${JSON.stringify(structure.clippedText)}`
    );
  }
  if (structure.truncatedLabels.length > 0) {
    throw new Error(
      `${route} truncates roster labels with ellipses: ${JSON.stringify(structure.truncatedLabels)}`
    );
  }

  if (structure.minuteControlCount === 0) {
    const rosterInteraction = await evaluate<{
      initiallyOpenInspectorCount: number;
      inspectorChanged: boolean;
      selectedControlExpanded: boolean;
    }>(
      window,
      `(async () => {
        const root = document.querySelector("[data-my-team-view]");
        if (!(root instanceof HTMLElement)) {
          throw new Error("My Team workboard is missing");
        }
        const initiallyOpenInspectorCount = root.querySelectorAll(
          "#player-detail-drawer"
        ).length;
        const playerControl = root.querySelector(
          'button[aria-controls="player-detail-drawer"]'
        );
        if (!(playerControl instanceof HTMLButtonElement)) {
          throw new Error("My Team player entry is missing");
        }
        const playerName =
          playerControl.querySelector(".player-identity__copy strong")
            ?.textContent?.trim() ?? "";
        playerControl.click();
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve))
        );
        const inspector = root.querySelector("#player-detail-drawer");
        const refreshedControl = root.querySelector(
          'button[aria-controls="player-detail-drawer"][aria-expanded="true"]'
        );
        return {
          initiallyOpenInspectorCount,
          inspectorChanged:
            playerName.length > 0 &&
            (inspector?.textContent?.includes(playerName) ?? false),
          selectedControlExpanded: refreshedControl !== null
        };
      })()`
    );
    if (
      rosterInteraction.initiallyOpenInspectorCount !== 0 ||
      !rosterInteraction.inspectorChanged ||
      !rosterInteraction.selectedControlExpanded
    ) {
      throw new Error(
        `${route} did not preserve an intentional player profile entry: ${JSON.stringify(rosterInteraction)}`
      );
    }
    console.log(
      `verified ${route}: roster comparison ledger · read-only saved minutes · intentional player dossier`
    );
    return;
  }

  const interaction = await evaluate<{
    adjustedPlayerCount: number;
    afterTotal: number;
    beforeTotal: number;
    displayedTotalIs200: boolean;
    inspectorChanged: boolean;
    minuteNotice: string;
    selectionRestored: boolean;
    selectedControlExpanded: boolean;
    sliderChanged: boolean;
  }>(
    window,
    `(async () => {
      const root =
        document.querySelector("[data-my-team-view]") ??
        document.querySelector("main.workboard");
      if (!(root instanceof HTMLElement)) {
        throw new Error("My Team workboard is missing");
      }
      const keyFor = (input, index) =>
        input.getAttribute("aria-label") || input.name || input.id || String(index);
      const readRanges = () =>
        [...root.querySelectorAll('input[type="range"]')].filter(
          (element) =>
            element instanceof HTMLInputElement &&
            !element.disabled &&
            element.getAttribute("aria-disabled") !== "true"
        );
      const beforeRanges = readRanges();
      const before = new Map(
        beforeRanges.map((input, index) => [
          keyFor(input, index),
          Number(input.value)
        ])
      );
      const beforeTotal = [...before.values()].reduce(
        (total, minutes) => total + minutes,
        0
      );
      const target = beforeRanges.find(
        (input) => Number(input.value) > Number(input.min || 0)
      );
      if (!(target instanceof HTMLInputElement)) {
        throw new Error("No adjustable My Team minute slider was found");
      }
      const targetKey = keyFor(target, beforeRanges.indexOf(target));
      const requested = Number(target.value) - 1;
      const valueSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set;
      valueSetter?.call(target, String(requested));
      target.dispatchEvent(new Event("input", { bubbles: true }));
      target.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      );
      const afterRanges = readRanges();
      const after = new Map(
        afterRanges.map((input, index) => [
          keyFor(input, index),
          Number(input.value)
        ])
      );
      const afterTotal = [...after.values()].reduce(
        (total, minutes) => total + minutes,
        0
      );
      const adjustedPlayerCount = [...before.entries()].filter(
        ([key, value]) => after.get(key) !== value
      ).length;
      const displayedTotalIs200 = [
        ...root.querySelectorAll(
          "[data-rotation-total], .rotation-total, .lineup-group__allocation, .minute-tally, .team-rotation-total, .team-metric-strip"
        )
      ].some((element) => /\\b200\\b/.test(element.textContent ?? ""));

      const playerControls = [
        ...root.querySelectorAll(
          'button[aria-controls="player-detail-drawer"]'
        )
      ].filter(
        (element) =>
          element instanceof HTMLButtonElement &&
          element.getAttribute("aria-expanded") !== "true"
      );
      const initialCurrentName =
        root
          .querySelector(
            ".rotation-player-card__select[aria-current='true'] .player-identity__copy strong"
          )
          ?.textContent?.trim() ?? null;
      const playerControl = playerControls[0];
      let inspectorChanged = false;
      let selectedControlExpanded = false;
      if (playerControl instanceof HTMLButtonElement) {
        const playerName =
          playerControl.querySelector("strong")?.textContent?.trim() ??
          playerControl.getAttribute("aria-label") ??
          "";
        playerControl.click();
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve))
        );
        const inspector = root.querySelector(
          "#player-detail-drawer, [data-player-inspector], [aria-labelledby=player-drawer-title]"
        );
        const refreshedControl = [
          ...root.querySelectorAll(
            'button[aria-controls="player-detail-drawer"]'
          )
        ].find((element) => {
          const name =
            element.querySelector("strong")?.textContent?.trim() ??
            element.getAttribute("aria-label") ??
            "";
          return name === playerName;
        });
        selectedControlExpanded =
          refreshedControl?.getAttribute("aria-expanded") === "true";
        inspectorChanged =
          playerName.length > 0 &&
          (inspector?.textContent?.includes(playerName) ?? false);
      }

      if (initialCurrentName !== null) {
        const originalControl = [
          ...root.querySelectorAll(
            'button[aria-controls="player-detail-drawer"]'
          )
        ].find(
          (element) =>
            element.querySelector("strong")?.textContent?.trim() ===
            initialCurrentName
        );
        if (originalControl instanceof HTMLButtonElement) {
          originalControl.click();
          await new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve))
          );
        }
      }
      const restoredCurrentName =
        root
          .querySelector(
            ".rotation-player-card__select[aria-current='true'] .player-identity__copy strong"
          )
          ?.textContent?.trim() ?? null;

      return {
        adjustedPlayerCount,
        afterTotal,
        beforeTotal,
        displayedTotalIs200,
        inspectorChanged,
        minuteNotice:
          root.querySelector(".minute-change-notice")?.textContent?.trim() ?? "",
        selectionRestored:
          initialCurrentName === null || restoredCurrentName === initialCurrentName,
        selectedControlExpanded,
        sliderChanged: after.get(targetKey) === requested
      };
    })()`
  );

  if (
    interaction.beforeTotal !== 200 ||
    interaction.afterTotal !== 200 ||
    !interaction.sliderChanged ||
    interaction.adjustedPlayerCount < 2 ||
    !interaction.displayedTotalIs200
  ) {
    throw new Error(
      `${route} slider did not atomically preserve the displayed 200-minute allocation: ${JSON.stringify(interaction)}`
    );
  }
  if (
    !interaction.inspectorChanged ||
    !interaction.selectedControlExpanded ||
    !interaction.selectionRestored
  ) {
    throw new Error(
      `${route} player selection did not update the inspector: ${JSON.stringify(interaction)}`
    );
  }
  console.log(
    `verified ${route}: grouped cards · reactive 200-minute sliders · player inspector`
  );
}

async function capture(
  window: BrowserWindow,
  file: string,
  route: string,
  targetWidth: number,
  targetHeight: number
): Promise<void> {
  await wait(180);
  const logicalViewport = await evaluate<{ height: number; width: number }>(
    window,
    `({ height: innerHeight, width: innerWidth })`
  );
  if (
    Math.abs(logicalViewport.width - targetWidth) > 2 ||
    Math.abs(logicalViewport.height - targetHeight) > 2
  ) {
    throw new Error(
      `Capture viewport ${logicalViewport.width}x${logicalViewport.height} does not match ${targetWidth}x${targetHeight}`
    );
  }
  const screenshot = (await window.webContents.debugger.sendCommand(
    "Page.captureScreenshot",
    {
      captureBeyondViewport: false,
      format: "png",
      fromSurface: true
    }
  )) as { data: string };
  const image = nativeImage.createFromBuffer(
    Buffer.from(screenshot.data, "base64")
  );
  const size = image.getSize();
  if (size.width !== targetWidth || size.height !== targetHeight) {
    throw new Error(
      `Capture artifact ${size.width}x${size.height} does not match ${targetWidth}x${targetHeight}`
    );
  }
  await writeFile(join(verifiedCaptureDirectory, file), image.toPNG());
  evidence.captures.push({
    file,
    height: size.height,
    logicalHeight: logicalViewport.height,
    logicalWidth: logicalViewport.width,
    route,
    width: size.width
  });
}

async function verifyProgramMarkRuntime(window: BrowserWindow): Promise<void> {
  const result = await evaluate<{
    assetCount: number;
    fallbackCount: number;
    recoveredFromImageError: boolean;
  }>(
    window,
    `(async () => {
      const wrappers = [...document.querySelectorAll("[data-program-mark-status]")];
      const assetWrappers = wrappers.filter(
        (wrapper) => wrapper.getAttribute("data-program-mark-status") === "asset"
      );
      if (assetWrappers.length === 0) {
        throw new Error("Expected at least one validated runtime program mark");
      }
      for (const wrapper of wrappers) {
        const image = wrapper.querySelector("img");
        const fallback = wrapper.querySelector(".team-mark__fallback");
        if (image !== null) {
          const source = new URL(image.currentSrc || image.src);
          if (
            source.origin !== location.origin ||
            !/^\\/program-marks\\/[0-9a-f]{64}\\.svg$/.test(source.pathname)
          ) {
            throw new Error("Program mark escaped its local content-addressed URL");
          }
          const decorative = image.getAttribute("aria-hidden") === "true";
          if (
            (decorative && image.alt !== "") ||
            (!decorative && !image.alt.endsWith(" program mark"))
          ) {
            throw new Error("Program mark image accessibility semantics are invalid");
          }
        } else if (fallback !== null) {
          const decorative = fallback.getAttribute("aria-hidden") === "true";
          if (
            (!decorative && fallback.getAttribute("role") !== "img") ||
            (!decorative && !fallback.getAttribute("aria-label")?.endsWith(" monogram"))
          ) {
            throw new Error("Program mark fallback accessibility semantics are invalid");
          }
        } else {
          throw new Error("Program mark has neither a validated image nor a monogram");
        }
      }

      const target = assetWrappers[0];
      const targetImage = target.querySelector("img");
      if (targetImage === null) {
        throw new Error("Program mark image disappeared before fallback test");
      }
      targetImage.src = new URL(
        "./program-marks/0000000000000000000000000000000000000000000000000000000000000000.svg",
        location.href
      ).href;
      targetImage.dispatchEvent(new Event("error"));
      const deadline = Date.now() + 2_000;
      while (
        target.getAttribute("data-program-mark-status") !== "monogram" &&
        Date.now() < deadline
      ) {
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      return {
        assetCount: assetWrappers.length,
        fallbackCount: wrappers.length - assetWrappers.length,
        recoveredFromImageError:
          target.getAttribute("data-program-mark-status") === "monogram" &&
          target.querySelector(".team-mark__fallback") !== null
      };
    })()`
  );
  if (!result.recoveredFromImageError) {
    throw new Error(
      "Program mark did not recover to a monogram after image error"
    );
  }
  console.log(
    `verified program marks: ${result.assetCount} assets, ${result.fallbackCount} monograms, image-error fallback passed`
  );
}

async function verifyCharacterPortraitRuntime(
  window: BrowserWindow,
  route: string
): Promise<void> {
  const result = await evaluate<{
    avatarCount: number;
    clippedAvatarCount: number;
    hiddenPortraitCount: number;
    pseudoIdentityPlateCount: number;
    renderedPortraitCount: number;
    visibleAvatarCount: number;
  }>(
    window,
    `(() => {
      const avatars = [...document.querySelectorAll(".character-avatar")];
      const visibleAvatars = avatars.filter((avatar) => {
        const bounds = avatar.getBoundingClientRect();
        return bounds.width >= 24 && bounds.height >= 24;
      });
      const directSvgs = visibleAvatars.map((avatar) =>
        avatar.querySelector(":scope > svg")
      );
      const portraitVisible = (svg) => {
        if (!(svg instanceof SVGElement)) return false;
        const style = getComputedStyle(svg);
        const bounds = svg.getBoundingClientRect();
        return (
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          Number(style.opacity) > 0 &&
          bounds.width >= 24 &&
          bounds.height >= 24 &&
          svg.querySelector(".character-avatar__face") !== null
        );
      };
      const pseudoIdentityPlateVisible = (avatar) =>
        ["::before", "::after"].some((pseudo) => {
          const style = getComputedStyle(avatar, pseudo);
          const content = style.content
            .replace(/^["']|["']$/g, "")
            .trim()
            .toUpperCase();
          return (
            style.display !== "none" &&
            style.visibility !== "hidden" &&
            Number(style.opacity) > 0 &&
            /^(PLYR|REC)$/.test(content)
          );
        });
      return {
        avatarCount: avatars.length,
        visibleAvatarCount: visibleAvatars.length,
        hiddenPortraitCount: directSvgs.filter((svg) => !portraitVisible(svg))
          .length,
        renderedPortraitCount: directSvgs.filter(portraitVisible).length,
        pseudoIdentityPlateCount: visibleAvatars.filter(
          pseudoIdentityPlateVisible
        ).length,
        clippedAvatarCount: visibleAvatars.filter(
          (avatar) =>
            avatar.scrollWidth - avatar.clientWidth > 1 ||
            avatar.scrollHeight - avatar.clientHeight > 1
        ).length
      };
    })()`
  );
  if (
    result.avatarCount === 0 ||
    result.visibleAvatarCount === 0 ||
    result.hiddenPortraitCount !== 0 ||
    result.renderedPortraitCount !== result.visibleAvatarCount ||
    result.pseudoIdentityPlateCount !== 0 ||
    result.clippedAvatarCount !== 0
  ) {
    throw new Error(
      `Character portrait regression on ${route}: ${JSON.stringify(result)}`
    );
  }
  console.log(
    `verified ${route}: ${result.renderedPortraitCount} deterministic portraits visible`
  );
}

async function verifyCareersPlayerIdentityRuntime(
  window: BrowserWindow,
  route: string
): Promise<void> {
  const result = await evaluate<{
    identityCount: number;
    narrowIdentityCount: number;
    stackedMetadataCount: number;
    wrappingCopyCount: number;
  }>(
    window,
    `(() => {
      const identities = [
        ...document.querySelectorAll(
          ".careers-player-button > .player-identity"
        )
      ].filter((identity) => {
        const bounds = identity.getBoundingClientRect();
        return bounds.width > 0 && bounds.height > 0;
      });
      return {
        identityCount: identities.length,
        narrowIdentityCount: identities.filter(
          (identity) => identity.getBoundingClientRect().width < 180
        ).length,
        stackedMetadataCount: identities.filter((identity) => {
          const name = identity.querySelector(".player-identity__copy strong");
          const metadata = identity.querySelector(
            ".player-identity__copy small"
          );
          if (!(name instanceof HTMLElement) || !(metadata instanceof HTMLElement)) {
            return false;
          }
          const nameBounds = name.getBoundingClientRect();
          const metadataBounds = metadata.getBoundingClientRect();
          return (
            nameBounds.width >= 48 &&
            metadataBounds.width >= 32 &&
            metadataBounds.top >= nameBounds.bottom - 1
          );
        }).length,
        wrappingCopyCount: identities.filter((identity) => {
          const copy = identity.querySelector(".player-identity__copy");
          if (!(copy instanceof HTMLElement)) return true;
          const style = getComputedStyle(copy.querySelector("strong") ?? copy);
          return (
            style.overflowWrap === "anywhere" ||
            style.whiteSpace !== "nowrap"
          );
        }).length
      };
    })()`
  );
  if (
    result.identityCount === 0 ||
    result.narrowIdentityCount !== 0 ||
    result.stackedMetadataCount !== result.identityCount ||
    result.wrappingCopyCount !== 0
  ) {
    throw new Error(
      `Careers player identity regression on ${route}: ${JSON.stringify(result)}`
    );
  }
  console.log(
    `verified ${route}: ${result.identityCount} Careers identities use full-width stacked metadata`
  );
}

async function verifyCareersDecisionRuntime(
  window: BrowserWindow,
  route: string
): Promise<void> {
  const initial = await evaluate<{
    deadlineCount: number;
    decisionLaneCount: number;
    enterPortalAvailable: boolean;
    overflowCount: number;
    retentionAvailable: boolean;
    withdrawAvailable: boolean;
  }>(
    window,
    `(() => {
      const actionLabels = [...document.querySelectorAll(
        ".careers-decision-action strong"
      )].map((element) => element.textContent?.trim() ?? "");
      const regions = [
        ...document.querySelectorAll(
          ".careers-deadline-rail, .careers-decisions, .careers-decision-lane"
        )
      ];
      return {
        deadlineCount: document.querySelectorAll(
          ".careers-deadline-rail > *"
        ).length,
        decisionLaneCount: document.querySelectorAll(
          ".careers-decision-lane"
        ).length,
        enterPortalAvailable: actionLabels.includes("Enter transfer portal"),
        overflowCount: regions.filter(
          (element) =>
            element instanceof HTMLElement &&
            element.scrollWidth - element.clientWidth > 1
        ).length,
        retentionAvailable:
          [...document.querySelectorAll("button")].some(
            (button) =>
              button.textContent?.trim() === "Hold retention conversation" &&
              !button.disabled
          ),
        withdrawAvailable: actionLabels.includes("Withdraw and return")
      };
    })()`
  );
  if (
    initial.deadlineCount !== 4 ||
    initial.decisionLaneCount !== 3 ||
    !initial.enterPortalAvailable ||
    !initial.retentionAvailable ||
    !initial.withdrawAvailable ||
    initial.overflowCount !== 0
  ) {
    throw new Error(
      `Careers decision-room regression on ${route}: ${JSON.stringify(initial)}`
    );
  }

  await clickButtonText(window, "Hold retention conversation");
  await pollText(window, "Retention conversation saved to the player career.");
  const persisted = await evaluate<{
    revision: string;
    saved: boolean;
  }>(
    window,
    `(() => ({
      revision:
        document.querySelector(".careers-decisions__heading > span small")
          ?.textContent?.trim() ?? "",
      saved:
        document.querySelector(".careers-workspace")
          ?.getAttribute("data-careers-command-state") === "saved"
    }))()`
  );
  if (
    !persisted.saved ||
    persisted.revision !== "Options update after every saved action"
  ) {
    throw new Error(
      `Careers decision did not return persisted state on ${route}: ${JSON.stringify(persisted)}`
    );
  }

  const staged = await evaluate<boolean>(
    window,
    `(() => {
      const target = [...document.querySelectorAll(
        ".careers-decision-action"
      )].find((button) =>
        button.querySelector("strong")?.textContent?.trim() ===
          "Enter transfer portal"
      );
      if (!(target instanceof HTMLButtonElement) || target.disabled) return false;
      target.click();
      return true;
    })()`
  );
  if (!staged) {
    throw new Error(`Could not stage a Careers departure on ${route}`);
  }
  await pollText(window, "Enter the transfer portal?");
  const confirmation = await evaluate<{
    modal: boolean;
    subject: boolean;
  }>(
    window,
    `(() => {
      const dialog = document.querySelector(
        '[role="alertdialog"][aria-modal="true"]'
      );
      return {
        modal: dialog !== null,
        subject:
          dialog?.getAttribute("data-command-confirmation") === "Marcus Cole"
      };
    })()`
  );
  if (!confirmation.modal || !confirmation.subject) {
    throw new Error(
      `Careers departure confirmation regression on ${route}: ${JSON.stringify(confirmation)}`
    );
  }
  await clickButtonText(window, "Keep current career state");
  console.log(
    `verified ${route}: deadline legality, persisted retention, and departure confirmation`
  );
}

async function setLogicalViewport(
  window: BrowserWindow,
  width: number,
  height: number
): Promise<void> {
  const debuggerApi = window.webContents.debugger;
  if (!debuggerApi.isAttached()) {
    debuggerApi.attach("1.3");
  }
  window.webContents.setZoomFactor(1);
  await debuggerApi.sendCommand("Emulation.setDeviceMetricsOverride", {
    deviceScaleFactor: 1,
    height,
    mobile: false,
    screenHeight: height,
    screenWidth: width,
    width
  });
  // Xvfb can leave the pointer over a control after resizing. Measure the
  // resting styles with the virtual pointer in the window's empty corner.
  await debuggerApi.sendCommand("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: 0,
    y: 0
  });
  await wait(220);
}

async function installRecruitingFixture(window: BrowserWindow): Promise<void> {
  await evaluate(
    window,
    `(() => {
      const pools = ["high-school", "transfer-portal", "junior-college", "international"];
      const firstNames = ["Caleb", "Malik", "Jace", "Eli", "Trey", "Calvin", "Noah", "Andres", "Darius", "Marcus", "Luca", "Jordan"];
      const lastNames = ["Rivers", "Townsend", "Holloway", "Mercer", "Nolan", "Redd", "Serrano", "Reyes", "Ellison", "Cole", "Wynn", "Fields"];
      const positions = ["SF", "PG", "C", "SG", "PF"];
      const prospects = Array.from({ length: 1547 }, (_, index) => ({
        playerId: "ply_rfixture" + String(index).padStart(8, "0"),
        firstName: firstNames[index % firstNames.length],
        lastName: lastNames[(index * 5) % lastNames.length],
        position: positions[index % positions.length],
        pool: pools[index % pools.length],
        originRegion: ["Pacific", "Atlantic", "Midwest", "International"][index % 4],
        heightInches: 74 + (index % 8),
        weightPounds: 175 + (index % 12) * 6,
        classLabel: "2027",
        archetype: ["3-and-D wing", "Table-setting creator", "Rim protector", "Movement shooter"][index % 4],
        nationalRank: index + 1,
        positionRank: 3 + index,
        stars: index < 3 ? 4 : 3,
        publicGrade: 770 - (index % 30) * 8,
        marketCents: 21_000_000 - (index % 30) * 600_000,
        minimumCents: 10_500_000 - (index % 30) * 300_000,
        overallLow: 580 + (index % 30) * 4,
        overallHigh: 760 + (index % 30) * 4,
        overallEstimate: 670 + (index % 30) * 4,
        scoutingConfidence: 28 + (index % 18) * 4,
        scoutingUncertainty: 180,
        onBoard: index < 9,
        priority: index === 0 ? "must-have" : index < 4 ? "priority" : "watch",
        attentionThisWeek: index < 5 ? 14 - index * 2 : 0,
        totalAttention: index < 5 ? 34 + index * 8 : 0,
        interestScore: 880 - (index % 3) * 80,
        standing: 1 + (index % 3),
        topSchools: [
          { programId: "prg_00000144", programName: "Quartz Falls", score: 880 - (index % 3) * 80 },
          { programId: "prg_00000314", programName: "Northstar Mesa", score: 820 },
          { programId: "prg_00000215", programName: "Dawn Bend", score: 760 }
        ].sort((a, b) => b.score - a.score),
        priorityFits: [670, 760, 820],
        scouted: true,
        topPriorities: ["Playing time", "Winning", "Development"],
        commitmentStatus: index === 2
          ? "Top group"
          : index === 4
            ? "Firm verbal"
            : "Open",
        scheduledVisits: index === 0
          ? [{ visitId: "visit-campus-1", week: 4, status: "scheduled" }]
          : [],
        completedVisits: []
      }));
      let budgetReady = false;
      const recruitingResult = (cursor) => {
        const pageStart = cursor === undefined ? 0 : prospects.findIndex((player) => player.playerId === cursor) + 1;
        return {
          contractVersion: 1,
          requestId: "visual-recruiting-fixture",
          status: budgetReady ? "loaded" : "blocked",
          idempotentReplay: false,
          board: {
            revision: 7,
            digest: "a".repeat(64),
            checkpointDigest: "b".repeat(64),
            ...(budgetReady
              ? {
                  economyRevision: 3,
                  economyDigest: "c".repeat(64)
                }
              : {}),
            week: 3,
            day: 48,
            weekPlan: { resetDay: 52, open: true, visitsDue: 0, finalOffers: 0 },
            seasonYear: 2026,
            phase: "offseason",
            program: {
              id: "prg_00000144",
              name: "Quartz Falls",
              shortName: "Quartz Falls",
              primaryColor: "#4D161A",
              secondaryColor: "#F9ECFA"
            },
            weeklyAttentionBudget: 100,
            attentionUsed: 50,
            attentionRemaining: 50,
            visitsRemaining: 5,
            availableCents: 32500000, reservedCents: 0, vacancies: 4,
            totalProspectCount: 1547,
            pageLimit: 50,
            ...(pageStart + 50 < prospects.length
              ? { nextCursor: prospects[pageStart + 49].playerId }
              : {}),
            prospects: prospects.slice(pageStart, pageStart + 50)
          },
          ...(budgetReady
            ? {}
            : {
                blocker: {
                  code: "economy-ledger-required",
                  message: "Offers and NIL terms remain locked until the economy ledger is integrated."
                }
              })
        };
      };
      const nativeFetch = globalThis.fetch.bind(globalThis);
      Object.defineProperty(globalThis, "fetch", {
        configurable: true,
        value: async (input, init) => {
          const url =
            typeof input === "string"
              ? input
              : input instanceof URL
                ? input.href
                : input.url;
          if (url.endsWith("/__cbb-preview-api") && typeof init?.body === "string") {
            const request = JSON.parse(init.body);
            if (request.method === "initializeEconomy") {
              budgetReady = true;
              return new Response(
                JSON.stringify({ ok: true, result: { status: "initialized" } }),
                {
                  headers: { "Content-Type": "application/json" },
                  status: 200
                }
              );
            }
            if (request.method === "loadRecruitingBoard") {
              return new Response(
                JSON.stringify({
                  ok: true,
                  result: recruitingResult(request.request?.cursor)
                }),
                {
                  headers: { "Content-Type": "application/json" },
                  status: 200
                }
              );
            }
          }
          return nativeFetch(input, init);
        },
        writable: true
      });
      return true;
    })()`
  );
}

async function run(): Promise<void> {
  await mkdir(verifiedCaptureDirectory, { recursive: true });
  const preloadDirectory = dirname(verifiedResultPath);
  await mkdir(preloadDirectory, { recursive: true });
  const fixturePreloads = new Map<
    | "authority"
    | "empty"
    | "institutional-incumbent"
    | "institutional-vacancy"
    | "needs-control"
    | "offseason-review",
    string
  >([
    ["authority", join(preloadDirectory, "visual-authority-preload.cjs")],
    ["empty", join(preloadDirectory, "visual-empty-preload.cjs")],
    [
      "institutional-incumbent",
      join(preloadDirectory, "visual-institutional-incumbent-preload.cjs")
    ],
    [
      "institutional-vacancy",
      join(preloadDirectory, "visual-institutional-vacancy-preload.cjs")
    ],
    [
      "needs-control",
      join(preloadDirectory, "visual-needs-control-preload.cjs")
    ],
    [
      "offseason-review",
      join(preloadDirectory, "visual-offseason-review-preload.cjs")
    ]
  ]);
  await Promise.all(
    [...fixturePreloads].map(async ([fixture, preloadPath]) => {
      await writeFile(
        preloadPath,
        createInitialFixturePreload(fixture),
        "utf8"
      );
    })
  );
  const allRoutes = [
    {
      file: "premium-dashboard-1680.png",
      fixture: "authority",
      height: 909,
      heading: fixtureWeekHeading,
      readyText: fixtureWeekHeading,
      route: "week-dashboard",
      width: 1680
    },
    {
      file: "premium-empty-dashboard-1680.png",
      fixture: "empty",
      height: 909,
      heading: "Start your dynasty",
      readyText: "No dynasty save exists",
      route: "empty-dashboard",
      width: 1680
    },
    {
      file: "premium-recruiting-1680.png",
      fixture: "authority",
      height: 909,
      heading: "Recruiting",
      label: "Recruiting",
      readyText: "Recruiting board",
      recruitingFixture: true,
      route: "recruiting",
      width: 1680
    },
    {
      file: "premium-live-game-launch-1680.png",
      fixture: "authority",
      height: 909,
      heading: "Gamecast",
      entryButtonText: "Choose how to play",
      label: "Home",
      readyText: "Choose your game experience",
      route: "live-game-launch",
      width: 1680
    },
    {
      file: "premium-live-game-1680.png",
      fixture: "authority",
      height: 909,
      heading: "Gamecast",
      entryButtonText: "Choose how to play",
      label: "Home",
      readyText: "Game preview",
      route: "live-game",
      startLiveSession: true,
      width: 1680
    },
    {
      buttonText: "Open latest recap",
      file: "premium-live-game-analytics-1680.png",
      fixture: "authority",
      freshWindow: true,
      height: 909,
      heading: "Gamecast",
      entryButtonText: "Choose how to play",
      label: "Home",
      readyText: "Final saved",
      route: "live-game-analytics",
      width: 1680
    },
    {
      file: "premium-game-plan-1680.png",
      fixture: "authority",
      freshWindow: true,
      height: 909,
      heading: "Game Plan",
      label: "Game Plan",
      readyText: "Possession plan",
      route: "game-plan",
      strategySection: "game-plan",
      width: 1680
    },
    {
      file: "premium-schemes-1680.png",
      fixture: "authority",
      freshWindow: true,
      height: 909,
      heading: "Playbook",
      label: "Playbook",
      readyText: "Installed system",
      route: "schemes",
      strategySection: "schemes",
      width: 1680
    },
    {
      file: "premium-development-1680.png",
      fixture: "authority",
      height: 909,
      heading: "Practice",
      label: "Practice",
      readyText: "Weekly practice plan",
      route: "practice-development",
      width: 1680
    },
    {
      file: "premium-my-team-1680.png",
      fixture: "authority",
      height: 909,
      heading: "My Team",
      label: "My Team",
      readyText: "Personnel ledger",
      route: "my-team",
      width: 1680
    },
    {
      capturePlayerDossier: "my-team",
      file: "premium-my-team-dossier-1680.png",
      fixture: "authority",
      freshWindow: true,
      height: 909,
      heading: "My Team",
      label: "My Team",
      readyText: "Personnel ledger",
      route: "my-team-dossier",
      width: 1680
    },
    {
      file: "premium-rotations-1680.png",
      fixture: "authority",
      height: 909,
      heading: "Rotation",
      label: "Rotation",
      readyText: "Minute targets",
      route: "rotation",
      width: 1680
    },
    {
      file: "premium-staff-1680.png",
      fixture: "authority",
      height: 909,
      heading: "Coach's Office",
      label: "Coach's Office",
      readyText: "Staff & career",
      route: "staff",
      width: 1680
    },
    {
      file: "premium-coach-hiring-1680.png",
      fixture: "institutional-vacancy",
      freshWindow: true,
      height: 909,
      heading: "Coach's Office",
      institutionalDocket: "hire",
      label: "Coach's Office",
      readyText: "Fill the head-coach vacancy",
      route: "staff-coach-hiring",
      width: 1680
    },
    {
      file: "premium-coach-separation-1680.png",
      fixture: "institutional-incumbent",
      freshWindow: true,
      height: 909,
      heading: "Coach's Office",
      institutionalDocket: "separation",
      label: "Coach's Office",
      readyText: "Head coach status",
      route: "staff-coach-separation",
      width: 1680
    },
    {
      file: "premium-coaching-carousel-1680.png",
      fixture: "authority",
      focusCoachingCarousel: true,
      height: 909,
      heading: "Coach's Office",
      label: "Coach's Office",
      readyText: "Published job decisions",
      route: "staff-carousel",
      width: 1680
    },
    {
      file: "premium-facilities-1680.png",
      fixture: "authority",
      height: 909,
      heading: "Facilities",
      label: "Facilities",
      readyText: "Facilities & capital plan",
      route: "facilities",
      width: 1680
    },
    {
      file: "premium-capital-authorization-1680.png",
      fixture: "institutional-incumbent",
      freshWindow: true,
      height: 909,
      heading: "Facilities",
      institutionalDocket: "capital",
      label: "Facilities",
      readyText: "Fund a facility decision",
      route: "facilities-capital-authorization",
      width: 1680
    },
    {
      file: "premium-economy-1680.png",
      fixture: "authority",
      height: 909,
      heading: "Finances & Boosters",
      label: "Finances & Boosters",
      readyText: "Review next payment",
      route: "finances-boosters",
      width: 1680
    },
    {
      file: "premium-booster-operations-1680.png",
      financeSection: "booster-operations",
      fixture: "authority",
      freshWindow: true,
      height: 909,
      heading: "Finances & Boosters",
      label: "Finances & Boosters",
      readyText: "Booster operations",
      route: "finances-boosters-funding",
      width: 1680
    },
    {
      file: "premium-careers-1680.png",
      fixture: "authority",
      height: 909,
      heading: "NIL & Retention",
      label: "NIL & Retention",
      readyText: "Roster Retention",
      route: "nil-retention",
      width: 1680
    },
    {
      afterOffseasonReviewHeading: "NIL & Retention",
      afterOffseasonReviewLabel: "NIL & Retention",
      file: "premium-offseason-player-decision-1680.png",
      fixture: "offseason-review",
      freshWindow: true,
      height: 909,
      heading: "Team Schedule",
      label: "Schedule",
      prepareOffseasonReview: true,
      readyText: "Back to offseason review",
      route: "nil-retention-offseason-review",
      width: 1680
    },
    {
      afterOffseasonReviewHeading: "Coach's Office",
      afterOffseasonReviewLabel: "Coach's Office",
      file: "premium-offseason-coach-decision-1680.png",
      fixture: "offseason-review",
      freshWindow: true,
      height: 909,
      heading: "Team Schedule",
      label: "Schedule",
      prepareOffseasonReview: true,
      readyText: "Back to offseason review",
      route: "staff-offseason-review",
      width: 1680
    },
    {
      file: "premium-recovery-1680.png",
      fixture: "authority",
      height: 909,
      heading: "Settings",
      label: "Settings",
      readyText: "Backup & restore",
      route: "settings",
      verifyRecovery: true,
      width: 1680
    },
    {
      buttonText: "Create a dynasty",
      file: "premium-new-dynasty-1680.png",
      fixture: "empty",
      height: 909,
      heading: "New Dynasty",
      route: "new-dynasty",
      width: 1680
    },
    {
      file: "premium-appointment-1680.png",
      fixture: "needs-control",
      height: 909,
      heading: "Choose your sideline.",
      route: "appointment",
      selectProgramId: "prg_00000144",
      verifyAppointment: true,
      width: 1680
    },
    {
      file: "premium-inbox-1680.png",
      fixture: "authority",
      height: 909,
      heading: "Inbox",
      label: "League News",
      readyText: "Current updates",
      route: "inbox-news",
      width: 1680
    },
    {
      file: "premium-program-overview-1680.png",
      fixture: "authority",
      height: 909,
      heading: "Program Overview",
      label: "Program Overview",
      readyText: "Program health",
      route: "program-overview",
      width: 1680
    },
    {
      file: "premium-schedule-1680.png",
      fixture: "authority",
      freshWindow: true,
      height: 909,
      heading: "Team Schedule",
      label: "Schedule",
      readyText: "Dawn Bend is ready",
      route: "schedule-ledger",
      width: 1680
    },
    {
      file: "premium-league-overview-1680.png",
      fixture: "authority",
      freshWindow: true,
      height: 909,
      heading: "League Overview",
      label: "League",
      readyText: "National poll board",
      route: "league-overview",
      width: 1680
    },
    {
      file: "premium-standings-1680.png",
      fixture: "authority",
      freshWindow: true,
      height: 909,
      heading: "Standings",
      label: "Standings",
      readyText: "Summit Coast standings",
      route: "standings-table",
      width: 1680
    },
    {
      file: "premium-rankings-1680.png",
      fixture: "authority",
      freshWindow: true,
      height: 909,
      heading: "Rankings",
      label: "Rankings",
      readyText: "Four current polls",
      route: "rankings-polls",
      width: 1680
    },
    {
      file: "premium-national-tournament-1680.png",
      fixture: "authority",
      height: 909,
      heading: "National Tournament",
      label: "National Tournament",
      readyText: "Selection watch",
      route: "national-tournament",
      width: 1680
    },
    {
      file: "premium-history-1680.png",
      fixture: "authority",
      height: 909,
      heading: "History",
      label: "History",
      readyText: "Current season",
      route: "history",
      width: 1680
    },
    {
      file: "premium-archive-honors-1680.png",
      fixture: "authority",
      height: 909,
      heading: "History",
      label: "History",
      readyText: "Current season",
      route: "archive-honors",
      selectArchivedSeasonYear: 2025,
      width: 1680
    },
    {
      file: "premium-scores-recaps-1680.png",
      fixture: "authority",
      height: 909,
      heading: "Scores",
      label: "Scores",
      readyText: "League-wide finals only",
      route: "scores-recaps",
      width: 1680
    },
    {
      file: "premium-statistics-1680.png",
      fixture: "authority",
      freshWindow: true,
      height: 909,
      heading: "Statistics",
      label: "Statistics",
      readyText: "Player and team record books",
      route: "statistics-record-book",
      statisticsSection: "teams",
      width: 1680
    },
    {
      file: "premium-statistics-players-1680.png",
      fixture: "authority",
      freshWindow: true,
      height: 909,
      heading: "Statistics",
      label: "Statistics",
      readyText: "2026 player statistics",
      route: "statistics-players",
      width: 1680
    },
    {
      capturePlayerDossier: "statistics",
      file: "premium-statistics-player-dossier-1680.png",
      fixture: "authority",
      freshWindow: true,
      height: 909,
      heading: "Statistics",
      label: "Statistics",
      readyText: "2026 player statistics",
      route: "statistics-players-dossier",
      width: 1680
    },
    {
      file: "premium-leaderboards-1680.png",
      fixture: "authority",
      freshWindow: true,
      height: 909,
      heading: "Record Book",
      label: "Records",
      readyText: "Current-season national leaders",
      route: "leaderboards-record-book",
      width: 1680
    },
    {
      file: "premium-offseason-review-1680.png",
      fixture: "offseason-review",
      height: 909,
      heading: "Team Schedule",
      label: "Schedule",
      prepareOffseasonReview: true,
      readyText: "2026 season review",
      route: "offseason-review",
      width: 1680
    },
    {
      file: "premium-dashboard-1280.png",
      fixture: "authority",
      height: 800,
      heading: fixtureWeekHeading,
      readyText: fixtureWeekHeading,
      route: "week-dashboard-medium",
      width: 1280
    },
    {
      file: "premium-recruiting-1280.png",
      fixture: "authority",
      height: 800,
      heading: "Recruiting",
      label: "Recruiting",
      readyText: "Recruiting board",
      recruitingFixture: true,
      route: "recruiting-medium",
      width: 1280
    },
    {
      file: "premium-my-team-1280.png",
      fixture: "authority",
      height: 800,
      heading: "My Team",
      label: "My Team",
      readyText: "Personnel ledger",
      route: "my-team-medium",
      width: 1280
    },
    {
      file: "premium-dashboard-1024.png",
      fixture: "authority",
      height: 768,
      heading: fixtureWeekHeading,
      readyText: fixtureWeekHeading,
      route: "week-dashboard-compact",
      width: 1024
    },
    {
      file: "premium-empty-dashboard-1024.png",
      fixture: "empty",
      height: 768,
      heading: "Start your dynasty",
      readyText: "No dynasty save exists",
      route: "empty-dashboard-compact",
      width: 1024
    },
    {
      file: "premium-live-game-launch-1024.png",
      fixture: "authority",
      height: 768,
      heading: "Gamecast",
      entryButtonText: "Choose how to play",
      label: "Home",
      readyText: "Choose your game experience",
      route: "live-game-launch-compact",
      width: 1024
    },
    {
      file: "premium-live-game-1024.png",
      fixture: "authority",
      height: 768,
      heading: "Gamecast",
      entryButtonText: "Choose how to play",
      label: "Home",
      readyText: "Game preview",
      route: "live-game-compact",
      startLiveSession: true,
      width: 1024
    },
    {
      buttonText: "Open latest recap",
      file: "premium-live-game-analytics-1024.png",
      fixture: "authority",
      freshWindow: true,
      height: 768,
      heading: "Gamecast",
      entryButtonText: "Choose how to play",
      label: "Home",
      readyText: "Final saved",
      route: "live-game-analytics-compact",
      width: 1024
    },
    {
      file: "premium-game-plan-1024.png",
      fixture: "authority",
      freshWindow: true,
      height: 768,
      heading: "Game Plan",
      label: "Game Plan",
      readyText: "Possession plan",
      route: "game-plan-compact",
      strategySection: "game-plan",
      width: 1024
    },
    {
      file: "premium-schemes-1024.png",
      fixture: "authority",
      freshWindow: true,
      height: 768,
      heading: "Playbook",
      label: "Playbook",
      readyText: "Installed system",
      route: "schemes-compact",
      strategySection: "schemes",
      width: 1024
    },
    {
      file: "premium-recruiting-1024.png",
      fixture: "authority",
      height: 768,
      heading: "Recruiting",
      label: "Recruiting",
      readyText: "Recruiting board",
      recruitingFixture: true,
      route: "recruiting-compact",
      width: 1024
    },
    {
      file: "premium-development-1024.png",
      fixture: "authority",
      height: 768,
      heading: "Practice",
      label: "Practice",
      readyText: "Weekly practice plan",
      route: "practice-development-compact",
      width: 1024
    },
    {
      file: "premium-my-team-1024.png",
      fixture: "authority",
      height: 768,
      heading: "My Team",
      label: "My Team",
      readyText: "Personnel ledger",
      route: "my-team-compact",
      width: 1024
    },
    {
      capturePlayerDossier: "my-team",
      file: "premium-my-team-dossier-1024.png",
      fixture: "authority",
      freshWindow: true,
      height: 768,
      heading: "My Team",
      label: "My Team",
      readyText: "Personnel ledger",
      route: "my-team-dossier-compact",
      width: 1024
    },
    {
      file: "premium-rotations-1024.png",
      fixture: "authority",
      height: 768,
      heading: "Rotation",
      label: "Rotation",
      readyText: "Minute targets",
      route: "rotation-compact",
      width: 1024
    },
    {
      file: "premium-staff-1024.png",
      fixture: "authority",
      height: 768,
      heading: "Coach's Office",
      label: "Coach's Office",
      readyText: "Staff & career",
      route: "staff-compact",
      width: 1024
    },
    {
      file: "premium-coach-hiring-1024.png",
      fixture: "institutional-vacancy",
      freshWindow: true,
      height: 768,
      heading: "Coach's Office",
      institutionalDocket: "hire",
      label: "Coach's Office",
      readyText: "Fill the head-coach vacancy",
      route: "staff-coach-hiring-compact",
      width: 1024
    },
    {
      file: "premium-coach-separation-1024.png",
      fixture: "institutional-incumbent",
      freshWindow: true,
      height: 768,
      heading: "Coach's Office",
      institutionalDocket: "separation",
      label: "Coach's Office",
      readyText: "Head coach status",
      route: "staff-coach-separation-compact",
      width: 1024
    },
    {
      file: "premium-coaching-carousel-1024.png",
      fixture: "authority",
      focusCoachingCarousel: true,
      height: 768,
      heading: "Coach's Office",
      label: "Coach's Office",
      readyText: "Published job decisions",
      route: "staff-carousel-compact",
      width: 1024
    },
    {
      file: "premium-facilities-1024.png",
      fixture: "authority",
      height: 768,
      heading: "Facilities",
      label: "Facilities",
      readyText: "Facilities & capital plan",
      route: "facilities-compact",
      width: 1024
    },
    {
      file: "premium-capital-authorization-1024.png",
      fixture: "institutional-incumbent",
      freshWindow: true,
      height: 768,
      heading: "Facilities",
      institutionalDocket: "capital",
      label: "Facilities",
      readyText: "Fund a facility decision",
      route: "facilities-capital-authorization-compact",
      width: 1024
    },
    {
      file: "premium-economy-1024.png",
      fixture: "authority",
      height: 768,
      heading: "Finances & Boosters",
      label: "Finances & Boosters",
      readyText: "Review next payment",
      route: "finances-boosters-compact",
      width: 1024
    },
    {
      file: "premium-booster-operations-1024.png",
      financeSection: "booster-operations",
      fixture: "authority",
      freshWindow: true,
      height: 768,
      heading: "Finances & Boosters",
      label: "Finances & Boosters",
      readyText: "Booster operations",
      route: "finances-boosters-funding-compact",
      width: 1024
    },
    {
      file: "premium-careers-1024.png",
      fixture: "authority",
      height: 768,
      heading: "NIL & Retention",
      label: "NIL & Retention",
      readyText: "Roster Retention",
      route: "nil-retention-compact",
      width: 1024
    },
    {
      afterOffseasonReviewHeading: "NIL & Retention",
      afterOffseasonReviewLabel: "NIL & Retention",
      file: "premium-offseason-player-decision-1024.png",
      fixture: "offseason-review",
      freshWindow: true,
      height: 768,
      heading: "Team Schedule",
      label: "Schedule",
      prepareOffseasonReview: true,
      readyText: "Back to offseason review",
      route: "nil-retention-offseason-review-compact",
      width: 1024
    },
    {
      afterOffseasonReviewHeading: "Coach's Office",
      afterOffseasonReviewLabel: "Coach's Office",
      file: "premium-offseason-coach-decision-1024.png",
      fixture: "offseason-review",
      freshWindow: true,
      height: 768,
      heading: "Team Schedule",
      label: "Schedule",
      prepareOffseasonReview: true,
      readyText: "Back to offseason review",
      route: "staff-offseason-review-compact",
      width: 1024
    },
    {
      file: "premium-inbox-1024.png",
      fixture: "authority",
      height: 768,
      heading: "Inbox",
      label: "League News",
      readyText: "Current updates",
      route: "inbox-news-compact",
      width: 1024
    },
    {
      file: "premium-program-overview-1024.png",
      fixture: "authority",
      height: 768,
      heading: "Program Overview",
      label: "Program Overview",
      readyText: "Program health",
      route: "program-overview-compact",
      width: 1024
    },
    {
      file: "premium-schedule-1024.png",
      fixture: "authority",
      freshWindow: true,
      height: 768,
      heading: "Team Schedule",
      label: "Schedule",
      readyText: "Dawn Bend is ready",
      route: "schedule-ledger-compact",
      width: 1024
    },
    {
      file: "premium-league-overview-1024.png",
      fixture: "authority",
      freshWindow: true,
      height: 768,
      heading: "League Overview",
      label: "League",
      readyText: "National poll board",
      route: "league-overview-compact",
      width: 1024
    },
    {
      file: "premium-standings-1024.png",
      fixture: "authority",
      freshWindow: true,
      height: 768,
      heading: "Standings",
      label: "Standings",
      readyText: "Summit Coast standings",
      route: "standings-table-compact",
      width: 1024
    },
    {
      file: "premium-rankings-1024.png",
      fixture: "authority",
      freshWindow: true,
      height: 768,
      heading: "Rankings",
      label: "Rankings",
      readyText: "Four current polls",
      route: "rankings-polls-compact",
      width: 1024
    },
    {
      file: "premium-national-tournament-1024.png",
      fixture: "authority",
      height: 768,
      heading: "National Tournament",
      label: "National Tournament",
      readyText: "Selection watch",
      route: "national-tournament-compact",
      width: 1024
    },
    {
      file: "premium-history-1024.png",
      fixture: "authority",
      height: 768,
      heading: "History",
      label: "History",
      readyText: "Current season",
      route: "history-compact",
      width: 1024
    },
    {
      file: "premium-archive-honors-1024.png",
      fixture: "authority",
      height: 768,
      heading: "History",
      label: "History",
      readyText: "Current season",
      route: "archive-honors-compact",
      selectArchivedSeasonYear: 2025,
      width: 1024
    },
    {
      file: "premium-scores-recaps-1024.png",
      fixture: "authority",
      height: 768,
      heading: "Scores",
      label: "Scores",
      readyText: "League-wide finals only",
      route: "scores-recaps-compact",
      width: 1024
    },
    {
      file: "premium-statistics-1024.png",
      fixture: "authority",
      freshWindow: true,
      height: 768,
      heading: "Statistics",
      label: "Statistics",
      readyText: "Player and team record books",
      route: "statistics-record-book-compact",
      statisticsSection: "teams",
      width: 1024
    },
    {
      file: "premium-statistics-players-1024.png",
      fixture: "authority",
      freshWindow: true,
      height: 768,
      heading: "Statistics",
      label: "Statistics",
      readyText: "2026 player statistics",
      route: "statistics-players-compact",
      width: 1024
    },
    {
      capturePlayerDossier: "statistics",
      file: "premium-statistics-player-dossier-1024.png",
      fixture: "authority",
      freshWindow: true,
      height: 768,
      heading: "Statistics",
      label: "Statistics",
      readyText: "2026 player statistics",
      route: "statistics-players-dossier-compact",
      width: 1024
    },
    {
      file: "premium-leaderboards-1024.png",
      fixture: "authority",
      freshWindow: true,
      height: 768,
      heading: "Record Book",
      label: "Records",
      readyText: "Current-season national leaders",
      route: "leaderboards-record-book-compact",
      width: 1024
    },
    {
      file: "premium-offseason-review-1024.png",
      fixture: "offseason-review",
      height: 768,
      heading: "Team Schedule",
      label: "Schedule",
      prepareOffseasonReview: true,
      readyText: "2026 season review",
      route: "offseason-review-compact",
      width: 1024
    },
    {
      file: "premium-recovery-1024.png",
      fixture: "authority",
      height: 768,
      heading: "Settings",
      label: "Settings",
      readyText: "Backup & restore",
      route: "settings-compact",
      verifyRecovery: true,
      width: 1024
    },
    {
      buttonText: "Create a dynasty",
      file: "premium-new-dynasty-1024.png",
      fixture: "empty",
      height: 768,
      heading: "New Dynasty",
      route: "new-dynasty-compact",
      width: 1024
    },
    {
      file: "premium-appointment-1024.png",
      fixture: "needs-control",
      height: 768,
      heading: "Choose your sideline.",
      route: "appointment-compact",
      selectProgramId: "prg_00000144",
      verifyAppointment: true,
      width: 1024
    }
  ] as const;
  const requestedFiles = new Set(
    (process.env.CBB_VISUAL_CAPTURE_FILES ?? "")
      .split(",")
      .map((file) => file.trim())
      .filter(Boolean)
  );
  const routes =
    requestedFiles.size === 0
      ? allRoutes
      : allRoutes.filter(({ file }) => requestedFiles.has(file));
  if (requestedFiles.size > 0 && routes.length !== requestedFiles.size) {
    throw new Error("Visual capture filter includes an unknown file");
  }
  const captureWindows = new Map<string, BrowserWindow>();

  try {
    for (const route of routes) {
      console.log(`starting ${route.route} -> ${route.file}`);
      const fixture = "fixture" in route ? route.fixture : ("demo" as const);
      const windowKey = `${route.width}x${route.height}:${fixture}${
        "freshWindow" in route && route.freshWindow === true
          ? `:${route.route}`
          : ""
      }`;
      let window = captureWindows.get(windowKey);
      if (window === undefined) {
        const preload =
          fixture === "demo" ? undefined : fixturePreloads.get(fixture);
        window = new BrowserWindow({
          backgroundColor: "#030912",
          height: route.height,
          show: false,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            ...(preload === undefined ? {} : { preload }),
            sandbox: true,
            webSecurity: true
          },
          width: route.width
        });
        window.webContents.on("console-message", (_event, level, message) => {
          console.log(`renderer console ${route.route} [${level}]: ${message}`);
        });
        window.webContents.on("did-fail-load", (_event, code, description) => {
          console.log(
            `renderer load failed ${route.route}: ${code} ${description}`
          );
        });
        window.webContents.on("preload-error", (_event, path, error) => {
          console.log(
            `renderer preload failed ${route.route}: ${path} ${error.message}`
          );
        });
        window.webContents.on("render-process-gone", (_event, details) => {
          console.log(
            `renderer process gone ${route.route}: ${details.reason} ${details.exitCode}`
          );
        });
        window.on("unresponsive", () => {
          console.log(`renderer unresponsive ${route.route}`);
        });
        captureWindows.set(windowKey, window);
        console.log(`created ${fixture} window for ${route.route}`);
        await window.loadURL(verifiedDevelopmentUrl);
        console.log(`loaded renderer for ${route.route}`);
        await pollInitialHeading(window);
        console.log(`resolved initial heading for ${route.route}`);
        window.show();
      }
      if ("recruitingFixture" in route && route.recruitingFixture === true) {
        await installRecruitingFixture(window);
      }
      if ("label" in route) {
        await navigate(window, route.label);
        if ("entryButtonText" in route) {
          await clickButtonText(window, route.entryButtonText);
        }
        await pollHeading(window, route.heading);
        await verifyActiveNavigation(
          window,
          navigationWorkspaceLabel(route.label)
        );
        await verifyRouteTransition(window);
        console.log(`navigated ${route.route}`);
      }
      if ("buttonText" in route) {
        await clickButtonText(window, route.buttonText);
        await pollHeading(
          window,
          route.route.startsWith("live-game-analytics")
            ? "Game recap"
            : route.heading
        );
      }
      if ("financeSection" in route) {
        const selected = await evaluate<boolean>(
          window,
          `(() => {
            const workspace = document.querySelector(
              "[data-route-workspace='finance']"
            );
            const label =
              ${JSON.stringify(
                route.financeSection === "booster-operations"
                  ? "Booster operations"
                  : "Player ledger"
              )};
            const tab = [...(workspace?.querySelectorAll(
              ".route-workspace__tabs [role='tab']"
            ) ?? [])].find(
              (candidate) =>
                candidate.querySelector("strong")?.textContent?.trim() === label
            );
            if (!(tab instanceof HTMLButtonElement)) return false;
            tab.click();
            return true;
          })()`
        );
        if (!selected) {
          throw new Error(
            `${route.route} could not select ${route.financeSection}`
          );
        }
      }
      if (
        "prepareOffseasonReview" in route &&
        route.prepareOffseasonReview === true
      ) {
        const reviewRequested = await evaluate<boolean>(
          window,
          `(() => {
            const button = document.querySelector(".season-flow-cta");
            if (!(button instanceof HTMLButtonElement)) return false;
            button.click();
            return true;
          })()`
        );
        if (!reviewRequested) {
          throw new Error("Could not request the offseason review fixture");
        }
      }
      if (
        "afterOffseasonReviewLabel" in route &&
        typeof route.afterOffseasonReviewLabel === "string"
      ) {
        await navigate(window, route.afterOffseasonReviewLabel);
        await pollHeading(window, route.afterOffseasonReviewHeading);
        await verifyActiveNavigation(
          window,
          navigationWorkspaceLabel(route.afterOffseasonReviewLabel)
        );
        await verifyRouteTransition(window);
        console.log(`opened retained decision route ${route.route}`);
      }
      if ("readyText" in route) {
        if ("recruitingFixture" in route) {
          // The fixture exercises the full class after the initial target list.
          await pollText(window, "Targets", ".rc-tabs [aria-pressed='true']");
          await clickButtonText(window, "Class");
          await pollText(window, "Class", ".rc-tabs [aria-pressed='true']");
        }
        await pollText(
          window,
          route.readyText,
          "recruitingFixture" in route
            ? ".recruiting-workspace:has(.recruiting-prospect-identity:enabled)"
            : "body"
        );
        console.log(`resolved ready state for ${route.route}`);
      }
      if ("statisticsSection" in route) {
        const selected = await evaluate<boolean>(
          window,
          `(() => {
            const workspace = document.querySelector(
              "[data-route-workspace='statistics']"
            );
            const label = ${JSON.stringify(
              route.statisticsSection === "teams" ? "Teams" : "Players"
            )};
            const tab = [...(workspace?.querySelectorAll(
              ".route-workspace__tabs [role='tab']"
            ) ?? [])].find(
              (candidate) =>
                candidate.querySelector("strong")?.textContent?.trim() === label
            );
            if (!(tab instanceof HTMLButtonElement)) return false;
            tab.click();
            return true;
          })()`
        );
        if (!selected) {
          throw new Error(
            `${route.route} could not select ${route.statisticsSection}`
          );
        }
        await pollText(window, "Team averages");
      }
      if ("selectArchivedSeasonYear" in route) {
        const openedNationalHistory = await evaluate<boolean>(
          window,
          `(() => {
            const tab = document.querySelector("#history-perspective-tab-national");
            if (!(tab instanceof HTMLButtonElement)) return false;
            tab.click();
            return true;
          })()`
        );
        if (!openedNationalHistory) {
          throw new Error(`${route.route} could not open National history`);
        }
        await wait(80);
        const selected = await evaluate<boolean>(
          window,
          `(() => {
            const year = ${JSON.stringify(route.selectArchivedSeasonYear)};
            const tab = [...document.querySelectorAll(
              ".history-season-picker [role='tab']"
            )].find((candidate) =>
              candidate.textContent?.trim().startsWith(String(year))
            );
            if (!(tab instanceof HTMLButtonElement)) return false;
            tab.click();
            return true;
          })()`
        );
        if (!selected) {
          throw new Error(
            `${route.route} could not select archived season ${route.selectArchivedSeasonYear}`
          );
        }
        await openArchiveSearch(window, route.route);
        await pollText(window, "Season awards");
        console.log(`selected archive ${route.selectArchivedSeasonYear}`);
      }
      if ("startLiveSession" in route && route.startLiveSession === true) {
        await clickButtonText(window, "Start Live coach");
        await pollText(window, "Possession 52 checkpoint");
        await verifyLivePeopleFlow(window);
        await verifyLiveGamePresentation(
          window,
          route.route,
          route.width,
          "active"
        );
      }
      if (route.route.startsWith("live-game-launch")) {
        await verifyLiveGameLaunch(window, route.route);
      }
      if (route.route.startsWith("live-game-analytics")) {
        await verifyLiveGamePresentation(
          window,
          route.route,
          route.width,
          "analytics"
        );
      }
      if ("strategySection" in route) {
        await verifyStrategyPresentation(
          window,
          route.route,
          route.width,
          route.strategySection
        );
      }
      if (route.route.startsWith("recruiting")) {
        await verifyRecruitingIdentityKeyboard(window);
        await verifyRecruitingDecisionFlow(window);
      }
      if (route.route.startsWith("practice-development")) {
        await verifyDevelopmentCoreLoop(window, route.route);
      }
      if ("selectProgramId" in route) {
        // The shell heading can render before the lazy program picker.
        await pollText(
          window,
          "Quartz Falls University",
          `.dynasty-program-card[data-program-id="${route.selectProgramId}"]`
        );
        await verifyAppointmentKeyboardFlow(window);
        await selectProgram(window, route.selectProgramId);
      }
      if (
        route.route.startsWith("staff") ||
        route.route.startsWith("facilities")
      ) {
        if (!("institutionalDocket" in route)) {
          await verifyProgramsOperationsRoute(window, route.route);
        }
      }
      if ("institutionalDocket" in route) {
        await verifyInstitutionalDecisionDocket(
          window,
          route.route,
          route.institutionalDocket
        );
      }
      if (route.route.startsWith("finances-boosters")) {
        await verifyFinanceWorkspace(
          window,
          route.route,
          "financeSection" in route ? route.financeSection : "player-ledger"
        );
      }
      if (
        route.route.includes("offseason-review") &&
        "afterOffseasonReviewLabel" in route &&
        typeof route.afterOffseasonReviewLabel === "string"
      ) {
        await verifyOffseasonDecisionReturn(
          window,
          route.route,
          route.afterOffseasonReviewLabel,
          route.afterOffseasonReviewHeading
        );
      }
      if (
        route.route.startsWith("staff") &&
        !("institutionalDocket" in route)
      ) {
        await verifyCoachingCarousel(
          window,
          route.route,
          !route.route.includes("offseason-review")
        );
      }
      if (
        !route.route.includes("analytics") &&
        [
          "recruiting",
          "live-game",
          "practice-development",
          "finances-boosters",
          "nil-retention",
          "national-tournament",
          "history",
          "new-dynasty",
          "appointment"
        ].some(
          (routePrefix) =>
            route.route === routePrefix ||
            route.route.startsWith(`${routePrefix}-`)
        )
      ) {
        await verifyCommandStateRuntime(window, route.route);
      }
      if (route.route.startsWith("recruiting")) {
        await verifyDestructiveConfirmation(window, "recruiting");
      }
      if ("startLiveSession" in route && route.startLiveSession === true) {
        await verifyDestructiveConfirmation(window, "live-game");
      }
      if (
        route.route.startsWith("national-tournament") ||
        route.route.startsWith("history")
      ) {
        await verifyConnectedSeasonRoute(window, route.route);
      }
      if (
        route.route.startsWith("scores-recaps") ||
        route.route.startsWith("history")
      ) {
        await verifyRecapDiscovery(window, route.route);
      }
      if (route.route.startsWith("inbox-news")) {
        await verifyInboxLeagueMemory(window, route.route);
      }
      if (route.route.startsWith("scores-recaps")) {
        await verifyScoreboardIndex(window, route.route);
      }
      if (
        route.route.startsWith("statistics-record-book") ||
        route.route.startsWith("leaderboards-record-book")
      ) {
        await verifyTeamRecordBook(window, route.route);
      }
      if (
        route.route.startsWith("schedule-ledger") ||
        route.route.startsWith("standings-table") ||
        route.route.startsWith("rankings-polls") ||
        route.route.startsWith("statistics-players")
      ) {
        await verifyLeagueInformationRoute(window, route.route);
      }
      if (route.route.startsWith("statistics-players")) {
        await verifyPlayerStatisticsDossier(window, route.route);
      }
      if (route.route.startsWith("offseason-review")) {
        await verifyOffseasonReviewHierarchy(window, route.route);
      }
      if (route.route.startsWith("archive-honors")) {
        await verifyArchivedHonors(window, route.route);
      }
      await verifyVisibleFocus(window, route.route);
      await setLogicalViewport(window, route.width, route.height);
      await verifyRouteVisualContracts(window, route.route);
      const verifiesDeboxDirection = [
        "week-dashboard",
        "my-team",
        "rotation",
        "recruiting",
        "finances-boosters",
        "nil-retention"
      ].some(
        (routePrefix) =>
          route.route === routePrefix ||
          route.route.startsWith(`${routePrefix}-`)
      );
      if (verifiesDeboxDirection) {
        await verifyDeboxVisualContracts(window, route.route);
      }
      if (route.route.startsWith("my-team")) {
        await verifyMyTeamExperience(window, route.route, route.width);
        await verifyRosterIdentityKeyboard(window);
        await storeCoreLoopSelection(window);
      } else if (route.route.startsWith("rotation")) {
        await verifyMyTeamExperience(window, route.route, route.width);
        await verifyRotationCommitConfirmation(window, route.route);
        await storeCoreLoopSelection(window);
      }
      if (
        (verifiesDeboxDirection &&
          !route.route.startsWith("finances-boosters-funding") &&
          route.route !== "week-dashboard-compact") ||
        (route.route.startsWith("live-game") &&
          !route.route.startsWith("live-game-analytics")) ||
        route.route.startsWith("staff")
      ) {
        await verifyCharacterPortraitRuntime(window, route.route);
      }
      if (route.route.startsWith("nil-retention")) {
        await verifyCareersPlayerIdentityRuntime(window, route.route);
        await verifyCareersDecisionRuntime(window, route.route);
      }
      if (route.route.startsWith("live-game-analytics")) {
        const resetState = await evaluate<{
          after: Array<{ className: string; scrollTop: number; tag: string }>;
          before: Array<{ className: string; scrollTop: number; tag: string }>;
          headingTop: number | null;
          shellTop: number | null;
          windowScrollY: number;
          workboardTop: number | null;
        }>(
          window,
          `(() => {
            const scrolledElements = () =>
              [...document.querySelectorAll("*")]
                .filter(
                  (element) =>
                    element instanceof HTMLElement && element.scrollTop > 0
                )
                .map((element) => ({
                  className:
                    element instanceof HTMLElement ? element.className : "",
                  scrollTop:
                    element instanceof HTMLElement ? element.scrollTop : 0,
                  tag: element.tagName
                }));
            const before = scrolledElements();
            window.scrollTo(0, 0);
            for (const element of document.querySelectorAll("*")) {
              if (element instanceof HTMLElement && element.scrollTop > 0) {
                element.scrollTop = 0;
              }
            }
            const heading = document.querySelector("main h1");
            if (heading instanceof HTMLElement) {
              heading.focus({ preventScroll: true });
            }
            return {
              after: scrolledElements(),
              before,
              headingTop:
                heading instanceof HTMLElement
                  ? heading.getBoundingClientRect().top
                  : null,
              shellTop:
                document.querySelector(".ia-shell")?.getBoundingClientRect()
                  .top ?? null,
              windowScrollY: window.scrollY,
              workboardTop:
                document
                  .querySelector("main.workboard")
                  ?.getBoundingClientRect().top ?? null
            };
          })()`
        );
        console.log(
          `reset ${route.route} capture scroll: ${JSON.stringify(resetState)}`
        );
        await wait(80);
      }
      if ("strategySection" in route) {
        await evaluate(
          window,
          `(() => {
            const active = document.activeElement;
            if (active instanceof HTMLElement) active.blur();
            const workboard = document.querySelector("main.workboard");
            if (workboard instanceof HTMLElement) workboard.scrollTo(0, 0);
            window.scrollTo(0, 0);
            return true;
          })()`
        );
        await wait(80);
      }
      if (
        ["week-dashboard", "my-team", "recruiting", "live-game"].some(
          (routePrefix) =>
            route.route === routePrefix ||
            route.route.startsWith(`${routePrefix}-`)
        )
      ) {
        await evaluate(
          window,
          `(() => {
            const active = document.activeElement;
            if (active instanceof HTMLElement) active.blur();
            window.scrollTo(0, 0);
            for (const element of document.querySelectorAll("*")) {
              if (element instanceof HTMLElement && element.scrollTop > 0) {
                element.scrollTop = 0;
              }
            }
            return true;
          })()`
        );
        await wait(80);
      }
      if (
        "focusCoachingCarousel" in route &&
        route.focusCoachingCarousel === true
      ) {
        await evaluate(
          window,
          `(() => {
            const carousel = document.querySelector(".programs-job-offers");
            if (!(carousel instanceof HTMLElement)) return false;
            const active = document.activeElement;
            if (active instanceof HTMLElement) active.blur();
            carousel.scrollIntoView({ block: "start" });
            const workboard = document.querySelector("main.workboard");
            if (workboard instanceof HTMLElement) {
              workboard.scrollBy({ top: -72 });
            }
            return true;
          })()`
        );
        await wait(80);
      }
      if (
        "capturePlayerDossier" in route &&
        (route.capturePlayerDossier === "my-team" ||
          route.capturePlayerDossier === "statistics")
      ) {
        await openPlayerDossierForCapture(
          window,
          route.route,
          route.capturePlayerDossier
        );
      }
      await capture(window, route.file, route.route, route.width, route.height);
      if (
        route.route.startsWith("scores-recaps") ||
        route.route.startsWith("history")
      ) {
        await verifyRecapInteraction(window, route.route);
      }
      if ("verifyAppointment" in route && route.verifyAppointment === true) {
        await verifyAppointmentFlow(window);
      }
      if ("verifyRecovery" in route && route.verifyRecovery === true) {
        await verifyRecoveryCustody(window);
      }
      if ("recruitingFixture" in route && route.recruitingFixture === true) {
        if (route.route === "recruiting") {
          await verifyProgramMarkRuntime(window);
        }
        await evaluate(window, `Reflect.deleteProperty(globalThis, "cbb")`);
      }
      console.log(`captured ${route.route}`);
      if (
        requestedFiles.size === 0 &&
        route.file === "premium-program-overview-1680.png"
      ) {
        for (const [key, captureWindow] of captureWindows) {
          if (key.startsWith("1680x909:")) {
            captureWindow.hide();
            captureWindow.destroy();
            captureWindows.delete(key);
          }
        }
        await wait(120);
        console.log("released 1680 capture windows");
      }
    }
  } finally {
    for (const window of captureWindows.values()) {
      window.hide();
    }
    await wait(120);
    for (const window of captureWindows.values()) {
      window.destroy();
    }
    await wait(120);
  }
  evidence.completedAt = new Date().toISOString();
  evidence.status = "passed";
}

app.whenReady().then(async () => {
  try {
    await run();
  } catch (error) {
    evidence.completedAt = new Date().toISOString();
    evidence.error =
      error instanceof Error ? (error.stack ?? error.message) : String(error);
    evidence.status = "failed";
    process.exitCode = 1;
  } finally {
    await writeFile(
      verifiedResultPath,
      `${JSON.stringify(evidence, null, 2)}\n`
    );
    app.quit();
  }
});
