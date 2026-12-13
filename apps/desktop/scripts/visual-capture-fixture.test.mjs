import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const fixturePath = new URL(
  "../src/main/visual-capture-fixture.ts",
  import.meta.url
);
const appPath = new URL("../src/renderer/App.tsx", import.meta.url);
const strategyViewPath = new URL(
  "../src/renderer/game-plan-schemes-view.tsx",
  import.meta.url
);

test("visual capture fixture is isolated, static, and read-only", async () => {
  const source = await readFile(fixturePath, "utf8");
  const preloadFactory = source.match(
    /function createInitialFixturePreload[\s\S]+?\n}\n\nasync function verifyRouteVisualContracts/
  )?.[0];
  assert.notEqual(preloadFactory, undefined);

  assert.doesNotMatch(source, /Page\.addScriptToEvaluateOnNewDocument/);
  assert.doesNotMatch(preloadFactory, /\bipcRenderer\b/);
  assert.doesNotMatch(
    preloadFactory,
    /require\(["'](?:node:)?(?:fs|http|https|net|child_process)/
  );
  assert.doesNotMatch(
    preloadFactory,
    /^\s+(?:advanceEconomyMarket|createSaveBackup|restoreLatestSaveBackup):/m
  );

  assert.match(
    preloadFactory,
    /contextBridge\.exposeInMainWorld\("cbb", fixture\)/
  );
  assert.match(preloadFactory, /const freezeStaticPayload =/);
  assert.match(
    preloadFactory,
    /Object\.getPrototypeOf\(value\) !== Object\.prototype/
  );
  assert.match(preloadFactory, /return Object\.freeze\(value\)/);
  assert.match(preloadFactory, /const cbb = Object\.freeze\(\{/);
  assert.match(source, /contextIsolation: true/);
  assert.match(source, /nodeIntegration: false/);
  assert.match(source, /sandbox: true/);
  assert.match(source, /webSecurity: true/);
});

test("visual capture fixture exercises the interactive My Team contract", async () => {
  const source = await readFile(fixturePath, "utf8");
  const myTeamVerifier = source.match(
    /async function verifyMyTeamExperience[\s\S]+?\n}\n\nasync function capture/
  )?.[0];

  assert.notEqual(myTeamVerifier, undefined);
  // The roster displays saved minutes. Only Rotation edits them.
  assert.match(myTeamVerifier, /must render one roster comparison table/);
  assert.match(myTeamVerifier, /contains an inner horizontal scroller/);
  assert.match(myTeamVerifier, /structure.minuteControlCount !== 0/);
  assert.match(myTeamVerifier, /structure.readOnlyMinuteCount === 0/);
  assert.match(myTeamVerifier, /structure.rotationEditorActionCount !== 1/);
  assert.match(myTeamVerifier, /aria-controls="player-detail-drawer"/);
  assert.match(myTeamVerifier, /!rosterInteraction.inspectorChanged/);
  assert.match(myTeamVerifier, /!rosterInteraction.selectedControlExpanded/);
  assert.match(myTeamVerifier, /await verifyRotationWorkspaceExperience/);
  const rotationVerifier = source.match(
    /async function verifyRotationWorkspaceExperience[\s\S]+?\n}\n\nasync function verifyMyTeamExperience/
  )?.[0];
  assert.notEqual(rotationVerifier, undefined);
  assert.match(rotationVerifier, /new Set\(result.starters\).size !== 5/);
  assert.match(rotationVerifier, /!result.selectedChanged/);
  assert.match(rotationVerifier, /!result.projected/);
  assert.match(rotationVerifier, /!result.groupAdded/);
  assert.match(rotationVerifier, /!result.adjusted/);
  assert.match(rotationVerifier, /!result.canCommit/);
  assert.match(rotationVerifier, /200-minute transfer/);
  assert.match(
    source,
    /route\.route\.startsWith\("my-team"\)[\s\S]{0,120}verifyMyTeamExperience/
  );
});

test("visual capture fixture enforces readable selected identities across the roster loop", async () => {
  const source = await readFile(fixturePath, "utf8");
  const contrastVerifier = source.match(
    /async function verifySelectedIdentityContrast[\s\S]+?\n}\n\nasync function verifyRotationCommitConfirmation/
  )?.[0];

  assert.notEqual(contrastVerifier, undefined);
  assert.match(contrastVerifier, /result\.contrast < 4\.5/);
  assert.match(contrastVerifier, /foregroundLuminance/);
  assert.match(contrastVerifier, /backgroundLuminance/);
  assert.match(contrastVerifier, /getImageData/);
  assert.match(
    source,
    /\.recruiting-board-table tr\.is-selected \.player-identity__copy strong/
  );
  assert.match(
    source,
    /\.development-player-button\[aria-pressed='true'\] \.player-identity__copy strong/
  );
  assert.match(source, /\.rotation-context__identity h2/);
});

