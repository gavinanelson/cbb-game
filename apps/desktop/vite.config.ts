import react from "@vitejs/plugin-react";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { configDefaults } from "vitest/config";

import { developmentNativeBridgePlugin } from "./dev-native-bridge.js";
import { DEVELOPMENT_CSP_NONCE_HEADER } from "./src/shared/ipc-policy.js";

const DEVELOPMENT_CSP_NONCE_PLACEHOLDER =
  "__CBB_DEVELOPMENT_CSP_NONCE_PLACEHOLDER__";
const DEV_SHELL_HMR_EVENT = "cbb:dev-shell-smoke";
const DEV_SHELL_HMR_PROBE_ID = "/@cbb-dev-shell-hmr-probe";
const DEV_SHELL_HMR_RESOLVED_ID = "\0cbb-dev-shell-hmr-probe";
const DEV_SHELL_HMR_TRIGGER_PATH = "/__cbb-dev-shell-hmr";

function developmentHtmlNoncePlugin(): Plugin {
  return {
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const pathname = request.url?.split("?", 1)[0];
        const acceptsHtml = request.headers.accept
          ?.split(",")
          .some((type) => type.trim().startsWith("text/html"));

        if (
          acceptsHtml !== true ||
          (pathname !== "/" && pathname !== "/index.html")
        ) {
          next();
          return;
        }

        void (async () => {
          const nonce = randomBytes(24).toString("base64url");
          const template = await readFile(
            resolve(server.config.root, "index.html"),
            "utf8"
          );
          const transformed = await server.transformIndexHtml(
            request.url ?? "/",
            template
          );
          const html = transformed.replaceAll(
            DEVELOPMENT_CSP_NONCE_PLACEHOLDER,
            nonce
          );

          if (html.includes(DEVELOPMENT_CSP_NONCE_PLACEHOLDER)) {
            throw new Error(
              "Vite left an unresolved development CSP nonce placeholder"
            );
          }

          response.statusCode = 200;
          response.setHeader("Content-Type", "text/html; charset=utf-8");
          response.setHeader(DEVELOPMENT_CSP_NONCE_HEADER, nonce);
          response.end(html);
        })().catch((error: unknown) => {
          server.ssrFixStacktrace(error as Error);
          next(error);
        });
      });
    },
    name: "cbb-development-html-nonce"
  };
}

function devShellHmrProbePlugin(): Plugin {
  const token = process.env.CBB_DEV_SHELL_HMR_TOKEN;
  if (token === undefined) {
    return { name: "cbb-dev-shell-hmr-probe-disabled" };
  }
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) {
    throw new TypeError("Dev shell HMR token is malformed");
  }

  return {
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const pathname = request.url?.split("?", 1)[0];
        if (
          request.method !== "POST" ||
          pathname !== DEV_SHELL_HMR_TRIGGER_PATH
        ) {
          next();
          return;
        }
        if (request.headers["x-cbb-dev-shell-token"] !== token) {
          response.statusCode = 403;
          response.end();
          return;
        }

        response.statusCode = 204;
        response.end();
        server.hot.send(DEV_SHELL_HMR_EVENT, { token });
      });
    },
    load(id) {
      if (id !== DEV_SHELL_HMR_RESOLVED_ID) {
        return undefined;
      }
      return `
        export function install() {
          if (import.meta.hot === undefined) return false;
          import.meta.hot.on(${JSON.stringify(DEV_SHELL_HMR_EVENT)}, (data) => {
            if (data?.token === ${JSON.stringify(token)}) {
              globalThis.__cbbDevShellHmrToken = data.token;
            }
          });
          return true;
        }
      `;
    },
    name: "cbb-dev-shell-hmr-probe",
    resolveId(id) {
      return id === DEV_SHELL_HMR_PROBE_ID
        ? DEV_SHELL_HMR_RESOLVED_ID
        : undefined;
    }
  };
}

export default defineConfig(({ command }) => ({
  base: "./",
  html:
    command === "serve"
      ? { cspNonce: DEVELOPMENT_CSP_NONCE_PLACEHOLDER }
      : undefined,
  plugins: [
    react(),
    developmentHtmlNoncePlugin(),
    developmentNativeBridgePlugin(),
    devShellHmrProbePlugin()
  ],
  build: {
    outDir: "dist",
    emptyOutDir: true
  },
  preview: {
    allowedHosts: [
      ".loca.lt",
      ".lhr.life",
      ".free.pinggy.net",
      ".run.pinggy-free.link",
      ".serveousercontent.com",
      ".trycloudflare.com"
    ],
    host: "0.0.0.0",
    port: 4173,
    strictPort: true
  },
  server: {
    allowedHosts: [
      ".lhr.life",
      ".free.pinggy.net",
      ".run.pinggy-free.link",
      ".loca.lt",
      ".serveousercontent.com",
      ".trycloudflare.com"
    ],
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
    watch: {
      ignored: ["**/.cbb-preview/**"]
    }
  },
  test: {
    exclude: [...configDefaults.exclude, "scripts/**/*.test.mjs"]
  }
}));
