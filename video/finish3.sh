#!/bin/zsh
# finish3.sh: after compose3.py, make the X copy (< 10 MB) and the 16-frame contact sheet.  zsh video/finish3.sh [crf]
set -e
cd "$(dirname $0)/out"
CRF=${1:-26}
ffmpeg -v error -y -i redpocket-v3.mp4 -c:v libx264 -preset veryslow -crf $CRF -tune stillimage -pix_fmt yuv420p \
  -x264-params keyint=150 -c:a aac -b:a 96k -ac 2 -ar 48000 -movflags +faststart redpocket-v3-x.mp4
mkdir -p review
setopt nullglob; rm -f review/v3-*.jpg
python3 - <<'PY'
import subprocess
from PIL import Image, ImageDraw
times = [2, 10, 16, 24, 35, 45, 56, 68, 77, 87, 95, 103, 109, 116, 122, 127]
tiles = []
for i, t in enumerate(times):
    f = f'review/v3-{i:02d}.jpg'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', str(t), '-i', 'redpocket-v3.mp4', '-frames:v', '1', '-vf', 'scale=480:270', '-q:v', '3', f], check=True)
    tiles.append((t, Image.open(f)))
sheet = Image.new('RGB', (4 * 480, 4 * 270), 'black')
d = ImageDraw.Draw(sheet)
for i, (t, im) in enumerate(tiles):
    x, y = (i % 4) * 480, (i // 4) * 270
    sheet.paste(im, (x, y))
    d.rectangle([x, y, x + 60, y + 16], fill=(0, 0, 0))
    d.text((x + 3, y + 2), f'{int(t // 60)}:{int(t % 60):02d}', fill='white')
sheet.save('review/v3-sheet.jpg', quality=85)
PY
rm -f review/v3-[0-9][0-9].jpg
for f in redpocket-v3.mp4 redpocket-v3-x.mp4; do
  printf "%-22s %6.1fs %6.2f MB  %s\n" $f $(ffprobe -v error -show_entries format=duration -of csv=p=0 $f) \
    $(( $(stat -f %z $f) / 1048576.0 )) "$(ffprobe -v error -select_streams v -show_entries stream=codec_name,width,height -of csv=p=0 $f)"
done
