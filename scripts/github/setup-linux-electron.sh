#!/usr/bin/env bash
# Only the two disposable Linux x64 targets may prepare Electron's sandbox.
set -euo pipefail
case "${RUNNER_OS:-}:${RUNNER_ARCH:-}:${CBB_RUNNER:-}:${CBB_RUNNER_LABEL:-}" in
  Linux:X64:github-hosted:ubuntu-24.04|Linux:X64:self-hosted:sengi-basic-2-ubuntu-2404) ;;
  *)
    echo 'Expected GitHub-hosted Ubuntu 24.04 or Sengi Basic 2 Linux x64.' >&2
    exit 1
    ;;
esac
node -e 'require("electron")'
helper=node_modules/electron/dist/chrome-sandbox
[[ -f "$helper" && ! -L "$helper" ]]
sudo chown root:root "$helper"
sudo chmod 4755 "$helper"
if ! command -v xvfb-run >/dev/null || ! command -v xauth >/dev/null; then
  sudo apt-get update
  sudo apt-get install --yes --no-install-recommends xvfb xauth
fi
