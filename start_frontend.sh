#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
npm run build:web
exec python3 -m http.server 5173 --bind 127.0.0.1 --protocol HTTP/1.1 --directory dist/web