test("visual capture fixture rejects route-wide clipping and nested horizontal scrolling", async () => {
  const source = await readFile(fixturePath, "utf8");
  const routeVerifier = source.match(
    /async function verifyRouteVisualContracts[\s\S]+?\n}\n\nasync function verifyMyTeamExperience/
  )?.[0];

  assert.notEqual(routeVerifier, undefined);
  assert.match(routeVerifier, /clips visible direct text/);
  assert.match(routeVerifier, /contains a nested horizontal scroller/);
  assert.match(routeVerifier, /style\.overflowX === "auto"/);
  assert.match(routeVerifier, /element\.scrollWidth - element\.clientWidth/);
  assert.match(source, /premium-program-overview-1024\.png/);
});

test("visual capture fixture verifies visible deterministic portrait SVGs", async () => {
  const source = await readFile(fixturePath, "utf8");
  const portraitVerifier = source.match(
    /async function verifyCharacterPortraitRuntime[\s\S]+?\n}\n\nasync function setLogicalViewport/
  )?.[0];

  assert.notEqual(portraitVerifier, undefined);
  assert.match(portraitVerifier, /renderedPortraitCount/);
  assert.match(portraitVerifier, /hiddenPortraitCount/);
  assert.match(portraitVerifier, /pseudoIdentityPlateCount/);
  assert.match(portraitVerifier, /character-avatar__face/);
  assert.match(portraitVerifier, /style\.visibility !== "hidden"/);
  assert.match(portraitVerifier, /Number\(style\.opacity\) > 0/);
  assert.match(portraitVerifier, /clippedAvatarCount/);
  assert.match(portraitVerifier, /\/\^\(PLYR\|REC\)\$\//);
  assert.doesNotMatch(portraitVerifier, /renderedIdentityPlateCount/);
});

test("visual capture fixture rejects narrow Careers identity tracks", async () => {
  const source = await readFile(fixturePath, "utf8");
  const careersVerifier = source.match(
    /async function verifyCareersPlayerIdentityRuntime[\s\S]+?\n}\n\nasync function verifyCareersDecisionRuntime/
  )?.[0];
  const decisionVerifier = source.match(
    /async function verifyCareersDecisionRuntime[\s\S]+?\n}\n\nasync function setLogicalViewport/
  )?.[0];

  assert.notEqual(careersVerifier, undefined);
  assert.notEqual(decisionVerifier, undefined);
  assert.match(careersVerifier, /narrowIdentityCount/);
  assert.match(careersVerifier, /stackedMetadataCount/);
  assert.match(careersVerifier, /wrappingCopyCount/);
  assert.match(careersVerifier, /getBoundingClientRect\(\)\.width < 180/);
  assert.match(decisionVerifier, /decisionLaneCount !== 3/);
  assert.match(decisionVerifier, /Retention conversation committed/);
  assert.match(decisionVerifier, /data-careers-command-state/);
  assert.match(decisionVerifier, /data-command-confirmation/);
  assert.match(source, /applyCareersAction: async/);
  assert.match(source, /route\.route\.startsWith\("nil-retention"\)/);
});

test("visual capture fixture exercises connected tournament and history boundaries", async () => {
  const source = await readFile(fixturePath, "utf8");
  const seasonVerifier = source.match(
    /async function verifyConnectedSeasonRoute[\s\S]+?\n}\n\nasync function verifyAppointmentFlow/
  )?.[0];

  assert.notEqual(seasonVerifier, undefined);
  assert.match(seasonVerifier, /selection\.entryCount !== 25/);
  assert.match(seasonVerifier, /selection\.controlledCount !== 1/);
  assert.match(seasonVerifier, /key: "End"/);
  assert.match(seasonVerifier, /bracket\.state !== "unavailable"/);
  assert.match(seasonVerifier, /key: "Home"/);
  assert.match(seasonVerifier, /history\.currentTabs !== 2/);
  assert.match(seasonVerifier, /history\.routeState !== "unavailable"/);
  assert.match(source, /premium-national-tournament-1680\.png/);
  assert.match(source, /premium-history-1680\.png/);
  assert.match(source, /premium-national-tournament-1024\.png/);
  assert.match(source, /premium-history-1024\.png/);
});

