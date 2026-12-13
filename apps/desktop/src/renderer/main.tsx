import "@fontsource/barlow-condensed/latin-600.css";
import "@fontsource/barlow-condensed/latin-ext-600.css";
import "@fontsource/barlow-condensed/latin-700.css";
import "@fontsource/barlow-condensed/latin-ext-700.css";
import "@fontsource-variable/archivo";
import "@fontsource/source-sans-3/latin-400.css";
import "@fontsource/source-sans-3/latin-ext-400.css";
import "@fontsource/source-sans-3/latin-600.css";
import "@fontsource/source-sans-3/latin-ext-600.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "@fontsource/ibm-plex-mono/latin-ext-500.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App.js";
import { installWheelSelects } from "./wheel-select.js";
import { installBrowserPreviewApi } from "./browser-preview-api.js";
import { installSavedCoachPreferences } from "./coach-preferences.js";
import "./styles.css";
import "./control-room.css";
import "./ia-shell.css";
import "./recovery-settings.css";
import "./editor-pack-settings.css";
import "./recruiting.css";
import "./development.css";
import "./careers.css";
import "./arena-night.css";
import "./season-flow.css";
import "./league.css";
import "./team-statistics.css";
import "./dynasty-program-picker.css";
import "./identity-system.css";
import "./live-game-polish.css";
import "./editorial-ui.css";
import "./accessibility.css";
import "./postseason-history.css";
import "./command-state.css";
import "./rotation-management-workspace.css";
import "./data-grammar.css";
import "./coach-ui/college-dynasty.css";
import "./home-inbox.css";
import "./settings-workspace.css";
import "./user-affiliation.css";
import "./people.css";
import "./home-team-polish.css";
import "./program-team-polish.css";
import "./setup-offseason-recovery-polish.css";

import "./interface-contract.css";
import "./season-shell.css";
import "./today.css";
import "./division-one-marks.css";
import "./phone.css";
import "./phone-recap.css";
import "./mobile-perf.css";
import "./wheel-select.css";

installBrowserPreviewApi();
installSavedCoachPreferences();
installWheelSelects();

const root = document.querySelector<HTMLDivElement>("#root");
if (root === null) {
  throw new Error("Renderer root element not found");
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>
);
