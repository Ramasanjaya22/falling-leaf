#!/usr/bin/env bash
# Export the game with Godot's official release template: the lightest way to run it.
#   tools/build_desktop.sh && build/falling-leaf
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
godot=${GODOT:-$HOME/.local/bin/godot}
version=$("$godot" --version | cut -d. -f1-3)   # e.g. 4.8.stable
templates=${XDG_DATA_HOME:-$HOME/.local/share}/godot/export_templates/$version
if [ ! -f "$templates/linux_release.x86_64" ]; then
  echo "Missing linux_release.x86_64 in $templates (see README, \"Lighter build\")." >&2
  exit 1
fi
mkdir -p "$root/build/linux" "$root/out"
# keep Godot from importing build output and replay frames as game assets
touch "$root/build/.gdignore" "$root/out/.gdignore"
"$godot" --headless --path "$root" --import >/dev/null
"$godot" --headless --path "$root" --export-release Linux "$root/build/linux/falling-leaf.x86_64" >/dev/null
cat >"$root/build/falling-leaf" <<'RUN'
#!/bin/sh
# one malloc arena pair instead of dozens: about 1 GB less reserved (virtual) memory
MALLOC_ARENA_MAX=2 exec "$(dirname "$(readlink -f "$0")")/linux/falling-leaf.x86_64" "$@"
RUN
chmod +x "$root/build/falling-leaf"
echo "built: $root/build/falling-leaf"
