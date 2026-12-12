# Red Pocket demo script (2:10, Android emulators)

Three emulators side by side (Lan, Bao, Chi), each with the MWA Fake Wallet. The release APK is installed with
`npm run sim-phones -- <lan> <bao> <chi>`. Run `npm run api` and `npm run meshsim` on the host. Keep the meshsim
status page (`http://localhost:8791/`) open in a corner.
All numbers on screen come from live CoinGecko responses and real devnet transactions. The release APK opens on
Mainnet against the hosted API at `https://api.channguyen.io.vn/redpocket`. The sim-phones script switches the
phones to **Devnet** and points them at the local Go API. Film on devnet: no agent spends real funds.

Before filming: connect all three wallets. Lan prepares the offline kit while online (beat 2 can be filmed live or
recorded earlier). Bao switches on **Ready to receive**.

| # | Time | On-screen action | Caption (12 words max) |
|---|---|---|---|
| 1 | 0:00–0:12 | Three phones on screen. The Mesh tab shows the **SIMULATED radio** card and the Lan–Bao–Chi topology. | Three phones. One radio link is simulated. Everything else is real. |
| 2 | 0:12–0:30 | Lan reads the rent line, taps **Prepare offline kit**, approves in Fake Wallet. Card: "3 ready / 3". | Online once: your wallet pays refundable rent. We never hold funds. |
| 3 | 0:30–0:42 | Airplane mode on Lan and `adb -s emulator-5554 reverse --remove tcp:8790`. The pill turns to **Offline**. | Now Lan is offline. Airplane mode, no internet. |
| 4 | 0:42–1:00 | Lan picks **$10**, SOL. Scroll the checks: passport age, exit depth "$2.3M USDC in SOL / USDC", sell impact. Pause on "Data by CoinGecko API". | CoinGecko prices the gift and checks it can really be sold. |
| 5 | 1:00–1:15 | Under **Drop nearby**, tap **Drop** next to Bao. Fake Wallet: sign. The envelope screen shows "worth $10.00 at the tap" and the memo `usd=10.00 rate=…`. | Signed at the tap. The price is sealed inside the transaction. |
| 6 | 1:15–1:35 | The hub log shows `Lan -> Bao: packet`, then `Bao -> Chi: packet`. Chi's Mesh tab shows "Settled … slot …". | It hops phone to phone until one finds the internet. |
| 7 | 1:35–1:50 | The hub log shows `Chi -> Bao: receipt`, `Bao -> Lan: receipt`. Lan, still in airplane mode, logs "Receipt: your gift to Bao landed (via Chi)". | The receipt walks back the same route to the offline giver. |
| 8 | 1:50–2:02 | Bao opens the envelope and shakes (`adb emu sensor set acceleration 25:25:9.8`, twice). The 福 envelope opens to the verified checklist. | Shake to open. Verified offline: signature, snapshot, memo, nonce. |
| 9 | 2:02–2:10 | Scroll to **Delivery**: Lan → Bao → Chi → Solana, value at tap $10.00 vs at settlement. Tap the Explorer link. | Value at tap, value at settlement. Settled on Solana devnet. |

Fallbacks: if the shake doesn't register, tap "Can't shake? Tap to open". If a phone shows "no hub", force-stop and
reopen the app (the hub reconnects every 3 s).

**Optional real-radio take (Nearby Connections).** Switch every phone to **Nearby** in Settings and remove all
`adb reverse` rules. Run `adb shell svc bluetooth enable` on Lan after airplane mode. Then repeat beats 4–9: the
status pill reads `Nearby · linked`, and the hub log is replaced by each phone's Mesh log ("Relayed … to Chi",
"Settled … slot …"). Caption for this take: "Same envelope, real Bluetooth via Nearby Connections, no computer in between."
