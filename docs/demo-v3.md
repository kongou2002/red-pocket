# Red Pocket demo video v3 (2:08, live API, Android emulators)

Files (not committed, `video/out/` is gitignored):
- `video/out/redpocket-v3.mp4`: 1920×1080, 127.7 s, 6.8 MB.
- `video/out/redpocket-v3-x.mp4`: a smaller copy for X (4.6 MB).
- `video/out/review/v3-sheet.jpg`: contact sheet of 16 frames.

Built with `python3 video/compose3.py` and `zsh video/finish3.sh` from the raw recordings in `video/raw/v3/` (scrcpy, mkv) after
`ffmpeg ... fps=30,scale=406:900` into `video/norm3/`. `redpocket-final.mp4` (v2) is not overwritten.

## What changed from v2

- **Live API.** The phones run the dev-links build of HEAD `f737858` (`RP_DEV_LINKS=1 npm run apk`, never published) and talk to
  `https://api.channguyen.io.vn/redpocket`, the build's default. No local API, no `adb reverse`. Test money comes from the in-app
  **Get test money** button on the live faucet.
- **Handles instead of names.** The three phones are `@0xJames` (host, giver), `@0xMia` (receiver) and `@0xLeo` (online relay and link
  guest). The corner label of each phone shows the handle and the real wallet's short address (`J74i…pTee`, `AgPq…REUW`, `EGpJ…K67T`).
  Narration says "James", "Mia" and "Leo".
- **UI review included.** "Tap a phone / Ask them to open Receive", the new Give and Receive screens, host view "$X of $10",
  Done going Home, Nearby tab pocket card.
- **Invite link.** Share link, the real landing page in the emulator's Chrome, open in the app, draw a share.

## Setup

- Three emulators (Android 13 images), fresh app installs and fresh Fake Wallet keys, Nearby Connections over the emulators' virtual
  Bluetooth. Offline = `svc wifi disable; svc data disable` on that emulator.
- Faucet: 4 grants on the live API (3 landed, one burned, see the evidence file). Every amount and transaction is a real devnet one:
  [evidence/v3-live-api-run-2026-12-14.md](evidence/v3-live-api-run-2026-12-14.md).
- Voice: Kokoro `af_heart`, local. Music bed: generated with ffmpeg. Captions and cards: PIL.

## Beats

Times are in the finished video. "Source" is the clock of the recording (first-run take = `onb-mia`, main take = all three phones from one
synchronized start), and each beat is a splice of the listed windows, sped up by the factor shown.

