# Red Pocket

**A Lunar New Year red envelope that works with no internet: tap to give, and the gift and its CoinGecko price hop phone to phone until one phone gets online.**

Seeker Mobile Apps track · native Android (Expo / React Native, TypeScript) · Go backend · Solana mainnet + devnet · CoinGecko API

> **Target.** The money moves at the moment of the tap, offline. Your wallet signs a durable-nonce transaction on
> the spot. A phone-to-phone relay mesh carries the signed transaction **together with the CoinGecko price that
> valued it**. The first phone with internet settles it on Solana. A receipt with the value at tap and the value at
> settlement travels back along the same route.

- **APK:** `artifacts/red-pocket.apk` (signed release, arm64-v8a; opens on **Mainnet**, switch to **Devnet** in Settings), sha256 `017eb563f3be4bc3523550b1a9f4b60373282ca9a5ac22bdc15a45016ffda223`. It is attached to the GitHub release.
- **Demo script:** [docs/demo.md](docs/demo.md) · **Submission notes:** [docs/SUBMISSION.md](docs/SUBMISSION.md)
- **Evidence:** [docs/evidence/](docs/evidence/) (devnet signatures, the three-emulator run, the e2e log)

| Give, while in airplane mode | Opened and verified offline | Receipt routed back | Giver, still offline |
|---|---|---|---|
| ![give](docs/screenshots/01-give-offline.png) | ![opened](docs/screenshots/03-opened-verified.png) | ![receipt](docs/screenshots/04-receipt-route-back.png) | ![mesh](docs/screenshots/05-giver-mesh-offline.png) |

| Wallet-paid kit, rent shown first | Settled through the API relay | Network switch | Mainnet: badge, no faucet |
|---|---|---|---|
| ![kit](docs/screenshots/07-wallet-paid-kit-rent.png) | ![relay](docs/screenshots/08-relay-settled-devnet.png) | ![switch](docs/screenshots/09-network-switch.png) | ![mainnet](docs/screenshots/10-mainnet-badge-no-faucet.png) |

## Mainnet status (read this first)

One build runs on both clusters. The app opens on **Mainnet** (real SOL and real USDC
`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`) and has a **Devnet** switch in Settings for judges (free test SOL
and test USDC from an in-app faucet). A badge in the status strip always shows the cluster.

| | Mainnet | Devnet |
|---|---|---|
| Who pays nonce rent and fees | the giver's own wallet (MWA) | the giver's own wallet (test SOL from the faucet) |
| Funds held by Red Pocket | **none**: the API has no mainnet key and signs nothing | a devnet-only venue key pays the test faucet |
| Assets | SOL, USDC (`EPjF…`) | SOL, test USDC (`EFro…`) |
| RPC | `/api/rpc/mainnet-beta` on the Red Pocket API, upstream from `MAINNET_RPC_URL` (no RPC key in the APK) | `/api/rpc/devnet`, upstream `DEVNET_RPC_URL` |
| Tested | unit tests, relay handler tests, UI switch, read-only preflight tool; **no mainnet transaction has been sent** | everything: headless e2e, three-emulator run, faucet, kit, gift, relay, reclaim |

**Mainnet-ready in code:** the non-custodial offline kit (wallet-paid durable nonces, rent shown before signing,
"Close nonce accounts · reclaim rent"), cluster-correct mints and Explorer links, packets that carry their cluster so
any relay settles on the right chain, and the API relay (method allowlist, Red Pocket-only `sendTransaction`, size
cap, per-IP rate limits).

