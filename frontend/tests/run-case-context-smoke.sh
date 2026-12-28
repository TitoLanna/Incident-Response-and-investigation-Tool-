#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
repo="$PWD"
python_bin="${CASEFILE_TEST_PYTHON:-python}"
tmp="$(mktemp -d)"
mkdir -p "$tmp/evidence"
bp= fp=
cleanup() {
  [ -z "$bp" ] || kill "$bp" 2>/dev/null || true
  [ -z "$fp" ] || kill "$fp" 2>/dev/null || true
  wait "$bp" "$fp" 2>/dev/null || true
  rm -rf "$tmp"
}
trap cleanup EXIT
# Never run mutations against a listener that already exists.
"$python_bin" - <<'PY'
import socket
for port in (8000, 5173):
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', port))
PY
cd frontend
npm run build
cd "$repo/backend"
env CASEFILE_DATABASE_URL="sqlite:///$tmp/smoke.db" CASEFILE_SEED_DEMO_DATA=false \
  CASEFILE_EVIDENCE_DIR="$tmp/evidence" CASEFILE_ANTHROPIC_API_KEY='' \
  "$python_bin" -m uvicorn app.main:app --host 127.0.0.1 --port 8000 >"$tmp/api.log" 2>&1 &
bp=$!
cd "$repo/frontend"
./node_modules/.bin/vite preview --host 127.0.0.1 --port 5173 --strictPort >"$tmp/ui.log" 2>&1 &
fp=$!
for _ in {1..30}; do
  if ! kill -0 "$bp" "$fp" 2>/dev/null; then cat "$tmp/api.log" "$tmp/ui.log"; exit 1; fi
  if curl -fs http://127.0.0.1:8000/api/health >/dev/null && curl -fs http://127.0.0.1:5173/api/health >/dev/null; then
    if [ "${CASEFILE_HIGH_ZOOM_ONLY:-}" = "yes" ]; then
      CASEFILE_DISPOSABLE_SMOKE=yes node tests/high-zoom.smoke.mjs
      exit
    fi
    CASEFILE_DISPOSABLE_SMOKE=yes node tests/case-context.smoke.mjs
    CASEFILE_DISPOSABLE_SMOKE=yes CASEFILE_SMOKE_EVIDENCE_DIR="$tmp/evidence" node tests/evidence-integrity.smoke.mjs
    CASEFILE_DISPOSABLE_SMOKE=yes node tests/evidence-upload.smoke.mjs
    CASEFILE_DISPOSABLE_SMOKE=yes node tests/high-zoom.smoke.mjs
    exit
  fi
  sleep 1
done
cat "$tmp/api.log" "$tmp/ui.log"
exit 1
