#!/usr/bin/env python3
"""Compose the Red Pocket demo from the three emulator recordings.

  python3 video/compose.py            # -> video/out/redpocket-final.mp4
Inputs: video/norm/*.mp4 (CFR 30 fps, 406x900, made from video/raw/v2 with ffmpeg fps+scale).
Narration: Kokoro af_heart via video/tts/tts.py (cached by text). Captions, labels and cards are drawn with PIL
(this ffmpeg build has no drawtext). Every phone frame is a real screen recording; nothing is mocked.
"""
import hashlib, json, os, subprocess, sys
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
NORM = os.path.join(HERE, 'norm')
OUT = os.path.join(HERE, 'out')
WORK = os.path.join(OUT, 'work')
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
PHONES = ['lan', 'bao', 'chi']
NAMES = {'lan': 'Lan', 'bao': 'Bao', 'chi': 'Chi'}
BAO_D, CHI_D = 0.8, 0.55  # take 1 clock offsets vs Lan (from the synchronized pull-to-refresh)

ON = ('online', GREEN)
OFF = ('Wi-Fi & data off', GOLD)
T1 = {'lan': ON, 'bao': OFF, 'chi': ('online · relays to Solana', GREEN)}
T1_OFF = {**T1, 'lan': OFF}

# (kind, spec). Video spec: take, start, end (Lan clock), speed, labels, caption, narration
SEGS = [
    ('card', dict(card='title', dur=4.2, say='Red Pocket. Lucky money you can give with no internet.')),
    ('video', dict(take='', a=49, b=56, sp=1.15, lab=T1, cap="Lan's coins, priced live by CoinGecko", say="This is Lan's wallet, priced live by CoinGecko. Meme coins too.")),
    ('video', dict(take='', a=63, b=79, sp=2.0, lab=T1, cap='Online once: start a lucky pocket', say='While online, Lan starts a lucky pocket. Ten dollars, three people, a random split.')),
    ('video', dict(take='', a=81, b=92, sp=2.2, lab=T1, cap='One wallet signature funds it', say='One wallet signature funds it.')),
    ('video', dict(take='', a=119, b=125, sp=1.0, lab=T1_OFF, cap='Lan turns off Wi-Fi and data', say='Now Lan turns off Wi-Fi and data. Bao is offline too.')),
    ('video', dict(take='', a=166, b=176, sp=1.3, lab=T1_OFF, cap='$3 in BONK, priced by CoinGecko', say='She gives Bao three dollars in BONK, at the CoinGecko price.')),
    ('video', dict(take='', a=176, b=187, sp=1.4, lab=T1_OFF, cap='Phones find each other over Bluetooth', say='Their phones find each other over Bluetooth. Lan taps Bao.')),
    ('video', dict(take='', a=187, b=199, sp=1.3, lab=T1_OFF, cap='Bao checks the matching code and accepts', say='Bao sees the offer with a matching code, and accepts.')),
    ('video', dict(take='', a=203, b=213, sp=2.2, lab=T1_OFF, cap='Lan signs: the price is locked in', say='Lan signs. The dollar value is locked into the transaction.')),
    ('video', dict(take='', a=215, b=224, sp=1.0, lab=T1_OFF, cap='Chi is online and settles it on Solana', say='It hops to Chi, the one phone online, which settles it on Solana.')),
    ('video', dict(take='', a=226, b=236, sp=1.0, lab=T1_OFF, cap='Shake to open', say='Bao shakes to open. Lan sees it settled, still offline.')),
    ('video', dict(take='', a=256, b=266, sp=1.6, lab=T1_OFF, cap="Lan's pocket shows up nearby", say="Lan's lucky pocket shows up on the phones around her.")),
    ('video', dict(take='', a=322, b=337, sp=1.25, lab=T1_OFF, cap="Lan's phone signs each share: no wallet prompt", say="Bao shakes. Lan's phone signs a share with the pocket key, offline, with no wallet prompt.")),
    ('video', dict(take='-t2', a=64, b=78, sp=1.15, lab=T1_OFF, cap='Chi gets the luckiest share', say='Chi gets the luckiest share. The host sees each one land on Solana.')),
    ('video', dict(take='-t3', a=0, b=9.8, sp=1.0, lab={**T1, 'lan': ('back online', GREEN)}, other=('-t2', 80), cap='Back online: end, refund, reveal the seed', say='Back online, Lan ends the pocket. The rest comes back, and the draw seed goes public.')),
    ('card', dict(card='evidence', dur=8.0, say='The memo carries the dollar value and the CoinGecko snapshot. Anyone can re-check the draw from the chain.')),
    ('card', dict(card='end', dur=6.0, say='Red Pocket. Built for Solana Seeker.')),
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


def overlay_png(path, lab, cap):
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # rounded phone corners + hairline frame
    for i, p in enumerate(PHONES):
        x = X0 + i * (PW + GAP)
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
    tag = 'Android emulators · Nearby over virtual Bluetooth · Solana devnet'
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
        centered(d, 950, 'Filmed on Android emulators · Nearby over virtual Bluetooth · devnet', F('m', 24), (110, 98, 95))
    elif kind == 'evidence':
        centered(d, 90, 'On Solana devnet: real transactions', F('xb', 56), TEXT)
        mono = F('m', 25)
        y = 210
        d.text((150, y), 'Gift memo (the $3 BONK above)', font=F('b', 30), fill=GOLD)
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
        centered(d, 760, 'Filmed on Android emulators · Nearby over virtual Bluetooth · Solana devnet', F('m', 28), MUTED)
        centered(d, 806, 'No real money moved. Test tokens priced at the real coins’ CoinGecko price.', F('m', 26), (110, 98, 95))
    im.save(path)


def main():
    evidence = json.load(open(os.path.join(HERE, 'evidence.json')))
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
            src = (s['b'] - s['a']) / s['sp']
            D = max(src, narr + 0.7)
            png = os.path.join(WORK, f'{sid}.png')
            overlay_png(png, s['lab'], s['cap'])
            inputs, chains = [], []
            for j, p in enumerate(PHONES):
                take, a = s['take'], s['a']
                if take == '':
                    a -= {'lan': 0, 'bao': BAO_D, 'chi': CHI_D}[p]
                f = os.path.join(NORM, f'{p}{take}.mp4')
                if not os.path.exists(f):  # this take only filmed Lan: hold the others on their last state
                    t2, at = s['other']
                    f, a = os.path.join(NORM, f'{p}{t2}.mp4'), at
                inputs += ['-ss', f'{max(0, a):.3f}', '-t', f'{(s["b"] - s["a"]) + 1:.3f}', '-i', f]
                chains.append(f'[{j + 1}:v]setpts=(PTS-STARTPTS)/{s["sp"]},fps=30,trim=duration={src:.3f},tpad=stop_mode=clone:stop_duration={D - src + 0.1:.3f},trim=duration={D:.3f},setpts=PTS-STARTPTS[p{j}]')
            fc = ';'.join(chains) + f';color=c=0x0E0B0C:s={W}x{H}:r=30:d={D:.3f}[bg]'
            last = 'bg'
            for j in range(3):
                x = X0 + j * (PW + GAP)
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
    silent = os.path.join(OUT, 'redpocket-final-silent.mp4')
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
    final = os.path.join(OUT, 'redpocket-final.mp4')
    run(['ffmpeg', '-v', 'error', '-y'] + ins + ['-filter_complex', ';'.join(fc), '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-t', f'{total:.3f}', '-movflags', '+faststart', final])
    json.dump({'total': total, 'segments': [{'id': s, 'at': a} for s, a in audio]}, open(os.path.join(OUT, 'timeline.json'), 'w'), indent=1)
    print(f'total {total:.1f}s -> {final}')


if __name__ == '__main__':
    main()
