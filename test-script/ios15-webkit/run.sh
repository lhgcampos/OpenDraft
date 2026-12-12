#!/usr/bin/env bash
# Smoke-test the current browser build in the WebKit generation shipped with
# Safari 15. Results and screenshots are written to test-script/output/ios15.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PW_VERSION="${PW_VERSION:-1.15.0}"
IMAGE="mcr.microsoft.com/playwright:v${PW_VERSION}-focal"
OUT="$ROOT/test-script/output/ios15"
DIST="$ROOT/dist/web"

command -v docker >/dev/null || { echo "Docker is required" >&2; exit 2; }
mkdir -p "$OUT"
(cd "$ROOT" && npm run build:web)

run_check() {
  local label="$1" dist="$2" strip="${3:-0}"
  echo "==> [$label] loading in WebKit (Playwright $PW_VERSION)"
  docker run --rm --platform linux/amd64 --ipc=host \
    -v "$ROOT/test-script/ios15-webkit:/check:ro" \
    -v "$dist:/dist:ro" \
    -v "$OUT:/out" \
    -e PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    -e STRIP_BUILTINS="$strip" \
    "$IMAGE" bash -lc "
      set -e
      mkdir -p /tmp/pw && cd /tmp/pw
      npm init -y >/dev/null 2>&1
      npm i --silent --no-audit --no-fund playwright-core@$PW_VERSION >/dev/null 2>&1
      cp /check/check.js . && node check.js /dist $label /out
    " | tee "$OUT/$label.json"
  return "${PIPESTATUS[0]}"
}

run_check browser "$DIST"
# Check that the startup polyfills also work with the missing Safari 15.0 APIs.
run_check browser-ios15.0 "$DIST" 1
