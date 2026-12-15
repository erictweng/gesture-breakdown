#!/bin/sh
# Builds .smoke/hands.y4m (Chrome's fake webcam for `npm run smoke`) from hand photos, ~1.5 s each.
# Usage: scripts/fake-camera.sh photo1.jpg photo2.jpg ...   (use at least one photo with two hands)
set -e
[ $# -ge 1 ] || { echo "usage: $0 photo.jpg [...]"; exit 1; }
mkdir -p .smoke
inputs=""; filters=""; labels=""; i=0
for f in "$@"; do
  inputs="$inputs -loop 1 -t 1.5 -i $f"
  filters="$filters[$i]scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30[v$i];"
  labels="$labels[v$i]"; i=$((i + 1))
done
# shellcheck disable=SC2086
ffmpeg -loglevel error -y $inputs -filter_complex "${filters}${labels}concat=n=$i:v=1[v]" -map "[v]" -pix_fmt yuv420p .smoke/hands.y4m
echo "wrote .smoke/hands.y4m"
