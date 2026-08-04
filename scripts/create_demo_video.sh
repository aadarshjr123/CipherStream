#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="$ROOT_DIR/demo-media"
OUT_FILE="$OUT_DIR/cipherstream-demo.mp4"

mkdir -p "$OUT_DIR"

ffmpeg -y \
  -f lavfi -i "testsrc2=size=1280x720:rate=30:duration=20" \
  -f lavfi -i "sine=frequency=880:sample_rate=48000:duration=20" \
  -c:v libx264 \
  -preset veryfast \
  -crf 23 \
  -pix_fmt yuv420p \
  -c:a aac \
  -b:a 128k \
  -shortest \
  "$OUT_FILE"

echo "Created legal demo video: $OUT_FILE"
