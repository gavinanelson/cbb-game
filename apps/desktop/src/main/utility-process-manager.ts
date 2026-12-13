import { app, type UtilityProcess, utilityProcess } from "electron";
import { join } from "node:path";

import { assertUtilityIntegrationControlAllowed } from "./utility-integration-guard.js";
import { buildUtilityProcessEnvironment } from "./native-resource.js";

export interface UtilityProcessManagerOptions {
  utilityHostPath?: string | undefined;
}

/**
 * Owns the desktop's single authoritative native/SQLite utility process.
 *
 * All clients share this manager so native connection leases and restore
 * exclusion live in the same process. A crash invalidates the shared child;
 * the next operation starts a clean replacement.
 */
export class UtilityProcessManager {
  readonly #utilityHostPath: string;
  #disposed = false;
  #utility: UtilityProcess | undefined;

  constructor(options: UtilityProcessManagerOptions = {}) {
    if (options.utilityHostPath !== undefined) {
      assertUtilityIntegrationControlAllowed({
        enabled: process.env.CBB_UTILITY_PROCESS_INTEGRATION,
        isPackaged: app.isPackaged,
        nodeEnvironment: process.env.NODE_ENV
      });
    }
    this.#utilityHostPath =
      options.utilityHostPath ?? join(__dirname, "utility-host.cjs");
  }

  getUtility(): UtilityProcess {
    if (this.#disposed) {
      throw new Error("Utility process manager is disposed");
    }
    if (this.#utility !== undefined) {
      return this.#utility;
    }
    const child = utilityProcess.fork(this.#utilityHostPath, [], {
      env: buildUtilityProcessEnvironment(process.env, app.isPackaged),
      serviceName: "CBB Dynasty data host"
    });
    child.on("exit", () => {
      if (this.#utility === child) {
        this.#utility = undefined;
      }
    });
    this.#utility = child;
    return child;
  }

  unavailable(utility: UtilityProcess): void {
    if (this.#utility !== utility) {
      return;
    }
    this.#utility = undefined;
    if (utility.pid !== undefined) {
      utility.kill();
    }
  }

  processId(): number | undefined {
    return this.#utility?.pid;
  }

  dispose(): void {
    this.#disposed = true;
    this.#utility?.kill();
    this.#utility = undefined;
  }
}
