#!/usr/bin/env bash
set -euo pipefail

SERVICE="toggl-web.service"
PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"

if systemctl --user cat "$SERVICE" >/dev/null 2>&1; then
    systemctl --user stop "$SERVICE"
    echo "Stopped $SERVICE"
    exit 0
fi

PID_FILE="$PROJECT_DIR/server.pid"
if [[ -f "$PID_FILE" ]] && kill "$(cat "$PID_FILE")" 2>/dev/null; then
    rm -f "$PID_FILE"
    echo "Stopped"
else
    rm -f "$PID_FILE"
    echo "Not running"
fi
