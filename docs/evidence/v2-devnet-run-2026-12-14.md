# v2 run on devnet (13–14 Dec 2026): offline gift, lucky pockets, invite link

Three Android emulators (Lan 5554, Bao 5556, Chi 5558) running the v2 build with the MWA Fake Wallet, on Solana
devnet with test tokens. Phones talked over **Google Nearby Connections on the emulators' virtual Bluetooth**. To take a
phone offline we ran `svc wifi disable; svc data disable` and removed its `adb reverse` rule to the API. The demo video
(`video/out/redpocket-final.mp4`) was recorded during this run.

Every signature below can be checked on Solana Explorer (`?cluster=devnet`). For each lucky pocket,
`npx tsx scripts/verify-pocket.ts <pocket>` reads the chain only and re-checks the draw.

## 1. Offline gift, $3 in BONK (filmed)

- Lan had Wi-Fi and data off and signed at the tap. Bao accepted the offer. Chi was online and settled the gift.
- Tx `2acaSv2BG7FnDfKYBMgS1hs1j4mhwAZhWtrBQJx5aeLueYFZXVi13LmPgRwtaVCFzAXK2QniwrnXb67iaVdY2LFU`
- Memo inside the signed tx: `redpocket:v1 usd=3.00 rate=0.00000189 snap=2e5babc5a8f50088320b58f581117166 msg=Happy Lunar New Year!`
- Bao shook to open the gift and saw "Received · Relayed by 2 nearby phones". Lan was still offline when it saw the
  receipt.

## 2. Lucky pocket over Nearby, $10 USDC for 3 people (filmed)

Pocket `ctp6dv4XQoLfEgxUTpjtGsEGh156QdYvd8agt3immek`. Full output: [verify-pocket-ctp6dv4X.txt](verify-pocket-ctp6dv4X.txt).

- Setup `M4iepXxMsUoxtVjHHvzPWHJjW6mbGvzrdDVkqLiUfCUrN6QxPEu39apZxni7uFtEQ2VHPpfa2cUFXQLq7fjYcLK`:
  - Lan was online and signed once.
  - The memo commits to `sha256(seed)` (`commit=b45c97ac…`).
- Payouts were signed by the pocket key on Lan's phone with no wallet prompt:
  - Bao got $2.37 (`4DRvAJSZ…`).
  - Chi got $4.94 (`52MYCnHQ…`) and saw "Luckiest so far". In the main take, Chi's share went through Bao because the
    Lan↔Chi link had dropped.
- End `3XMs8qunvCoyZFbcKvDtj4tGm8mKJihyjKx5Mja7bvr7Q2KTGkN3369E18ki2EztH36uKVXZ1RLKaHQHcv87e6mJ` returned the rest
  and revealed `seed=6cd65d30a7538dfd1e14a69925b60f8a`.
- `PASS sha256(seed) matches the commit made before anyone joined`
- `PASS every payout equals the replayed draw (2374346, 4938656)`

An earlier rehearsal pocket, `4iKeAknxidf5Lg7sJ5Rpw5THbNfWfGJFwDZVQSSxeivy`, also passes both checks:
[verify-pocket-4iKeAknx.txt](verify-pocket-4iKeAknx.txt).

## 3. Invite link, $10 USDC for 3 people

Pocket `6oEzApMTz5EGghsBoHcMYeR9Z7q6FMuqpRdXBW94mAKE`. Full output: [verify-pocket-6oEzApMT.txt](verify-pocket-6oEzApMT.txt).

- Lan published the pocket from the Share screen.
- **Claim straight to the API.** We sent a claim to `POST /api/pocket/<id>/claim` from a fresh address (not a phone).
  Lan's phone picked it up on its next 5 s check and paid it: $2.24, `uWToNwuSVujXLXqK9hPoHPuqy6RCrmTT15WkYEfNpZLajBe7LoAJbC787WpDRu7EVvmCW659LJdK8owN2jUbXyX`,
  finalized.
- **Join from the app.** Chi opened `redpocket://pocket/<id>?link=1` and shook to join, then got $3.45 (`3qBETHPa…`).
  The draw screen showed "✓ On Solana" from a verified receipt.
- **End.** End `47FwzCSBybAfK2ZoZSWoSfm9KH2a27ZJJy34adxUN6xDVjVee69tZrbQkEhWqi8bwEBWsCWWqWv1S11XYjnbhzsw` revealed
  `seed=a7aa60f1b6b289e098833127b3937aad`. The API then reported the pocket closed.
- `PASS sha256(seed) matches the commit made before anyone joined`
- `PASS every payout equals the replayed draw (2243464, 3455909)`

## What this run does not show

- Physical phones or a Seeker. The radios were emulator Bluetooth.
- Mainnet. Nothing here touched mainnet.
- Invite links against the hosted API. The link test ran against a local API build on the Mac through `adb reverse`.
  The hosted API needs the new build deployed before public links work.
