# Red Pocket

**A Lunar New Year red envelope that works with no internet: tap to give, and the gift and its CoinGecko price hop phone to phone until one phone gets online.**

Seeker Mobile Apps track · native Android (Expo / React Native, TypeScript) · Go backend · Solana devnet · CoinGecko API

> **Target.** The money moves at the moment of the tap, offline. Your wallet signs a durable-nonce transaction on
> the spot. A phone-to-phone relay mesh carries the signed transaction **together with the CoinGecko price that
> valued it**. The first phone with internet settles it on Solana. A receipt with the value at tap and the value at
> settlement travels back along the same route.

- **APK:** `artifacts/red-pocket.apk` (signed release, arm64-v8a, devnet), sha256 `03ac84a652c8b08d127057f167ac44b096a1954e251772dcb80547d61fd87aaa`. It is attached to the GitHub release.
- **Demo script:** [docs/demo.md](docs/demo.md) · **Submission notes:** [docs/SUBMISSION.md](docs/SUBMISSION.md)
- **Evidence:** [docs/evidence/](docs/evidence/) (devnet signatures, the three-emulator run, the e2e log)

| Give, while in airplane mode | Opened and verified offline | Receipt routed back | Giver, still offline |
|---|---|---|---|
| ![give](docs/screenshots/01-give-offline.png) | ![opened](docs/screenshots/03-opened-verified.png) | ![receipt](docs/screenshots/04-receipt-route-back.png) | ![mesh](docs/screenshots/05-giver-mesh-offline.png) |

## The price travels with the money

A red envelope is promised in dollars ("worth at least $10"), but it is paid in a token whose price moves, and it
may sit in a relay's pocket for hours. So every packet carries its own signed price:

```
packet = { v, id, signedTx, priceSnapshot, hopPath[], ttl, createdAt, latestQuote?, meta }
```

- `signedTx`: the gift, signed by the giver's wallet through Mobile Wallet Adapter. Instruction 1 is
  `AdvanceNonceAccount`, the recent blockhash is the durable nonce value, then comes the SOL transfer or the test-USDC
  `transferChecked`, then a memo.
- `priceSnapshot`: a compact CoinGecko snapshot for that token, ed25519-signed by the Red Pocket API. It holds the USD
  price plus the deepest real mainnet pool and its per-side composition. The app pins the signer key
  (`9mJ2ezB1g5MkMwXfuwLeNLfTm5Nf2r1v7iQ7g8JUmyYf`).
- The memo inside the signed transaction commits to that exact snapshot:
  `redpocket:v1 usd=10.00 rate=57.58 snap=<first 16 bytes of sha256(snapshot body), hex> msg=Happy Lunar New Year!`
- `hopPath[]`: each phone that carried it (name, whether it was online, when). `ttl` drops at every relay.
- `latestQuote`: an online hop may attach a fresher signed snapshot. It never touches `signedTx`.
- Receipts carry `valueAtTap` (from the memo and its snapshot) and `valueAtSettlement` (from the newest snapshot the
  settling phone had). They are routed back hop by hop to the giver.

Every hop runs `verifyPacket` (shared/gift.ts) before it stores or forwards a packet. It checks the transaction
signatures, that the nonce advance comes first, the transfer, the snapshot signature against the pinned key, that the
snapshot hash equals the memo `snap=`, that the memo `rate=` equals the snapshot price, the TTL and the packet age.
A forged or swapped snapshot is dropped. This is shown in the tests and in the devnet e2e log.

## What is implemented, and how it was tested

| Piece | Status | Tested on |
|---|---|---|
| MWA connect and sign (Fake Wallet), devnet | done | release APK on Android emulators |
| Offline kit: 3 durable nonce accounts with the wallet as authority, venue-sponsored, setup tx signed via MWA | done | emulator (Go API) + headless e2e |
| Offline gift: price check, exit-depth cap, durable-nonce tx signed (sign only) at the tap | done | emulator in **airplane mode** |
| Packet relay with store-and-forward, TTL, dedupe, verify at every hop | done | 3 emulators over the **simulated radio** |
| Settlement by the first online phone, receipt routed back along the path | done | 3 emulators + headless e2e on devnet |
| Shake to open (accelerometer + haptics), tap fallback | done | emulator (`adb emu sensor set acceleration`) |
| QR fallback (receive code and envelope QR, camera scan) | done | screens built; camera scan not filmed on emulator |
| **Simulated radio**: a Go WebSocket hub on the host (`backend/cmd/meshsim`), reached via `adb reverse`, forwarding only between declared neighbours | done, **clearly labelled in the app** | emulators |
| **Nearby Connections** native module (Kotlin Expo module, `P2P_CLUSTER`, auto-accept, runtime permissions) | done, selectable in Settings | **3 emulators over the emulator's virtual Bluetooth** (frames on `ENCRYPTED_BLUETOOTH`), no host hub, no `adb reverse`: a $5 test-USDC gift went Lan → Bao → Chi → devnet. **Not yet on physical phones.** |

