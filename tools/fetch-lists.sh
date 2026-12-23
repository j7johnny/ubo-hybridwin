#!/usr/bin/env bash
# Download the raw filter list snapshot recorded in lists.lock.json, verify its
# SHA-256 and unpack it to .work/lists/raw. Writes only under .work/.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
URL="$(node -p 'require("./lists.lock.json").url')"
SHA="$(node -p 'require("./lists.lock.json").sha256')"
mkdir -p .work/lists
F=".work/lists/$(node -p 'require("./lists.lock.json").tag').tar.gz"
if ! echo "$SHA  $F" | sha256sum -c - >/dev/null 2>&1; then
  curl -sSfL -o "$F" "$URL"
  echo "$SHA  $F" | sha256sum -c -
fi
rm -rf .work/lists/raw
mkdir -p .work/lists/raw
tar -xzf "$F" -C .work/lists/raw
echo "lists: $(find .work/lists/raw/files -type f | wc -l) raw files -> .work/lists/raw"
