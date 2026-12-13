import { join, resolve } from "node:path";

export interface NativeLoaderContext {
  bundleDirectory: string;
  configuredDevelopmentPath?: string | undefined;
  isPackaged: boolean;
  mode?: string | undefined;
  resourcesPath: string;
}

export function buildUtilityProcessEnvironment(
  source: Readonly<NodeJS.ProcessEnv>,
  isPackaged: boolean
): NodeJS.ProcessEnv {
  const environment = { ...source };
  delete environment.ELECTRON_RUN_AS_NODE;
  delete environment.NAPI_RS_NATIVE_LIBRARY_PATH;
  delete environment.NODE_OPTIONS;
  delete environment.NODE_PATH;
  environment.CBB_RUNTIME_PACKAGED = isPackaged ? "1" : "0";

  if (isPackaged) {
    delete environment.CBB_SIM_BINDINGS_PATH;
    environment.NODE_ENV = "production";
  }

  return environment;
}

export function packagedNativeLoaderPath(resourcesPath: string): string {
  return join(resourcesPath, "native", "index.cjs");
}

export function nativeLoaderCandidates(context: NativeLoaderContext): string[] {
  const candidates = [packagedNativeLoaderPath(context.resourcesPath)];
  const allowDevelopmentPath =
    !context.isPackaged &&
    (context.mode === "development" || context.mode === "test");

  if (allowDevelopmentPath && context.configuredDevelopmentPath !== undefined) {
    candidates.push(context.configuredDevelopmentPath);
  }
  if (allowDevelopmentPath) {
    candidates.push(
      resolve(context.bundleDirectory, "../../../target/debug/index.cjs")
    );
  }

  return candidates;
}
