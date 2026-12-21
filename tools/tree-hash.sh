#!/usr/bin/env bash
# Print one SHA-256 over the sorted per-file hashes of a directory tree.
# Usage: tools/tree-hash.sh <dir> [exclude-name]
set -euo pipefail
cd "$1"
find . -type f ! -name "${2:-__none__}" -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum | cut -d' ' -f1
