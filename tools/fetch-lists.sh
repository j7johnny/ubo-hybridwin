#!/usr/bin/env bash
# Download the filter list snapshot recorded in lists.lock.json, verify its
# SHA-256 and unpack it as the upstream build's list cache.
# Writes only under .work/. Needs curl, tar, sha256sum, node.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
URL="$(node -p 'require("./lists.lock.json").url')"
SHA="$(node -p 'require("./lists.lock.json").sha256')"
mkdir -p .work/lists
F=.work/lists/list-snapshot.tar.gz
if ! echo "$SHA  $F" | sha256sum -c - >/dev/null 2>&1; then
  curl -sSfL -o "$F" "$URL"
  echo "$SHA  $F" | sha256sum -c -
fi
DEST="${1:-.work/upstream/uBlock/dist/build/mv3-data}"
rm -rf "$DEST"
mkdir -p "$DEST"
tar -xzf "$F" -C "$DEST"
echo "lists: $(find "$DEST" -type f | wc -l) files -> $DEST"