test("visual capture fixture exercises the league information loop at both widths", async () => {
  const source = await readFile(fixturePath, "utf8");
  const leagueVerifier = source.match(
    /async function verifyLeagueInformationRoute[\s\S]+?\n}\n\nasync function verifyOffseasonReviewHierarchy/
  )?.[0];

  assert.notEqual(leagueVerifier, undefined);
  assert.match(leagueVerifier, /schedule identity\/authority contract/);
  assert.match(leagueVerifier, /standings hierarchy contract/);
  assert.match(leagueVerifier, /ranking keyboard\/identity contract/);
  assert.match(leagueVerifier, /player record-book contract/);
  assert.match(leagueVerifier, /key: "ArrowRight"/);
  assert.match(leagueVerifier, /key: "Home"/);
  assert.match(leagueVerifier, /rawPrimaryIds/);
  for (const width of [1680, 1024]) {
    assert.match(source, new RegExp(`premium-schedule-${width}\\.png`));
    assert.match(source, new RegExp(`premium-standings-${width}\\.png`));
    assert.match(source, new RegExp(`premium-rankings-${width}\\.png`));
    assert.match(
      source,
      new RegExp(`premium-statistics-players-${width}\\.png`)
    );
  }
});

test("player dossier Escape stays on Statistics and restores its exact opener", async () => {
  const source = await readFile(fixturePath, "utf8");
  const dossierVerifier = source.match(
    /async function verifyPlayerStatisticsDossier[\s\S]+?\n}\n\nasync function openPlayerDossierForCapture/
  )?.[0];

  assert.notEqual(dossierVerifier, undefined);
  assert.match(
    dossierVerifier,
    /sendInputEvent\(\{ type: "keyDown", keyCode: "Escape" \}\)/
  );
  assert.match(dossierVerifier, /routeStayedStatistics/);
  assert.match(dossierVerifier, /exactOpenerFocused/);
  assert.match(
    dossierVerifier,
    /\[aria-label="Statistics"\]\[aria-current="page"\]/
  );
  assert.match(dossierVerifier, /\.player-statistics__table/);
});

