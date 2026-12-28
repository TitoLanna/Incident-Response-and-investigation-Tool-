#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mobile="$PWD"
python_bin="${CASEFILE_TEST_PYTHON:-python}"
tmp="$(mktemp -d)"; mkdir -p "$tmp/evidence"
bp= p1= p2=
cleanup(){ for p in "$bp" "$p1" "$p2"; do [ -z "$p" ] || kill "$p" 2>/dev/null || true; done; wait "$bp" "$p1" "$p2" 2>/dev/null || true; rm -rf "$tmp"; }
trap cleanup EXIT
"$python_bin" - <<'PY'
import socket
for port in (8000,8081,8082):
    with socket.socket() as s:s.bind(('127.0.0.1',port))
PY
# No customer API URL or data can be used by this test.
if [ "${CASEFILE_SKIP_EXPORT:-}" != yes ]; then
  env -u EXPO_PUBLIC_CASEFILE_API_URL CI=1 npx expo export --platform web --output-dir dist-demo
  EXPO_PUBLIC_CASEFILE_API_URL=/api CI=1 npx expo export --platform web --output-dir dist-api
fi
cd ../backend
env CASEFILE_DATABASE_URL="sqlite:///$tmp/smoke.db" CASEFILE_SEED_DEMO_DATA=true CASEFILE_EVIDENCE_DIR="$tmp/evidence" CASEFILE_ANTHROPIC_API_KEY='' "$python_bin" -m uvicorn app.main:app --host 127.0.0.1 --port 8000 >"$tmp/api.log" 2>&1 &
bp=$!
cd "$mobile"
node tests/preview-server.mjs 8081 dist-demo >"$tmp/demo.log" 2>&1 & p1=$!
node tests/preview-server.mjs 8082 dist-api api >"$tmp/app.log" 2>&1 & p2=$!
for _ in {1..30}; do
 if ! kill -0 "$bp" "$p1" "$p2" 2>/dev/null; then cat "$tmp/api.log" "$tmp/demo.log" "$tmp/app.log"; exit 1; fi
 if curl -fs http://127.0.0.1:8000/api/health >/dev/null && curl -fs http://127.0.0.1:8081/ >/dev/null && curl -fs http://127.0.0.1:8082/api/health >/dev/null; then
  CASEFILE_DISPOSABLE_SMOKE=yes node tests/mobile.smoke.mjs; exit
 fi
 sleep 1
done
cat "$tmp/api.log" "$tmp/demo.log" "$tmp/app.log"
exit 1