Two radio paths were tested:
- **Simulated radio.** The Go hub on the host forwards frames only between declared neighbours, so a line topology
  can be filmed.
- **Real Nearby Connections**, with every `adb reverse` rule removed: Google Play services over the emulator's
  virtual Bluetooth.

Everything else is real in both runs: the signed transactions, the CoinGecko data, the devnet settlement and the
offline phones. Lan was in airplane mode (with Bluetooth back on for the Nearby run). Bao had no network route
(`Network is unreachable`). See [docs/evidence/emulator-mesh-run.md](docs/evidence/emulator-mesh-run.md).

## Security model

- **Relays cannot alter a gift.** `signedTx` carries the giver's ed25519 signature over the whole message: payee,
  amount and memo. Flipping one byte fails verification at the next hop (test: *a relay cannot alter the signed
  transaction*). A relay can drop a packet. It cannot redirect it.
- **Relays cannot change the price.** The snapshot is signed by the pinned API key, and the memo inside the signed tx
  commits to its hash and rate. A validly signed but different snapshot is rejected (tests + e2e:
  *swapped snapshot dropped*).
- **No nonce reuse.** Each envelope burns one durable nonce slot on the phone before the packet leaves. The slot is
  only recycled once the phone, back online, sees the nonce value advanced on chain. On chain,
  the first instruction advances the nonce, so a second transaction signed with the same nonce value fails with
  `Blockhash not found` (e2e: *second gift signed with the already-used nonce value* is rejected).
- **No replay.** Re-submitting a settled envelope fails the same way (e2e: *replay of the settled SOL envelope* is
  rejected). Relays also dedupe by packet id (the transaction signature).
- **TTL and age.** `ttl` starts at 8 and drops at each relay. Packets older than 72 h or with `ttl < 0` are dropped.
  Snapshots older than 6 h can't price a new gift.
- **Only the wallet can spend.** Nonce authority is the giver's wallet. The venue pays rent and fees but cannot sign
  gifts. The app holds no keys: every signature comes from the wallet through MWA.
- **Keys stay on the server.** The CoinGecko key and the passport signing key live only in the Go backend
  (environment / `.env`, `.keys/`). The APK contains only the public key it pins.
- **Exit check.** CoinGecko's deepest pool for a token is only trusted if its other side is SOL, USDC or USDT and it
  traded in the last 24 h (see feedback in SUBMISSION.md). One envelope is capped at 2% of the exit side and 5%
  modeled constant-product impact.

## How CoinGecko API is used

CoinGecko is how the app knows what an envelope is worth and whether it can be sold. The Go backend calls the Pro API
(key server-side, `x-cg-pro-api-key`). It builds a signed USD price passport and per-token "minis" that phones carry
offline:

| Endpoint | Used for |
|---|---|
| `GET /simple/price?ids=solana,usd-coin&vs_currencies=usd&include_last_updated_at=true` | USD price that sets the gift amount ("$10 = 0.1737 SOL") and the memo `rate=` |
| `GET /onchain/simple/networks/solana/token_price/{mainnet mints}` | on-chain price cross-check stored in the snapshot |
| `GET /onchain/networks/solana/tokens/{mint}/pools?page=1` | find the deepest real exit pool (other side SOL/USDC/USDT, 24 h volume > 0) |
| `GET /onchain/networks/solana/pools/{pool}?include_composition=true` | per-side balances and liquidity: exit depth and the per-envelope cap |

In the app the data appears in four places: the gift amount and policy checks at the tap, the "Can you sell it?" card
on the envelope, the value at tap vs value at settlement on the receipt, and the snapshot age. Every screen that shows
it carries **"Data by CoinGecko API"** with the age of the rate. Gifts are devnet SOL and devnet test USDC, priced
from their real mainnet counterparts (labelled in the UI).

## How Solana Mobile is used

- **Mobile Wallet Adapter** (`@wallet-ui/react-native-web3js`, built on the official Solana Mobile Expo template):
  connect, then `signTransactions` twice. Once to sign the setup transaction (test-USDC faucet + memo, fee paid by the
  venue). Then once per envelope, sign only, at the tap, with no network.
- **Durable nonces** make a transaction signed offline valid hours later and executable at most once.
- **Devnet settlement** by whichever phone is online, using `sendRawTransaction`, then a status poll.
- Phone-only features: accelerometer (shake to open), haptics, camera (QR fallback), Nearby Connections radios,
  deep links (`redpocket://`).

## Run it