test("visual capture fixture exercises connected Programs routes and roving tabs", async () => {
  const source = await readFile(fixturePath, "utf8");
  const programsVerifier = source.match(
    /async function verifyProgramsOperationsRoute[\s\S]+?\n}\n\nasync function verifyConnectedSeasonRoute/
  )?.[0];
  const coachingVerifier = source.match(
    /async function verifyCoachingCarousel[\s\S]+?\n}\n\nasync function verifyFinanceWorkspace/
  )?.[0];
  const financeVerifier = source.match(
    /async function verifyFinanceWorkspace[\s\S]+?\n}\n\nasync function verifyConnectedSeasonRoute/
  )?.[0];

  assert.notEqual(programsVerifier, undefined);
  assert.notEqual(coachingVerifier, undefined);
  assert.notEqual(financeVerifier, undefined);
  assert.match(source, /loadPrograms: async \(request\)/);
  assert.match(source, /submitBoosterRequest: async \(request\)/);
  assert.match(source, /orchestrationRefsHash: digestB/);
  assert.match(source, /checkpointSequence: 9/);
  assert.match(programsVerifier, /initial\.abilityCount === 10/);
  assert.match(programsVerifier, /initial\.coachPrimaryName === "Robin Hayes"/);
  assert.match(programsVerifier, /initial\.facilityCount === 6/);
  assert.match(programsVerifier, /initial\.boosterRequestCount === 1/);
  assert.match(programsVerifier, /key: "End"/);
  assert.match(programsVerifier, /key: "Home"/);
  assert.match(coachingVerifier, /initial\.selectorCount !== 2/);
  assert.match(coachingVerifier, /initial\.coachPrimaryName !== "Robin Hayes"/);
  assert.match(coachingVerifier, /key: "ArrowRight"/);
  assert.match(coachingVerifier, /offer-summit-coast-03/);
  assert.match(coachingVerifier, /next\.actionDisabled/);
  assert.match(coachingVerifier, /next\.describedByAuthority/);
  assert.match(financeVerifier, /capitalCurrentCount/);
  assert.match(financeVerifier, /capitalTabStops/);
  assert.match(financeVerifier, /economyVisible/);
  assert.match(financeVerifier, /initial\.agreementCount === 3/);
  assert.match(financeVerifier, /initial\.coachChangeSelectCount === 1/);
  assert.match(financeVerifier, /initial\.coachClauseVisible/);
  assert.match(financeVerifier, /initial\.lifecycleRouteCount === 3/);
  assert.match(financeVerifier, /initial\.dueSummary\.includes\("3 due now"\)/);
  assert.match(
    financeVerifier,
    /payment\.dialogFocus !== "Keep current ledger"/
  );
  assert.match(
    financeVerifier,
    /payment\.restoredFocus !== "Pay current year"/
  );
  assert.match(financeVerifier, /initial\.boosterRequestCount === 1/);
  assert.match(financeVerifier, /key: "ArrowRight"/);
  assert.match(
    source,
    /await verifyProgramsOperationsRoute\(window, route\.route\)/
  );
  assert.match(source, /await verifyFinanceWorkspace\(/);
  assert.match(source, /await verifyCoachingCarousel\(/);
  assert.match(source, /!route\.route\.includes\("offseason-review"\)/);
  assert.match(source, /premium-staff-1680\.png/);
  assert.match(source, /premium-coaching-carousel-1680\.png/);
  assert.match(source, /premium-offseason-player-decision-1680\.png/);
  assert.match(source, /premium-offseason-coach-decision-1680\.png/);
  assert.match(source, /premium-facilities-1680\.png/);
  assert.match(source, /premium-economy-1680\.png/);
  assert.match(source, /premium-booster-operations-1680\.png/);
  assert.match(source, /premium-staff-1024\.png/);
  assert.match(source, /premium-coaching-carousel-1024\.png/);
  assert.match(source, /premium-offseason-player-decision-1024\.png/);
  assert.match(source, /premium-offseason-coach-decision-1024\.png/);
  assert.match(source, /focusCoachingCarousel: true/);
  assert.match(source, /premium-facilities-1024\.png/);
  assert.match(source, /premium-economy-1024\.png/);
  assert.match(source, /premium-booster-operations-1024\.png/);
});

test("visual capture fixture verifies institutional authorization dockets", async () => {
  const source = await readFile(fixturePath, "utf8");
  const docketVerifier = source.match(
    /async function verifyInstitutionalDecisionDocket[\s\S]+?\n}\n\nasync function verifyCoachingCarousel/
  )?.[0];

  assert.notEqual(docketVerifier, undefined);
  assert.match(source, /applyInstitutionalAction: async \(request\)/);
  assert.match(source, /"institutional-vacancy"/);
  assert.match(source, /"institutional-incumbent"/);
  assert.match(source, /displayName: "Robin Hayes"/);
  assert.match(source, /displayName: "Marion Hayes"/);
  assert.match(docketVerifier, /data-institutional-docket="coach-hire"/);
  assert.match(docketVerifier, /data-institutional-docket="facility-capital"/);
  assert.match(docketVerifier, /programs-coach-search__witness > div/);
  assert.match(docketVerifier, /"Marion Hayes"/);
  assert.match(docketVerifier, /programs-capital-authorization__witness > div/);
  assert.match(docketVerifier, /first salary season/);
  assert.match(docketVerifier, /settle the buyout/);
  assert.match(docketVerifier, /Keep current Programs state/);
  assert.match(source, /await verifyInstitutionalDecisionDocket\(/);
  assert.match(source, /premium-coach-hiring-1680\.png/);
  assert.match(source, /premium-coach-separation-1680\.png/);
  assert.match(source, /premium-capital-authorization-1680\.png/);
  assert.match(source, /premium-coach-hiring-1024\.png/);
  assert.match(source, /premium-coach-separation-1024\.png/);
  assert.match(source, /premium-capital-authorization-1024\.png/);
});

