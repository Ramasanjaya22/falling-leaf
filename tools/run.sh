#!/usr/bin/env bash
# Replay a round with scripted input inside a private virtual Wayland compositor (nothing appears
# on screen). Settings come from the environment, see README.md.
#   tools/run.sh [extra godot args]
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
godot=${GODOT:-$HOME/.local/bin/godot}
export DAUN_SEED=${DAUN_SEED:-1} DAUN_POINTER=${DAUN_POINTER:-bot} DAUN_QUIT=${DAUN_QUIT:-6200}
export DAUN_EVENTS=${DAUN_EVENTS-90:play}
export DAUN_OUT=${DAUN_OUT:-$root/out}
mkdir -p "$DAUN_OUT"
touch "$DAUN_OUT/.gdignore"
[ -d "$root/.godot/imported" ] || "$godot" --headless --path "$root" --import >/dev/null 2>&1

# REALTIME=1 keeps the 60 FPS cap (for load measurements); otherwise run as fast as possible.
timing="--fixed-fps 60"
[ "${REALTIME:-0}" = 1 ] && timing=""
# MOVIE=1 also records video and sound to $DAUN_OUT/movie.avi (large; used to measure loudness).
[ "${MOVIE:-0}" = 1 ] && timing="--fixed-fps 60 --write-movie $(printf %q "$DAUN_OUT/movie.avi")"
log="$DAUN_OUT/run.log"
inner="$DAUN_OUT/inner.sh"
printf '#!/bin/sh\nexec %q --path %q --audio-driver Dummy %s %s >%q 2>&1\n' \
  "$godot" "$root" "$timing" "$*" "$log" >"$inner"
chmod +x "$inner"
timeout 300 kwin_wayland --virtual --no-lockscreen --width 1600 --height 960 \
  --socket "daun-replay-$$" --exit-with-session "$inner" >"$DAUN_OUT/kwin.log" 2>&1 || true
cat "$log"
grep -q "^perf:" "$log"
