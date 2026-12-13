import { IPC_CHANNELS } from "@cbb/contracts";

const ALLOWED_CHANNELS = new Set<string>(Object.values(IPC_CHANNELS));
const DEVELOPMENT_CSP_NONCE_PATTERN = /^[A-Za-z0-9_-]{32}$/;

export const DEVELOPMENT_CSP_NONCE_HEADER = "X-CBB-CSP-Nonce";

export interface DevelopmentRendererContext {
  configuredUrl: string | undefined;
  isPackaged: boolean;
  nodeEnvironment: string | undefined;
}

export function isAllowedIpcChannel(channel: string): boolean {
  return ALLOWED_CHANNELS.has(channel);
}

export function resolveDevelopmentRendererUrl(
  context: DevelopmentRendererContext
): string | undefined {
  if (
    context.isPackaged ||
    context.nodeEnvironment !== "development" ||
    context.configuredUrl === undefined
  ) {
    return undefined;
  }

  try {
    const url = new URL(context.configuredUrl);
    const loopback = url.hostname === "127.0.0.1" || url.hostname === "[::1]";
    if (
      url.protocol !== "http:" ||
      !loopback ||
      url.username !== "" ||
      url.password !== "" ||
      url.pathname !== "/" ||
      url.search !== "" ||
      url.hash !== ""
    ) {
      return undefined;
    }
    return url.origin;
  } catch {
    return undefined;
  }
}

export function isTrustedRendererUrl(
  candidate: string,
  packagedEntryUrl: string,
  developmentUrl?: string
): boolean {
  let url: URL;
  let packaged: URL;
  try {
    url = new URL(candidate);
    packaged = new URL(packagedEntryUrl);
  } catch {
    return false;
  }

  if (
    url.protocol === "file:" &&
    url.protocol === packaged.protocol &&
    url.hostname === packaged.hostname &&
    url.pathname === packaged.pathname
  ) {
    return (
      url.search === "" &&
      url.username === "" &&
      url.password === "" &&
      packaged.search === "" &&
      packaged.username === "" &&
      packaged.password === ""
    );
  }

  if (developmentUrl === undefined) {
    return false;
  }

  try {
    return url.origin === new URL(developmentUrl).origin;
  } catch {
    return false;
  }
}

export function parseDevelopmentCspNonce(
  value: string | string[] | undefined
): string | undefined {
  const candidate = Array.isArray(value)
    ? value.length === 1
      ? value[0]
      : undefined
    : value;
  return candidate !== undefined &&
    DEVELOPMENT_CSP_NONCE_PATTERN.test(candidate)
    ? candidate
    : undefined;
}

export function buildContentSecurityPolicy(
  developmentUrl?: string,
  developmentNonce?: string
): string {
  const nonce =
    developmentUrl === undefined
      ? undefined
      : parseDevelopmentCspNonce(developmentNonce);
  if (developmentUrl !== undefined && nonce === undefined) {
    throw new TypeError(
      "Development renderer policy requires a valid per-document nonce"
    );
  }

  const scriptSource =
    developmentUrl === undefined
      ? "'self'"
      : `'self' 'unsafe-eval' 'nonce-${nonce}'`;
  const connectSource =
    developmentUrl === undefined
      ? "'self'"
      : `'self' ${new URL(developmentUrl).origin} ${new URL(
          developmentUrl
        ).origin.replace(/^http/, "ws")}`;

  return [
    "default-src 'self'",
    `script-src ${scriptSource}`,
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data:",
    `connect-src ${connectSource}`,
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'none'"
  ].join("; ");
}
