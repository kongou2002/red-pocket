#!/usr/bin/env python3
"""Compose the Red Pocket v4 demo (live API, handles @0xJames / @0xMia / @0xLeo) from the emulator recordings.

  python3 video/compose3.py           # -> video/out/redpocket-v4.mp4 (and redpocket-v4-silent.mp4, timeline-v4.json)
Inputs: video/norm4/*.mp4 (CFR 30 fps, 406x900, made from video/raw/v4/*.mkv with ffmpeg fps+scale).
Narration: Kokoro af_heart via video/tts/tts.py (cached by text). Captions, labels and cards are drawn with PIL
(this ffmpeg build has no drawtext). Every phone frame is a real screen recording; nothing is mocked.
"""
import hashlib, json, os, subprocess, sys
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
NORM = os.path.join(HERE, 'norm4')
OUT = os.path.join(HERE, 'out')
WORK = os.path.join(OUT, 'work4b')
os.makedirs(WORK, exist_ok=True)
FONTS = os.path.join(ROOT, 'node_modules/@expo-google-fonts/inter')
F = lambda w, s: ImageFont.truetype(os.path.join(FONTS, {'r': '400Regular/Inter_400Regular.ttf', 'sb': '600SemiBold/Inter_600SemiBold.ttf', 'b': '700Bold/Inter_700Bold.ttf', 'xb': '800ExtraBold/Inter_800ExtraBold.ttf', 'm': '500Medium/Inter_500Medium.ttf'}[w]), s)
PY = os.environ.get('KOKORO_PYTHON', '/Users/admin/code/hackathon/longtail/video/tts/.venv/bin/python')

W, H = 1920, 1080
BG = (14, 11, 12)
TEXT = (247, 242, 240)
MUTED = (156, 142, 138)
RED = (229, 54, 59)
GOLD = (242, 193, 78)
GREEN = (127, 212, 154)
PW, PH = 406, 900
GAP = 96
X0 = (W - (3 * PW + 2 * GAP)) // 2
PY0 = 96
PHONES = ['james', 'mia', 'leo']
NAMES = {'james': '@0xJames', 'mia': '@0xMia', 'leo': '@0xLeo'}
ADDR = {'james': 'Cxvd…arzv', 'mia': 'C7Mj…Gxbk', 'leo': 'H3qv…L4rV'}  # the real devnet wallets of this run

ON = ('online', GREEN)
OFF = ('Wi-Fi & data off', GOLD)
RELAY = ('online · relays to Solana', GREEN)
OFFL = {'james': OFF, 'mia': OFF, 'leo': RELAY}
ONL = {'james': ON, 'mia': ON, 'leo': ON}
SOLO = {'mia': ON}

