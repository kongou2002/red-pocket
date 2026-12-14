#!/usr/bin/env python3
"""peek3.py out.png t1 t2 ...: one row per time, James|Mia|Leo frames from video/norm4 (main take clock)."""
import subprocess, sys, os
from PIL import Image
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../norm4')
out, ts = sys.argv[1], [float(x) for x in sys.argv[2:]]
W, H = 135, 300
rows = []
for t in ts:
    row = Image.new('RGB', (W * 3 + 8, H), 'white')
    for i, n in enumerate(['james', 'mia', 'leo']):
        raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', f'{D}/{n}.mp4', '-ss', str(t), '-frames:v', '1', '-vf', f'scale={W}:{H}', '-f', 'image2pipe', '-vcodec', 'png', '-'], capture_output=True).stdout
        import io
        row.paste(Image.open(io.BytesIO(raw)).convert('RGB'), (i * (W + 4), 0))
    rows.append((t, row))
cols = 4
nr = (len(rows) + cols - 1) // cols
sheet = Image.new('RGB', (cols * (W * 3 + 18), nr * (H + 18)), (30, 30, 30))
from PIL import ImageDraw
d = ImageDraw.Draw(sheet)
for i, (t, r) in enumerate(rows):
    x, y = (i % cols) * (W * 3 + 18), (i // cols) * (H + 18)
    sheet.paste(r, (x, y + 14)); d.text((x + 2, y), f'{t:.1f}s', fill='white')
sheet.save(out)
