# Toggl Clock (web)

Fliqlo-style web widget for Toggl. Three feature branches, all built on the same Node proxy that keeps the Toggl token server-side.

主要用来追踪显示OpenTicky的当前计时器。

## Branches

| Branch | Adds |
|---|---|
| `master` | Base widget. Fliqlo flip-clock display, theme switcher, mobile rotation button (90°), tap-to-toggle status. |
| `feat/image-mode` | **Image mode.** Server-side canvas rendering, JPEG upload to a device display (e-ink panel, etc.) at `DEVICE_URL`. |
| `feat/energy-curve` | **Energy curve.** Tracks predicted mental energy per Toggl session, decays over time, learns per-project decay rate, supports calibration, rest recovery, and optional Web Bluetooth heart-rate input. |

The branches are independent — `feat/image-mode` and `feat/energy-curve` each layer on top of `master`. They don't share image-mode ↔ energy-curve wiring, so pick one (or merge manually).

## Files (master + image-mode + energy-curve)

- `server.mjs` — Node proxy. Serves `public/`, forwards Toggl API calls with server-side Basic auth. **Image-mode endpoints:** `GET /api/current`, `POST /api/image-upload`, plus the auto-upload loop that renders + pushes a frame to `DEVICE_URL` every second while a timer runs. **Energy-curve endpoints:** `POST /api/energy/{start,calibrate,rest,stop,curve}`, `GET /api/energy/series/:id`, `GET /api/energy/decay?project_id=…`.
- `renderer.mjs` — server-side canvas renderer (`@napi-rs/canvas`) used by image-mode. Draws the current timer to a 142×428 JPEG. Registers macOS fonts by absolute path — adjust `GlobalFonts.registerFromPath(...)` for other machines.
- `public/index.html`, `public/style.css`, `public/app.js` — the browser page. Also renders to canvas client-side and can upload frames. Energy-curve adds an `energy-section` UI: live energy value, heartbeat canvas, calibrate input, small/large rest buttons, optional HR connect.
- `data/energy-curve.json` — server-side store (energy branch). Holds `default_decay_rate`, per-project `decay_rate`, calibration history, and per-session events. Created on first write.
- `data/active-sessions.json` — server-side store (energy branch). Tracks currently-running sessions across restarts so the curve can resume.
- `start.sh` / `stop.sh` — background start/stop via `server.pid` + `server.log`.

- `menu_bar.mjs` — native macOS menu-bar timer using `tray-hook`. Reads `config.yml` directly and shows the current Toggl elapsed time in the system tray (macOS text title), plus description/project in the dropdown.
- `start_menu.sh` / `stop_menu.sh` — background start/stop for the menu-bar timer via `menu_bar.pid` + `menu_bar.log`.

Requires `npm install` for `@napi-rs/canvas` (used by `renderer.mjs`) and `tray-hook` (used by `menu_bar.mjs`).

## Commit Style

- verb(scope): what
- fix(games): remove great job

## Deploy Guide

- Deploy to `Dogyun` Server, Search info with `mempalace` will know everything.

## Configure (server-side only)

The browser never sees the token. Pick **one**:

### Option A — environment variables (recommended)

```bash
# always
TOGGL_URL='ANY_TOGGL_COMPATIABLE_URL' \
TOGGL_TOKEN='api-token-xxxxxxxx' \
node server.mjs

# +image-mode
DEVICE_URL='http://device-ip' \
THEME='npcent-night' \

# +energy-curve: no extra env vars, uses data/energy-curve.json on disk
```

With systemd / pm2, put them in the unit or env file.

### Option B — `config.yml` on the server

Create `config.yml` **on the server itself**, NOT in the repo:

```yaml
api_url: "ANY_TOGGL_COMPATIABLE_URL"
api_token: "api-token-xxxxxxxx"
device_url: "http://device-ip"   # optional, enables image mode
theme: "npcent-night"            # optional, defaults to npcent-night
```

`config.yml.example` is the template. The file is gitignored; the proxy reads it at startup.

> **Config precedence**: ENV is consulted first, but only if **both** `TOGGL_URL` and `TOGGL_TOKEN` are set. If either env var is missing, the proxy falls back to `config.yml`. Running with only one env var + no yml yields `503 server-not-configured`. `DEVICE_URL` and `THEME` fall back to yml (or default `null` / `npcent-night`) when env vars are absent.

## Run

```bash
npm install                     # one-time, for @napi-rs/canvas
node server.mjs                 # http://localhost:8787
PORT=80 node server.mjs         # change port

# or, background with pid/log:
./start.sh                      # → server.log + server.pid
./stop.sh

# Menu-bar timer (macOS only, native tray via tray-hook):
./start_menu.sh                 # → menu_bar.log + menu_bar.pid
./stop_menu.sh
```