test("visual capture fixture exercises launch, checkpoint, and analytics game states", async () => {
  const source = await readFile(fixturePath, "utf8");
  const launchVerifier = source.match(
    /async function verifyLiveGameLaunch[\s\S]+?\n}\n\nasync function verifyLiveGamePresentation/
  )?.[0];
  const presentationVerifier = source.match(
    /async function verifyLiveGamePresentation[\s\S]+?\n}\n\nasync function verifyStrategyPresentation/
  )?.[0];

  assert.notEqual(launchVerifier, undefined);
  assert.notEqual(presentationVerifier, undefined);
  assert.match(source, /getGameAnalytics: async \(request\)/);
  assert.match(source, /const gameAnalytics =/);
  assert.match(launchVerifier, /instant,watch,liveCoach/);
  assert.match(launchVerifier, /keyCode: "Left"/);
  assert.match(launchVerifier, /keyCode: "Right"/);
  assert.match(presentationVerifier, /result\.strategyCount === 3/);
  assert.match(presentationVerifier, /result\.markerCount === 16/);
  assert.match(presentationVerifier, /responsive\.contextRightOfCourt/);
  assert.match(presentationVerifier, /responsive\.contextBelowCourt/);
  assert.match(presentationVerifier, /result\.linkedPrograms !== 2/);
  assert.match(presentationVerifier, /result\.persistedFinal/);
  assert.match(presentationVerifier, /responsive\.playByPlayRightOfCourt/);
  assert.match(presentationVerifier, /result\.currentFlowSteps === 1/);
  assert.match(presentationVerifier, /result\.courtLineCount === 12/);
  assert.match(presentationVerifier, /result\.boxScoreTeams === 2/);
  assert.match(presentationVerifier, /result\.latestPlayCount === 1/);
  assert.match(presentationVerifier, /result\.recapSummaryCount === 1/);
  assert.match(presentationVerifier, /result\.winnerCount === 1/);
  assert.match(presentationVerifier, /target\.matches\(":focus-visible"\)/);
  assert.match(source, /premium-live-game-launch-1680\.png/);
  assert.match(source, /premium-live-game-analytics-1680\.png/);
  assert.match(source, /premium-live-game-launch-1024\.png/);
  assert.match(source, /premium-live-game-analytics-1024\.png/);
});

test("visual capture fixture exercises contract-backed game plan and scheme states", async () => {
  const source = await readFile(fixturePath, "utf8");
  const appSource = await readFile(appPath, "utf8");
  const strategyViewSource = await readFile(strategyViewPath, "utf8");
  const strategyVerifier = source.match(
    /async function verifyStrategyPresentation[\s\S]+?\n}\n\nasync function verifyRosterIdentityKeyboard/
  )?.[0];

  assert.notEqual(strategyVerifier, undefined);
  assert.match(source, /const seasonGamePlan =/);
  assert.match(source, /const gamePlan =/);
  assert.match(source, /loadGamePlan: async \(request\)/);
  assert.match(source, /saveGamePlan: async \(request\)/);
  assert.match(
    source,
    /request\.gameId === undefined \? seasonGamePlan : gamePlan/
  );
  assert.match(source, /operation === "clear"/);
  assert.doesNotMatch(appSource, /window\.confirm/);
  assert.match(appSource, /disposition: "apply"/);
  assert.match(strategyViewSource, /data-override-confirmation="open"/);
  assert.match(strategyViewSource, /Keep override/);
  assert.match(strategyViewSource, /Confirm clear/);
  assert.match(strategyViewSource, /event\.key === "Escape"/);
  assert.match(strategyVerifier, /confirmation\.openFocus !== "Keep override"/);
  assert.match(
    strategyVerifier,
    /confirmation\.escapeFocus !== "Use season default"/
  );
  assert.match(strategyVerifier, /confirmation\.keepSourceUnchanged/);
  assert.match(strategyVerifier, /confirmation\.clearRemovedAfterConfirm/);
  assert.match(strategyVerifier, /edited\.clearDisabled/);
  assert.match(
    strategyVerifier,
    /finalConfirmation\.focus !== "Keep override"/
  );
  assert.match(
    strategyVerifier,
    /initial\.identityName !== "Dawn Bend University"/
  );
  assert.match(strategyVerifier, /initial\.identityDetail !== "Away · Day 51"/);
  assert.match(strategyVerifier, /initial\.idRenderedAsPrimary/);
  assert.match(
    strategyVerifier,
    /scope\.seasonName !== "Quartz Falls University"/
  );
  assert.match(strategyVerifier, /scope\.matchupSelected !== "This matchup"/);
  assert.match(strategyVerifier, /scope\.seasonClearActionCount !== 0/);
  assert.match(strategyVerifier, /initial\.schemeCardCount === 20/);
  assert.match(strategyVerifier, /initial\.selectedSchemeCount === 2/);
  assert.match(strategyVerifier, /key: .*ArrowRight/);
  assert.match(strategyVerifier, /key: .*ArrowLeft/);
  assert.match(strategyVerifier, /input\[type="range"\]/);
  assert.match(strategyVerifier, /"Install Five Out"/);
  assert.match(strategyVerifier, /data-save-state/);
  assert.match(strategyVerifier, /responsive\.sideReadBelow/);
  assert.match(
    source,
    /await verifyStrategyPresentation\(\s*window,\s*route\.route,\s*route\.width,\s*route\.strategySection/
  );
  assert.match(source, /premium-game-plan-1680\.png/);
  assert.match(source, /premium-schemes-1680\.png/);
  assert.match(source, /premium-game-plan-1024\.png/);
  assert.match(source, /premium-schemes-1024\.png/);
});

