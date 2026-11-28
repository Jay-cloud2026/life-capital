#!/bin/sh
set -eu
cd "$(dirname "$0")/.."

# This machine initially had no Node.js. Keep the fallback local to this script.
# Standard installations of Node/npm remain usable without editing the shell profile.
TOOLS="$HOME/.local/share/life-capital-tools"
if ! command -v node >/dev/null 2>&1 && [ -x "$TOOLS/node-v22.23.5-darwin-arm64/bin/node" ]; then
  PATH="$TOOLS/node-v22.23.5-darwin-arm64/bin:$PATH"
fi
if [ -x "$TOOLS/npm/bin/npm" ]; then
  PATH="$TOOLS/npm/bin:$PATH"
fi
export PATH
if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "Node.js 22.12 이상과 npm을 설치한 뒤 다시 실행해 주세요."
  exit 1
fi
exec npm run dev -- "$@"
