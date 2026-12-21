#!/usr/bin/env bash
# Oracle + Chromium groups D and B (+ C when HYBRID_EXT is set), then compare.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
OUT="${DIFF_OUT:-reports/diff}"
UP=".work/upstream"
node tests/diff/oracle.mjs --engine .work/engine --uassets "$UP/uAssets" --out "$OUT/oracle.json"
node tests/diff/run-chromium-group.mjs --group D --out "$OUT/group-D.json"
node tests/diff/run-chromium-group.mjs --group B --ext "$UP/uBOL-home/chromium" --out "$OUT/group-B.json"
if [ -n "${HYBRID_EXT:-}" ]; then
  node tests/diff/run-chromium-group.mjs --group C --ext "$HYBRID_EXT" --out "$OUT/group-C.json"
fi
node tests/diff/compare.mjs --dir "$OUT"