test("visual capture fixture enforces the no-box and no-blue direction", async () => {
  const source = await readFile(fixturePath, "utf8");
  const deboxVerifier = source.match(
    /async function verifyDeboxVisualContracts[\s\S]+?\n}\n\nasync function verifyMyTeamExperience/
  )?.[0];

  assert.notEqual(deboxVerifier, undefined);
  assert.match(deboxVerifier, /possessionRibbonCount/);
  assert.match(
    deboxVerifier,
    /document\.querySelectorAll\(\s*"\.possession-ribbon"\s*\)/
  );
  assert.match(deboxVerifier, /boxedCommandCenters/);
  assert.match(deboxVerifier, /boxedPlayerCards/);
  assert.match(deboxVerifier, /\.team-command-center/);
  assert.match(deboxVerifier, /\.rotation-player-card/);
  assert.match(deboxVerifier, /is-minute-redistributed/);
  assert.match(deboxVerifier, /tiledSidebarIcons/);
  assert.match(deboxVerifier, /svg\.sidebar-link__icon/);
  assert.match(deboxVerifier, /boxedUtilityActions/);
  assert.match(deboxVerifier, /button\.button--secondary/);
  assert.match(deboxVerifier, /button\.text-button/);
  assert.match(deboxVerifier, /button\.icon-button/);
  assert.match(deboxVerifier, /allowedContainerSelector/);
  assert.match(deboxVerifier, /\.prospect-inspector/);
  assert.match(deboxVerifier, /\.game-scoreboard/);
  assert.match(deboxVerifier, /saturatedSurfaceColors/);
  assert.match(deboxVerifier, /nearBlackOrGray/);
  assert.match(deboxVerifier, /chroma >= 8/);
  assert.match(
    source,
    /"week-dashboard",[\s\S]{0,180}"my-team",[\s\S]{0,180}"rotation",[\s\S]{0,180}"recruiting",[\s\S]{0,180}"finances-boosters",[\s\S]{0,180}"nil-retention"/
  );
  assert.match(
    source,
    /if \(verifiesDeboxDirection\) \{\s+await verifyDeboxVisualContracts/
  );
  assert.match(
    source,
    /verifiesDeboxDirection[\s\S]{0,280}route\.route\.startsWith\("live-game"\)[\s\S]{0,120}!route\.route\.startsWith\("live-game-analytics"\)/
  );
});

