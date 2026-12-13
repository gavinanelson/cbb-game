import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const desktopRoot = resolve(here, "..");
const require = createRequire(import.meta.url);
const electronPath = require("electron");
const fixturePath = resolve(here, "capture-management-prototypes.mjs");
const electronEnvironment = {
  ...process.env,
  CBB_MANAGEMENT_CAPTURE_URL:
    process.env.CBB_MANAGEMENT_CAPTURE_URL ??
    "http://127.0.0.1:5173/management-prototype-capture.html",
  NODE_ENV: "development"
};

delete electronEnvironment.ELECTRON_RUN_AS_NODE;

const electron = spawn(electronPath, [fixturePath], {
  cwd: desktopRoot,
  env: electronEnvironment,
  shell: false,
  stdio: "inherit"
});

electron.once("error", (error) => {
  console.error(error);
  process.exitCode = 1;
});

electron.once("exit", (code, signal) => {
  if (code === 0) {
    return;
  }
  console.error(
    `Management prototype capture exited with ${
      signal === null ? `code ${String(code)}` : `signal ${signal}`
    }`
  );
  process.exitCode = code ?? 1;
});
