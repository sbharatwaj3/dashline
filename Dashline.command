#!/bin/sh
# Double-click to play Dashline on a Mac.
cd "$(dirname "$0")" || exit 1
PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
command -v node >/dev/null 2>&1 || { echo "Dashline needs Node 22.12 or newer. Get it from https://nodejs.org"; read -r _; exit 1; }
exec node bin/dashline.mjs
