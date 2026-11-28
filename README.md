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

- `menu_bar.mjs` — native macOS menu-bar timer using a native AppKit helper. Reads `config.yml` directly and shows the current Toggl elapsed time in the system tray (macOS text title), plus description/project in the dropdown.
- `start_menu.sh` / `stop_menu.sh` — install/start and stop/uninstall the per-user launchd agent. Logs go to `menu_bar.log`.

Requires `npm install` for `@napi-rs/canvas` (used by `renderer.mjs`) for image rendering. Menu-bar mode requires Xcode Command Line Tools; its Swift helper is compiled into `.build/` automatically on first use.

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

# Menu-bar timer (macOS only, native AppKit status item):
./start_menu.sh                 # install LaunchAgent, start now and at login
./stop_menu.sh                  # stop and remove login startup
```

Behind nginx, point a vhost at the port and you're done.

## Feature: Layout (master)

- **Row** (landscape, aspect ratio ≥ 8:10): `HH MM SS` all on one line. HH and MM use full-size cards; SS cards are 55% width / 45% height and align to the bottom-right, separated by a gap that visually replaces the colon.
- **Stack** (portrait, aspect ratio < 8:10): a 2×2 CSS grid. Column 1 holds `HH` on top, `MM` on bottom (always flush). Column 2 holds `SS` next to `MM`.

No rounded card chrome — the widget paints directly onto the page background.

The theme switcher is hidden by default; hover anywhere on the widget to reveal it.

## Feature: Menu Bar Timer (feat/image-mode)

`menu_bar.mjs` runs as a native macOS menu-bar utility via `native/MenuBar.swift` (no Electron). It reads `api_url` / `api_token` from `config.yml`. The menu bar shows a small project-colored dot, a compact task description, and elapsed time (`MM:SS`, or `H:MM:SS` after an hour), using the system monospaced font at 12 pt. The dot is 6 pt in diameter and falls back to a neutral gray when no project color is available. Hover for the full task/project; click for the current timer and up to ten recent entries today. When idle, the menu-bar item stays visible with a fixed-width ASCII bouncingBar animation from cli-spinners (MIT). Running, preparing, paused, pending recognition and offline states each use a distinct fixed-width ASCII animation; hover to read the state label.

The clock updates locally every second; the API synchronizes every 15 seconds and today's entries every 30 seconds. Connection failures freeze the elapsed time at the last successful sync and append `未同步`. If no timer was previously known, `未同步` remains visible so a failed connection cannot look like idle. The dropdown supports manual refresh and quit.

Run `./start_menu.sh` from any directory to install or update `~/Library/LaunchAgents/com.toggl-web.menu-bar.plist`. The agent uses absolute Node/project paths, starts immediately and at login, and restarts after abnormal exits (30-second throttle). Run the script again after moving the project or changing Node installations. Requires an active macOS graphical login session and Xcode Command Line Tools.

**Quit** exits until the next login or `./start_menu.sh`; it does not trigger an immediate restart. `./stop_menu.sh` stops the agent and removes login startup. Logs are written to `menu_bar.log` in the project. Inspect service status with `launchctl print gui/$(id -u)/com.toggl-web.menu-bar`. The start script also migrates a matching legacy `menu_bar.pid` process.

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

## 暂停、Hermes 恢复卡与插入事件补认

菜单栏提供暂停、恢复及原生弹窗报表，使用 Hermes ACP 整理现有 OF/Obsidian 关联上下文，并通过 Hermes send 通知指定 Telegram 群组话题。恢复卡不打开浏览器。OmniFocus-Context 不变。使用方法、持久化、失败恢复和真实验证见 [工作流](docs/pause-workflow.md)。运行 `npm test`。ASCII 动画来源与授权见 [cli-spinners](licenses/cli-spinners.txt)。

恢复前先进入原生交接：补记直接显示，主按钮“记录并继续工作”；新建的已完成插入事件自动在 OF 完成并读回核验。“先继续，稍后补记”保留待补认。原任务只恢复计时。

事件描述同时作为新 Action 和计时 Entry 的标题；默认记录暂停区间。新建前明确选择 Project 或收件箱。原生输入回归运行 `npm run test:native`（需要已登录的 macOS 图形会话）。

全局快捷键 **Hyper + 0（Control + Option + Shift + Command + 顶排 0）**：有运行中计时且无待恢复记录时暂停；已有待恢复记录时打开对应恢复补认卡，不直接恢复计时。闲置时打开待补认记录。原生 Carbon 热键注册，按下/释放去重；忙碌时不重复提交。

Hyper+0 在没有待补认记录的空闲状态下继续最近停止的任务。暂停时采集屏幕图像，和 OF/Obsidian 上下文通过 ACP 图片输入交给 Hermes；需菜单栏服务的 macOS 屏幕录制权限，可从“允许暂停时截屏…”进入授权。

交接事件类型仅保留工作与休息。项目按 OF 真实文件夹层级逐级展开；收件箱位于根层。休息只创建暂停区间的计时 Entry，不创建 Action。

菜单栏应用显示名为「接续」。待机、计时、整理中、待恢复、待补认和连接异常均使用固定六字符 ASCII 动画；状态说明放在悬停提示，计时保留任务名和用时。截图权限对应 `.build/接续.app`，由系统授权，未授权时仍可暂停并保留文字上下文。

恢复弹窗只列出未恢复或尚未完成补认的记录，与菜单栏及快捷键复用同一待处理判断。已完成且已恢复的记录保留在历史数据中，不再显示禁用的「已记录」操作卡；部分保存和跳过补记仍可继续处理。

截图权限菜单：原生程序实际截图并成功解码图片后置灰；菜单重建保留本次运行的验证结果。打开菜单时检查权限失效，未确认但系统已授权时用临时截图验证并立即清理，失败则保持可点击。验证命令：`node tests/native-screen.mjs`。

后台原生应用通过 LaunchServices（open -n -g -W）启动，使用仅当前用户可访问的 FIFO 传递 JSONL，避免截图权限被归到 Node。原生程序监测服务 PID 并随其退出。当前使用 ad-hoc 签名，Swift 重编译后可能需在系统设置重新授权；普通服务重启不会重新签名，不能将权限开关开启等同于后台截图成功。
