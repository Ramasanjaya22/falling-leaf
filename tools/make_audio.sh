#!/usr/bin/env bash
# Build assets/audio from Salamander Grand Piano V3 samples (Alexander Holm, CC-BY 3.0).
# Usage: tools/make_audio.sh <folder with C2.flac Fs2.flac A2.flac C3.flac ... (velocity layer 6)>
# The samples are in github.com/sfzinstruments/SalamanderGrandPiano/Samples as <note>v6.flac.
set -euo pipefail
src=$1
out=$(cd "$(dirname "$0")/.." && pwd)/assets/audio
mkdir -p "$out"
ff() { ffmpeg -hide_banner -loglevel error -y "$@"; }

# single notes for catching, returning and the ending
for n in C3 Ds3 Fs3 A3 C4 Ds4 Fs4 A4 C5 Ds5 Fs5 A5; do
  ff -i "$src/$n.flac" -af "atrim=0:4.5,afade=t=out:st=2.5:d=2" -c:a libvorbis -q:a 4 "$out/$n.ogg"
done

# background: four slow 8 s bars (C, Am, F, G), a few notes each
# note  semitones-from-sample  start-second  volume
score="
C2 0 0.0 0.9    C3 0 1.6 0.5    Ds4 1 3.0 0.55   Fs4 1 4.6 0.45   C5 0 6.2 0.3
A2 0 8.0 0.8    C3 0 9.6 0.45   C4 0 11.0 0.55   Ds4 1 12.8 0.4   A4 0 14.4 0.3
Fs2 -1 16.0 0.8 C3 0 17.6 0.45  A3 0 19.0 0.5    Ds4 1 20.4 0.45  Ds4 -1 22.6 0.4
Fs2 1 24.0 0.8  Ds3 -1 25.6 0.45 Ds4 -1 27.0 0.5 Fs4 1 29.0 0.35
"
read -ra s <<<"$(echo $score)"
inputs=() graph="" mix="" k=0
for ((i = 0; i < ${#s[@]}; i += 4)); do
  inputs+=(-i "$src/${s[i]}.flac")
  ms=$(awk "BEGIN { printf \"%d\", ${s[i+2]} * 1000 }")
  ratio=$(awk "BEGIN { printf \"%.6f\", 2 ^ (${s[i+1]} / 12) }")
  graph+="[$k:a]atrim=0:8,afade=t=out:st=5:d=3,asetrate=48000*$ratio,aresample=48000,volume=${s[i+3]},adelay=$ms:all=1[n$k];"
  mix+="[n$k]"
  k=$((k + 1))
done
tmp=$(mktemp --suffix=.wav)
ff "${inputs[@]}" -filter_complex "$graph${mix}amix=inputs=$k:normalize=0:duration=longest,apad,atrim=0:40" -c:a pcm_f32le "$tmp"
# fold the tail that rings past 32 s back onto the start, so the loop has no seam
ff -i "$tmp" -filter_complex "[0]atrim=0:32[a];[0]atrim=32:40,asetpts=PTS-STARTPTS[b];[a][b]amix=inputs=2:normalize=0:duration=first" \
  -c:a libvorbis -q:a 4 "$out/bgm.ogg"
rm "$tmp"