Prerequisites: Node 20+, Go 1.27, Android SDK + emulator, the
[MWA Fake Wallet](https://github.com/solana-mobile/mobile-wallet-adapter/tree/main/android/fakewallet) installed
on the emulator.

```bash
npm install
cp .env.example .env            # add your CoinGecko Pro API key (server-side only)
# devnet keypairs (Solana CLI JSON) in the gitignored .keys/ folder:
#   .keys/passport.json  ed25519 key that signs price snapshots (the app pins its public key)
#   .keys/venue.json     devnet fee payer for setup sponsorship (fund it with devnet SOL)

npm test                        # TS typecheck + protocol tests + Go tests (golden parity)
npm run api                     # Go API on :8790  (backend/cmd/redpocket-api)
npm run meshsim                 # simulated radio on :8791, topology Lan-Bao,Bao-Chi
npm run apk                     # signed release APK -> artifacts/red-pocket.apk (needs your own keystore in .keys/)
```

> If you use your own passport key, set `PASSPORT_PUBKEY` in `shared/tokens.ts` to its public key and rebuild the APK.
> The prebuilt APK pins the hosted API's key.

**Three-phone emulator demo (simulated radio).** Start three emulators with the Fake Wallet, then:

```bash
npm run sim-phones -- emulator-5554 emulator-5556 emulator-5558   # installs, adb reverse, names Lan / Bao / Chi
```

1. On each phone tap **Connect wallet**, then **Authorize** in the Fake Wallet.
2. Lan: **Prepare offline kit**, then approve the signing request (online, once).
3. Bao: Receive tab, switch on **Ready to receive**.
4. Take Lan offline: `adb -s emulator-5554 shell cmd connectivity airplane-mode enable` and
   `adb -s emulator-5554 reverse --remove tcp:8790`.
5. Lan: Give tab, choose $10, Drop to **Bao**, approve. Bao relays to Chi. Chi is online and settles, and the receipt
   comes back to Lan, who is still offline.
6. Bao: open the envelope and shake (`adb -s emulator-5556 emu sensor set acceleration 25:25:9.8`, twice), or tap.

**Real radio (Nearby Connections) on emulators.** In Settings pick **Nearby** on each phone, or open
`redpocket://config?transport=nearby`. Allow the "nearby devices" prompt. Recent emulator images link over a shared
virtual Bluetooth. For the giver, airplane mode plus `adb shell svc bluetooth enable` keeps Bluetooth on with no
internet. You can remove `adb reverse` entirely. Phones need a wallet, an offline kit and a CoinGecko passport, so
set them up before going offline.

**API endpoints** (Go, `backend/cmd/redpocket-api`): `GET /api/health`, `GET /api/passport`,
`POST /api/setup {wallet, nonces}`, `GET /api/tokens`. Release builds point at
`https://api.channguyen.io.vn/redpocket`. Override with `EXPO_PUBLIC_API_URL` at build time, in Settings, or with
`redpocket://config?proxy=http://localhost:8790`. Deployment templates are in `deploy/` (systemd unit, env file,
Caddyfile snippet). `make -C backend build-linux` builds static linux/amd64 binaries.

## Architecture

```
app/ components/ lib/         Expo Router app (TypeScript). lib/engine.ts = mesh protocol + store
lib/transport.ts              Transport interface + SimTransport (labelled simulation)
lib/transport-nearby.ts       NearbyTransport (real radios) over modules/rp-nearby (Kotlin Expo module, P2P_CLUSTER)
shared/                       gift tx + packet + verifier, passport verifier, policy (TS, used by app and tests)
backend/cmd/redpocket-api     Go: CoinGecko client, signed passports, nonce + setup sponsorship (solana-go)
backend/cmd/meshsim           Go: simulated radio hub (x/net/websocket)
backend/testdata/             recorded CoinGecko responses + golden passport (JS -> Go parity)
test/                         node:test suites (TS, run with tsx)
scripts/                      APK build, e2e on devnet (TS), emulator setup
deploy/                       systemd unit, env template, Caddyfile snippet
```

**Parity of the Go port.** The backend was first written in JS, then ported to Go. Before the JS signer was deleted,
real CoinGecko responses were recorded and the JS signer's output captured (`backend/testdata/`). The Go test
`TestGoldenParityWithJS` reproduces the passport body, its ed25519 signature and both minis **byte for byte**, with a
negative control. `test/golden.test.ts` checks that the app's TS verifier accepts the Go-produced golden passport
and rejects tampered ones.

## What is new

Everything here was built during the hackathon (from 1 Dec 2026), starting from the official Solana Mobile Expo
wallet template (`npx solana-mobile create`). The template's demo screens were removed.

## Known limitations

- Nearby Connections was tested between emulators over their virtual Bluetooth, not yet on physical phones or a
  Seeker. `P2P_CLUSTER` connects everyone in range, so a strict line topology can only be shown with the simulated
  radio.
- Devnet only, with test assets: devnet SOL and test USDC, priced from their mainnet counterparts.
- The hosted API at `api.channguyen.io.vn/redpocket` is configured as the release default. For a local run, point the
  app at your own API (`npm run sim-phones` does this).
- One setup per wallet every 2 minutes. Each envelope uses one durable nonce (3 per kit, top up when online).
