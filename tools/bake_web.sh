#!/usr/bin/env bash
# Regenerate web/assets from the Godot project (only needed when the game's assets or cut change).
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
godot=${GODOT:-$HOME/.local/bin/godot}
out=$root/web/assets
mkdir -p "$out/audio"
"$godot" --headless --path "$root" --import >/dev/null
"$godot" --headless --path "$root" --audio-driver Dummy --script res://tools/bake_web.gd

ff() { ffmpeg -hide_banner -loglevel error -y "$@"; }
for n in C3 Ds3 Fs3 A3 C4 Ds4 Fs4 A4 C5 Ds5 Fs5 A5; do
  ff -i "$root/assets/audio/$n.ogg" -c:a aac -b:a 80k -movflags +faststart "$out/audio/$n.m4a"
done
# The loop is 32 s. One second of wrap-around on both sides lets the page loop inside the file, so a
# decoder's few milliseconds of padding cannot put a gap in it.
ff -stream_loop 2 -i "$root/assets/audio/bgm.ogg" -af "atrim=31:65,asetpts=PTS-STARTPTS" -c:a aac -b:a 80k -movflags +faststart "$out/audio/bgm.m4a"
du -b "$out"/* "$out"/audio/*
