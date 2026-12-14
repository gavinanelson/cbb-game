#!/usr/bin/env bash
# Called by package.sh with compiled classes, resources and the native library.
set -euo pipefail
work=$1
tools=$2
jar=$3
code=${CBB_VERSION_CODE:?Set CBB_VERSION_CODE for Play builds}
apk_code=$(sed -nE 's/.*android:versionCode="([0-9]+)".*/\1/p' apps/android/AndroidManifest.xml)
if ! [[ "$apk_code" =~ ^[1-9][0-9]{0,9}$ && "$code" =~ ^[1-9][0-9]{0,9}$ &&
        "$code" -gt "$apk_code" && "$code" -le 2100000000 ]]; then
  echo "Play version code must exceed the sideload APK code ($apk_code) and be at most 2100000000." >&2
  exit 1
fi
bundletool="${CBB_SCRATCH:-$work}/bundletool-all-1.18.3.jar"
if [[ ! -f "$bundletool" ]]; then
  curl -fsSL --retry 3 https://github.com/google/bundletool/releases/download/1.18.3/bundletool-all-1.18.3.jar -o "$work/bundletool.jar"
  mv "$work/bundletool.jar" "$bundletool"
fi
echo "a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29  $bundletool" | shasum -a 256 -c -
# aapt2 version flags only fill absent attributes. Override the sideload values.
sed -E "s/android:versionCode=\"[0-9]+\"/android:versionCode=\"$code\"/; s/android:versionName=\"([^\"]+)\"/android:versionName=\"\\1 ($code)\"/" \
  apps/android/AndroidManifest.xml > "$work/AndroidManifest.xml"
"$tools/aapt2" link --proto-format -I "$jar" --manifest "$work/AndroidManifest.xml" \
  -A apps/desktop/dist -o "$work/proto.zip" "$work/res.zip"
(
  cd "$work"
  mkdir -p base/manifest base/dex
  unzip -q proto.zip -d base
  mv base/AndroidManifest.xml base/manifest/
  mv classes.dex base/dex/
  mv lib base/
  cd base && zip -qr ../base.zip .
)
java -jar "$bundletool" build-bundle --modules="$work/base.zip" --output="$work/game.aab"
java -jar "$bundletool" validate --bundle="$work/game.aab"
java -jar "$bundletool" dump manifest --bundle="$work/game.aab" > "$work/bundle.xml"
grep -Fq 'package="game.cbb.dynasty"' "$work/bundle.xml"
grep -Fq "android:versionCode=\"$code\"" "$work/bundle.xml"
grep -Fq 'android:targetSdkVersion="36"' "$work/bundle.xml"
if grep -q 'uses-permission' "$work/bundle.xml"; then
  echo "Unexpected permission in offline build" >&2
  exit 1
fi
mv "$work/game.aab" output/mobile/unsigned.aab
