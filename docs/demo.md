# Red Pocket demo video (2:12, Android emulators)

Files:
- `video/out/redpocket-final.mp4`: 1920×1080, 131.9 s.
- `video/out/redpocket-x.mp4`: a smaller copy for X.

Both are built by `python video/compose.py` and `bash video/finish.sh` from the raw screen recordings in
`video/raw/v2/` (not committed).

## Setup

- **Phones.** Three Android emulators side by side: Lan, Bao and Chi. Each runs the v2 build with the MWA Fake Wallet,
  on Solana **devnet** with test tokens.
- **Radios.** The phones talk over **Google Nearby Connections on the emulators' virtual Bluetooth**. No host-side
  radio hub is used.
- **Offline.** A phone goes offline with Wi-Fi and data switched off and its `adb reverse` rule to the API removed.
  The video's corner tag says this: "Android emulators · Nearby over virtual Bluetooth · Solana devnet".
- **Real data.** Every amount comes from live CoinGecko data through the Red Pocket API. Every transaction is a real
  devnet transaction, listed in [evidence/v2-devnet-run-2026-12-14.md](evidence/v2-devnet-run-2026-12-14.md).

## Cuts

The video is not one continuous take:
- **Main take.** It holds the pocket setup and the offline gift, with idle waits cut out and some parts sped up
  (up to 2.2×). It runs from 0:04 to 1:36.
- **Second take, 1:36–1:48.** In the main take Chi's share never arrived because the Lan↔Chi Bluetooth link dropped.
  After that we changed payouts so they also go to every other nearby phone. With the new build on Lan, Chi's share
  arrived through Bao. That short take is spliced in.
- **Third take, 1:48–1:58.** Lan, back online, ending the pocket.

## Beats

| # | Time | On screen | Narration |
|---|---|---|---|
| 1 | 0:00 | Title card | Red Pocket. Lucky money you can give with no internet. |
| 2 | 0:04 | Lan's Coins tab: trending coins, sparklines, "You have …" | This is Lan's wallet, priced live by CoinGecko. Meme coins too. |
| 3 | 0:11 | Lucky pocket setup: $10 USDC, 3 people, Lucky split | While online, Lan starts a lucky pocket. Ten dollars, three people, a random split. |
| 4 | 0:19 | Fake Wallet: one signature | One wallet signature funds it. |
| 5 | 0:24 | Lan's label turns to Offline | Now Lan turns off Wi-Fi and data. Bao is offline too. |
| 6 | 0:30 | Give: $3 in BONK (coin amount big, USD small) | She gives Bao three dollars in BONK, at the CoinGecko price. |
| 7 | 0:37 | "Tap a phone": Bao and Chi appear on the radar | Their phones find each other over Bluetooth. Lan taps Bao. |
| 8 | 0:45 | Bao: "Lan wants to give you $3.00", matching emoji code, Accept | Bao sees the offer with a matching code, and accepts. |
| 9 | 0:54 | Lan signs in the wallet | Lan signs. The dollar value is locked into the transaction. |
| 10 | 0:59 | Chi (online) settles; hop dots fill | It hops to Chi, the one phone online, which settles it on Solana. |
| 11 | 1:08 | Bao shakes the envelope open: "Received · Relayed by 2 nearby phones" | Bao shakes to open. Lan sees it settled, still offline. |
| 12 | 1:18 | "Lan's lucky pocket" card on Bao's and Chi's Nearby tab | Lan's lucky pocket shows up on the phones around her. |
| 13 | 1:24 | Bao shakes: the number rolls and lands on $2.37 | Bao shakes. Lan's phone signs a share with the pocket key, offline, with no wallet prompt. |
| 14 | 1:36 | Chi lands $4.94 with "Luckiest so far"; Lan's host view shows "✓ On Solana" | Chi gets the luckiest share. The host sees each one land on Solana. |
| 15 | 1:48 | Lan ends the pocket: "Not opened · back to you", the seed is public | Back online, Lan ends the pocket. The rest comes back, and the draw seed goes public. |
| 16 | 1:58 | Evidence card: the gift memo and the `verify-pocket` PASS lines | The memo carries the dollar value and the CoinGecko snapshot. Anyone can re-check the draw from the chain. |
| 17 | 2:06 | End card: repo URL, "Data by CoinGecko API", "Built for Solana Seeker" | Red Pocket. Built for Solana Seeker. |

The narration voice is Kokoro (`af_heart`, run locally). The music bed is generated with ffmpeg. Captions are drawn
with PIL.

## Not in the video

- **Invite links (screens 12 and 13).** They were built and tested on devnet after filming. See section 3 of the
  evidence file and the screenshots `28-invite-share`, `29–31-link-*` and `32-invite-landing-page`.
- **Chip-in.** It is built but was not filmed or tested on emulators.
