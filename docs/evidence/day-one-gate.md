# Day-one gate (2026-12-12 UTC)

- Release APK built locally with `scripts/build-android.sh` (Expo prebuild + Gradle assembleRelease, re-signed with a local release key via apksigner).
- Emulator: AVD `Medium_Phone_API_36.1` (android-33 google_apis arm64 image).
- Wallet: Solana Mobile Fake Wallet, built from source: `solana-mobile/mobile-wallet-adapter` commit `6dd6f87`, `android/` `./gradlew :fakewallet:assembleDebug`, flavor `legacy` (`fakewallet-legacy-debug.apk`).
- Flow: Connect (MWA sign-in) -> Send 0.001 SOL -> Fake Wallet "AUTHORIZE" -> "SEND TRANSACTION TO CLUSTER".
- Wallet account: `2MLeH5KcvPZ4Ugd2GwHGVv6E5qpwhdrBHCtmJA7cooE2` (funded with 0.1 devnet SOL by the venue key first).
- Devnet signature: `3ZFdvvWjxLW6LemoxSwS1cRXXVsa4Kk8nnqLgwz7cWQrWheyvtEjCg2htNndax6GFkE7tXUfUGa7mP7cWYxHX2Gj`
  https://explorer.solana.com/tx/3ZFdvvWjxLW6LemoxSwS1cRXXVsa4Kk8nnqLgwz7cWQrWheyvtEjCg2htNndax6GFkE7tXUfUGa7mP7cWYxHX2Gj?cluster=devnet

Note: the emulator had a stale global HTTP proxy (`10.0.2.2:8080`) that broke RPC calls; cleared with
`adb shell settings delete global http_proxy`.