test("visual capture fixture verifies result recap discovery and interaction", async () => {
  const source = await readFile(fixturePath, "utf8");
  const discoveryVerifier = source.match(
    /async function verifyRecapDiscovery[\s\S]+?\n}\n\nasync function verifyRecapInteraction/
  )?.[0];
  const interactionVerifier = source.match(
    /async function verifyRecapInteraction[\s\S]+?\n}\n\nasync function verifyOffseasonReviewHierarchy/
  )?.[0];

  assert.notEqual(discoveryVerifier, undefined);
  assert.notEqual(interactionVerifier, undefined);
  assert.match(discoveryVerifier, /\.season-game-recap, \.history-game-recap/);
  assert.match(discoveryVerifier, /minimumHeight < 28/);
  assert.match(discoveryVerifier, /recapIconCount/);
  assert.match(discoveryVerifier, /label\.startsWith\("Open "\)/);
  assert.match(interactionVerifier, /data-game-state='persisted'/);
  assert.match(interactionVerifier, /data-game-id='game-visual-1'/);
  assert.match(interactionVerifier, /aria-label\^="Home"/);
  assert.match(source, /await verifyRecapDiscovery\(window, route\.route\)/);
  assert.match(source, /await verifyRecapInteraction\(window, route\.route\)/);
  assert.match(source, /premium-scores-recaps-1680\.png/);
  assert.match(source, /premium-scores-recaps-1024\.png/);
});

test("visual capture fixture verifies the explicit offseason review hierarchy", async () => {
  const source = await readFile(fixturePath, "utf8");
  const hierarchyVerifier = source.match(
    /async function verifyOffseasonReviewHierarchy[\s\S]+?\n}\n\nasync function verifyAppointmentFlow/
  )?.[0];

  assert.notEqual(hierarchyVerifier, undefined);
  assert.match(source, /"offseason-review"/);
  assert.match(source, /prepareOffseasonReview: true/);
  assert.match(hierarchyVerifier, /championCount !== 2/);
  assert.match(hierarchyVerifier, /championMarkCount !== 2/);
  assert.match(hierarchyVerifier, /commitActionCount !== 2/);
  assert.match(hierarchyVerifier, /missingCount !== 2/);
  assert.match(hierarchyVerifier, /retainedCount !== 3/);
  assert.match(hierarchyVerifier, /witnessCount !== 5/);
  assert.match(
    source,
    /await verifyOffseasonReviewHierarchy\(window, route\.route\)/
  );
  assert.match(source, /premium-offseason-review-1680\.png/);
  assert.match(source, /premium-offseason-review-1024\.png/);
});

test("visual capture fixture verifies authenticated archived awards and records", async () => {
  const source = await readFile(fixturePath, "utf8");
  const honorsVerifier = source.match(
    /async function verifyArchivedHonors[\s\S]+?\n}\n\nasync function verifyAppointmentFlow/
  )?.[0];

  assert.notEqual(honorsVerifier, undefined);
  assert.match(source, /const archivedSeason =/);
  assert.match(source, /selectArchivedSeasonYear: 2025/);
  assert.match(honorsVerifier, /state\.awardCount !== 4/);
  assert.match(honorsVerifier, /state\.recordCount !== 4/);
  assert.match(honorsVerifier, /archive scope toolbar keyboard flow failed/);
  assert.match(honorsVerifier, /\[role='toolbar'\] button/);
  assert.match(honorsVerifier, /Robin Hayes/);
  assert.match(honorsVerifier, /Marcus Cole/);
  assert.match(honorsVerifier, /Dawn Bend University/);
  assert.match(source, /await verifyArchivedHonors\(window, route\.route\)/);
  assert.match(source, /premium-archive-honors-1680\.png/);
  assert.match(source, /premium-archive-honors-1024\.png/);
});

test("visual capture fixture verifies full-scale recruiting onboarding and page progression", async () => {
  const source = await readFile(fixturePath, "utf8");
  const recruitingVerifier = source.match(
    /async function verifyRecruitingDecisionFlow[\s\S]+?\n}\n\nasync function verifyDevelopmentCoreLoop/
  )?.[0];

  assert.notEqual(recruitingVerifier, undefined);
  assert.match(source, /totalProspectCount: 1547/);
  assert.match(source, /pageLimit: 50/);
  assert.match(recruitingVerifier, /Enable recruiting budget/);
  assert.match(recruitingVerifier, /Your current board will remain intact/);
  assert.match(recruitingVerifier, /Load next 50/);
  assert.match(recruitingVerifier, /paging\.rows !== 100/);
  assert.match(recruitingVerifier, /visits, commitments/);
  assert.match(recruitingVerifier, /every other program/);
  assert.match(source, /premium-recruiting-1680\.png/);
  assert.match(source, /premium-recruiting-1024\.png/);
});