**What the operator still has to do for mainnet:** set `MAINNET_RPC_URL` on the API (an RPC provider URL; the public
endpoint refused Go's client from our build machine) and deploy the new API build. Nothing needs funding on the
server side. **What a user funds:** their own wallet, about 0.0016–0.0044 SOL of refundable rent for 3 envelopes
(the app reads the exact figure from the chain before setup) plus 0.000005 SOL per transaction, and the gift amounts.
See [Going live on mainnet](#going-live-on-mainnet).

## The price travels with the money

A red envelope is promised in dollars ("worth at least $10"), but it is paid in a token whose price moves, and it
may sit in a relay's pocket for hours. So every packet carries its own signed price:

```
packet = { v, id, cluster, signedTx, priceSnapshot, hopPath[], ttl, createdAt, latestQuote?, meta }
```

- `signedTx`: the gift, signed by the giver's wallet through Mobile Wallet Adapter. Instruction 1 is
  `AdvanceNonceAccount`, the recent blockhash is the durable nonce value, then comes the SOL transfer or the USDC
  `transferChecked` (real USDC on mainnet, test USDC on devnet), then a memo.
- `cluster`: `mainnet-beta` or `devnet`. A relay settles the packet on that cluster, whatever network it is set to.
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
| MWA connect and sign (Fake Wallet); wallet session follows the cluster (`solana:mainnet` / `solana:devnet`) | done | release APK on Android emulators (devnet) |
| Network switch (Mainnet default, Devnet), badge, per-cluster mints, balances, kits and Explorer links | done | emulator: switch, badge, faucet hidden on mainnet, fresh install opens on Mainnet |
| **Non-custodial offline kit**: 3 durable nonce accounts created with `createAccountWithSeed` + `nonceInitialize`, paid and signed only by the giver's wallet; rent shown before signing | done | emulator + headless e2e (devnet) |
| **Close nonce accounts · reclaim rent** (`nonceWithdraw` of every lamport back to the wallet) | done | emulator (twice) + headless e2e (devnet) |
| **API relay** `/api/rpc/{cluster}`: read allowlist, `sendTransaction` only for signed Red Pocket txs (memo prefix + program allowlist + 1232-byte cap), per-IP rate limits, no batches | done | Go handler tests, e2e relay-guard step, all emulator traffic (devnet) |
| Devnet-only faucet (test SOL + test USDC, wallet co-signs) | done | emulator + headless e2e |
| Mainnet | code path identical to devnet; read-only `make mainnet-preflight` | **not exercised with a transaction** (no agent spends real funds; no mainnet RPC configured here) |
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
- **Only the wallet can spend, and only the wallet pays.** The giver's wallet creates its nonce accounts
  (`createAccountWithSeed`, base = wallet, so no extra keypair exists), is their authority, pays their rent and every
  fee, and can close them for a refund. The app holds no keys: every signature comes from the wallet through MWA.
- **The API holds no funds on mainnet.** It has no mainnet keypair. It issues signed CoinGecko price passports and
  relays transactions that are already signed. The only funded key (`VENUE_KEYPAIR`) is used for the devnet test
  faucet and the relay allows the faucet program on devnet only.
- **The relay is not an open RPC.** `/api/rpc/{cluster}` forwards a fixed list of read methods. `sendTransaction`
  must be base64, at most 1232 bytes, fully signed (signatures verified), without address lookup tables, call only
  System / Token / Associated Token / Memo / Compute Budget, and carry a `redpocket:` memo. One request per call, 64 KiB
  body cap, 300 reads and 20 sends per minute per client IP (configurable). The upstream URL, which may contain a
  provider key, never leaves the server.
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
it carries **"Data by CoinGecko API"** with the age of the rate. On mainnet the gifts are real SOL and USDC. On
devnet they are test SOL and test USDC priced from their mainnet counterparts (labelled in the UI).

## How Solana Mobile is used

- **Mobile Wallet Adapter** (`@wallet-ui/react-native-web3js`, built on the official Solana Mobile Expo template),
  chain `solana:mainnet` or `solana:devnet` from the network switch. `signTransactions` is used for: the offline kit
  (wallet pays rent + fee), closing the kit (rent back), once per envelope (sign only, at the tap, with no network)
  and, on devnet only, co-signing the test faucet.
- **Durable nonces** make a transaction signed offline valid hours later and executable at most once.
- **Settlement** by whichever phone is online, on the packet's cluster, through the API relay
  (`sendRawTransaction`), then a status poll (the relay has no websocket).
- Phone-only features: accelerometer (shake to open), haptics, camera (QR fallback), Nearby Connections radios,
  deep links (`redpocket://`).

## Run it

Prerequisites: Node 20+, Go 1.27, Android SDK + emulator, the
[MWA Fake Wallet](https://github.com/solana-mobile/mobile-wallet-adapter/tree/main/android/fakewallet) installed
on the emulator.

```bash
npm install
cp .env.example .env            # add your CoinGecko Pro API key (server-side only); MAINNET_RPC_URL optional
# keypairs (Solana CLI JSON) in the gitignored .keys/ folder:
#   .keys/passport.json  ed25519 key that signs price snapshots (the app pins its public key; holds no funds)
#   .keys/venue.json     DEVNET ONLY: pays the in-app test faucet (fund it with devnet SOL)

npm test                        # TS typecheck + protocol tests + Go tests (golden parity)
npm run api                     # Go API on :8790  (backend/cmd/redpocket-api)
npm run meshsim                 # simulated radio on :8791, topology Lan-Bao,Bao-Chi
npm run apk                     # signed release APK -> artifacts/red-pocket.apk (needs your own keystore in .keys/)
```

> If you use your own passport key, set `PASSPORT_PUBKEY` in `shared/tokens.ts` to its public key and rebuild the APK.
> The prebuilt APK pins the hosted API's key.

**Three-phone emulator demo (simulated radio).** Start three emulators with the Fake Wallet, then:

```bash
npm run sim-phones -- emulator-5554 emulator-5556 emulator-5558   # installs, adb reverse, Devnet, names Lan / Bao / Chi
```

1. On each phone tap **Connect wallet**, then **Authorize** in the Fake Wallet.
2. Lan: **Get devnet test SOL + test USDC**, then **Prepare offline kit** (the card shows the rent first), approve.
3. Bao: Receive tab, switch on **Ready to receive**.
4. Take Lan offline. All Solana traffic goes through the API, so remove its reverse rule:
   `adb -s emulator-5554 reverse --remove tcp:8790` (and airplane mode for the visual). Restart the API once if the
   pill still says Online (kept-alive sockets survive the rule removal).
5. Lan: Give tab, choose $10, Drop to **Bao**, approve. Bao relays to Chi. Chi is online and settles, and the receipt
   comes back to Lan, who is still offline.
6. Bao: open the envelope and shake (`adb -s emulator-5556 emu sensor set acceleration 25:25:9.8`, twice), or tap.

**Real radio (Nearby Connections) on emulators.** In Settings pick **Nearby** on each phone, or open
`redpocket://config?transport=nearby`. Allow the "nearby devices" prompt. Recent emulator images link over a shared
virtual Bluetooth. For the giver, airplane mode plus `adb shell svc bluetooth enable` keeps Bluetooth on with no
internet. You can remove `adb reverse` entirely. Phones need a wallet, an offline kit and a CoinGecko passport, so
set them up before going offline.

**API endpoints** (Go, `backend/cmd/redpocket-api`): `GET /api/health`, `GET /api/passport`, `GET /api/tokens`,
`POST /api/rpc/{mainnet-beta|devnet}` (JSON-RPC relay, see Security model), `POST /api/devnet/fund {wallet}`
(devnet only). Release builds point at
`https://api.channguyen.io.vn/redpocket`. Override with `EXPO_PUBLIC_API_URL` at build time, in Settings, or with
`redpocket://config?proxy=http://localhost:8790`. Deployment templates are in `deploy/` (systemd unit, env file,
Caddyfile snippet). `make -C backend build-linux` builds static linux/amd64 binaries.

## Architecture

```
app/ components/ lib/         Expo Router app (TypeScript). lib/engine.ts = mesh protocol + store
lib/transport.ts              Transport interface + SimTransport (labelled simulation)
lib/transport-nearby.ts       NearbyTransport (real radios) over modules/rp-nearby (Kotlin Expo module, P2P_CLUSTER)
shared/                       gift tx + packet + verifier, passport verifier, policy (TS, used by app and tests)
backend/cmd/redpocket-api     Go: CoinGecko client, signed passports, RPC relay, devnet faucet (solana-go)
backend/internal/relay        Go: relay validator (memo prefix, program allowlist, size, signatures) + rate limiter
backend/cmd/mainnet-preflight Go: READ-ONLY cost check of a mainnet offline kit (rent, fee, simulation)
shared/nonce.ts               wallet-paid nonce kit + close/refund transactions (TS, used by app, e2e and tests)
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
- **No mainnet transaction has been sent.** The mainnet path is the same code as devnet with a different mint and
  RPC upstream, but it is untested with real funds until someone with a funded wallet runs it.
- The mainnet nonce rent figure was not read from mainnet here (the public endpoint refused our client and no
  provider URL was configured). Devnet returned 535,600 lamports per 80-byte account; the long-standing mainnet value is
  1,447,680. The app always reads the live figure before setup.
- The hosted API at `api.channguyen.io.vn/redpocket` is the release default. Mainnet works there only once
  `MAINNET_RPC_URL` is set; until then the app shows Mainnet as Offline. For a local run, point the app at your own API
  (`npm run sim-phones` does this).
- Devnet faucet: one request per wallet every 2 minutes. Each envelope uses one durable nonce (3 per kit, top up
  when online). Closing the kit skips nonces that hold an unsettled gift, because closing them would cancel it.
- The passport signing key from the devnet phase is kept for mainnet. It signs CoinGecko snapshots only, never a
  Solana transaction, and holds no funds. Rotating it means a new `PASSPORT_PUBKEY` in `shared/tokens.ts` and a new APK.

## Going live on mainnet

Nothing in these steps moves funds from a server. Spending happens only in a user's wallet, signed by that user.

1. **Read-only cost check** (no key, nothing signed or sent):
   `MAINNET_RPC_URL=<provider url> make -C backend mainnet-preflight WALLET=<your wallet> NONCES=3`
   prints the nonce addresses, rent each and total (refundable), the fee from `getFeeForMessage`, the transaction size
   and a `simulateTransaction` result with `sigVerify=false`. If the wallet is short it says by how much. The same
   tool against devnet is in [docs/evidence/preflight-devnet.txt](docs/evidence/preflight-devnet.txt).
2. **API:** `make -C backend build-linux`, install per `deploy/redpocket-api.service`, and set in
   `/etc/redpocket/redpocket.env`: `MAINNET_RPC_URL=<provider url>` (keeps the provider key on the server),
   `DEVNET_RPC_URL`, `PASSPORT_KEYPAIR`, and `VENUE_KEYPAIR` only if you want the devnet faucet. There is no mainnet
   keypair to create or fund. Check `GET /api/health`: `"clusters": ["devnet","mainnet-beta"]`.
3. **App:** the release APK already opens on Mainnet against `https://api.channguyen.io.vn/redpocket`. A judge build
   that opens on Devnet: `EXPO_PUBLIC_DEFAULT_CLUSTER=devnet npm run apk`.
4. **A user, in the app:** fund your own wallet with SOL (and USDC to give USDC). **Prepare offline kit** shows the
   rent before your wallet signs. Give offline. When done, **Close nonce accounts · reclaim rent**.
