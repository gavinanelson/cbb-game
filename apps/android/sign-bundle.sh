#!/usr/bin/env bash
# Play signs device APKs. Only the separate upload identity belongs here.
set -euo pipefail
cd "$(dirname "$0")/../.."
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}"
export PATH="$JAVA_HOME/bin:$PATH"
umask 077
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
keys="${CBB_UPLOAD_KEYS:-$HOME/.android/cbb-dynasty/upload}"
if [[ -n "${GITHUB_ACTIONS:-}" ]]; then
  keys="$work"
  printf '%s' "${PLAY_UPLOAD_KEY:?}" | base64 --decode > "$keys/upload.p12"
  printf '%s' "${PLAY_UPLOAD_PASSWORD:?}" > "$keys/password"
  unset PLAY_UPLOAD_KEY PLAY_UPLOAD_PASSWORD
fi
jarsigner -keystore "$keys/upload.p12" -storepass:file "$keys/password" \
  -signedjar "$work/game.aab" output/mobile/unsigned.aab upload
jarsigner -verify -strict -keystore "$keys/upload.p12" -storepass:file "$keys/password" "$work/game.aab" upload
mv "$work/game.aab" output/mobile/CBB-Dynasty.aab
shasum -a 256 output/mobile/CBB-Dynasty.aab
