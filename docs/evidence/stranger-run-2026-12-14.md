# Stranger run on three emulators (2026-12-14, devnet, real Nearby Connections)

Fresh installs of the signed release APK (`artifacts/red-pocket.apk`) on three Android emulators
(`Medium_Phone_API_36.1` = Lan, `RP_Bao`, `RP_Chi`), MWA **Fake Wallet** (test wallet), local Go API
(`backend/bin/redpocket-api`) on `:8790` reached through `adb reverse`. Radio: **Nearby Connections over the
emulators' virtual Bluetooth** (no host hub). "Offline" = no route to the API: Lan in airplane mode with Bluetooth
back on, Bao with Wi-Fi and data off; both with the `adb reverse` rule removed and the API restarted.

## Onboarding (each phone, from `pm clear`)
Welcome → "Try free with test money" → Fake Wallet authorize → name → **Get test money** (API faucet, wallet
co-signs) → **Prepare envelopes** (3 durable nonces, wallet pays rent) → Nearby permission prompt.
The only setup outside the app: `redpocket://config?proxy=http://localhost:8790` (the public API is not hosted yet).

| Step | Lan's wallet `6Jjvrs1JTVHFJmQAJpp8SamyqBZMW8qrSAdTk1vtVarY` |
|---|---|
| Faucet `redpocket:devnet-fund` | `5Xz3itGQCCP5rTk4a41tJk6yC3pcH6yTEkgX5FbUoh1MZ7X5Dno7RNqPQjTcCFfADozCh4FEYoUcMxrsPwMetwvh` (slot 532700260) |
| Kit `redpocket:nonces` | `4zYXew6QQ9ezdwM4mpzTTHYZZVhkZ5ksDFHhqucKwX1JFXGUmtx594aVuPS4H4wSSTs5eCcaXHxf4rh3nbXTjRMn` (slot 532700433) |

Faucet log lines (API, JSON): grants of 0.1 SOL to Lan, Bao (`BB16sA94…`) and Chi (`GhkAL2nQ…`), later 0.05 SOL
to a re-onboarded Chi (`AusiebHv…`) after lowering `FAUCET_GRANT_SOL` because the venue was low.

## Gifts (all $ test USDC, offline giver)
| Run | What happened | Settled tx (devnet) |
|---|---|---|
| 1 | Lan (airplane) → Bao (offline) over Nearby; Chi online in range settled it; receipt back to Lan while still offline | `4s1rM1xEtT89kGCLkm9vSH7xCzgx2xLngLAM2AdGVaYrWM68bXtacGx954Z8wkpa1vZQjCijrGmEzjicE6X1kCFJ` (slot 532701508) |
| 2 | $40 (keypad mis-tap, see below). Chi app stopped at first; delivered to Bao; settled ~3 min after Chi came back; Bao (not on the route) got the receipt after the fix below | `2Ls4JRoCn69NTVUHCUcwzD1n4QZmJMA5YdegnZRBYvi8D74s8RBJHGGvYxUQ8MdU6nN9TtTnSdRV2fMsKGNyeQMX` (slot 532704090) |
| 3 | All three in range, Chi **offline** too. Lan → Bao; Bao shakes (emulated accelerometer) and sees "On its way · waiting for internet"; Chi carries a copy; Chi gets internet (`adb reverse` added) → settles in ~20 s → receipts to Bao and Lan (still offline) → Settled screens | `53G36vB9Tc7J1hFtvTGnLZCdLRNrdKhTkDVi7sULHXMkLQi8BeXVpgbcqzdf6iq6d9ktDCX2aYoDj9rxsFi2DwFq` (slot 532705317) |

Memo on chain (run 3): `redpocket:v1 usd=10.00 rate=0.999706 snap=0ceb9d61a4db0a56e03e51539f3d8167 msg=Happy Lunar New Year!`

Screenshots: `docs/screenshots/01…12`. Screen recordings: `video/raw/` (not committed; large).

## Bugs found and fixed in this run
- Welcome crashed on the first frame (a JS helper called inside a Reanimated worklet).
- The Nearby permission prompt appeared over the Welcome screen: radios now start after onboarding.
- The keypad jumped when the hint line appeared (a tap on "1" landed on "4", hence the $40 gift): the hint row now
  has a fixed height.
- A receiver who was not on the relay route never got the receipt: confirmed receipts now also go to the
  receiver's phone when it is in range (matched by wallet).
- A faucet grant of 0.1 SOL can't cover a $10 SOL gift: the Give screen offers "Use USDC" when SOL is short.
