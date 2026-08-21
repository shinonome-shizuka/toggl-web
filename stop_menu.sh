#!/bin/sh
# Stop the Toggl menu-bar timer.
if [ -f menu_bar.pid ] && kill -0 "$(cat menu_bar.pid)" 2>/dev/null; then
  kill "$(cat menu_bar.pid)"
  rm -f menu_bar.pid
  echo "Toggl menu-bar timer stopped"
else
  echo "Toggl menu-bar timer not running"
fi
