#!/bin/sh
set -eu

alembic upgrade head

python -m app.mcp_server &
MCP_PID=$!

cleanup() {
  kill "$MCP_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

uvicorn app.main:app --host 0.0.0.0 --port 8000
