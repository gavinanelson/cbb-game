import { app, type BrowserWindow } from "electron";
import { writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";

const STEP_TIMEOUT_MILLISECONDS = 60_000;

async function poll<T>(
  read: () => Promise<T>,
  ready: (value: T) => boolean,
  timeoutMilliseconds = STEP_TIMEOUT_MILLISECONDS,
  label = "renderer state"
): Promise<T> {
  const deadline = Date.now() + timeoutMilliseconds;
  let value = await read();
  while (!ready(value) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    value = await read();
  }
  if (!ready(value)) {
    throw new Error(
      `First-run journey timed out waiting for ${label}; last value: ${JSON.stringify(value)}`
    );
  }
  return value;
}

async function evaluate<T>(window: BrowserWindow, source: string): Promise<T> {
  return (await window.webContents.executeJavaScript(source, true)) as T;
}

async function clickButton(
  window: BrowserWindow,
  label: string
): Promise<void> {
  const clicked = await evaluate<boolean>(
    window,
    `(() => {
      const label = ${JSON.stringify(label)};
      const button = [...document.querySelectorAll("button")].find(
        (candidate) => candidate.textContent?.trim() === label
      );
      if (!(button instanceof HTMLButtonElement) || button.disabled) return false;
      button.click();
      return true;
    })()`
  );
  if (!clicked) {
    throw new Error(`First-run journey could not click ${label}`);
  }
}

async function heading(window: BrowserWindow): Promise<string | null> {
  return evaluate(
    window,
    `document.querySelector("main h1")?.textContent?.trim() ?? null`
  );
}

async function runCreatePhase(
  window: BrowserWindow,
  finalScreenshotPath: string
): Promise<object> {
  await poll(
    () =>
      evaluate(
        window,
        `document.querySelector('[data-route-state="empty"] h2')?.textContent?.trim() ?? null`
      ),
    (value) => value === "No dynasty save exists",
    STEP_TIMEOUT_MILLISECONDS,
    "empty dynasty route state"
  );
  await clickButton(window, "Create a dynasty");
  await poll(
    () => heading(window),
    (value) => value === "New Dynasty"
  );
  const choseCoach = await evaluate<boolean>(
    window,
    `(() => {
      const input = document.querySelector('input[name="dynasty-mode"][value="coach"]');
      if (!(input instanceof HTMLInputElement)) return false;
      input.click();
      return input.checked;
    })()`
  );
  if (!choseCoach) {
    throw new Error("First-run journey could not choose Coach career");
  }
  await clickButton(window, "Create dynasty");

  const picker = await poll(
    () =>
      evaluate<{
        count: number;
        heading: string | null;
        firstProgramId: string | null;
        secondProgramId: string | null;
        secondProgramName: string | null;
      }>(
        window,
        `(() => {
          const cards = [...document.querySelectorAll(".dynasty-program-card")];
          return {
            count: Number(document.querySelector(".dynasty-program-picker__count strong")?.textContent ?? 0),
            heading: document.querySelector("#dynasty-program-picker-title")?.textContent?.trim() ?? null,
            firstProgramId: cards[0]?.getAttribute("data-program-id") ?? null,
            secondProgramId: cards[1]?.getAttribute("data-program-id") ?? null,
            secondProgramName:
              cards[1]?.querySelector(".dynasty-program-card__identity strong")?.textContent?.trim() ?? null
          };
        })()`
      ),
    (value) =>
      value.count === 365 &&
      value.secondProgramId !== null &&
      value.secondProgramName !== null,
    15_000,
    "program picker"
  );
  if (
    picker.firstProgramId === picker.secondProgramId ||
    picker.secondProgramId === null ||
    picker.secondProgramName === null
  ) {
    throw new Error("First-run journey did not receive a non-first program");
  }

  const searchWorked = await evaluate<boolean>(
    window,
    `(() => {
      const input = document.querySelector("#dynasty-program-search");
      if (!(input instanceof HTMLInputElement)) return false;
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set;
      setter?.call(input, ${JSON.stringify(picker.secondProgramName)});
      input.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()`
  );
  if (!searchWorked) {
    throw new Error("First-run journey could not search generated programs");
  }
  await poll(
    () =>
      evaluate(
        window,
        `document.querySelectorAll(".dynasty-program-card").length`
      ),
    (count) => count === 1
  );
  const selected = await evaluate<boolean>(
    window,
    `(() => {
      const card = document.querySelector(
        ${JSON.stringify(`[data-program-id="${picker.secondProgramId}"]`)}
      );
      if (!(card instanceof HTMLButtonElement)) return false;
      card.click();
      return true;
    })()`
  );
  if (!selected) {
    throw new Error("First-run journey could not select the searched program");
  }
  await poll(
    () =>
      evaluate<{
        confirmDisabled: boolean;
        selected: boolean;
      }>(
        window,
        `(() => {
          const card = document.querySelector(
            ${JSON.stringify(`[data-program-id="${picker.secondProgramId}"]`)}
          );
          const confirm = document.querySelector(
            ".dynasty-program-picker__commit button"
          );
          return {
            confirmDisabled:
              !(confirm instanceof HTMLButtonElement) || confirm.disabled,
            selected:
              card instanceof HTMLButtonElement &&
              card.getAttribute("aria-pressed") === "true"
          };
        })()`
      ),
    (value) => value.selected && !value.confirmDisabled,
    5_000,
    "selected program paint"
  );
  await new Promise((resolve) => setTimeout(resolve, 120));
  const pickerScreenshotPath = join(
    dirname(finalScreenshotPath),
    "first-run-program-picker.png"
  );
  if (!isAbsolute(pickerScreenshotPath)) {
    throw new Error("First-run program-picker evidence path must be absolute");
  }
  const pickerImage = await window.webContents.capturePage();
  await writeFile(pickerScreenshotPath, pickerImage.toPNG());
  const confirmLabel = await evaluate<string>(
    window,
    `document.querySelector(".dynasty-program-picker__commit button")?.textContent?.trim() ?? ""`
  );
  const confirmClicked = await evaluate<boolean>(
    window,
    `(() => {
      const button = document.querySelector(
        ".dynasty-program-picker__commit button"
      );
      if (!(button instanceof HTMLButtonElement) || button.disabled) return false;
      button.click();
      return true;
    })()`
  );
  if (!confirmClicked || !confirmLabel.startsWith("Sign with ")) {
    throw new Error("First-run journey could not commit program control");
  }
  await poll(
    () =>
      evaluate<boolean>(
        window,
        `[...document.querySelectorAll("button")].some(button=>button.textContent?.trim()==="Confirm appointment")`
      ),
    Boolean
  );
  await clickButton(window, "Confirm appointment");

  await poll(
    () => heading(window),
    (value) => value === "Day 0 · Offseason"
  );
  const result = await evaluate<{
    dashboardDay: number;
    dashboardProgramId: string;
    dashboardProgramShortName: string;
    dashboardSeasonYear: number;
    dashboardPhase: string;
    defaultProgramId: string;
    heroDescription: string | null;
    heroKicker: string | null;
    heroTitle: string | null;
    mode: string | null;
    programCount: number;
    programId: string | null;
    saveId: string;
    staleHeroCopyPresent: boolean;
  }>(
    window,
    `(async () => {
      const summary = (
        await globalThis.cbb.loadDynastySummary({
          contractVersion: 1,
          requestId: "first-run-create-summary"
        })
      ).summary;
      const dashboard = (
        await globalThis.cbb.loadWeekDashboard({
          contractVersion: 1,
          requestId: "first-run-create-dashboard",
          programId: summary.control.programId
        })
      ).dashboard;
      const pageHeader = document.querySelector(".page-header");
      return {
        dashboardDay: summary.day,
        dashboardProgramId: dashboard.program.id,
        dashboardProgramShortName: dashboard.program.shortName,
        dashboardSeasonYear: summary.seasonYear,
        dashboardPhase: summary.phase,
        defaultProgramId: summary.defaultProgramId,
        heroDescription: pageHeader?.querySelector("p")?.textContent?.trim() ?? null,
        heroKicker:
          pageHeader?.querySelector(".section-kicker")?.textContent?.trim() ?? null,
        heroTitle: pageHeader?.querySelector("h1")?.textContent?.trim() ?? null,
        mode: summary.control.configured ? summary.control.mode : null,
        programCount: summary.programCount,
        programId: summary.control.configured ? summary.control.programId : null,
        saveId: summary.saveId,
        staleHeroCopyPresent:
          /North Harbor|Coach Avery Price|Week 18|Two decisions|2–0 week/i.test(
            document.body.innerText
          )
      };
    })()`
  );
  if (
    result.mode !== "coach" ||
    result.programId !== picker.secondProgramId ||
    result.dashboardProgramId !== picker.secondProgramId ||
    result.defaultProgramId !== picker.secondProgramId ||
    result.heroTitle !== `Day ${result.dashboardDay} · Offseason` ||
    result.heroKicker !==
      `${result.dashboardSeasonYear} season · ${result.dashboardProgramShortName}` ||
    result.dashboardPhase !== "offseason" ||
    !result.heroDescription?.startsWith(
      `Next: ${result.dashboardProgramShortName}`
    ) ||
    result.staleHeroCopyPresent
  ) {
    throw new Error(
      "First-run control or authoritative dashboard copy did not match the selected program"
    );
  }
  return {
    ...result,
    firstProgramId: picker.firstProgramId,
    pickerScreenshotPath,
    searchedProgramName: picker.secondProgramName
  };
}

async function runResumePhase(
  window: BrowserWindow,
  expectedProgramId: string,
  expectedMode: string
): Promise<object> {
  await poll(
    () => heading(window),
    (value) => value === "Day 0 · Offseason"
  );
  const result = await evaluate<{
    activeProgramId: string | null;
    dashboardDay: number;
    dashboardProgramId: string;
    dashboardProgramShortName: string;
    dashboardSeasonYear: number;
    dashboardPhase: string;
    defaultProgramId: string;
    heroDescription: string | null;
    heroKicker: string | null;
    heroTitle: string | null;
    mode: string | null;
    pickerPresent: boolean;
    programId: string | null;
    staleHeroCopyPresent: boolean;
  }>(
    window,
    `(async () => {
      const summary = (
        await globalThis.cbb.loadDynastySummary({
          contractVersion: 1,
          requestId: "first-run-resume-summary"
        })
      ).summary;
      const dashboard = (
        await globalThis.cbb.loadWeekDashboard({
          contractVersion: 1,
          requestId: "first-run-resume-dashboard",
          programId: summary.control.programId
        })
      ).dashboard;
      const pageHeader = document.querySelector(".page-header");
      return {
        activeProgramId:
          document.querySelector(".app-shell")?.getAttribute("data-program-theme") ?? null,
        dashboardDay: summary.day,
        dashboardProgramId: dashboard.program.id,
        dashboardProgramShortName: dashboard.program.shortName,
        dashboardSeasonYear: summary.seasonYear,
        dashboardPhase: summary.phase,
        defaultProgramId: summary.defaultProgramId,
        heroDescription: pageHeader?.querySelector("p")?.textContent?.trim() ?? null,
        heroKicker:
          pageHeader?.querySelector(".section-kicker")?.textContent?.trim() ?? null,
        heroTitle: pageHeader?.querySelector("h1")?.textContent?.trim() ?? null,
        mode: summary.control.configured ? summary.control.mode : null,
        pickerPresent: document.querySelector(".dynasty-program-picker") !== null,
        programId: summary.control.configured ? summary.control.programId : null,
        staleHeroCopyPresent:
          /North Harbor|Coach Avery Price|Week 18|Two decisions|2–0 week/i.test(
            document.body.innerText
          )
      };
    })()`
  );
  if (
    result.programId !== expectedProgramId ||
    result.defaultProgramId !== expectedProgramId ||
    result.dashboardProgramId !== expectedProgramId ||
    result.activeProgramId !== expectedProgramId ||
    result.mode !== expectedMode ||
    result.pickerPresent ||
    result.heroTitle !== `Day ${result.dashboardDay} · Offseason` ||
    result.heroKicker !==
      `${result.dashboardSeasonYear} season · ${result.dashboardProgramShortName}` ||
    result.dashboardPhase !== "offseason" ||
    !result.heroDescription?.startsWith(
      `Next: ${result.dashboardProgramShortName}`
    ) ||
    result.staleHeroCopyPresent
  ) {
    throw new Error(
      "Relaunch did not restore the saved dynasty control and authoritative dashboard copy"
    );
  }
  return result;
}

async function run(
  window: BrowserWindow,
  resultPath: string,
  screenshotPath: string,
  phase: string,
  rendererConsole: string[]
): Promise<void> {
  let result: Record<string, unknown>;
  let exitCode = 0;
  try {
    const journey =
      phase === "create"
        ? await runCreatePhase(window, screenshotPath)
        : await runResumePhase(
            window,
            process.env.CBB_FIRST_RUN_EXPECTED_PROGRAM_ID ?? "",
            process.env.CBB_FIRST_RUN_EXPECTED_MODE ?? ""
          );
    const image = await window.webContents.capturePage();
    await writeFile(screenshotPath, image.toPNG());
    result = { phase, status: "passed", journey };
  } catch (error) {
    exitCode = 1;
    let renderer:
      | {
          bodyText: string;
          heading: string | null;
          route: string | null;
          runtimeMessage: string | null;
          runtimeStatus: string;
        }
      | undefined;
    try {
      renderer = await evaluate(
        window,
        `(() => {
          const main = document.querySelector("main");
          const state =
            main?.querySelector(".loading-state") !== null
              ? "loading"
              : main?.querySelector(".inline-notice--danger") !== null
                ? "error"
                : main?.querySelector(".dynasty-program-picker") !== null
                  ? "needs-control"
                  : "unknown";
          return {
            bodyText: document.body.innerText.slice(0, 20000),
            heading: main?.querySelector("h1")?.textContent?.trim() ?? null,
            route:
              document.querySelector('[aria-current="page"]')?.textContent?.trim() ?? null,
            runtimeMessage:
              main?.querySelector(".loading-state p, .inline-notice--danger p")?.textContent?.trim() ?? null,
            runtimeStatus: state
          };
        })()`
      );
    } catch {
      // The process-level error still records if the renderer is unavailable.
    }
    try {
      const image = await window.webContents.capturePage();
      await writeFile(screenshotPath, image.toPNG());
    } catch {
      // Renderer text and console output remain useful without a screenshot.
    }
    result = {
      phase,
      status: "failed",
      renderer,
      rendererConsole,
      screenshotPath,
      error:
        error instanceof Error
          ? { message: error.message, stack: error.stack }
          : String(error)
    };
  }
  await writeFile(resultPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  process.exitCode = exitCode;
  app.quit();
}

export function installFirstRunJourney(window: BrowserWindow): void {
  const resultPath = process.env.CBB_FIRST_RUN_JOURNEY_RESULT;
  const screenshotPath = process.env.CBB_FIRST_RUN_JOURNEY_SCREENSHOT;
  const phase = process.env.CBB_FIRST_RUN_JOURNEY_PHASE;
  if (
    resultPath === undefined &&
    screenshotPath === undefined &&
    phase === undefined
  ) {
    return;
  }
  if (
    app.isPackaged ||
    resultPath === undefined ||
    !isAbsolute(resultPath) ||
    screenshotPath === undefined ||
    !isAbsolute(screenshotPath) ||
    (phase !== "create" && phase !== "resume")
  ) {
    throw new Error("First-run journey configuration is invalid");
  }
  const rendererConsole: string[] = [];
  window.webContents.on(
    "console-message",
    (_event, level, message, line, sourceId) => {
      rendererConsole.push(`${level}:${sourceId}:${line}:${message}`);
      if (rendererConsole.length > 200) {
        rendererConsole.shift();
      }
    }
  );
  window.webContents.once("did-finish-load", () => {
    void run(window, resultPath, screenshotPath, phase, rendererConsole);
  });
}
