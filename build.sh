#!/bin/sh
set -e
cd "$(dirname "$0")"
if command -v tsc >/dev/null 2>&1; then tsc -p tsconfig.json; fi
if command -v bun >/dev/null 2>&1; then bun build src/main.ts --outfile dist/game.js --target browser --minify >/dev/null; fi
node scripts/assemble-dist.mjs
ls -la dist
