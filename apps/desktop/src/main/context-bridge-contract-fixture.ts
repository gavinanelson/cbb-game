import { app, BrowserWindow } from "electron";
import { writeFile } from "node:fs/promises";
import { isAbsolute } from "node:path";

const preloadPath = process.env.CBB_CONTEXT_BRIDGE_PRELOAD;
const resultPath = process.env.CBB_CONTEXT_BRIDGE_RESULT;

if (
  preloadPath === undefined ||
  resultPath === undefined ||
  !isAbsolute(preloadPath) ||
  !isAbsolute(resultPath)
) {
  throw new Error("Context bridge contract fixture requires absolute paths");
}

app.on("window-all-closed", () => {});

app.whenReady().then(async () => {
  const window = new BrowserWindow({
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: preloadPath,
      sandbox: true,
      webSecurity: true
    }
  });
  try {
    await window.loadURL(
      "data:text/html,<main><h1>Context bridge contract</h1></main>"
    );
    const result = (await window.webContents.executeJavaScript(
      `(() => {
        const describe = async (method) => {
          try {
            await globalThis.boundaryProbe[method]();
            return { resolved: true };
          } catch (error) {
            const record =
              typeof error === "object" && error !== null ? error : {};
            return {
              code: typeof record.code === "string" ? record.code : null,
              envelopeCode:
                typeof record.envelope === "object" &&
                record.envelope !== null &&
                typeof record.envelope.code === "string"
                  ? record.envelope.code
                  : null,
              hasStack: typeof record.stack === "string",
              isError: error instanceof Error,
              message:
                typeof record.message === "string" ? record.message : null,
              name: typeof record.name === "string" ? record.name : null,
              resolved: false
            };
          }
        };
        return Promise.all([
          describe("rejectError"),
          describe("rejectDto")
        ]).then(([error, dto]) => ({ dto, error }));
      })()`,
      true
    )) as unknown;
    await writeFile(resultPath, `${JSON.stringify(result, null, 2)}\n`);
  } finally {
    window.destroy();
    app.quit();
  }
});
