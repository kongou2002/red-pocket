# v3 run against the live API (14 Dec 2026, devnet)

The demo video `video/out/redpocket-v3.mp4` was filmed during this run: three Android emulators with the
**dev-links build of HEAD `f737858`** (the clean judge APK `artifacts/red-pocket.apk` was not touched or used), the MWA
Fake Wallet, and the **hosted API `https://api.channguyen.io.vn/redpocket`** (the APK's default URL). No local API and no
`adb reverse`. Nearby Connections ran over the emulators' virtual Bluetooth. "Offline" meant `svc wifi disable; svc data disable`.
Everything below is on Solana **devnet**. Take times are 14 Dec, UTC+7: onboarding 09:53–09:58, main take 09:59–10:08.

| Phone | Handle | Wallet (devnet) |
|---|---|---|
| Emulator 5554 | `@0xJames` (host, giver) | [`J74icbwQqBpEyHi67LrqBQmyEQjvLRL3hbWkxrTqpTee`](https://explorer.solana.com/address/J74icbwQqBpEyHi67LrqBQmyEQjvLRL3hbWkxrTqpTee?cluster=devnet) |
| Emulator 5556 | `@0xMia` (receiver) | [`AgPqkxMyuPSYVxkHWaf7wPWXmHTck9wggE5fRRh7REUW`](https://explorer.solana.com/address/AgPqkxMyuPSYVxkHWaf7wPWXmHTck9wggE5fRRh7REUW?cluster=devnet) |
| Emulator 5558 | `@0xLeo` (online relay, link guest) | [`EGpJbtfEztbQDZMATvxDr2Pft5oJAYqstfQWJvRiK67T`](https://explorer.solana.com/address/EGpJbtfEztbQDZMATvxDr2Pft5oJAYqstfQWJvRiK67T?cluster=devnet) |

The handles went through the name field unchanged ("@" and the 16-character limit were fine; `@0xJames` is 8 characters).

## 1. First run: faucet and envelope kit (live API)

Each wallet was freshly created (Fake Wallet data cleared) and got one grant from `POST /api/devnet/fund` through the in-app
**Get test money** button. Each grant is 0.1 SOL plus 1,000 USDC, 2M BONK and 20 WIF, co-signed by the wallet. Then the app
built three durable-nonce envelopes (`redpocket:nonces`, rent paid by the wallet).

| Wallet | `redpocket:devnet-fund` | `redpocket:nonces` |
|---|---|---|
| @0xJames | [`2Mute4it…`](https://explorer.solana.com/tx/2Mute4ityR419JVZHTHQ3zVuyTFd8K9FWeyVj3mD9awXeS4uv4q4soFi5gAq6k22Zh9DwvXsQxW1mmghRqmD7Jwq?cluster=devnet) | [`3JaU71Xg…`](https://explorer.solana.com/tx/3JaU71Xgt1Zcq6cxXc5iPAgC1txFt3qnNxcQGYgzbU2yLfCofSfQkXbKi54xaSZxYanpk6E63Tewfi9HMXFhNmyd?cluster=devnet) |
| @0xMia | [`5NqkHXbq…`](https://explorer.solana.com/tx/5NqkHXbq2iyGjBUCtdskeCKuHeDvpEKPgboio7bDxWrfhW1nxjjAVTjnw4gjcjAP484YnxNB7RwYg2GairMvXETP?cluster=devnet) | [`4JW432zY…`](https://explorer.solana.com/tx/4JW432zYpGk233rJr9kqga2oMgrZLRQTfYVN4isCRGiL5kQf1BQTr2NiEKKhvUFrQ9PyhJ1JHs64oPHFm5EFcda6?cluster=devnet) |
| @0xLeo | [`4sJQWCFw…`](https://explorer.solana.com/tx/4sJQWCFw3LEoeSgfZ32Eft5EWmQniP4W12gzkiZuLjT3mjTeMUiNwzcHnz681vxGQk3eRPthFQgfQX3FYcCs8JFU?cluster=devnet) | [`4fMXCQpy…`](https://explorer.solana.com/tx/4fMXCQpyfDyrerK6pygt1UYmen2c4ZZsvSo877kwSQZF2ikp6m66WGSzUE8RQfHK17XPAhdezQV6z6iaFkEwkCj7?cluster=devnet) |

Full signatures:
- James fund `2Mute4ityR419JVZHTHQ3zVuyTFd8K9FWeyVj3mD9awXeS4uv4q4soFi5gAq6k22Zh9DwvXsQxW1mmghRqmD7Jwq`, nonces `3JaU71Xgt1Zcq6cxXc5iPAgC1txFt3qnNxcQGYgzbU2yLfCofSfQkXbKi54xaSZxYanpk6E63Tewfi9HMXFhNmyd`
- Mia fund `5NqkHXbq2iyGjBUCtdskeCKuHeDvpEKPgboio7bDxWrfhW1nxjjAVTjnw4gjcjAP484YnxNB7RwYg2GairMvXETP`, nonces `4JW432zYpGk233rJr9kqga2oMgrZLRQTfYVN4isCRGiL5kQf1BQTr2NiEKKhvUFrQ9PyhJ1JHs64oPHFm5EFcda6`
- Leo fund `4sJQWCFw3LEoeSgfZ32Eft5EWmQniP4W12gzkiZuLjT3mjTeMUiNwzcHnz681vxGQk3eRPthFQgfQX3FYcCs8JFU`, nonces `4fMXCQpyfDyrerK6pygt1UYmen2c4ZZsvSo877kwSQZF2ikp6m66WGSzUE8RQfHK17XPAhdezQV6z6iaFkEwkCj7`

**Faucet grants used: 4 on the live API (3 landed).** `/api/health` read `grantsToday: 0` before and `grantsToday: 4, spentTodaySol: 0.4`
after. One grant was burned, see "Bug seen" below.

## 2. Offline gift, $3 in BONK (filmed)

- James and Mia had Wi-Fi and data off, Leo was online. James tapped Mia on the radar. Before Mia opened Receive the radar said
  "Looking for phones… Ask them to open Receive". Mia accepted (emoji code 🌍⚓🔥 on both phones) and James signed in the wallet.
- Settled tx [`27ACgUyN…`](https://explorer.solana.com/tx/27ACgUyNXhSaP9y7vR3AUbNW7npvuKMQoPPP2LVNZjNi7GEbkMr3zkfuWC8JWn7Nrs4EL1M5RVRsRW23SSM3ejuu?cluster=devnet), fee payer = James:
  `27ACgUyNXhSaP9y7vR3AUbNW7npvuKMQoPPP2LVNZjNi7GEbkMr3zkfuWC8JWn7Nrs4EL1M5RVRsRW23SSM3ejuu`
- Transfer: 1,578,947.36842 BONK from James to Mia (the app shows 1.58M BONK for $3.00). After it, Mia held 3,578,947.36842 BONK
  and James 421,052.63158.
- Memo inside the signed tx: `redpocket:v1 usd=3.00 rate=0.0000019 snap=984b2de3451ab5865eaa0a62e0055abd msg=Happy Lunar New Year!`
- The tx's block time (1797217336) is the second James signed. James's screen went "Not on Solana yet · waiting for internet" and then
  "Settled on Solana" while still offline. Mia shook to open and saw "Received · Relayed by 2 nearby phones".

## 3. Lucky pocket, $10 USDC for 3 people, host online (filmed)

Pocket [`HPRGWr5u5S6t9nbc6j4tGmZW8ByKHqN7fPnjTvHzSGoY`](https://explorer.solana.com/address/HPRGWr5u5S6t9nbc6j4tGmZW8ByKHqN7fPnjTvHzSGoY?cluster=devnet). Full `verify-pocket` output: [verify-pocket-HPRGWr5u.txt](verify-pocket-HPRGWr5u.txt).

- Setup [`28LNX7oE…`](https://explorer.solana.com/tx/28LNX7oEjvK4cbv5bjnzEWMKxBJa8SAQFd8KiTYDheyntSRJxHjYWuSwCrwAyv9LVJi96e6sJFHW7pTaXiGMYQgz?cluster=devnet) (James signed once; memo `redpocket:pocket v1 n=3 split=lucky commit=a2a9adcbcd05341e1fa04e343873706c`).
  Total in the pocket 10.003181 USDC.
- Mia joined from her **Nearby** tab ("@0xJames's lucky pocket · $10.00 in USDC · 3 of 3 left" → Join) and shook:
  $3.08, payout [`2EAkScMG…`](https://explorer.solana.com/tx/2EAkScMGniDsBLQyQxEXoaEEd5XcdG8aLonGeXv2QaiXomYbh3DDmmZsA6P5b7vZBZHmXec1LVk4WeVX5F4PayFD?cluster=devnet) (entropy `5dccdc5d`), host view "✓ On Solana".
- Leo got the pocket through the **invite link** (section 4) and drew $3.26 ("Luckiest so far"), payout [`3wYqfVkW…`](https://explorer.solana.com/tx/3wYqfVkWTTbtKYifP3kw4H85Zod1D9FpxT5mMq4JnQ1wsFg9rrXfVG9YsgS5SfJ8UgbcjadBy3iHmkqp3trBM2Wu?cluster=devnet)
  (entropy `a0c4e585`).
- End [`2vpsbgQh…`](https://explorer.solana.com/tx/2vpsbgQhkhMszBs3s2pxZCpDFDiWgBgaHu5dqFzSgH1Lf2zCBfjjgSmDzeiZjC6AHFANTu2SzR2DxjJgJdwnyat8?cluster=devnet): the unopened third share went back to James and the memo revealed `seed=814cb661d9e93df5ddb4b193b1918397`.
  James's USDC after the end: 993.662422.
- `PASS sha256(seed) matches the commit made before anyone joined`
- `PASS every payout equals the replayed draw (3077941, 3259637)`

Full signatures:
- setup `28LNX7oEjvK4cbv5bjnzEWMKxBJa8SAQFd8KiTYDheyntSRJxHjYWuSwCrwAyv9LVJi96e6sJFHW7pTaXiGMYQgz`
- payout 1 (Mia) `2EAkScMGniDsBLQyQxEXoaEEd5XcdG8aLonGeXv2QaiXomYbh3DDmmZsA6P5b7vZBZHmXec1LVk4WeVX5F4PayFD`
- payout 2 (Leo) `3wYqfVkWTTbtKYifP3kw4H85Zod1D9FpxT5mMq4JnQ1wsFg9rrXfVG9YsgS5SfJ8UgbcjadBy3iHmkqp3trBM2Wu`
- end `2vpsbgQhkhMszBs3s2pxZCpDFDiWgBgaHu5dqFzSgH1Lf2zCBfjjgSmDzeiZjC6AHFANTu2SzR2DxjJgJdwnyat8`

`verify-pocket.ts` ran from the Mac with node against `https://api.devnet.solana.com` and worked (no curl fallback needed).

## 4. Invite link (filmed)

- James's Share link screen showed `api.channguyen.io.vn/redpocket/p/HPRGW…` and the Android share sheet carried
  "I sent a lucky pocket: $10.00 USDC, 3 shares. Open yours: https://api.channguyen.io.vn/redpocket/p/HPRGWr5u5S6t9nbc6j4tGmZW8ByKHqN7fPnjTvHzSGoY".
- Leo opened **`https://api.channguyen.io.vn/redpocket/p/HPRGWr5u5S6t9nbc6j4tGmZW8ByKHqN7fPnjTvHzSGoY`** in Chrome on the emulator. The page showed
  "@0xJames sent you a lucky pocket · $10.00 in USDC · 2 of 3 left · lucky split · Solana devnet · test tokens"
  and, under the buttons, "Your share is paid by the host's phone. Nobody here holds your money." It listed only the count, no claimants
  (Mia had already opened her share at that point).
- Leo tapped "I have it · open in app", the app opened the pocket ("invite link" under the pot), Leo shook and got $3.26.
- After the end, `GET /api/pocket/HPRGWr5u5S6t9nbc6j4tGmZW8ByKHqN7fPnjTvHzSGoY` returns `{"id":"HPRGWr5u5S6t9nbc6j4tGmZW8ByKHqN7fPnjTvHzSGoY","cluster":"devnet","host":"@0xJames","symbol":"USDC","totalUsd":10,"n":3,"split":"lucky","slotsLeft":1,"open":false,"hostOnline":false}` (no names).

## Bug seen: a failed faucet grant still uses up the wallet's daily grant

First attempt on `@0xMia`'s first wallet: the Fake Wallet was left open for about a minute on the faucet's
"Sign transaction" screen (the emulators were slow). After Authorize the app showed

```
Simulation failed.
Message: Transaction simulation failed: Blockhash not found.
Logs: [].
Catch the `SendTransactionError` and call `getLogs()` on it for full details.
```

and the next tap on **Get test money** returned the exact API error

```
This wallet already got test funds. One grant per wallet per day. (retry in 23h58m0s)
```

(screenshot: [v3-bug-faucet-cooldown.png](v3-bug-faucet-cooldown.png)). The grant never landed (the venue balance did not move), but the API had
already reserved the wallet's 24 h slot (`ledger.Reserve` runs when the grant transaction is built). A user who is slow in the wallet
(or has a laggy phone) loses the day's grant. I did **not** retry that wallet. I cleared the Fake Wallet's data on that emulator, which gave a
new wallet, and used one more grant for it (`grantsToday` 3 → 4 for three working wallets). A fix would be to release the reservation when the
client reports failure, or to give the faucet transaction a longer-lived blockhash/nonce. The API was not touched.

## Other notes

- A fresh Chrome on the emulator shows its welcome and notification prompts before the link opens. They are cut from the video.
- Fake Wallet shows "Verification failed" for `https://redpocket.app` on Authorize. Authorize still works (same as v2).
- The first Android Bluetooth stack on a warm-booted emulator crashed ("Bluetooth keeps stopping"); a cold boot (`-no-snapshot`)
  fixed it. Not an app bug.
