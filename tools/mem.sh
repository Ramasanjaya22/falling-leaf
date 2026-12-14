#!/usr/bin/env bash
# Memory and CPU of the game in a private virtual Wayland compositor (nothing appears on screen).
# The bot starts a round after 15 s; samples are taken on the menu (12 s) and in the round (45 s).
#   tools/mem.sh [command and arguments, default: godot --path <this project>]
# RSS and virtual size are in MB from /proc, GPU memory from the driver's fdinfo, CPU in percent of
# one core. Only the process started here is read and stopped.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
godot=${GODOT:-$HOME/.local/bin/godot}
[ $# -gt 0 ] || set -- "$godot" --path "$root"
tmp=$(mktemp -d)
export DAUN_SEED=1 DAUN_POINTER=bot DAUN_EVENTS=${DAUN_EVENTS-1:mute,900:play}   # muted: nothing is heard, the audio driver is still loaded
printf '#!/bin/sh\necho $$ >%q\nexec %s >%q 2>&1\n' "$tmp/pid" "$(printf '%q ' "$@")" "$tmp/log" >"$tmp/inner.sh"
chmod +x "$tmp/inner.sh"
kwin_wayland --virtual --no-lockscreen --width 1600 --height 960 --socket "leaf-mem-$$" \
  --exit-with-session "$tmp/inner.sh" >"$tmp/kwin.log" 2>&1 &
compositor=$!
trap 'kill "$(cat "$tmp/pid" 2>/dev/null)" 2>/dev/null || true; wait $compositor 2>/dev/null || true; rm -rf "$tmp"' EXIT
for _ in $(seq 100); do [ -s "$tmp/pid" ] && break; read -r -t 0.1 <> <(:) || true; done
pid=$(cat "$tmp/pid")
wait_s() { read -r -t "$1" <> <(:) || true; }
ticks() { awk '{sub(/.*\) /, ""); print $12 + $13}' "/proc/$pid/stat"; }
sample() {
  local vm vram gtt
  vm=$(awk '/^(VmSize|VmRSS|RssAnon|RssFile):/ { printf "%s=%.0f ", substr($1, 1, length($1) - 1), $2 / 1024 }' "/proc/$pid/status")
  # several descriptors can share one DRM client: count each client once
  read -r vram gtt <<<"$(cat /proc/$pid/fdinfo/* 2>/dev/null | awk '
    /^drm-client-id:/ { id = $2 } /^drm-memory-vram:/ { v[id] = $2 } /^drm-memory-gtt:/ { g[id] = $2 }
    END { for (i in v) a += v[i]; for (i in g) b += g[i]; printf "%.0f %.0f", a / 1024, b / 1024 }')"
  echo "$1: ${vm}VRAM=$vram GTT=$gtt"
}
wait_s 12
sample menu
wait_s 23
before=$(ticks)
wait_s 10
echo "cpu in round: $(( ($(ticks) - before) * 100 / (10 * $(getconf CLK_TCK)) ))%"
sample round
grep -iE '^(error|script error)|OpenGL API|Vulkan [0-9]' "$tmp/log" || true
