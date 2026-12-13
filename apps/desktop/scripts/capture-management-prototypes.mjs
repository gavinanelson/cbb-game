import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

import { app, BrowserWindow, nativeImage } from "electron";

const concepts = [
  "rotation-a",
  "rotation-b",
  "rotation-c",
  "roster-a",
  "roster-b",
  "recruiting-a",
  "recruiting-b",
  "player-a",
  "player-b"
];
const developmentUrl =
  process.env.CBB_MANAGEMENT_CAPTURE_URL ??
  "http://127.0.0.1:5173/management-prototype-capture.html";
const captureDirectory = resolve(
  process.cwd(),
  "../../output/management-prototypes"
);
const width = 1680;
const height = 909;

app.commandLine.appendSwitch("force-device-scale-factor", "1");
app.commandLine.appendSwitch("hide-scrollbars");

function wait(milliseconds) {
  return new Promise((resolveWait) => setTimeout(resolveWait, milliseconds));
}

async function waitForPrototype(window, concept) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const ready = await window.webContents.executeJavaScript(
      `Boolean(document.querySelector('.management-prototype[data-concept="${concept}"]'))`
    );
    if (ready) {
      await window.webContents.executeJavaScript("document.fonts.ready");
      await wait(180);
      return;
    }
    await wait(80);
  }
  throw new Error(`Prototype ${concept} did not become ready`);
}

async function capture(window, concept) {
  const diagnostics = await window.webContents.executeJavaScript(`(() => {
    const root = document.querySelector(".management-prototype");
    const workboard = document.querySelector(".mgmt-workboard");
    const mainSurface = workboard?.firstElementChild;
    return {
      concept: root?.getAttribute("data-concept"),
      documentHeight: document.documentElement.scrollHeight,
      documentWidth: document.documentElement.scrollWidth,
      height: innerHeight,
      mainClientHeight: mainSurface?.clientHeight ?? 0,
      mainClientWidth: mainSurface?.clientWidth ?? 0,
      mainScrollHeight: mainSurface?.scrollHeight ?? 0,
      mainScrollWidth: mainSurface?.scrollWidth ?? 0,
      width: innerWidth,
      workboardHeight: workboard?.clientHeight ?? 0,
      workboardWidth: workboard?.clientWidth ?? 0
    };
  })()`);
  if (
    diagnostics.width !== width ||
    diagnostics.height !== height ||
    diagnostics.documentWidth !== width ||
    diagnostics.documentHeight !== height
  ) {
    throw new Error(
      `Prototype ${concept} has an invalid viewport: ${JSON.stringify(diagnostics)}`
    );
  }

  const screenshot = await window.webContents.debugger.sendCommand(
    "Page.captureScreenshot",
    {
      captureBeyondViewport: false,
      format: "png",
      fromSurface: true
    }
  );
  const image = nativeImage.createFromBuffer(
    Buffer.from(screenshot.data, "base64")
  );
  const size = image.getSize();
  if (size.width !== width || size.height !== height) {
    throw new Error(
      `Prototype ${concept} captured at ${size.width}x${size.height}`
    );
  }
  await writeFile(
    resolve(captureDirectory, `management-${concept}-1680.png`),
    image.toPNG()
  );
  return diagnostics;
}

async function run() {
  await mkdir(captureDirectory, { recursive: true });
  const window = new BrowserWindow({
    backgroundColor: "#030912",
    height,
    resizable: false,
    show: false,
    useContentSize: true,
    webPreferences: {
      backgroundThrottling: false,
      contextIsolation: true,
      sandbox: true
    },
    width
  });
  window.webContents.debugger.attach("1.3");
  await window.webContents.debugger.sendCommand(
    "Emulation.setDeviceMetricsOverride",
    {
      deviceScaleFactor: 1,
      height,
      mobile: false,
      width
    }
  );

  const results = [];
  for (const concept of concepts) {
    const url = new URL(developmentUrl);
    url.searchParams.set("prototype", concept);
    await window.loadURL(url.toString());
    await waitForPrototype(window, concept);
    results.push(await capture(window, concept));
    console.log(`captured management-${concept}-1680.png`);
  }

  await writeFile(
    resolve(captureDirectory, "capture-diagnostics.json"),
    `${JSON.stringify({ captures: results, height, width }, null, 2)}\n`,
    "utf8"
  );
  window.webContents.debugger.detach();
  window.destroy();
}

app
  .whenReady()
  .then(run)
  .then(() => app.quit())
  .catch((error) => {
    console.error(error);
    app.exitCode = 1;
    app.quit();
  });
