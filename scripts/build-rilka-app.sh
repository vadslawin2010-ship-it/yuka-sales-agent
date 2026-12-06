#!/usr/bin/env bash
# Builds the real Rilka mini app with the ЮKа promo switched on into ./rilka-app.
# RILKA_SRC points to the Rilka frontend (default: ~/Documents/claude/video-templates/frontend).
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="$PWD/rilka-app"
SRC="${RILKA_SRC:-$HOME/Documents/claude/video-templates/frontend}"
( cd "$SRC" && VITE_YUKA_URL="/app.html?from=rilka" npx vite build --outDir "$OUT" --emptyOutDir )
rm -f "$OUT"/google*.html "$OUT"/yandex_*.html
echo "ok: $OUT"
