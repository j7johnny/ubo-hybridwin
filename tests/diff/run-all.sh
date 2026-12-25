#!/usr/bin/env bash
# Oracle + Chromium groups D and B (+ C when HYBRID_EXT is set)
# + Firefox groups A0 and A (when UBO_XPI is set), then compare.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
OUT="${DIFF_OUT:-reports/diff}"
UP=".work/upstream"
# A group that is not run this time must not be read from an earlier run.
rm -f "$OUT"/group-*.json
node tests/diff/oracle.mjs --engine .work/engine --uassets "$UP/uAssets" --out "$OUT/oracle.json"
node tests/diff/run-chromium-group.mjs --group D --out "$OUT/group-D.json"
node tests/diff/run-chromium-group.mjs --group B --ext "$UP/uBOL-home/chromium" --out "$OUT/group-B.json"
if [ -n "${HYBRID_EXT:-}" ]; then
  node tests/diff/run-chromium-group.mjs --group C --ext "$HYBRID_EXT" --out "$OUT/group-C.json"
fi
if [ -n "${UBO_XPI:-}" ]; then
  # A failing Firefox group is recorded in its JSON and reported as unknown.
  node tests/diff/run-firefox-group.mjs --group A0 --out "$OUT/group-A0.json" || true
  node tests/diff/run-firefox-group.mjs --group A --xpi "$UBO_XPI" --out "$OUT/group-A.json" || true
fi
node tests/diff/compare.mjs --dir "$OUT"
