#!/usr/bin/env bash
set -euo pipefail

cd /app/backend

python /app/docker/bootstrap_db.py

uvicorn main:app --host 127.0.0.1 --port 8000 --workers 1 --env-file /app/backend/.env &
BACKEND_PID=$!

NGINX_PID=""
cleanup() { kill "$BACKEND_PID" $NGINX_PID 2>/dev/null || true; }
trap cleanup EXIT

# Only serve once the backend answers, so /api never returns 502 during startup.
# Give up after ~120s (or if uvicorn dies) so the restart policy takes over instead of idling.
healthy=0
for _ in $(seq 1 120); do
    if ! kill -0 "$BACKEND_PID" 2>/dev/null; then
        echo "backend exited before becoming healthy" >&2
        exit 1
    fi
    if python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=2)" 2>/dev/null; then
        healthy=1
        break
    fi
    sleep 1
done
if [ "$healthy" -ne 1 ]; then
    echo "backend did not become healthy within 120s" >&2
    exit 1
fi

nginx -g 'daemon off;' &
NGINX_PID=$!

# If either process dies the container exits so the restart policy brings both back.
wait -n "$BACKEND_PID" "$NGINX_PID"
exit 1
