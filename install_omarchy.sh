#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"
EXPECTED_DIR="$HOME/Projects/toggl-web"
PLUGIN_DIR="$HOME/.config/omarchy/plugins/shinonome.toggl-clock"
UNIT_DIR="$HOME/.config/systemd/user"

if [[ "$PROJECT_DIR" != "$EXPECTED_DIR" ]]; then
    echo "Install this repository at $EXPECTED_DIR first." >&2
    exit 1
fi

cd "$PROJECT_DIR"
npm install

install -d "$PLUGIN_DIR" "$UNIT_DIR"
install -m 0644 "$PROJECT_DIR/omarchy-plugin/manifest.json" "$PLUGIN_DIR/manifest.json"
install -m 0644 "$PROJECT_DIR/omarchy-plugin/BarWidget.qml" "$PLUGIN_DIR/BarWidget.qml"
install -m 0644 "$PROJECT_DIR/systemd/toggl-web.service" "$UNIT_DIR/toggl-web.service"

systemctl --user daemon-reload
systemctl --user enable --now toggl-web.service

echo "Installed shinonome.toggl-clock and started toggl-web.service."
echo "Create $PROJECT_DIR/config.yml from config.yml.example to connect Toggl."
echo "Add shinonome.toggl-clock to ~/.config/omarchy/shell.json if it is not already in the bar."