Behind nginx, point a vhost at the port and you're done.

## Feature: Layout (master)

- **Row** (landscape, aspect ratio ≥ 8:10): `HH MM SS` all on one line. HH and MM use full-size cards; SS cards are 55% width / 45% height and align to the bottom-right, separated by a gap that visually replaces the colon.
- **Stack** (portrait, aspect ratio < 8:10): a 2×2 CSS grid. Column 1 holds `HH` on top, `MM` on bottom (always flush). Column 2 holds `SS` next to `MM`.

No rounded card chrome — the widget paints directly onto the page background.

The theme switcher is hidden by default; hover anywhere on the widget to reveal it.

## Feature: Menu Bar Timer (feat/image-mode)

`menu_bar.mjs` runs as a native macOS menu-bar utility via `tray-hook` (no Electron). It reads `api_url` / `api_token` from `config.yml`, polls Toggl for the current time entry every second, and updates the menu-bar title with the elapsed time (`HH:MM:SS`) or `⏹` when idle.

Clicking the tray icon opens a dropdown showing the current description and project, plus **Refresh** and **Quit**. The Node process is named `toggl-menu-bar` so it shows up clearly in Activity Monitor.

Requires `npm install` (brings in `tray-hook` and the platform-specific daemon binary).

When `DEVICE_URL` is set, the server pulls the current Toggl entry every second, renders a 142×428 JPEG via `renderer.mjs`, and `POST`s it to `${DEVICE_URL}/image/upload`. The browser `public/app.js` can also render and upload frames on demand (`POST /api/image-upload`).

Pick a default `THEME` from the list in `public/app.js` / `renderer.mjs`: `dracula-{night,day}`, `monokai-{night,day}`, `catppuccin-mocha-{night,day}`, `npcent-{night,day}`, `sspai-{night,day}`. The browser's theme switcher overrides for local display.

## Feature: Energy Curve (feat/energy-curve)

Tracks predicted mental energy per Toggl session. Pure decay model `E = E0 − k·t` where `E0` starts at 80 and `k` is a decay rate (default `2.0`, learned per project from your calibrations).

### Server API

| Method & path | Body | Effect |
|---|---|---|
| `POST /api/energy/start` | `{ session_id, project_id, E0 }` | Register a new session. Returns `{ ok, session_id, E0, restored, currentE, decayRate, energyCurve, restEvents }` — `restored` is true on a server restart that recovered the session. |
| `POST /api/energy/calibrate` | `{ session_id, elapsed_min, user_e, heart_rate? }` | Record a manual calibration. Server computes the predicted energy, the delta, and (after ≥ 3 calibrations on a project) updates that project's `decay_rate` via exponentially-weighted least-squares; recent 20 calibrations also adjust the default rate. Returns `{ predicted_e, delta, decay_rate, previous_decay_rate, heart_rate }`. |
| `POST /api/energy/rest` | `{ session_id, rest_type: 'small' \| 'large' }` | Apply recovery. `small` +10–20, `large` +50–60 (random within range), capped at 100. Resets the decay reference point. Returns `{ recovery, current_e, rest_type }`. |
| `POST /api/energy/stop` | `{ session_id }` | Mark session stopped (server records `stoppedAt` for the stored events). |
| `POST /api/energy/curve` | `{ session_id, data: [...] }` | Persist a rolling slice of the last 60 client-side curve points. |
| `GET /api/energy/series/:sessionId` | — | Server-computed decay series, including any calibrations for that session. Returns `{ points, segments, current_e, decay_rate, E0 }`. |
| `GET /api/energy/decay?project_id=…` | — | Read the current default and (if known) per-project decay rate. |

### Client UI

The `energy-section` panel appears when a Toggl timer starts and hides when it stops. It shows:

- current energy value (color-coded, e.g. green / yellow / red)
- a 120×32 heartbeat canvas overlaying the predicted decay curve and the rolling HR stream
- a calibrate button (icon) → numeric input → confirm to record `user_e` at the current `elapsed_min`
- a small-rest button (+10–20) and a large-rest button (+50–60)
- a heart button that calls `navigator.bluetooth.requestDevice` for the standard `heart_rate` GATT service; once connected, BPM overlays the curve and is attached to subsequent calibration events

State lives in a `energy` object (`sessionId`, `E0`, `currentE`, `decayRate`, `hrData`, `startedAt`, `lastResetAt`, `energyCurve`, `restEvents`, …). The display updates every minute via `energyScheduleUpdate`; the curve point push runs on the same minute tick.

## Skipped

- Drag-handle for repositioning: this lives on a webpage, not a desktop. The user can drag/resize the browser window as usual.
