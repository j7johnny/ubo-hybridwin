#!/usr/bin/env bash
# Build the Hybrid extension from pinned upstream source + pinned list snapshot.
# Usage: [HYBRID_PROFILE=full|release] tools/build-hybrid.sh   (run `npm run upstream` first)
#   full     every upstream ruleset (default; for personal use)
#   release  without the lists named in licenses/release-excluded.json
# Output: dist/hybrid-chromium[-release]/ (unpacked) and dist/hybrid-chromium[-release]-<version>.zip
# No network access is needed once upstream and the list snapshot are fetched.
# Writes only under .work/ and dist/.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
UBO=".work/upstream/uBlock"
VERSION="$(node -p 'require("./hybrid/branding.json").version')"
PROFILE="${HYBRID_PROFILE:-full}"
case "$PROFILE" in full) SUFFIX="" ;; release) SUFFIX="-release" ;; *) echo "unknown HYBRID_PROFILE: $PROFILE" >&2; exit 2 ;; esac
OUTDIR="dist/hybrid-chromium$SUFFIX"

# 1. Pristine upstream tree at the locked commit, then our patches.
git -C "$UBO" checkout -q -- .
git -C "$UBO" submodule update --init --depth 1 >/dev/null 2>&1 || git -C "$UBO" submodule status >/dev/null
for p in patches/*.patch; do
  git -C "$UBO" apply --whitespace=nowarn "$ROOT/$p"
  echo "applied $p"
done

# 1b. Release profile: drop the lists whose redistribution terms are not cleared,
#     before upstream's build ever sees them.
if [ "$PROFILE" = "release" ]; then
  node -e '
const fs = require("fs");
const file = process.argv[1] + "/platform/mv3/rulesets.json";
const drop = new Set(Object.keys(require("./licenses/release-excluded.json").exclude));
const all = JSON.parse(fs.readFileSync(file, "utf8"));
const kept = all.filter(r => drop.has(r.id) === false);
fs.writeFileSync(file, JSON.stringify(kept, null, 2) + "\n");
console.log("release profile: " + (all.length - kept.length) + " rulesets left out, " + kept.length + " kept");' "$UBO"
fi

# 2+3. Upstream's own build script, unmodified, fed from the raw list snapshot
#      (nothing is downloaded; see tools/build-upstream.sh and tools/fetch-shim.mjs).
[ -f .work/lists/raw/index.json ] || bash tools/fetch-lists.sh
bash tools/build-upstream.sh "$VERSION" > .work/hybrid-upstream-build.log 2>&1 \
  || { tail -30 .work/hybrid-upstream-build.log; exit 1; }

# 4. Shadow Engine: upstream engine modules + pre-compiled lists, staged for the transform.
bash tools/assemble-engine.sh "$UBO" .work/engine > /dev/null
STAGE=.work/hybrid-stage
rm -rf "$STAGE"; mkdir -p "$STAGE"
cp -R "$UBO/dist/build/uBOLite.chromium/." "$STAGE/"
UBH_FETCH_MODE=replay UBH_RAW_DIR="$ROOT/.work/lists/raw" node tools/build-shadow-data.mjs --engine .work/engine \
  --built "$UBO/dist/build/uBOLite.chromium" --rulesets "$UBO/platform/mv3/rulesets.json" \
  --psl .work/upstream/uAssets/thirdparties/publicsuffix.org/list/effective_tld_names.dat \
  --out "$STAGE"
node tools/build-entity-rules.mjs --engine .work/engine \
  --snapshot "$UBO/dist/build/mv3-data" --rulesets "$UBO/platform/mv3/rulesets.json" \
  --out "$STAGE"
node tools/fix-strictblock.mjs --built "$STAGE" --snapshot "$UBO/dist/build/mv3-data"

# 5. Hybrid transform.
INFO="$(node -e '
const lock = require("./upstream.lock.json"), lists = require("./lists.lock.json");
const fs = require("fs");
console.log(JSON.stringify({
  upstreamCommit: lock.repos["gorhill/uBlock"].commit,
  listsTag: lists.tag, listsSha256: lists.sha256,
  patches: fs.readdirSync("patches").filter(f => f.endsWith(".patch")).sort(),
  profile: process.argv[1],
  excludedLists: process.argv[1] === "release" ? Object.keys(require("./licenses/release-excluded.json").exclude) : [],
}))' "$PROFILE")"
mkdir -p dist
node tools/transform-hybrid.mjs --in "$STAGE" --out "$OUTDIR" --info "$INFO"

# 6. Deterministic ZIP: sorted entries, fixed timestamps, no extra fields.
ZIP="$ROOT/dist/hybrid-chromium$SUFFIX-$VERSION.zip"
rm -f "$ZIP"
# Normalise permissions too: the ZIP records them, and umask differs between machines.
find "$OUTDIR" -type d -exec chmod 755 {} +
find "$OUTDIR" -type f -exec chmod 644 {} +
find "$OUTDIR" -exec touch -h -d '2026-01-01T00:00:00Z' {} +
( cd "$OUTDIR" && find . -type f | LC_ALL=C sort | TZ=UTC zip -q -X -@ "$ZIP" )
( cd dist && sha256sum "hybrid-chromium$SUFFIX-$VERSION.zip" | tee "hybrid-chromium$SUFFIX-$VERSION.zip.sha256" )
echo "content-tree-sha256: $(bash tools/tree-hash.sh "$OUTDIR")"
zip -v | sed -n 2p

# Leave the upstream checkout pristine again.
# Study (D47): the kit for a rebuild with Node alone, while the upstream tree is
# still as the build used it.
if [ -n "${UBH_KIT_DIR:-}" ]; then
  node tools/make-kit.mjs --kit "$UBH_KIT_DIR" --built "$OUTDIR" --info "$INFO" --version "$VERSION"
fi
git -C "$UBO" checkout -q -- .