| # | Time | On screen | Narration | Source (s) and speed |
|---|---|---|---|---|
| 1 | 0:00 | Title card | Red Pocket. Lucky money you can give with no internet. | card |
| 2 | 0:05 | **First run, @0xMia alone.** Fake Wallet authorize, name field "@0xMia" | On a fresh install, Mia connects a wallet and picks a handle. | first-run 14.5–20.5 and 26–31, 2.5× |
| | 0:09 | "Free test money" → **Get test money** | Then, Get test money. The live Red Pocket API sends devnet money. | first-run 41.5–47.5, 1.2× |
| | 0:14 | Wallet signs "Ready 3 envelopes", Nearby permission | One more signature gets three envelopes ready for giving with no internet. | first-run 91.5–98, 1.4× |
| | 0:19 | Home: $1,011.50 (SOL, USDC, BONK, WIF) | Mia is funded: SOL, USDC, BONK and WIF. | first-run 128.5–132.5, 1.1× |
| 3 | 0:23 | Coins tab, live CoinGecko prices, trending list | The Coins tab shows live CoinGecko prices. Meme coins too. | first-run 162–170, 1.7× |
| 4 | 0:27 | Three phones: James and Mia "Wi-Fi & data off", Leo online | Now James and Mia switch off Wi-Fi and data. Leo stays online. | main 22.2–27, 1× |
| | 0:32 | James: Give $3 in BONK (≈1.58M BONK) | James gives Mia three dollars in BONK, at the CoinGecko price. | main 68–76.5, 1.9× |
| | 0:37 | Radar with @0xMia and @0xLeo, "Looking for phones… Ask them to open Receive" | Phones nearby show up over Bluetooth. The hint says: ask them to open Receive. | main 88–99.5, 2.2× |
| | 0:42 | Mia's Receive screen, offer "@0xJames wants to give you $3.00", emoji 🌍⚓🔥, Accept | James taps Mia. Mia sees the offer and a matching emoji code, and accepts. | main 110–117 and 130.5–134, 2× |
| | 0:48 | Fake Wallet: James signs | James signs in the wallet. The dollar value is locked into the transaction. | main 141–151, 2× |
| | 0:53 | "Not on Solana yet", hop dots fill, "Settled on Solana" (James still offline) | It is not on Solana yet. It hops to Leo, who is online, and settles there. James sees it settled, still offline. | main 151–160, 1.2× |
| | 1:00 | Mia shakes: "Received · Relayed by 2 nearby phones" | Mia shakes to open. Relayed by two nearby phones. | main 166.5–174.5, 2× |
| 5 | 1:04 | Lucky pocket setup: $10 USDC, 3 people, Lucky split | Back online, James starts a lucky pocket. Ten dollars in USDC, three people, a lucky split. | main 222–232, 1.7× |
| | 1:11 | Wallet signs once, host live view "$0.00 of $10" | One wallet signature funds it. His live view shows how much has gone out. | main 237–248, 2.2× |
| | 1:16 | Mia's Nearby tab: "@0xJames's lucky pocket · $10.00 in USDC · 3 of 3 left" | Mia's Nearby tab shows James's lucky pocket. | main 264–270, 1.6× |
| | 1:20 | Mia joins, shakes: $3.08 "On Solana"; host view "✓ On Solana" | She joins and shakes. Three dollars and eight cents. James sees it land on Solana. | main 286–291 and 304–313, 2–2.5× |
| 6 | 1:26 | Invite screen and Android share sheet with the real link | James taps Share link. The message carries a real link on the live API. | main 347.5–357, 1.8× |
| | 1:31 | Leo's Chrome: `api.channguyen.io.vn/redpocket/p/…` landing page, "2 of 3 left", footer | Leo opens the link in the browser. The page shows the pocket and how many shares are left. No names of who opened. | main 399–404 and 414–420, 1.4–1.5× |
| | 1:39 | App opens ("invite link"), Leo shakes: $3.26 "Luckiest so far", On Solana | He opens it in the app and shakes. Three dollars and twenty six cents, the luckiest so far, on Solana. | main 424–430 and 440–452, 2–2.5× |
| 7 | 1:46 | James: "End the pocket?" | James ends the pocket. | main 476–482, 2× |
| | 1:49 | "Not opened · back to you", "The draw seed is now public" | The unopened share goes back to his wallet, and the draw seed goes public. | main 490–500, 2× |
| 8 | 1:54 | Evidence card: gift memo (`usd=3.00 rate=0.0000019 snap=984b…`) and `verify-pocket` PASS lines for pocket `HPRGWr5u…` | The gift memo carries the dollar value and the CoinGecko snapshot. And verify pocket re-checks the draw from the chain. | card |
| 9 | 2:03 | End card: github.com/kongou2002/red-pocket, "Data by CoinGecko API", "Built for Solana Seeker" | Red Pocket. Built for Solana Seeker. | card |

## Takes and cuts

- **Take A, first run (3:01 of recording, 09:53–09:56).** `@0xMia` from the Home screen: Welcome, Fake Wallet, name, Get test money, envelopes,
  Nearby permission, Home, Coins. About 2.5 minutes of waiting for the emulator and for me are cut; the rest is sped up to 2.5×.
- **Take B, main take (9:12 of recording, 09:59–10:08), one continuous take for the three phones.** Offline gift, lucky pocket,
  invite link, end. Idle waits (the emulators take 5–20 s per screen) are cut. All speed-ups are at most 2.5×.
- **Retaken:** the first attempt at the first-run take used `@0xJames` and was recorded to an mp4 that could not be closed
  (scrcpy with `--no-playback` ignored the stop signal), so it was lost. The first-run take was shot again on a second phone. A first
  attempt on `@0xMia` failed in the faucet step (see the evidence file, "Bug seen") and was thrown away.
- **Cut from the video:** the `$2` typed by mistake before `$3` (the third key is not under the second), the long waits for the offer,
  the wallet "Verification failed" label of the Fake Wallet, and Chrome's welcome and notification prompts on first launch.
- **Nothing is mocked.** Every phone frame is a screen recording. The only added things are the labels, captions and cards.

## Not in the video

- Chip-in (built, not filmed).
- The checks of the invite link's per-device and per-IP limits (see v2 evidence section 3).
