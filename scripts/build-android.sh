#!/usr/bin/env bash
# Builds the signed release APK at artifacts/red-pocket.apk (the one judges and the GitHub release get).
# RP_DEV_LINKS=1 makes a test-automation build instead, written to artifacts/red-pocket-devlinks.apk: never publish it.
# The release keystore lives in the gitignored .keys/ folder and is created on first run.
set -euo pipefail
cd "$(dirname "$0")/.."

export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export JAVA_HOME="${JAVA_HOME:-/Applications/Android Studio.app/Contents/jbr/Contents/Home}"
export EXPO_NO_DOTENV=1 # never let Expo inline .env values (the CoinGecko key) into the bundle
export NODE_ENV=production
# Test-automation deep links (redpocket://config) only in builds made with RP_DEV_LINKS=1; never in the shipped APK.
if [[ "${RP_DEV_LINKS:-0}" == "1" ]]; then
  export EXPO_PUBLIC_DEV_LINKS=1
  out="artifacts/red-pocket-devlinks.apk"
else
  # Release: refuse to build if the dev-links flag leaks in from the environment or an env file.
  if [[ -n "${EXPO_PUBLIC_DEV_LINKS:-}" ]]; then
    echo "refusing to build the release APK: EXPO_PUBLIC_DEV_LINKS is set (use RP_DEV_LINKS=1 for a test build)" >&2
    exit 1
  fi
  if grep -qs '^EXPO_PUBLIC_DEV_LINKS' .env .env.local .env.production 2>/dev/null; then
    echo "refusing to build the release APK: EXPO_PUBLIC_DEV_LINKS appears in an .env file" >&2
    exit 1
  fi
  out="artifacts/red-pocket.apk"
fi
export EXPO_PUBLIC_DEFAULT_CLUSTER="${EXPO_PUBLIC_DEFAULT_CLUSTER:-devnet}" # release default; the mainnet switch stays in Settings
export PATH="$JAVA_HOME/bin:$PATH"
build_tools="${ANDROID_BUILD_TOOLS:-$ANDROID_HOME/build-tools/36.0.0}"
key="${RP_KEYSTORE:-.keys/red-pocket-release.jks}"
pass_file=".keys/red-pocket-release.pass"

mkdir -p .keys artifacts
if [[ ! -f "$pass_file" ]]; then
  (umask 077; openssl rand -hex 16 > "$pass_file")
fi
export RP_SIGNING_PASSWORD="$(cat "$pass_file")"
if [[ ! -f "$key" ]]; then
  (umask 077; keytool -genkeypair -keystore "$key" -storepass:env RP_SIGNING_PASSWORD \
    -alias redpocket -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Red Pocket Devnet")
fi

if [[ "${RP_SKIP_PREBUILD:-0}" != "1" ]]; then
  npx expo prebuild --platform android --no-install
fi
(cd android && ./gradlew :app:assembleRelease "-PreactNativeArchitectures=${RP_ABIS:-arm64-v8a}")
"$build_tools/apksigner" sign --ks "$key" --ks-key-alias redpocket \
  --ks-pass env:RP_SIGNING_PASSWORD --out "$out" \
  android/app/build/outputs/apk/release/app-release.apk
"$build_tools/apksigner" verify --print-certs "$out" | head -3
ls -la "$out"
shasum -a 256 "$out"
