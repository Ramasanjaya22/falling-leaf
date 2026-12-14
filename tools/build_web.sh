#!/usr/bin/env bash
# Build the Three.js web version into build/web and print what a visitor downloads.
# Needs Node and npm. Game assets are already in web/assets (tools/bake_web.sh remakes them).
#   tools/build_web.sh
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
web=$root/web
out=$root/build/web
rm -rf "$out"
mkdir -p "$out/assets/audio" "$root/build"
touch "$root/build/.gdignore"
[ -d "$web/node_modules" ] || npm --prefix "$web" ci --no-audit --no-fund >/dev/null

gzip -9nc "$web/assets/mesh.bin" >"$out/assets/mesh.dat"   # gzipped here: not every host compresses it
cp "$web/assets/leaf.webp" "$web/assets/font.woff2" "$out/assets/"
cp "$web/assets/audio/"*.m4a "$out/assets/audio/"
cp "$web/index.html" "$out/"
size() { stat -c %s "$out/assets/$1"; }
"$web/node_modules/.bin/esbuild" "$web/src/main.js" --bundle --format=esm --minify --target=es2022 --log-level=warning \
  --define:SIZES="{\"mesh\":$(size mesh.dat),\"leaf\":$(size leaf.webp),\"font\":$(size font.woff2)}" \
  --legal-comments=eof --outfile="$out/game.js"

# transferred: text is sent gzipped by the usual static hosts, the rest is already compressed
printf '%-24s %10s %12s\n' file raw transferred
raw=0 sent=0
while IFS= read -r file; do
  r=$(stat -c %s "$out/$file")
  case $file in *.html | *.js) t=$(gzip -9c "$out/$file" | wc -c) ;; *) t=$r ;; esac
  printf '%-24s %10d %12d\n' "$file" "$r" "$t"
  raw=$((raw + r)) sent=$((sent + t))
done < <(cd "$out" && find . -type f | sed 's|^\./||' | sort)
printf '%-24s %10d %12d\n' total "$raw" "$sent"
