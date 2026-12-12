# Red Pocket: submission notes

**One line:** A Lunar New Year red envelope you can give with no internet. Your wallet signs a durable-nonce
transaction at the tap. The gift travels phone to phone with the CoinGecko price that valued it, and the first phone
online settles it on Solana.

**Target, stated plainly:** the money moves at the moment of the tap, offline. A phone-to-phone relay mesh carries
durable-nonce transactions, and route-back receipts return to the giver.

## What works, and how it was tested

- **On Android emulators** (release APK, MWA Fake Wallet, devnet):
  - wallet connect
  - venue-sponsored offline kit (3 durable nonces, setup tx signed via MWA)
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

Devnet evidence (see docs/evidence/):
- Emulator run, gift: `5tJD9VCR4s5sne64m4P6hdTNBkuWMgjLchTG7hGwbDnrn52oSz6qNdk3dQ4rZpQJkB7eSPC4m891cwvgVu5xJiCt`
  (memo `redpocket:v1 usd=10.00 rate=57.58 snap=c4812c31ea954416d586396b04cbe144 …`).
- Emulator run, setup: `2x42rXsZHpvkLR1u2P3Mauhpo8YSvMYezcKj9auYA4KmXuTDxFrScDHSJbZbytAgUJCmcNdRgTTgNrZjHkpUNTi5`.
- Headless e2e against the Go API: SOL $5 `5MBP4NkVYSoJaTSXwTucyVEEb9vrzXg3g4eR6ZXcstWiGz8XppFSH9P74Mh5JTSHCRUqYHgv6jjzcgx6sAyn7kJb`.
  USDC $10 `2sGDNTZeMd2uY8WLyPbiX3fouVKhzpdPWL2T9c1GKHxyyHwmLj8uQRgEaqt2Z3qhDQALLwX2UkioMtPh7ubx6GR6`.
  Replay and nonce reuse were both rejected (`Blockhash not found`). Forged and swapped snapshots were dropped.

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

- Mobile Wallet Adapter `signTransactions`: for setup, and per envelope (sign only, offline).
- Durable nonces: a signed gift stays valid while it hops, and executes at most once.
- Venue-sponsored nonce accounts: the wallet is the nonce authority, and the venue pays the rent.
- Devnet settlement by any online phone, then route-back receipts.

## Hosted API and APK

Release builds call the Red Pocket API at `https://api.channguyen.io.vn/redpocket` (Go, behind Caddy). Override it in
Settings or with `redpocket://config?proxy=…`. APK: `artifacts/red-pocket.apk`, sha256 `03ac84a652c8b08d127057f167ac44b096a1954e251772dcb80547d61fd87aaa`.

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
