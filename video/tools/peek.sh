#!/bin/bash
# peek.sh <take suffix ('' or -t2)> <lan time> ... : one strip Lan|Bao|Chi per time (output seeking: frame-accurate)
D=$(dirname $0)/../raw/v2; O=${PEEK_OUT:-/tmp/peek}; mkdir -p $O
T=$1; shift
BD=${BAO_D:-0.8}; CD=${CHI_D:-0.55}; [ "$T" != "" ] && BD=0 && CD=0
for t in "$@"; do
  b=$(python3 -c "print(max(0,$t-$BD))"); c=$(python3 -c "print(max(0,$t-$CD))")
  ffmpeg -v error -y -i $D/lan$T.mp4 -ss $t -frames:v 1 -vf scale=180:400 $O/l.png
  ffmpeg -v error -y -i $D/bao$T.mp4 -ss $b -frames:v 1 -vf scale=180:400 $O/b.png
  ffmpeg -v error -y -i $D/chi$T.mp4 -ss $c -frames:v 1 -vf scale=180:400 $O/c.png
  python3 -c "
from PIL import Image
ims=[Image.open('$O/'+x+'.png') for x in 'lbc']; o=Image.new('RGB',(540,400))
for i,im in enumerate(ims): o.paste(im,(i*180,0))
o.save('$O/p$T-$t.png')"
done
python3 - "$O" "$T" "$@" <<'PY'
import sys
from PIL import Image
O,T,ts=sys.argv[1],sys.argv[2],sys.argv[3:]
ims=[Image.open(f'{O}/p{T}-{t}.png') for t in ts]; cols=4; rows=(len(ims)+cols-1)//cols
o=Image.new('RGB',(cols*550,rows*410),'white')
for i,im in enumerate(ims): o.paste(im,((i%cols)*550,(i//cols)*410))
o.save(f'{O}/sheet.png')
PY
