#!/bin/zsh
# finish.sh: after compose.py, make the X copy (< 10 MB) and review frames.  zsh video/finish.sh [crf]
set -e
cd "$(dirname $0)/out"
CRF=${1:-26}
ffmpeg -v error -y -i redpocket-final.mp4 -c:v libx264 -preset veryslow -crf $CRF -tune stillimage -pix_fmt yuv420p \
  -x264-params keyint=150 -c:a aac -b:a 96k -ac 2 -ar 48000 -movflags +faststart redpocket-x.mp4
mkdir -p frames
for p in 2:title 30:give 50:offer 90:pocket 104:luckiest 120:evidence 128:closing; do
  ffmpeg -v error -y -ss ${p%%:*} -i redpocket-final.mp4 -frames:v 1 -q:v 2 frames/${p##*:}.jpg
done
for f in redpocket-final.mp4 redpocket-x.mp4; do
  printf "%-22s %6.1fs %6.2f MB  %s\n" $f $(ffprobe -v error -show_entries format=duration -of csv=p=0 $f) \
    $(( $(stat -f %z $f) / 1048576.0 )) "$(ffprobe -v error -select_streams v -show_entries stream=codec_name,width,height -of csv=p=0 $f)"
done
