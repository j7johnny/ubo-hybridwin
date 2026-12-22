#!/usr/bin/env bash
# Build the Hybrid extension from pinned upstream source + pinned list snapshot.
# Usage: tools/build-hybrid.sh            (run `npm run upstream` first)
# Output: dist/hybrid-chromium/ (unpacked) and dist/hybrid-chromium-<version>.zip
# No network access is needed once upstream and the list snapshot are fetched.
# Writes only under .work/ and dist/.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
UBO=".work/upstream/uBlock"
VERSION="$(node -p 'require("./hybrid/branding.json").version')"

# 1. Pristine upstream tree at the locked commit, then our patches.
git -C "$UBO" checkout -q -- .
git -C "$UBO" submodule update --init --depth 1 >/dev/null 2>&1 || git -C "$UBO" submodule status >/dev/null
for p in patches/*.patch; do
  git -C "$UBO" apply --whitespace=nowarn "$ROOT/$p"
  echo "applied $p"
done

# 2. List snapshot becomes the upstream build's cache: nothing is downloaded.
[ -d "$UBO/dist/build/mv3-data/chromium" ] || bash tools/fetch-lists.sh

# 3. Upstream's own build script, unmodified.
( cd "$UBO" && bash tools/make-mv3.sh chromium "$VERSION" ) > .work/hybrid-upstream-build.log 2>&1 \
  || { tail -30 .work/hybrid-upstream-build.log; exit 1; }

# 4. Shadow Engine: upstream engine modules + pre-compiled lists, staged for the transform.
bash tools/assemble-engine.sh "$UBO" .work/engine > /dev/null
STAGE=.work/hybrid-stage
rm -rf "$STAGE"; mkdir -p "$STAGE"
cp -R "$UBO/dist/build/uBOLite.chromium/." "$STAGE/"
node tools/build-shadow-data.mjs --engine .work/engine \
  --snapshot "$UBO/dist/build/mv3-data" --rulesets "$UBO/platform/mv3/rulesets.json" \
  --psl .work/upstream/uAssets/thirdparties/publicsuffix.org/list/effective_tld_names.dat \
  --out "$STAGE"
node tools/build-entity-rules.mjs --engine .work/engine \
  --snapshot "$UBO/dist/build/mv3-data" --rulesets "$UBO/platform/mv3/rulesets.json" \
  --out "$STAGE"

# 5. Hybrid transform.
INFO="$(node -e '
const lock = require("./upstream.lock.json"), lists = require("./lists.lock.json");
const fs = require("fs");
console.log(JSON.stringify({
  upstreamCommit: lock.repos["gorhill/uBlock"].commit,
  listsTag: lists.tag, listsSha256: lists.sha256,
  patches: fs.readdirSync("patches").filter(f => f.endsWith(".patch")).sort(),
}))')"
mkdir -p dist
node tools/transform-hybrid.mjs --in "$STAGE" --out dist/hybrid-chromium --info "$INFO"

# 6. Deterministic ZIP: sorted entries, fixed timestamps, no extra fields.
ZIP="$ROOT/dist/hybrid-chromium-$VERSION.zip"
rm -f "$ZIP"
# Normalise permissions too: the ZIP records them, and umask differs between machines.
find dist/hybrid-chromium -type d -exec chmod 755 {} +
find dist/hybrid-chromium -type f -exec chmod 644 {} +
find dist/hybrid-chromium -exec touch -h -d '2026-01-01T00:00:00Z' {} +
( cd dist/hybrid-chromium && find . -type f | LC_ALL=C sort | TZ=UTC zip -q -X -@ "$ZIP" )
( cd dist && sha256sum "hybrid-chromium-$VERSION.zip" | tee "hybrid-chromium-$VERSION.zip.sha256" )
echo "content-tree-sha256: $(bash tools/tree-hash.sh dist/hybrid-chromium)"
zip -v | sed -n 2p

# Leave the upstream checkout pristine again.
git -C "$UBO" checkout -q -- .
