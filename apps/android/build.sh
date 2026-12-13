#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
npm run build --workspace @cbb/contracts
npm run build --workspace @cbb/data-packs
npm run build:renderer --workspace @cbb/desktop
bash apps/android/package.sh