# (kind, spec). Video spec: win=[(a, b, speed), ...] (main-take clock, seconds; windows are spliced), lab, cap, say.
# solo=True: one phone (Mia alone on the Coins tab, norm4/mia.mp4); otherwise the three-phone main take.
SEGS = [
    ('card', dict(card='title', dur=4.6, say='Red Pocket. Lucky money you can give with no internet.')),
    # 2. Mia's funded wallet, coins
    ('video', dict(solo=True, win=[(27.5, 40.5, 2.0)], lab=SOLO, cap="Mia's wallet: devnet test coins, priced live by CoinGecko", say="This is Mia's wallet, with devnet test coins priced live by CoinGecko. Meme coins too.")),
    # 3. offline gift
    ('video', dict(win=[(63, 72, 1.6)], lab=OFFL, cap='James and Mia: Wi-Fi and data off. Leo stays online', say='Now James and Mia switch off Wi-Fi and data. Leo stays online.')),
    ('video', dict(win=[(88.5, 98.5, 1.7)], lab=OFFL, cap='$3 in BONK, priced by CoinGecko', say='James gives Mia three dollars in BONK, at the CoinGecko price.')),
    ('video', dict(win=[(101, 118, 2.6)], lab=OFFL, cap='Tap a phone: ask them to open Receive', say='Phones nearby show up over Bluetooth. The hint says: ask them to open Receive.')),
    ('video', dict(win=[(120.5, 124, 1.5), (144.5, 156, 2.6)], lab=OFFL, cap='Matching emoji code, then Accept', say='James taps Mia. Mia sees the offer and a matching emoji code, and accepts.')),
    ('video', dict(win=[(157, 160, 1.0), (161.2, 168, 1.0)], lab=OFFL, cap='Red Pocket Wallet: amount, price, fee. Hold to sign', say='James signs in the Red Pocket wallet. It shows the amount, the locked price, the fee and the network. He holds to sign.')),
    ('video', dict(win=[(168, 177, 1.3)], lab=OFFL, cap='Not on Solana yet: it hops to Leo', say='It is not on Solana yet. It hops to Leo, who is online, and settles there. James sees it settled, still offline.')),
    ('video', dict(win=[(203, 212, 2.0)], lab=OFFL, cap='Mia shakes to open', say='Mia shakes to open. Relayed by two nearby phones.')),
    # 4. lucky pocket
    ('video', dict(win=[(304, 327.5, 2.8)], lab=ONL, cap='Lucky pocket: $10 USDC, 3 people, lucky split', say='Back online, James starts a lucky pocket. Ten dollars in USDC, three people, a lucky split.')),
    ('video', dict(win=[(329.5, 334, 1.0), (335.2, 346, 2.6)], lab=ONL, cap='One signature funds it. Live view: $0 of $10', say='One signature funds it. The wallet says what it funds. His live view shows how much has gone out.')),
    ('video', dict(win=[(365.2, 373.5, 1.6)], lab=ONL, cap="Mia's Nearby tab shows the pocket", say="Mia's Nearby tab shows James's lucky pocket.")),
    ('video', dict(win=[(387, 399.5, 2.6), (402, 408, 2.4)], lab=ONL, cap='Mia joins and shakes: $2.18, On Solana', say='She joins and shakes. Two dollars and eighteen cents. James sees it land on Solana.')),
    # 5. invite link
    ('video', dict(win=[(476, 484, 2.2), (495, 501, 2.0)], lab=ONL, cap='Share link: a real link on the live API', say='James taps Share link. The message carries a real link on the live API.')),
    ('video', dict(win=[(527, 533, 1.5), (571.5, 577.5, 1.6)], lab=ONL, cap='The invite page: the count only, no names', say='Leo opens the link in the browser. The page shows the pocket and how many shares are left. No names of who opened.')),
    ('video', dict(win=[(577, 584, 2.0), (602, 616, 2.8)], lab=ONL, cap='Open in the app, shake: $3.62, On Solana', say='He opens it in the app and shakes. Three dollars and sixty two cents, the luckiest so far, on Solana.')),
    # 6. end the pocket
    ('video', dict(win=[(654.5, 663.3, 1.2)], lab=ONL, cap='James ends the pocket: a sheet, not a system dialog', say='James ends the pocket. The unopened share goes back to his wallet, and the draw seed goes public.')),
    # 6b. MWA: the same app with an outside wallet (Fake Wallet), from the v3 take on the live API (real v3 wallets)
    ('video', dict(solo=True, file='../norm3/onb-mia.mp4', who='mia', addr='AgPq…REUW', win=[(13.0, 20.5, 1.4)], lab=SOLO, cap='Any Solana wallet works too: Mobile Wallet Adapter', say='Prefer your own wallet? Red Pocket connects any Solana wallet over Mobile Wallet Adapter. Here, the Fake Wallet.')),
    ('video', dict(solo=True, file='../norm3/james.mp4', who='james', addr='J74i…pTee', win=[(142.5, 148.5, 1.0)], lab={'james': OFF}, cap='Signed in the outside wallet, offline, over MWA', say='James signs a gift in that wallet, offline, and it settles the same way.')),
    ('card', dict(card='evidence', dur=8.3, say='The gift memo carries the dollar value and the CoinGecko snapshot. And verify pocket re-checks the draw from the chain.')),
    ('card', dict(card='end', dur=5.0, say='Red Pocket. Built for Solana Seeker.')),
]


