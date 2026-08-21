#!/bin/sh
# Start the Toggl menu-bar timer in the background.
if [ -f menu_bar.pid ] && kill -0 "$(cat menu_bar.pid)" 2>/dev/null; then
  echo "Toggl menu-bar timer already running (pid $(cat menu_bar.pid))"
  exit 0
fi
cd "$(dirname "$0")"
nohup node menu_bar.mjs > menu_bar.log 2>&1 &
echo $! > menu_bar.pid
echo "Toggl menu-bar timer started (pid $!)"
