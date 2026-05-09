#!/usr/bin/env bash
# Retry wrapper: macOS DMG tooling sometimes fails unmount if Finder/Spotlight briefly
# stalls the ephemeral volume (-infamous "couldn't unmount ... Resource busy").
set -eo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if ! command -v pnpm >/dev/null 2>&1; then
  echo "pnpm not found in PATH" >&2
  exit 1
fi

echo "== Cargo release binary + frontend (no installers yet)"
pnpm exec tauri build --no-bundle

echo "== DMG bundles (retry up to 6×, 22s backoff)"
for attempt in 1 2 3 4 5 6; do
  echo "--- attempt ${attempt}"
  if pnpm exec tauri bundle --ci -b dmg; then
    echo "DMG succeeded"
    exit 0
  fi
  sleep 22
done

echo "DMG packaging failed after retries. Close Finder previews of ~/Desktop, retry, or reopen shell." >&2
exit 1
