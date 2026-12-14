#!/usr/bin/env bash
# Dump chosen frames of the bot replay as PNG: tools/shot.sh [frames, default "60,150,2700,end"]
set -euo pipefail
export DAUN_SHOTS=${1:-60,150,2700,end}
exec "$(dirname "$0")/run.sh"