def run(cmd):
    subprocess.run(cmd, check=True)


def text_w(d, s, f):
    return d.textlength(s, font=f)


def tts(lines):
    key = hashlib.sha256(json.dumps(lines).encode()).hexdigest()[:12]
    out = os.path.join(OUT, 'tts', key)
    if not os.path.exists(os.path.join(out, 'durations.json')):
        os.makedirs(out, exist_ok=True)
        json.dump(lines, open(os.path.join(out, 'lines.json'), 'w'))
        run([PY, os.path.join(HERE, 'tts/tts.py'), os.path.join(out, 'lines.json'), out, 'af_heart', '1.05'])
    return out, json.load(open(os.path.join(out, 'durations.json')))


def overlay_png(path, lab, cap, solo=False, who='mia', addr=None):
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # rounded phone corners + hairline frame
    slots = [(who, (W - PW) // 2)] if solo else [(p, X0 + i * (PW + GAP)) for i, p in enumerate(PHONES)]
    for p, x in slots:
        mask = Image.new('L', (PW + 8, PH + 8), 255)
        ImageDraw.Draw(mask).rounded_rectangle([4, 4, PW + 3, PH + 3], radius=34, fill=0)
        cover = Image.new('RGBA', mask.size, BG + (255,))
        im.paste(cover, (x - 4, PY0 - 4), mask)
        d.rounded_rectangle([x - 2, PY0 - 2, x + PW + 1, PY0 + PH + 1], radius=36, outline=(58, 45, 48), width=2)
        name, (status, col) = NAMES[p], lab[p]
        fn, fs = F('xb', 30), F('sb', 21)
        nw = text_w(d, name, fn)
        sw = text_w(d, status, fs)
        tot = nw + 14 + 12 + 8 + sw
        sx = x + (PW - tot) / 2
        d.text((sx, 30), name, font=fn, fill=TEXT)
        cx = sx + nw + 14
        d.ellipse([cx, 46, cx + 12, 58], fill=col)
        d.text((cx + 20, 38), status, font=fs, fill=MUTED)
        fa = F('m', 19)
        a = addr or ADDR[p]
        d.text((x + (PW - text_w(d, a, fa)) / 2, 66), a, font=fa, fill=(120, 108, 104))
    tag = 'Android emulators · Nearby over virtual Bluetooth · live API · Solana devnet'
    d.text((W - 24 - text_w(d, tag, F('m', 17)), H - 34), tag, font=F('m', 17), fill=(110, 98, 95))
    if cap:
        fc = F('b', 36)
        cw = text_w(d, cap, fc)
        d.rounded_rectangle([(W - cw) / 2 - 26, 1008, (W + cw) / 2 + 26, 1064], radius=28, fill=(27, 20, 22, 235))
        d.text(((W - cw) / 2, 1014), cap, font=fc, fill=TEXT)
    im.save(path)


def logo(d, x, y, s):
    k = s / 28
    d.rounded_rectangle([x + 5 * k, y + 2 * k, x + 23 * k, y + 26 * k], radius=5 * k, fill=RED)
    d.line([(x + 5 * k, y + 10 * k), (x + 14 * k, y + 16 * k), (x + 23 * k, y + 10 * k)], fill=BG, width=max(2, int(2 * k)))
    d.ellipse([x + 11 * k, y + 13 * k, x + 17 * k, y + 19 * k], fill=GOLD)


def centered(d, y, s, f, fill):
    d.text(((W - text_w(d, s, f)) / 2, y), s, font=f, fill=fill)


def card_png(kind, path, evidence):
    im = Image.new('RGB', (W, H), BG)
    d = ImageDraw.Draw(im)
    if kind == 'title':
        logo(d, W / 2 - 70, 250, 140)
        centered(d, 430, 'Red Pocket', F('xb', 104), TEXT)
        centered(d, 570, 'Lucky money that works with no internet', F('sb', 40), MUTED)
        centered(d, 650, 'Offline gifts · lucky pockets · settled on Solana', F('m', 30), MUTED)
        centered(d, 900, 'Built for Solana Seeker · Data by CoinGecko API', F('sb', 28), GOLD)
        centered(d, 950, 'Filmed on Android emulators · Nearby over virtual Bluetooth · live API · devnet', F('m', 24), (110, 98, 95))
    elif kind == 'evidence':
        centered(d, 90, 'On Solana devnet: real transactions', F('xb', 56), TEXT)
        mono = F('m', 25)
        y = 210
        d.text((150, y), 'Gift memo (the $3 BONK from James to Mia)', font=F('b', 30), fill=GOLD)
        y += 50
        for line in evidence['gift']:
            d.text((150, y), line, font=mono, fill=TEXT)
            y += 38
        y += 40
        d.text((150, y), 'Lucky pocket draw, re-checked from the chain: scripts/verify-pocket.ts', font=F('b', 30), fill=GOLD)
        y += 50
        for line in evidence['pocket']:
            col = GREEN if line.startswith('PASS') else TEXT
            d.text((150, y), line, font=mono, fill=col)
            y += 38
    else:
        logo(d, W / 2 - 50, 210, 100)
        centered(d, 340, 'Red Pocket', F('xb', 88), TEXT)
        centered(d, 470, 'github.com/kongou2002/red-pocket', F('sb', 44), TEXT)
        centered(d, 560, 'Data by CoinGecko API', F('b', 36), GOLD)
        centered(d, 620, 'Built for Solana Seeker', F('b', 36), RED)
        centered(d, 760, 'Filmed on Android emulators · Nearby over virtual Bluetooth · live API · Solana devnet', F('m', 28), MUTED)
        centered(d, 806, 'No real money moved. Test tokens priced at the real coins’ CoinGecko price.', F('m', 26), (110, 98, 95))
    im.save(path)


def main():
    evidence = json.load(open(os.path.join(HERE, 'evidence-v4.json')))
    lines = [{'id': f's{i:02d}', 'text': s[1]['say']} for i, s in enumerate(SEGS)]
    clips, dur = tts(lines)
    parts, t, audio = [], 0.0, []
    for i, (kind, s) in enumerate(SEGS):
        sid = f's{i:02d}'
        narr = dur[sid]
        out = os.path.join(WORK, f'{sid}.mp4')
        if kind == 'card':
            D = max(s['dur'], narr + 0.9)
            png = os.path.join(WORK, f'{sid}.png')
            card_png(s['card'], png, evidence)
            run(['ffmpeg', '-v', 'error', '-y', '-loop', '1', '-t', f'{D:.3f}', '-i', png, '-vf', 'fps=30,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-r', '30', out])
        else:
            wins = s['win']
            src = sum((wb - wa) / sp for wa, wb, sp in wins)
            D = max(src, narr + 0.7)
            png = os.path.join(WORK, f'{sid}.png')
            solo = s.get('solo', False)
            overlay_png(png, s['lab'], s['cap'], solo, s.get('who', 'mia'), s.get('addr'))
            inputs, chains, k = [], [], 1
            files = [s.get('file', 'mia')] if solo else PHONES
            for j, p in enumerate(files):
                f = os.path.join(NORM, p if p.endswith('.mp4') else f'{p}.mp4')
                outs = ''
                for w, (wa, wb, sp) in enumerate(wins):
                    inputs += ['-ss', f'{wa:.3f}', '-t', f'{(wb - wa) + 0.5:.3f}', '-i', f]
                    chains.append(f'[{k}:v]setpts=(PTS-STARTPTS)/{sp},fps=30,trim=duration={(wb - wa) / sp:.3f},setpts=PTS-STARTPTS[w{j}_{w}]')
                    outs += f'[w{j}_{w}]'
                    k += 1
                chains.append(f'{outs}concat=n={len(wins)}:v=1:a=0,tpad=stop_mode=clone:stop_duration={D - src + 0.1:.3f},trim=duration={D:.3f},setpts=PTS-STARTPTS[p{j}]')
            fc = ';'.join(chains) + f';color=c=0x0E0B0C:s={W}x{H}:r=30:d={D:.3f}[bg]'
            last = 'bg'
            for j in range(len(files)):
                x = (W - PW) // 2 if solo else X0 + j * (PW + GAP)
                fc += f';[{last}][p{j}]overlay={x}:{PY0}:shortest=1[o{j}]'
                last = f'o{j}'
            fc += f';[{last}][0:v]overlay=0:0,format=yuv420p[v]'
            run(['ffmpeg', '-v', 'error', '-y', '-loop', '1', '-t', f'{D:.3f}', '-i', png] + inputs + ['-filter_complex', fc, '-map', '[v]', '-t', f'{D:.3f}', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-r', '30', out])
        audio.append((sid, t + 0.3))
        parts.append(out)
        print(f'{sid} {kind:5s} {t:6.1f}s +{D:4.1f}s  narration {narr:.1f}s')
        t += D
    total = t
    lst = os.path.join(WORK, 'list.txt')
    open(lst, 'w').write(''.join(f"file '{p}'\n" for p in parts))
    silent = os.path.join(OUT, 'redpocket-v4b-silent.mp4')
    run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lst, '-c', 'copy', silent])
    # ambient bed: same recipe as the Blackout entry (synthesized locally), quiet under the voice
    bed = os.path.join(OUT, 'bed.m4a')
    if not os.path.exists(bed):
        run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=110:d=200', '-f', 'lavfi', '-i', 'sine=f=164.81:d=200', '-f', 'lavfi', '-i', 'sine=f=220.5:d=200',
             '-f', 'lavfi', '-i', 'anoisesrc=c=pink:d=200:a=0.5', '-filter_complex',
             "[0]volume='0.5+0.25*sin(2*PI*0.07*t)':eval=frame[a];[1]volume='0.3+0.18*sin(2*PI*0.05*t+1)':eval=frame[b];"
             "[2]volume='0.18+0.12*sin(2*PI*0.09*t+2)':eval=frame[c];[3]lowpass=f=500,volume=0.12[n];[a][b][c][n]amix=inputs=4:normalize=0,lowpass=f=900,volume=0.22,aformat=channel_layouts=stereo[o]",
             '-map', '[o]', '-c:a', 'aac', '-b:a', '128k', bed])
    ins, fc = ['-i', silent, '-i', bed], []
    for k, (sid, at) in enumerate(audio):
        ins += ['-i', os.path.join(clips, f'{sid}.wav')]
        ms = int(at * 1000)
        fc.append(f'[{k + 2}:a]aformat=sample_rates=48000:channel_layouts=stereo,adelay={ms}|{ms}[n{k}]')
    mix = ''.join(f'[n{k}]' for k in range(len(audio)))
    fc.append(f'{mix}amix=inputs={len(audio)}:normalize=0,volume=1.6[voice]')
    fc.append(f'[1:a]atrim=duration={total:.3f},volume=0.5,afade=t=out:st={total - 2:.3f}:d=2[bedq]')
    fc.append('[voice][bedq]amix=inputs=2:normalize=0,alimiter=limit=0.95[a]')
    final = os.path.join(OUT, 'redpocket-v4b.mp4')
    run(['ffmpeg', '-v', 'error', '-y'] + ins + ['-filter_complex', ';'.join(fc), '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-t', f'{total:.3f}', '-movflags', '+faststart', final])
    json.dump({'total': total, 'segments': [{'id': s, 'at': a} for s, a in audio]}, open(os.path.join(OUT, 'timeline-v4b.json'), 'w'), indent=1)
    print(f'total {total:.1f}s -> {final}')


if __name__ == '__main__':
    main()
