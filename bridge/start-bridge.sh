#!/usr/bin/env sh
# Jalankan bridge dari folder mana pun.
set -eu
DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec python3 "$DIR/bridge.py" "$@"
