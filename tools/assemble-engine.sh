#!/usr/bin/env bash
# Assemble upstream uBO engine modules into a standalone directory.
# Usage: tools/assemble-engine.sh <path-to-uBlock-checkout> <output-dir>
# No network access. Writes only to <output-dir>.
set -euo pipefail
UBO="$(cd "$1" && pwd)"
mkdir -p "$2"
OUT="$(cd "$2" && pwd)"
( cd "$UBO" && bash tools/make-nodejs.sh "$OUT" )
# Upstream make-nodejs.sh omits this module although js/uri-utils.js imports it
# (observed at gorhill/uBlock 5f4b98cf).
# and upstream's version uses top-level `await import()`, which extension
# service workers reject. Replace it with a static re-export of the same
# bundled public suffix list implementation (patch P-001).
cat > "$OUT/js/publicsuffix.js" <<'SHIM'
// uBO Hybrid shim (P-001): static re-export so the engine loads in MV3
// service workers. Upstream: src/js/publicsuffix.js.
export { default } from '../lib/publicsuffixlist/publicsuffixlist.js';
SHIM
# The filter-to-DNR converter (js/static-dnr-filtering.js) needs two more
# pieces that upstream's script omits. They are build-time only; the browser
# package does not ship them (see tools/build-shadow-data.mjs).
cp "$UBO/src/js/trusted-tokens.js" "$OUT/js/"
cp -R "$UBO/src/js/resources" "$OUT/js/"
echo '{"type":"module"}' > "$OUT/package.json"
echo "engine assembled at $OUT"
