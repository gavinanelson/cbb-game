import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DESKTOP_ROOT = resolve(HERE, "..");
const ARTIFACT_DIRECTORY = resolve(DESKTOP_ROOT, "artifacts", "verification");
const EVIDENCE_PATH = join(
  ARTIFACT_DIRECTORY,
  "programs-browser-capability.json"
);
const BASE_URL =
  process.argv[2] ??
  process.env.CBB_PREVIEW_BASE_URL ??
  "http://127.0.0.1:5173/";
const PAGE_TIMEOUT_MILLISECONDS = 120_000;

function loadPlaywright() {
  const localRequire = createRequire(import.meta.url);
  try {
    return localRequire("playwright");
  } catch {
    const globalRoot = execFileSync("npm", ["root", "-g"], {
      encoding: "utf8"
    }).trim();
    return createRequire(join(globalRoot, "package.json"))("playwright");
  }
}

function requestId(scope) {
  return `programs-browser-${scope}-${randomUUID()}`;
}

function projectsFrom(view) {
  return Object.values(view.controlledProgram.projects ?? {});
}

const { chromium } = loadPlaywright();
await mkdir(ARTIFACT_DIRECTORY, { recursive: true });

const browser = await chromium.launch({
  executablePath:
    process.env.CBB_CHROMIUM_EXECUTABLE ??
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true
});
const context = await browser.newContext({
  colorScheme: "dark",
  viewport: { height: 900, width: 1440 }
});
const page = await context.newPage();
page.setDefaultTimeout(PAGE_TIMEOUT_MILLISECONDS);

const evidence = {
  baseUrl: BASE_URL,
  completedAt: undefined,
  consoleMessages: [],
  facilities: undefined,
  finalError: undefined,
  httpFailures: [],
  pageErrors: [],
  persistence: undefined,
  productionEntry: undefined,
  staff: undefined,
  status: "running"
};

page.on("console", (message) => {
  if (message.type() === "error" || message.type() === "warning") {
    evidence.consoleMessages.push({
      text: message.text().slice(0, 2_000),
      type: message.type()
    });
  }
});
page.on("pageerror", (error) => {
  evidence.pageErrors.push(error.message.slice(0, 2_000));
});
page.on("response", (response) => {
  if (response.status() >= 400) {
    evidence.httpFailures.push({
      status: response.status(),
      url: response.url()
    });
  }
});

async function loadPrograms(scope) {
  const result = await page.evaluate(
    async ({ id }) => {
      if (window.cbb === undefined) {
        throw new Error("browser Programs boundary is unavailable");
      }
      return window.cbb.loadPrograms({
        contractVersion: 1,
        requestId: id
      });
    },
    { id: requestId(scope) }
  );
  assert.ok(
    result.programs,
    "Programs load must return its authoritative view"
  );
  return result.programs;
}

async function openPrimaryRoute(label) {
  await page
    .locator('nav[aria-label="Primary"]')
    .getByRole("button", { exact: true, name: label })
    .click();
  await page
    .getByRole("heading", { exact: true, level: 1, name: label })
    .waitFor();
}

