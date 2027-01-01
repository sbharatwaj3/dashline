#!/bin/sh
# Installs Dashline and the "dashline" command on Mac or Linux.
set -e
cd "$(dirname "$0")"
command -v node >/dev/null 2>&1 || { echo "Dashline needs Node 22.12 or newer. Get it from https://nodejs.org"; exit 1; }
npm install --include=dev --no-audit --no-fund
npm run build
if npm install -g . ; then :; else
  echo ""
  echo "npm was not allowed to add a global command. Try: sudo npm install -g ."
  echo "Or play without it: node bin/dashline.mjs"
  exit 1
fi
echo ""
echo "Done. Type: dashline"
