#!/bin/sh
# Install/update the per-user LaunchAgent and start it in the login session.
set -eu
cd "$(dirname "$0")"
PROJECT_DIR=$(pwd -P)
LABEL=com.toggl-web.menu-bar
DOMAIN="gui/$(id -u)"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
NODE_BIN=$(command -v node) || { echo 'Node.js is required.' >&2; exit 1; }
[ "$(uname -s)" = Darwin ] || { echo 'macOS is required.' >&2; exit 1; }
[ -f config.yml ] || { echo 'Create config.yml first.' >&2; exit 1; }
/usr/bin/xcrun --find swiftc >/dev/null 2>&1 || { echo 'Install Xcode Command Line Tools first (xcode-select --install).' >&2; exit 1; }
TEMP_PLIST=$(mktemp)
trap 'rm -f "$TEMP_PLIST"' EXIT
"$NODE_BIN" --input-type=module - "$PROJECT_DIR" "$NODE_BIN" "$LABEL" > "$TEMP_PLIST" <<'JS'
const [, , dir, node, label] = process.argv;
console.log(JSON.stringify({
  Label: label,
  ProgramArguments: [node, `${dir}/menu_bar.mjs`],
  WorkingDirectory: dir,
  LimitLoadToSessionType: 'Aqua',
  RunAtLoad: true,
  KeepAlive: { SuccessfulExit: false },
  ThrottleInterval: 30,
  StandardOutPath: `${dir}/menu_bar.log`,
  StandardErrorPath: `${dir}/menu_bar.log`,
}));
JS
plutil -convert xml1 "$TEMP_PLIST"
plutil -lint "$TEMP_PLIST"
# Migrate the old nohup process only when its command matches this application.
if [ -f menu_bar.pid ]; then
  OLD_PID=$(cat menu_bar.pid)
  case "$OLD_PID" in
    ''|*[!0-9]*) ;;
    *) case "$(ps -p "$OLD_PID" -o command= 2>/dev/null || true)" in
      *menu_bar.mjs*|toggl-menu-bar*) kill "$OLD_PID" 2>/dev/null || true ;;
    esac ;;
  esac
  rm -f menu_bar.pid
fi
mkdir -p "$(dirname "$PLIST")"
if launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1; then
  launchctl bootout "$DOMAIN/$LABEL"
fi
install -m 644 "$TEMP_PLIST" "$PLIST"
launchctl enable "$DOMAIN/$LABEL"
# bootout completion can lag behind its successful return.
ATTEMPT=0
until launchctl bootstrap "$DOMAIN" "$PLIST"; do
  ATTEMPT=$((ATTEMPT + 1))
  [ "$ATTEMPT" -lt 3 ] || { echo 'Menu service bootstrap failed; inspect launchctl status.' >&2; exit 1; }
  sleep 1
done
echo "Toggl menu bar installed and started; starts automatically at login."
echo "Log: $PROJECT_DIR/menu_bar.log"
