#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PY="$ROOT/.venv-app/bin/python"
if [ ! -x "$PY" ]; then
  PY="python3"
fi

# Generate a per-launch token shared between backend and Vite dev session
TOKEN="$(openssl rand -hex 24)"
export CLAUS_API_TOKEN="$TOKEN"
export VITE_CLAUS_API_TOKEN="$TOKEN"
export CLAUS_PORT="${CLAUS_PORT:-8765}"

echo "Starting Claus AI FastAPI backend on http://127.0.0.1:$CLAUS_PORT ..."
"$PY" "$ROOT/scripts/run_backend.py" &
BACKEND_PID=$!

cleanup() {
  echo "Stopping backend (PID $BACKEND_PID)..."
  kill "$BACKEND_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

# Wait briefly for loopback readiness
for _ in $(seq 1 30); do
  if curl -sf "http://127.0.0.1:$CLAUS_PORT/api/health" >/dev/null 2>&1; then
    break
  fi
  sleep 0.2
done

echo "Starting Vite frontend on http://127.0.0.1:5173/?token=<session-token> ..."
echo "Open: http://127.0.0.1:5173/?token=$TOKEN"
cd "$ROOT/frontend" && npm run dev
