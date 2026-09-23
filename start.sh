#!/usr/bin/env bash
set -euo pipefail

SERVICE="toggl-web.service"
PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"

if systemctl --user cat "$SERVICE" >/dev/null 2>&1; then
    systemctl --user start "$SERVICE"
    echo "Started $SERVICE"
    exit 0
fi

if [[ -f "$PROJECT_DIR/server.pid" ]] && kill -0 "$(cat "$PROJECT_DIR/server.pid")" 2>/dev/null; then
    echo "Already running"
    exit 0
fi

cd "$PROJECT_DIR"
nohup node server.mjs >server.log 2>&1 &
echo "$!" >server.pid
echo "Started (PID: $!)"