try {
  const productionUrl = new URL(BASE_URL);
  productionUrl.searchParams.set("prototype", "rotation-a");
  const response = await page.goto(productionUrl.toString(), {
    waitUntil: "networkidle"
  });
  assert.equal(response?.status(), 200);
  await page.locator(".ia-shell").waitFor();
  const productionEntry = {
    appMounted: (await page.locator(".ia-shell").count()) === 1,
    prototypeMounted: (await page.locator(".management-prototype").count()) > 0,
    url: page.url()
  };
  assert.equal(productionEntry.appMounted, true);
  assert.equal(productionEntry.prototypeMounted, false);
  evidence.productionEntry = productionEntry;

  const initial = await loadPrograms("initial");
  const initialProjects = projectsFrom(initial);
  const activeProjects = initialProjects.filter(
    (project) => project.stage !== "completed" && project.stage !== "cancelled"
  );

  await openPrimaryRoute("Facilities");
  await page.locator(".programs-facilities").waitFor();
  const facilitiesBefore = await page.evaluate(() => {
    const advanceButtons = Array.from(document.querySelectorAll("button"))
      .filter((button) => button.textContent?.trim() === "Advance project")
      .map((button) => ({
        disabled: button.disabled,
        title: button.title
      }));
    return {
      advanceButtons,
      facilityRows: document.querySelectorAll(".programs-facility-grid > li")
        .length,
      noProjectMessage: Array.from(
        document.querySelectorAll('[data-route-state="empty"]')
      )
        .map((node) => node.textContent?.replace(/\s+/g, " ").trim())
        .find((text) => text?.includes("No active facility projects")),
      projectRows: document.querySelectorAll(".programs-project-grid > li")
        .length,
      visibleMutationLabels: Array.from(document.querySelectorAll("button"))
        .map((button) => button.textContent?.replace(/\s+/g, " ").trim())
        .filter((label) =>
          [
            "Advance project",
            "Cancel project",
            "Maintain facility",
            "Start project",
            "Upgrade facility"
          ].includes(label ?? "")
        )
    };
  });
  assert.equal(facilitiesBefore.facilityRows, 8);
  assert.deepEqual(
    [...new Set(facilitiesBefore.visibleMutationLabels)],
    activeProjects.length === 0 ? [] : ["Advance project"]
  );

  let mutation;
  const enabledAdvance = page
    .locator("button:not(:disabled)", { hasText: /^Advance project$/ })
    .first();
  if ((await enabledAdvance.count()) > 0) {
    const before = initial;
    await enabledAdvance.click();
    const dialog = page.getByRole("alertdialog");
    await dialog.waitFor();
    await dialog.locator(".command-confirmation__confirm").click();
    await page
      .locator('[data-programs-command-state="saved"]')
      .waitFor({ state: "visible" });
    const after = await loadPrograms("after-advance");
    assert.equal(after.revision, before.revision + 1);
    mutation = {
      afterRevision: after.revision,
      beforeRevision: before.revision,
      status: "advanced"
    };
  } else {
    assert.equal(activeProjects.length, 0);
    assert.ok(
      facilitiesBefore.noProjectMessage?.includes(
        "No capital projects are present"
      )
    );
    assert.equal(facilitiesBefore.advanceButtons.length, 0);
    mutation = {
      reason:
        "The authoritative save has no active facility project; no database state was fabricated or mutated.",
      status: "not-applicable"
    };
  }
  await page.screenshot({
    path: join(ARTIFACT_DIRECTORY, "programs-facilities-capability.png")
  });
  evidence.facilities = {
    activeProjectCount: activeProjects.length,
    authoritativeProjectCount: initialProjects.length,
    ...facilitiesBefore,
    mutation
  };

  await openPrimaryRoute("Staff");
  await page.locator(".programs-staff").waitFor();
  const openOffers = initial.relevantJobOffers.filter(
    (offer) => offer.status === "open"
  );
  const staff = await page.evaluate(() => {
    const command = (label) => {
      const button = Array.from(document.querySelectorAll("button")).find(
        (candidate) => candidate.textContent?.trim() === label
      );
      if (button === undefined) return undefined;
      const describedBy = button.getAttribute("aria-describedby");
      return {
        describedBy,
        disabled: button.disabled,
        reason:
          describedBy === null
            ? undefined
            : document
                .getElementById(describedBy)
                ?.textContent?.replace(/\s+/g, " ")
                .trim(),
        title: button.title
      };
    };
    return {
      acceptJobOffer: command("Accept job offer"),
      fireHeadCoach: command("Fire head coach"),
      noOpenOpportunities: Array.from(
        document.querySelectorAll('[data-route-state="empty"]')
      )
        .map((node) => node.textContent?.replace(/\s+/g, " ").trim())
        .find((text) => text?.includes("No open opportunities")),
      resolveCarousel: command("Resolve carousel")
    };
  });

  if (initial.mode === "program" && initial.controlledCoach !== null) {
    assert.equal(staff.fireHeadCoach?.disabled, true);
    assert.ok(
      staff.fireHeadCoach.reason?.includes(
        "cross-domain authority is not published"
      )
    );
  } else {
    assert.equal(staff.fireHeadCoach, undefined);
  }

  if (initial.mode === "coach-career" && openOffers.length === 0) {
    assert.equal(staff.acceptJobOffer, undefined);
    assert.equal(staff.resolveCarousel, undefined);
    assert.ok(staff.noOpenOpportunities?.includes("No open opportunities"));
  } else if (initial.mode === "coach-career") {
    assert.equal(staff.acceptJobOffer?.disabled, true);
    assert.ok(
      staff.acceptJobOffer.reason?.includes(
        "cross-domain authority is not published"
      )
    );
  } else if (openOffers.length > 0) {
    assert.equal(staff.resolveCarousel?.disabled, true);
    assert.ok(
      staff.resolveCarousel.reason?.includes(
        "cross-domain authority is not published"
      )
    );
  }
  evidence.staff = {
    authoritativeMode: initial.mode,
    controlledCoachId: initial.controlledCoach?.id,
    openOfferCount: openOffers.length,
    ...staff
  };
  await page.screenshot({
    path: join(ARTIFACT_DIRECTORY, "programs-staff-capability.png")
  });

  const beforeReload = await loadPrograms("before-reload");
  await page.reload({ waitUntil: "networkidle" });
  await page.locator(".ia-shell").waitFor();
  const afterReload = await loadPrograms("after-reload");
  assert.deepEqual(afterReload, beforeReload);
  evidence.persistence = {
    checkpointSequence: afterReload.checkpointSequence,
    exactProgramsViewEquality: true,
    revision: afterReload.revision
  };

  assert.deepEqual(evidence.httpFailures, []);
  assert.deepEqual(evidence.consoleMessages, []);
  assert.deepEqual(evidence.pageErrors, []);
  evidence.status = "passed";
} catch (error) {
  evidence.status = "failed";
  evidence.finalError = error instanceof Error ? error.stack : String(error);
  process.exitCode = 1;
} finally {
  evidence.completedAt = new Date().toISOString();
  await writeFile(
    EVIDENCE_PATH,
    `${JSON.stringify(evidence, null, 2)}\n`,
    "utf8"
  );
  await browser.close();
}

console.log(
  `${evidence.status === "passed" ? "PASS" : "FAIL"} Programs browser capability proof`
);
console.log(`Evidence: ${EVIDENCE_PATH}`);
if (evidence.finalError !== undefined) {
  console.error(evidence.finalError);
}
