#!/usr/bin/env bash
# Prints screenshots into the CI log as base64 (small JPEGs), between markers,
# so they can be read from the job log when artifact downloads are not possible.
dir=${1:-shots}
command -v convert >/dev/null || sudo apt-get install -y -qq imagemagick >/dev/null 2>&1
for f in $(find "$dir" maestro-out -name '*.png' 2>/dev/null | sort); do
  echo "=====SHOT-BEGIN $(basename "$f")"
  convert "$f" -resize 540x -quality 70 jpg:- | base64 -w 0; echo
  echo "=====SHOT-END"
done
