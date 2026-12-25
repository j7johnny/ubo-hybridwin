#!/usr/bin/env bash
# Run upstream's own uBO Lite build (tools/make-mv3.sh, unmodified) against the
# project's raw list snapshot: no list is downloaded, every list comes from
# .work/lists/raw through tools/fetch-shim.mjs.
# Usage: tools/build-upstream.sh <version>     (cwd: project root)
# Output: .work/upstream/uBlock/dist/build/uBOLite.chromium
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
UBO=".work/upstream/uBlock"
RAW="$ROOT/.work/lists/raw"
if [ "${UBH_FETCH_MODE:-replay}" = "record" ]; then
  mkdir -p "$RAW"
else
  [ -f "$RAW/index.json" ] || { echo "no list snapshot at $RAW (run: npm run lists)" >&2; exit 1; }
fi

# Fresh list cache: upstream rebuilds it from the snapshot on every build.
rm -rf "$UBO/dist/build/mv3-data"
mkdir -p "$UBO/dist/build/mv3-data"
# Upstream signs its own "trusted" markers with a per-build secret and would
# otherwise pick a random one. Derive it from the snapshot so builds are
# reproducible; list authors cannot know it when they publish their lists.
node -e '
const h = require("crypto").createHash("sha256").update("ubh-trusted:" + require("./lists.lock.json").sha256).digest("hex");
process.stdout.write([ h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20, 32) ].join("-"));
' > "$UBO/dist/build/mv3-data/secret.txt"

export UBH_FETCH_MODE="${UBH_FETCH_MODE:-replay}"
export UBH_RAW_DIR="$RAW"
export NODE_OPTIONS="--import=$ROOT/tools/fetch-shim.mjs ${NODE_OPTIONS:-}"
# Study (D47): keep what upstream's script stages for its ruleset builder.
if [ -n "${UBH_KIT_DIR:-}" ]; then rm -rf "$UBH_KIT_DIR"; export NODE_OPTIONS="--import=$ROOT/tools/kit-capture.mjs $NODE_OPTIONS"; fi
( cd "$UBO" && bash tools/make-mv3.sh chromium "$1" )
