# Toggl Clock (web)

Static Fliqlo-style web widget for Toggl. Vanilla HTML/CSS/JS + a tiny Node proxy so the Toggl token never reaches the browser.

## Files

- `server.mjs` — zero-dep proxy, serves `public/` and forwards Toggl API calls with server-side Basic auth.
- `public/index.html`, `public/style.css`, `public/app.js` — the page.

## Configure the token (server-side only)

The browser never sees the token. Pick **one**:

### Option A — environment variables (recommended)

```bash
TOGGL_URL='https://track.theworldr4.eu.org' \
TOGGL_TOKEN='api-token-xxxxxxxx' \
node server.mjs
```

With systemd / pm2, put them in the unit or env file.

### Option B — `config.yml` on the server

Create `config.yml` **on the server itself**, NOT in the repo:

```yaml
api_url: "https://track.theworldr4.eu.org"
api_token: "api-token-xxxxxxxx"
```

The file is gitignored; the proxy reads it at startup.

> **Config precedence**: ENV is consulted first, but only if **both** `TOGGL_URL` and `TOGGL_TOKEN` are set. If either env var is missing, the proxy falls back to `config.yml`. Running with only one env var + no yml yields `503 server-not-configured`.

## Run

```bash
node server.mjs               # http://localhost:8787
PORT=80 node server.mjs       # change port
```

Behind nginx, point a vhost at the port and you're done.

## Layout

- **Row** (landscape, aspect ratio ≥ 8:10): `HH MM SS` all on one line. HH and MM use full-size cards; SS cards are 55% width / 45% height and align to the bottom-right, separated by a gap that visually replaces the colon.
- **Stack** (portrait, aspect ratio < 8:10): a 2×2 CSS grid. Column 1 holds `HH` on top, `MM` on bottom (always flush). Column 2 holds `SS` next to `MM`.

No rounded card chrome — the widget paints directly onto the page background.

The theme switcher is hidden by default; hover anywhere on the widget to reveal it.

## Skipped

- Drag-handle for repositioning: this lives on a webpage, not a desktop. The user can drag/resize the browser window as usual.
