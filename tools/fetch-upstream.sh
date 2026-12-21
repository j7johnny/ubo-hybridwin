#!/usr/bin/env bash
# Fetch upstream sources at the exact commits recorded in upstream.lock.json.
# Writes only under .work/upstream/. Needs git and node on PATH.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/.work/upstream"
mkdir -p "$DEST"
node -e '
const lock = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
for (const [name, r] of Object.entries(lock.repos)) {
  if (r.fetch === false) continue;
  console.log([name.split("/")[1], r.url, r.commit].join(" "));
}' "$ROOT/upstream.lock.json" | while read -r dir url commit; do
  target="$DEST/$dir"
  if [ "$(git -C "$target" rev-parse HEAD 2>/dev/null || true)" = "$commit" ]; then
    echo "ok      $dir @ $commit"
    continue
  fi
  rm -rf "$target"
  mkdir -p "$target"
  git -C "$target" init -q
  # Keep upstream bytes identical on every OS (Windows runners default to CRLF).
  git -C "$target" config core.autocrlf false
  git -C "$target" config core.eol lf
  git -C "$target" remote add origin "$url"
  GIT_LFS_SKIP_SMUDGE=1 git -C "$target" fetch -q --depth 1 origin "$commit"
  git -C "$target" checkout -q FETCH_HEAD
  actual="$(git -C "$target" rev-parse HEAD)"
  [ "$actual" = "$commit" ] || { echo "commit mismatch for $dir: $actual" >&2; exit 1; }
  echo "fetched $dir @ $commit"
done
