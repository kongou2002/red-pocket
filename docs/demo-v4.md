# Red Pocket demo video v4 (2:34, live API, in-app wallet, Android emulators)

Files (not committed, `video/out/` is gitignored):
- `video/out/redpocket-v4.mp4`: 1920×1080, 154.3 s, 8.4 MB.
- `video/out/redpocket-v4-x.mp4`: a smaller copy for X (5.6 MB).
- `video/out/review/v4-sheet.jpg`: contact sheet, one frame per beat.

Built with `python3 video/compose4.py` and `zsh video/finish4.sh` from the raw recordings in `video/raw/v4/` (scrcpy, mkv) after
`ffmpeg ... fps=30,scale=406:900,tpad` into `video/norm4/`. `redpocket-final.mp4` (v2) and `redpocket-v3.mp4` are not overwritten.

## What changed from v3

- **No Fake Wallet.** Every signature is Red Pocket's own **wallet approval screen** (`app/sign.tsx`): the amount, the locked price, the
  fee, the network, the signing wallet, and "Hold to sign" (press and hold 0.6 s). The phones use the in-app wallet ("Start without a
  wallet"), so there is no grey MWA screen anywhere. The Details section (fee payer, programs, signatures) is decoded from the real
  transaction, not taken from the headline.
- **Opens on Mia's funded wallet**, no first-run or faucet beat (same as v3 after the user's cut).
- **Sheets, not dialogs.** "End the pocket?" is a Red Pocket sheet now (`components/sheet.tsx`), not the Android dialog.
- Same story, handles and layout as v3: `@0xJames` (host, giver), `@0xMia` (receiver), `@0xLeo` (online relay, link guest), real short
  addresses `Cxvd…arzv`, `C7Mj…Gxbk`, `H3qv…L4rV`.
- **Live API.** The phones run the dev-links build of HEAD `9cd260b` (`RP_DEV_LINKS=1 npm run apk`, never published) against
  `https://api.channguyen.io.vn/redpocket`. Everything filmed ran on the live API, including the invite landing page. The wallets were
  funded off camera from a **local** API (see the evidence file); the apps were switched back to the live API and the local API was
  stopped before the first frame.

## Beats

Times are in the finished video. Source times are the main take's clock (seconds since the three recordings started together).

| # | Time | On screen | Narration | Source (s) and speed |
|---|---|---|---|---|
| 1 | 0:00 | Title card | Red Pocket. Lucky money you can give with no internet. | card |
| 2 | 0:04.6 | Mia's Coins tab, live CoinGecko prices, trending list (solo layout) | This is Mia's wallet, with devnet test coins priced live by CoinGecko. Meme coins too. | 27.5–40.5, 1.5× |
| 3 | 0:13.3 | Three phones, James and Mia "Wi-Fi & data off", Leo online | Now James and Mia switch off Wi-Fi and data. Leo stays online. | 63–72, 1× |
| | 0:22.3 | James: Give $3 in BONK (≈1.58M BONK), Hold phones to give | James gives Mia three dollars in BONK, at the CoinGecko price. | 88.5–98.5, 1.7× |
| | 0:28.1 | Radar, "Looking for phones… Ask them to open Receive" | Phones nearby show up over Bluetooth. The hint says: ask them to open Receive. | 101–118, 2.6× |
| | 0:34.7 | Mia's Receive screen; James taps Mia; offer, emoji code, Accept | James taps Mia. Mia sees the offer and a matching emoji code, and accepts. | 120.5–124 and 144.5–156, 1.5–2× |
| | 0:42.8 | **Red Pocket Wallet**: "You are giving $3.00 · 1.58M BONK", To @0xMia, price locked at CoinGecko, fee, Devnet, "Hold to sign" fills | James signs in the Red Pocket wallet. It shows the amount, the locked price, the fee and the network. He holds to sign. | 157–160 and 161.2–168, 1× |
| | 0:52.6 | "Not on Solana yet", hop dots fill, "Settled on Solana" (James still offline) | It is not on Solana yet. It hops to Leo, who is online, and settles there. James sees it settled, still offline. | 168–177, 1.3× |
| | 1:00.2 | Mia shakes: "Received · Relayed by 2 nearby phones" | Mia shakes to open. Relayed by two nearby phones. | 203–212, 1.5× |
| 4 | 1:06.2 | Lucky pocket setup: $10 USDC, 3 people, Lucky split | Back online, James starts a lucky pocket. Ten dollars in USDC, three people, a lucky split. | 304–327.5, 2.6× |
| | 1:15.2 | **Red Pocket Wallet**: "$10.00 · in USDC · 3 shares · Lucky split", "Funds the pocket key on this phone"; Hold to sign; host live view "$0.00 of $10" | One signature funds it. The wallet says what it funds. His live view shows how much has gone out. | 329.5–334 and 335.2–346, 1–1.6× |
| | 1:26.5 | Mia's Nearby tab: "@0xJames's lucky pocket · $10.00 in USDC · 3 of 3 left" | Mia's Nearby tab shows James's lucky pocket. | 365.2–373.5, 1.6× |
| | 1:31.6 | Mia joins, shakes: $2.18 "On Solana"; James's host view "✓ On Solana" | She joins and shakes. Two dollars and eighteen cents. James sees it land on Solana. | 387–399.5 and 402–408, 1.6–1.9× |
| 5 | 1:42.0 | Invite screen, Android share sheet with the real link | James taps Share link. The message carries a real link on the live API. | 476–484 and 495–501, 1.2–1.5× |
| | 1:52.3 | Leo's Chrome: `api.channguyen.io.vn/redpocket/p/…` landing page, "2 of 3 left" | Leo opens the link in the browser. The page shows the pocket and how many shares are left. No names of who opened. | 527–533 and 571.5–577.5, 1.2–1.3× |
| | 2:01.9 | App opens ("invite link"), Leo shakes: $3.62 "Luckiest so far", On Solana | He opens it in the app and shakes. Three dollars and sixty two cents, the luckiest so far, on Solana. | 577–584 and 602–616, 1.5–2× |
| 6 | 2:13.6 | James: "End the pocket?" sheet, End, "Not opened · back to you" | James ends the pocket. The unopened share goes back to his wallet, and the draw seed goes public. | 654.5–663.3, 1.2× |
| 7 | 2:20.9 | Evidence card: gift memo `usd=3.00 rate=0.0000019 snap=6fe1…` and `verify-pocket` PASS lines for `6s1FEaUk…` | The gift memo carries the dollar value and the CoinGecko snapshot. And verify pocket re-checks the draw from the chain. | card |
| 8 | 2:29.2 | End card: github.com/kongou2002/red-pocket, "Data by CoinGecko API", "Built for Solana Seeker" | Red Pocket. Built for Solana Seeker. | card |

