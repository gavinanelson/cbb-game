#!/usr/bin/env bash
# The Electron package fetches its binary on first require. Prepare the sandbox
# only on GitHub's disposable Linux VM, before any job launches the renderer.
set -euo pipefail
[[ "${CBB_RUNNER:-}" == github-hosted && "${RUNNER_OS:-}" == Linux ]] || {
  echo 'Expected a GitHub-hosted Linux runner.' >&2
  exit 1
}
node -e 'require("electron")'
helper=node_modules/electron/dist/chrome-sandbox
[[ -f "$helper" && ! -L "$helper" ]]
sudo chown root:root "$helper"
sudo chmod 4755 "$helper"
if ! command -v xvfb-run >/dev/null || ! command -v xauth >/dev/null; then
  sudo apt-get update
  sudo apt-get install --yes --no-install-recommends xvfb xauth
fi
