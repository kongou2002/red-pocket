# Red Pocket: submission notes

**One line:** Lunar New Year lucky money you can give with no internet. Tap phones to give a red envelope, or start a
lucky pocket that friends open with a shake. Your wallet signs durable-nonce transactions. The gift travels phone to
phone with the CoinGecko price that valued it, and the first phone online settles it on Solana.

- **Video (2:19):** demo v4 final cut with an MWA / Fake Wallet beat, `video/out/redpocket-final.mp4` (beat sheet: [demo-v4.md](demo-v4.md),
  evidence: [evidence/v4-run-2026-12-14.md](evidence/v4-run-2026-12-14.md)). A smaller copy for X is `video/out/redpocket-x.mp4`.
- **APK:** [GitHub release](https://github.com/kongou2002/red-pocket/releases/latest), `artifacts/red-pocket.apk`, sha256 `f10577187355c47ce10442c6e99b7f1217407ad347aa6e00b2dbd14d48e69eeb`. It
  opens on Devnet.
- **Screens:** [screenshots/](screenshots/) has every screen. **Evidence:**
  [evidence/v2-devnet-run-2026-12-14.md](evidence/v2-devnet-run-2026-12-14.md).

**Target, stated plainly:** the money moves at the moment of the tap, offline. A phone-to-phone relay mesh carries
durable-nonce transactions, and route-back receipts return to the giver.

## Mainnet vs devnet, exactly

- **One build, both clusters.** The release APK opens on **Devnet** (in-app faucet for test SOL and test USDC).
  Settings has a **Mainnet** switch (real SOL and USDC `EPjF…`). A badge always shows the cluster.
- **Non-custodial on mainnet.** The giver's own wallet creates, pays for and later closes its durable nonce accounts
  (rent is shown before signing and refunded on close) and pays every fee. The Red Pocket API has **no mainnet key and
  holds no funds**: it signs CoinGecko price passports and relays already-signed Red Pocket transactions through a
  validated, rate-limited JSON-RPC proxy, so no RPC key ships in the APK.
- **Tested on devnet only.** Every flow (faucet, wallet-paid kit, offline gift, relay, settlement, receipt, rent
  reclaim, relay refusal of non-Red Pocket transactions) ran on devnet, headless and on three emulators.
  **No mainnet transaction has been sent**: the hackathon rules for agents forbid spending real funds, and the hosted
  API needs an operator-provided `MAINNET_RPC_URL` before Mainnet goes online in the app.
- **To fund:** nothing on the server. A user funds their own wallet (refundable rent of about 0.0016–0.0044 SOL for
  three envelopes, read live before setup, plus 0.000005 SOL per transaction, plus the gifts).

## What works, and how it was tested

- **v2, filmed for the video** (Android emulators, Nearby over virtual Bluetooth, devnet, see
  [evidence/v2-devnet-run-2026-12-14.md](evidence/v2-devnet-run-2026-12-14.md)):
  - an offline $3 BONK gift: Lan offline, Bao accepts with a matching code, Chi online settles it
    (`2acaSv2B…`), and Bao shakes to open
  - a lucky pocket, $10 USDC for 3 people (`ctp6dv4X…`): one setup signature; shares signed offline by the pocket key
    on the host's phone; Chi's share reached it through Bao when the direct link dropped; End refunded the rest and
    revealed the seed; `scripts/verify-pocket.ts` passed both checks
- **Invite links** (built after filming): a local API build plus emulators on devnet (`6oEzApMT…`). The host's phone
  paid a claim sent straight to the API from a fresh address and a link join from Chi's app. `verify-pocket` passed
  both checks. Go tests cover the per-device and per-IP limits, signed host requests and the landing page.
  This build is live on the hosted API; the v4 video opens a real invite link on it.
- **Not tested:** physical phones, any mainnet transaction. Chip-in ran on emulators for screenshots only.

- **In-app wallet** ("Start without a wallet"): signs only after a full-screen Red Pocket approval with a press-and-hold; the demo video v4 uses it
  throughout ([docs/demo-v4.md](demo-v4.md), [evidence](evidence/v4-run-2026-12-14.md), [screenshots](screenshots/wallet/)).
- **On Android emulators** (release APK, MWA Fake Wallet, devnet):
  - wallet connect
  - offline kit paid by the giver's wallet (3 durable nonces, one MWA signature), and rent reclaim
  - a $10 SOL envelope signed while the giver was in airplane mode
  - a relay through an offline phone
  - settlement by an online phone
  - a receipt routed back to the still-offline giver
  - shake to open via the emulated accelerometer
- **Run 1, simulated radio.** A Go WebSocket hub on the host forwards frames only between declared neighbours, over
  `adb reverse`, and the app labels it "Simulated radio". It is used to film a strict line topology.
- **Run 2, real Nearby Connections**: a Kotlin Expo module using strategy P2P_CLUSTER. It was tested between the same
  three emulators over their virtual Bluetooth, with no hub and no `adb reverse`. A $5 test-USDC envelope went from
  Lan (airplane mode, Bluetooth on) to Bao (no network) to Chi (online) and was settled at
  `3vd1fSgL63Bk1qH6E63y8hT8egZ159dvFUYYM6kBjdwfXEwp5kxaDCEQVq7y439TeWhMe8Ucu9CAnt3FaPGQA3eY`.
  It has not been run on physical phones yet.

- **Run 3, non-custodial + relay** (devnet, all Solana traffic through the API relay): wallet-paid kit
  `1qG8ERYVod2c4jhejqwApcGCfy17SSNsEaJYv2AscoeUgnv9mhKk4YAGDNcL6GBXnSJq7QrPgUgPwWQef5nrC3N`, offline $5 SOL gift
  Lan → Bao → Chi `2Ab2eH7zWJTSUTnKrPDdabkawNPvv6G5recuedPD5AaChUYGuNEftMoWCWu3hS9dRCzVjKaiJAwba5VKh1iYxvsS`,
  rent reclaimed `B4dYXgnaMD419HqEaCKXX3dB76uNKqVvrCypcAWxegQCN6cQRcLVVK2MAodYX7Wp1qsJEAozVit23NFGttFbhYP`,
  in-app devnet faucet `2fDVWZkKyscPqfdYWsykD2xu4KXrKnrqpPKHgRHWam4dxoLgnznbQNo7jHGTcuEieeB15bdja9U2y195Pgchr4g`.

Devnet evidence (see docs/evidence/):
- Emulator run, gift: `5tJD9VCR4s5sne64m4P6hdTNBkuWMgjLchTG7hGwbDnrn52oSz6qNdk3dQ4rZpQJkB7eSPC4m891cwvgVu5xJiCt`
  (memo `redpocket:v1 usd=10.00 rate=57.58 snap=c4812c31ea954416d586396b04cbe144 …`).
- Emulator run, setup: `2x42rXsZHpvkLR1u2P3Mauhpo8YSvMYezcKj9auYA4KmXuTDxFrScDHSJbZbytAgUJCmcNdRgTTgNrZjHkpUNTi5`.
- Headless e2e through the API relay (non-custodial flow): wallet-paid kit
  `2mD8hNUiPo2BE89ywDvJw4dJAtPqJXKKaBF9fZmDpf3BWrM1SZrKBoDupAuNmHAgzyK4gpYTRzwunYqkAe8eXQS5` (debit = 2 × rent +
  5,000 lamports, exactly), SOL $5 `yWvhsFbyEjRnyThoyz42TtB2R39GRTZ1c67UPCzCZ4euKDpWS6Vw5UuziW7tyWoGUX2Se8K29FJGu4dPqXSKi1Y`,
  USDC $10 `4gYBhRfAGn5WLvcbwHUvHywiMNe74PWHLu5B1uvhKJFqjp4PkgkF53364UQHUbUv5scuMxNZHSxP5tXskBJKaWgs`, close/refund
  `2nfaTqNKEozYgSHYYwN4gYkmboGnShUtUbrVYQGmUCPiAhvHwdgVnKZUeDAidmd62NVt2LoLn2gw3ydUxX2XYCvf` (both accounts gone).
  The relay refused a plain transfer without a Red Pocket memo (HTTP 400) and `requestAirdrop` (403). Replay and
  nonce reuse were both rejected (`Blockhash not found`). Forged and swapped snapshots were dropped.
- Earlier e2e (venue-sponsored kit, before the mainnet work): SOL $5 `5MBP4NkVYSoJaTSXwTucyVEEb9vrzXg3g4eR6ZXcstWiGz8XppFSH9P74Mh5JTSHCRUqYHgv6jjzcgx6sAyn7kJb`.

## CoinGecko's role

CoinGecko is core to the product. It decides how much token a "$10" envelope is and whether the receiver can actually
sell it. It is also the price that travels with the money.

- `/simple/price` (USD) sets the amount and the memo's `rate=`.
- `/onchain/simple/networks/solana/token_price` gives an on-chain price cross-check.
- `/onchain/networks/solana/tokens/{mint}/pools` finds the deepest *real* exit pool.
- `/onchain/networks/solana/pools/{pool}?include_composition=true` gives per-side depth. The envelope is capped at
  2% of the exit side and 5% modeled sell impact.

The Go backend signs a snapshot of these responses (ed25519). The app pins the key, and the memo inside the signed
transaction commits to the snapshot's hash. Every relay checks it, so a phone hours offline can still prove what the
gift was worth at the tap. An online relay attaches a fresher quote, and the receipt shows the value at tap next to
the value at settlement. "Data by CoinGecko API" is shown on every screen with data. The key never leaves the server.

## Solana's role

- Mobile Wallet Adapter `signTransactions` (`solana:mainnet` or `solana:devnet`): for the kit, per envelope (sign
  only, offline), for closing the kit, and for the devnet faucet.
- Durable nonces: a signed gift stays valid while it hops, and executes at most once.
- Wallet-owned nonce accounts (`createAccountWithSeed`, base = wallet): the wallet pays the rent, is the authority,
  and gets the rent back with "Close nonce accounts".
- Settlement by any online phone on the packet's cluster, through the API relay, then route-back receipts.

## Hosted API and APK

Release builds call the Red Pocket API at `https://api.channguyen.io.vn/redpocket` (Go, behind Caddy). Override it in
Settings or with `redpocket://config?proxy=…`. Mainnet appears online once that API has `MAINNET_RPC_URL` set.
APK: `artifacts/red-pocket.apk`, sha256 `f10577187355c47ce10442c6e99b7f1217407ad347aa6e00b2dbd14d48e69eeb`. It is built
without `EXPO_PUBLIC_DEV_LINKS`. The build script refuses the flag, always re-bundles the JS and checks that the bundle
carries `rp-build:release`.

## Stack

TypeScript app (Expo SDK 58, React Native, from the official Solana Mobile template). Go backend:
`backend/cmd/redpocket-api` and `backend/cmd/meshsim`, using stdlib `net/http` and `solana-go`. The JS backend was
ported to Go under a golden-parity test: same snapshot bytes, same ed25519 signatures. The JS backend was then
deleted.

## Feedback on the CoinGecko API (honest, specific)

1. **Spoofed pools win a naive "deepest pool" sort.** For SOL, `/tokens/{mint}/pools?page=1` (recorded in
   `backend/testdata/coingecko/`) ranks three "MONERO / SOL" pools first, at $1.83B, $1.68B and $0.91B
   `reserve_in_usd`. The real SOL / USDC pool is $14.2M. For USDC the top five are "MONERO / USDC", "Stellar / USDC",
   "World / USDC" and "BTW / USDC", each at $0.9B–$5.9B. These pools also show $0.35M–$4.3M of 24 h volume, so a volume
   filter alone doesn't catch them. We had to whitelist the exit side (SOL/USDC/USDT, matched by mint) and also require
   24 h volume > 0. A `verified`/`suspicious` flag on pools, or reserve figures that ignore unpriced or self-quoted
   tokens, would make "where can I actually sell this?" one trustworthy call.
2. **`include_composition=true` is excellent** (per-side balance and liquidity). It's exactly what an exit check needs.
   It would be even better on the `/tokens/{mint}/pools` list, so we wouldn't need a second request per token.
3. **Numbers come back as strings** in onchain endpoints (`reserve_in_usd`, `token_prices`). They are fine to parse,
   but it's easy to sign a snapshot that silently holds `null` when a field is missing. A typed schema or OpenAPI
   nullability would help.
4. **"As of" times for onchain data.** `/simple/price` gives `last_updated_at`, so the snapshot can say exactly how
   old the price is. For the pool data we only know when *we* fetched it. We chose cache times ourselves (60 s for
   prices, 120 s for pools). A per-object update timestamp on onchain pool objects would let a signed snapshot state
   an honest "as of" time for depth too.
