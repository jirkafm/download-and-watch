#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"
CONFIG_FILE="${CONFIG_PATH:-$SCRIPT_DIR/config.json}"

if ! command -v node >/dev/null 2>&1; then
  echo "Error: node is not installed or not in PATH." >&2
  exit 1
fi

if [[ ! -f "$CONFIG_FILE" ]]; then
  echo "Error: config file is missing at $CONFIG_FILE. Copy config.example.json to config.json first." >&2
  exit 1
fi

mkdir -p "$SCRIPT_DIR/videos" "$SCRIPT_DIR/captions" "$SCRIPT_DIR/data"

echo "Starting download-and-watch from $SCRIPT_DIR using $CONFIG_FILE"
exec env CONFIG_PATH="$CONFIG_FILE" node "$SCRIPT_DIR/server.js"
