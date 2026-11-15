#!/usr/bin/env bash
# Single source of truth: engine/public/css/tokens.css. Run with --check in CI to fail on drift.
set -euo pipefail
SRC="$(dirname "$0")/../../engine/public/css/tokens.css"
DST="$(dirname "$0")/../frontend/app/tokens.css"
if [ "${1:-}" = "--check" ]; then cmp -s "$SRC" "$DST" || { echo "tokens.css drifted: run hub/scripts/sync-tokens.sh"; exit 1; }; else cp "$SRC" "$DST"; fi
