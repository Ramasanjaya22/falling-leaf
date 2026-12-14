#!/usr/bin/env bash
# Serve the web build on this computer: tools/serve.sh [port, default 8060] [folder, default build/web]
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
dir=${2:-$root/build/web}
[ -f "$dir/index.html" ] || { echo "No build in $dir: run tools/build_web.sh first." >&2; exit 1; }
mkdir -p "$root/build"
touch "$root/build/.gdignore"
rustc --edition 2021 -O -o "$root/build/serve" "$root/tools/serve.rs"
exec "$root/build/serve" "$dir" "${1:-8060}"
