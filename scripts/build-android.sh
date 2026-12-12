#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export JAVA_HOME="${JAVA_HOME:-/Applications/Android Studio.app/Contents/jbr/Contents/Home}"
export EXPO_NO_DOTENV=1
export PATH="$JAVA_HOME/bin:$PATH"
build_tools="${ANDROID_BUILD_TOOLS:-$ANDROID_HOME/build-tools/36.0.0}"
key="${LIXI_KEYSTORE:-.keys/lixi-release.jks}"
export LIXI_SIGNING_PASSWORD="${LIXI_SIGNING_PASSWORD:-lixi-demo-release}"

mkdir -p .keys artifacts
if [[ ! -f "$key" ]]; then
  (umask 077; keytool -genkeypair -keystore "$key" -storepass:env LIXI_SIGNING_PASSWORD \
    -alias lixi -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Li Xi Drop Devnet")
fi

npx expo prebuild --platform android --no-install
(cd android && ./gradlew :app:assembleRelease "-PreactNativeArchitectures=${LIXI_ABIS:-arm64-v8a}")
"$build_tools/apksigner" sign --ks "$key" --ks-key-alias lixi \
  --ks-pass env:LIXI_SIGNING_PASSWORD --out artifacts/lixi-release.apk \
  android/app/build/outputs/apk/release/app-release.apk
"$build_tools/apksigner" verify --verbose artifacts/lixi-release.apk
