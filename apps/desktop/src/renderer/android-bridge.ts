import { METHODS } from "../shared/native-methods.js";

interface Outcome {
  ok: boolean;
  result?: unknown;
  code?: string;
  error?: { code?: string; message?: string; retryable?: boolean };
}

declare global {
  interface Window {
    CbbAndroid?: {
      loadCoachPreferences(): string | null;
      saveCoachPreferences(json: string): boolean;
      request(id: number, domain: string, json: string): void;
      installedVersion(): string;
      exportSave(): void;
      importSave(): void;
      newDynasty(): void;
      hasCopies(): boolean;
      copies(): void;
    };
    cbbAndroidResult?: (id: number, outcome: Outcome) => void;
  }
}

let sequence = 0;
const pending = new Map<number, (outcome: Outcome) => void>();

export async function invokeAndroid(method: string, request: unknown) {
  const host = window.CbbAndroid;
  if (!host || !Object.hasOwn(METHODS, method)) {
    throw new Error("This operation is unavailable on Android.");
  }
  const { domain, kind } = METHODS[method as keyof typeof METHODS];
  const payload = request as Record<string, unknown>;
  const json = JSON.stringify(
    domain === "storage"
      ? { ...payload, kind }
      : { kind, contractVersion: payload.contractVersion ?? 1, request }
  );
  // The Android worker serializes all commands. A live command may still be
  // committing after the phone sleeps, so never time it out and replay it.
  window.cbbAndroidResult ??= (id, result) => pending.get(id)?.(result);
  const id = ++sequence;
  try {
    const outcome = await new Promise<Outcome>((resolve) => {
      pending.set(id, resolve);
      host.request(id, domain, json);
    });
    if (outcome.ok) return outcome.result;
    const code = outcome.error?.code ?? outcome.code ?? "native-failure";
    throw Object.assign(
      new Error(outcome.error?.message ?? `Save command failed (${code}).`),
      {
        code,
        name: "SimulationBoundaryError",
        retryable: outcome.error?.retryable ?? false
      }
    );
  } finally {
    pending.delete(id);
  }
}
