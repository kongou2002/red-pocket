#!/usr/bin/env bash
# Prepares the SIMULATED three-phone demo on running emulators: installs the APK, sets adb reverse for the
# simulated radio hub (8791) and the local Go API (8790), points the app at that local API and names the
# phones via deep link, on DEVNET (the release default is mainnet). Run `npm run api` and `npm run meshsim` first.
# All Solana traffic goes through the API, so `adb -s <serial> reverse --remove tcp:8790` takes a phone offline
# while its simulated radio (8791) keeps working.
# Needs a DEV build (RP_DEV_LINKS=1 scripts/build-android.sh): release builds ignore redpocket://config.
# Usage: scripts/sim-phones.sh <serial-for-Lan> <serial-for-Bao> <serial-for-Chi>
set -euo pipefail
cd "$(dirname "$0")/.."
ADB="${ADB:-$HOME/Library/Android/sdk/platform-tools/adb}"
names=(Lan Bao Chi)
serials=("$@")
for i in 0 1 2; do
  s="${serials[$i]}"
  "$ADB" -s "$s" shell settings delete global http_proxy >/dev/null 2>&1 || true
  "$ADB" -s "$s" install -r artifacts/red-pocket-devlinks.apk >/dev/null
  "$ADB" -s "$s" reverse tcp:8791 tcp:8791 >/dev/null
  "$ADB" -s "$s" reverse tcp:8790 tcp:8790 >/dev/null
  "$ADB" -s "$s" shell am start -a android.intent.action.VIEW -d "'redpocket://config?name=${names[$i]}&transport=sim&cluster=devnet&proxy=http%3A%2F%2Flocalhost%3A8790'" app.redpocket.seeker >/dev/null
  echo "${names[$i]} -> $s"
done
