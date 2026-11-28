#!/bin/sh
# Stop and uninstall the LaunchAgent, including login startup.
set -eu
LABEL=com.toggl-web.menu-bar
DOMAIN="gui/$(id -u)"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
if launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1; then
  launchctl bootout "$DOMAIN/$LABEL"
fi
rm -f "$PLIST"
echo 'Toggl menu bar stopped; login startup removed.'
