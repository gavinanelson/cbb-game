import { createRequire } from "node:module";

import { nativeLoaderCandidates } from "./native-resource.js";
import {
  attachUtilityPort,
  type NativeSimulationBindings,
  type UtilityPort
} from "./utility-protocol.js";

const require = createRequire(__filename);
let nativeBindings: NativeSimulationBindings | undefined;

function loadNativeBindings(): NativeSimulationBindings {
  if (nativeBindings !== undefined) {
    return nativeBindings;
  }

  const candidates = nativeLoaderCandidates({
    bundleDirectory: __dirname,
    configuredDevelopmentPath: process.env.CBB_SIM_BINDINGS_PATH,
    isPackaged: process.env.CBB_RUNTIME_PACKAGED !== "0",
    mode: process.env.NODE_ENV,
    resourcesPath: process.resourcesPath
  });

  for (const candidate of candidates) {
    try {
      nativeBindings = require(candidate) as NativeSimulationBindings;
      return nativeBindings;
    } catch {
      // Try the next main-process-controlled native module path.
    }
  }

  throw new Error(
    "Rust simulation binding not found. Run `npm run build:native` before launching Electron."
  );
}

process.parentPort?.on("message", (connectionEvent) => {
  if (connectionEvent.data?.kind !== "cbb:connect") {
    return;
  }

  const [port] = connectionEvent.ports;
  if (port === undefined) {
    return;
  }

  attachUtilityPort(port as unknown as UtilityPort, loadNativeBindings());
});
