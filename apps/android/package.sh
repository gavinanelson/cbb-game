#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}"
export PATH="$JAVA_HOME/bin:$PATH"
sdk="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"
tools="$sdk/build-tools/36.0.0"
jar="$sdk/platforms/android-36/android.jar"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work"/{res/drawable,res/values,classes,lib/arm64-v8a} output/mobile
cp apps/android/theme.xml "$work/res/values/theme.xml"
cp apps/desktop/assets/brand/platform/linux/512x512.png "$work/res/drawable/icon.png"
cp "${CARGO_TARGET_DIR:-target}/aarch64-linux-android/release/libsim_bindings.so" "$work/lib/arm64-v8a/"
javac --release 11 -encoding UTF-8 -cp "$jar" -d "$work/classes" apps/android/MainActivity.java
"$tools/d8" --lib "$jar" --min-api 28 --output "$work" "$work"/classes/game/cbb/dynasty/*.class
"$tools/aapt2" compile --dir "$work/res" -o "$work/res.zip"
if [[ "${CBB_PLAY_BUNDLE:-0}" == 1 ]]; then
  bash apps/android/bundle.sh "$work" "$tools" "$jar"
  exit 0
fi
"$tools/aapt2" link -I "$jar" --manifest apps/android/AndroidManifest.xml -A apps/desktop/dist -o "$work/app.apk" "$work/res.zip"
(cd "$work" && zip -q app.apk classes.dex lib/arm64-v8a/libsim_bindings.so)
"$tools/zipalign" -f -P 16 4 "$work/app.apk" "$work/aligned.apk"
# Keep a stable private sideload identity so updates can retain device data.
keys="${CBB_ANDROID_KEYS:-$HOME/.android/cbb-dynasty}"
umask 077
mkdir -p "$keys"
if [[ ! -e "$keys/signing.p12" && ! -e "$keys/password" ]]; then
  openssl rand -hex 32 > "$keys/password"
  keytool -genkeypair -keystore "$keys/signing.p12" -storepass:file "$keys/password" \
    -alias cbb -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=CBB Dynasty"
fi
apk=output/mobile/CBB-Dynasty.apk
"$tools/apksigner" sign --ks "$keys/signing.p12" --ks-pass "file:$keys/password" --out "$apk" "$work/aligned.apk"
"$tools/apksigner" verify --verbose --print-certs "$apk"
"$tools/aapt2" dump badging "$apk" | grep -E 'package:|native-code|sdkVersion|targetSdkVersion|uses-permission'
shasum -a 256 "$apk"
