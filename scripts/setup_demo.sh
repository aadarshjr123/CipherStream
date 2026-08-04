#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [ ! -f .env ]; then
  cp .env.example .env
fi

mkdir -p CipherStream/storage CipherStream/runtime

PYTHON_BIN="$ROOT_DIR/CipherStream/venv/bin/python"
if [ ! -x "$PYTHON_BIN" ]; then
  PYTHON_BIN="python3"
fi

DATABASE_PATH="$ROOT_DIR/CipherStream/runtime/cipherstream.db" \
  "$PYTHON_BIN" "$ROOT_DIR/scripts/create_admin.py" \
  --username admin \
  --password password \
  --role admin

DATABASE_PATH="$ROOT_DIR/CipherStream/runtime/cipherstream.db" \
  "$PYTHON_BIN" "$ROOT_DIR/scripts/create_admin.py" \
  --username guest \
  --password guest \
  --role viewer

"$ROOT_DIR/scripts/create_demo_video.sh"

echo "Demo setup complete."
echo "Admin login: admin / password"
echo "Guest login: guest / guest"
