# Three-emulator mesh run (2026-12-13, devnet)

All three phones run the signed release APK (`artifacts/red-pocket.apk`) on Android emulators with the MWA
Fake Wallet. **The radio is simulated**: frames go through a WebSocket hub on the host (`adb reverse tcp:8791`).
Only declared neighbours can talk. This is not Bluetooth or Nearby Connections.

| Phone | Emulator | Network | Role |
|---|---|---|---|
| Lan | emulator-5554 | **airplane mode** after setup, proxy reverse removed | giver |
| Bao | emulator-5556 | no internet (`connect: Network is unreachable`), proxy reverse removed | receiver, relay |
| Chi | emulator-5558 | online | relay that settles |

Topology `Lan-Bao, Bao-Chi`: Lan can't reach Chi directly.

## What happened

1. **Setup (online, Go backend).** Lan tapped *Prepare offline kit*. `backend/bin/redpocket-api` (Go) created 3
   durable nonce accounts with Lan's wallet as authority, then returned a venue-signed setup tx. Lan signed it
   through MWA.
   - Nonce accounts: `J7VeEprp3T45KVgZpdeLyMZ76bqMDkxZWrFZxyq5bvWB`, `6e1SknAGtv16EG2qHE6ZcEbR1EULEKGTUgm73LUWhdd4`, `HANiHQhpwDXoZYB4NLAJpQgrrzCXup35Ts4fGVUh3z6q`
   - Setup tx (memo `redpocket:setup`): `2x42rXsZHpvkLR1u2P3Mauhpo8YSvMYezcKj9auYA4KmXuTDxFrScDHSJbZbytAgUJCmcNdRgTTgNrZjHkpUNTi5` (slot 532378317)
2. **Lan goes offline.** Airplane mode on, proxy reverse removed. The app shows *Offline*.
3. **Drop.** Bao in Receive mode. Lan tapped *Drop*, chose $10 in SOL, and signed (sign only) through MWA.
   The packet went Lan → Bao over the simulated radio. This hop ran on the earlier Node hub.
4. **Relay.** Bao's hub socket had a bug that was then fixed (see below). After restarting, Bao did
   store-and-forward to its new neighbour Chi. This ran on the **Go hub** `backend/bin/meshsim`.
5. **Settle.** Chi (online) verified the snapshot signature and the memo hash, then submitted to devnet:
   - Gift: `5tJD9VCR4s5sne64m4P6hdTNBkuWMgjLchTG7hGwbDnrn52oSz6qNdk3dQ4rZpQJkB7eSPC4m891cwvgVu5xJiCt` (slot 532379082)
   - Memo on chain: `redpocket:v1 usd=10.00 rate=57.58 snap=c4812c31ea954416d586396b04cbe144 msg=Happy Lunar New Year!`
6. **Receipt back.** Chi → Bao → Lan. Lan was still in airplane mode and showed
   *"Receipt: your gift to Bao landed (via Chi)"*.
7. **Open.** Bao opened the envelope with an emulated shake (`adb emu sensor set acceleration`, two spikes).
   The receipt reads *Value at tap: $10.00 at $57.58* and *Value at settlement: $9.99 at $57.55*.

Hub log for steps 4–6 (Go meshsim): see `meshsim-status.txt`.
Go API request log: health, passport, `POST /api/setup 200 1460ms`, then passport refreshes.

## Bugs found and fixed during this run
- Cold-start deep links called `router.replace` before the first render and crashed. Now they use `<Redirect>`.
- Store selectors returned new arrays and caused a render loop. Now they select stable state plus `useMemo`.
- Cached MWA authorisations held an `address` without `toBase58`. Added an `addressOf()` helper.
- MWA returns a legacy `Transaction` for legacy messages. `finishSetup` now takes the blockhash from the tx it built.
- A replaced WebSocket's `onclose` wiped the new socket's neighbours, so relays stopped forwarding. Fixed by detaching
  handlers on stop and ignoring stale sockets.

## Honest caveats
- Hop labels record each phone's connectivity when the packet arrived. Chi shows "offline" because it received
  the packet one second before its 5 s connectivity check flipped to online. It then settled.
- Emulators only. Not tested on physical devices or a Seeker.

---

# Run 2: real Nearby Connections, no hub (2026-12-13, devnet)

Same three emulators and the same release APK, switched to **Nearby** in Settings (`redpocket://config?transport=nearby`).
**All `adb reverse` rules were removed**, so the simulated hub and the local API were unreachable. Lan was in
airplane mode with Bluetooth turned back on (`svc bluetooth enable`). Bao had no network route. Chi was online.

The Android emulator's virtual Bluetooth (netsim) links emulators on the same host. Google Play services Nearby
Connections (strategy `P2P_CLUSTER`) discovered the peers and connected them; logcat shows frames on channel
`ENCRYPTED_BLUETOOTH`. This is the real Nearby stack over an emulated Bluetooth radio. It is not yet a test on
physical phones.

1. Each phone granted the runtime prompt *"Allow Red Pocket to find, connect to, and determine the relative position
   of nearby devices?"*. The status pill read `Nearby · linked · N near`.
2. Lan (offline, Bluetooth only) dropped **$5 in test USDC** to Bao, signed via MWA. The packet went over Nearby.
3. Bao: *"A red envelope for you from Lan!"*, then *"Relayed 3vd1fS… to Chi"* over Nearby.
4. Chi (online) settled on devnet and attached a fresher CoinGecko quote it was carrying:
   - Gift: `3vd1fSgL63Bk1qH6E63y8hT8egZ159dvFUYYM6kBjdwfXEwp5kxaDCEQVq7y439TeWhMe8Ucu9CAnt3FaPGQA3eY` (slot 532383376)
   - Memo: `redpocket:v1 usd=5.00 rate=0.999859 snap=77c8a154aa4d0683ec41151c4cf13e44 msg=Happy Lunar New Year!`
5. Route on Chi: Lan (offline) → Bao (offline) → Chi (online) → Solana, receipt back via Bao → Lan.
   Screenshot: `docs/screenshots/06-nearby-relay-settled.png`.

The durable nonce account `J7VeEp…` was reused by design. Lan was briefly online between the two runs, saw that
the nonce had advanced on chain after gift 1 landed, and marked that slot ready with the new value (`lib/engine.ts`,
refresh). A used slot is never reused before the chain shows the advance.