## Takes and cuts

- **One continuous main take for the three phones** (11:13–11:25 local time, 692 s of recording, 14 Dec), one scrcpy recording per phone,
  started together. Idle waits (5–20 s per screen on the emulators) are cut; all speed-ups are at most 2.6×, and the signing screen plays
  at 1×.
- **Mia's Coins tab** (beat 2) is the first 40 s of the same take, shown alone.
- **Retaken:** the first approach to the share button (beat 5) did nothing and was repeated; the first "Give" for the lucky pocket opened
  while the envelope screen was still up and was redone. Both are cut.
- **Cut:** the blank Chrome page before the landing page loads, the
  two kit signatures (off camera), Mia's Activity screen after Done.
- **Recording note:** the mkv files were never closed cleanly (scrcpy ignores SIGINT/SIGTERM with `--no-playback`). The last cluster of
  each file was lost; the static ending frames are held with `tpad`. Nothing visible was lost.
- **Nothing is mocked.** Every phone frame is a screen recording. The only added things are the labels, captions and cards.

## Not in the video

- Chip-in, reclaim rent and "Get test money" screens (built, screenshots in [screenshots/wallet/](screenshots/wallet/)).
- Show secret key (never filmed with a key on screen).

## Final cut for the submission (2:19)

`video/out/redpocket-final.mp4` (139.2 s) and `redpocket-x.mp4` (720p copy for X, which caps videos at 2:20 without Premium) are
built by `python3 video/compose4b.py` (output `redpocket-v4b.mp4`, 144.5 s) and then played at 1.04× (video `setpts`, voice `atempo`).
Changes from the 2:34 cut above:

- **Mobile Wallet Adapter beat** before the evidence card, because the track asks to see the MWA flow: two solo shots from the v3
  take (live API, devnet, the v3 wallets `AgPq…REUW` and `J74i…pTee`, labelled with those addresses): `@0xMia` authorizes Red Pocket in
  the Fake Wallet (`norm3/onb-mia.mp4` 13–20.5 s, 1.4×), and `@0xJames` signs the offline $3 BONK gift in the Fake Wallet
  (`norm3/james.mp4` 142.5–148.5 s, 1×).
- Idle waits are cut harder to stay under 2:20: speed-ups now go up to 2.8× (screens waiting on the emulators). The Red Pocket Wallet
  signing shots still play at 1× before the final 1.04×.
