// Ponytail: zero-dep proxy. Avoids CORS by adding the Basic auth server-side.
// Token lives in CONFIG_YML (server-side only) so the browser never sees plaintext.
// Static files served from ./public. GET /api/current forwards to Toggl.
import http from 'node:http';
import https from 'node:https';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderTime } from './renderer.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, 'public');
const PORT = process.env.PORT || 8787;

// Lazy server-side config — small built-in YAML-ish parser is enough for 3 fields.
// Ponytail: never log or expose api_token to the browser.
let apiUrl = process.env.TOGGL_URL   || null;
let apiTok = process.env.TOGGL_TOKEN || null;
let deviceUrl = process.env.DEVICE_URL || null;
let theme = process.env.THEME || 'npcent-night';

async function loadServerConfig() {
  // Try ENV first — that's how deployers ship secrets safely.
  if (process.env.TOGGL_URL && process.env.TOGGL_TOKEN) {
    apiUrl = process.env.TOGGL_URL;
    apiTok = process.env.TOGGL_TOKEN;
    if (process.env.THEME) theme = process.env.THEME;
    return;
  }
  // Else try config.yml at project root. If missing, /api/current returns 503.
  try {
    const txt = await readFile(join(__dirname, 'config.yml'), 'utf8');
    let parsedUrl = null, parsedTok = null, parsedTheme = null, parsedDevice = null;
    txt.split('\n').forEach((line, i) => {
      const m = line.match(/^\s*(api_url|api_token|theme|device_url)\s*:\s*"?([^"]+?)"?\s*$/);
      if (!m) return;
      const [, k, v] = m;
      if (k === 'api_url')    parsedUrl = v;
      if (k === 'api_token')  parsedTok = v;
      if (k === 'theme')      parsedTheme = v;
      if (k === 'device_url') parsedDevice = v;
    });
    if (parsedUrl) apiUrl = parsedUrl;
    if (parsedTok) apiTok = parsedTok;
    if (parsedTheme) theme = parsedTheme;
    if (parsedDevice) deviceUrl = parsedDevice;
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.warn(`[toggl-web] config.yml read failed: ${err.message}`);
    }
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
};

async function serveStatic(req, res, pathname) {
  // Resolve to absolute; reject anything that escapes ROOT.
  const resolvedRoot = resolve(ROOT) + sep;
  const target = resolve(join(ROOT, pathname === '/' ? 'index.html' : pathname));
  if (target !== resolvedRoot && !target.startsWith(resolvedRoot)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    return res.end('Forbidden');
  }
  let filePath = target;
  try {
    const s = await stat(filePath);
    if (s.isDirectory()) filePath = join(filePath, 'index.html');
    const data = await readFile(filePath);
    res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  }
}

function proxyCurrent(req, res) {
  if (!apiUrl || !apiTok) {
    res.writeHead(503, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ error: 'server-not-configured', details: 'Set TOGGL_URL and TOGGL_TOKEN on the server.' }));
  }
  try { new URL(apiUrl); } catch {
    res.writeHead(503, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ error: 'invalid-api-url' }));
  }

  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), 10_000);
  const upstream = apiUrl.startsWith('https://') ? https : http;

  upstream.get(`${apiUrl}/api/v9/me/time_entries/current`, {
    headers: {
      'Authorization': `Basic ${Buffer.from(apiTok + ':api_token').toString('base64')}`,
      'Content-Type': 'application/json',
    },
    signal: ctrl.signal,
  }, upstreamRes => {
    clearTimeout(to);
    const { statusCode } = upstreamRes;
    const chunks = [];
    upstreamRes.on('data', c => chunks.push(c));
    upstreamRes.on('end', () => {
      const body = Buffer.concat(chunks);
      // Strip any Set-Cookie / caching of the authed response.
      res.writeHead(statusCode, {
        'Content-Type': upstreamRes.headers['content-type'] || 'application/json',
        'Cache-Control': 'no-store',
      });
      res.end(body);
    });
  }).on('error', err => {
    clearTimeout(to);
    const msg = err.name === 'AbortError' ? 'timeout' : err.message;
    res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'upstream', details: msg }));
  });
}

function proxyImageUpload(req, res) {
  if (!deviceUrl) {
    res.writeHead(503, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'device_url not configured' }));
    return;
  }
  const targetUrl = `${deviceUrl}/image/upload`;
  const chunks = [];

  req.on('data', chunk => chunks.push(chunk));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    const parsed = new URL(targetUrl);
    const client = parsed.protocol === 'https:' ? https : http;

    const proxyReq = client.request(targetUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'image/jpeg',
        'Content-Length': body.length,
      },
    }, proxyRes => {
      res.writeHead(proxyRes.statusCode, {
        'Content-Type': proxyRes.headers['content-type'] || 'text/plain',
        'Access-Control-Allow-Origin': '*',
      });
      proxyRes.on('data', chunk => res.write(chunk));
      proxyRes.on('end', () => res.end());
    });

    proxyReq.on('error', err => {
      console.error('[image-proxy]', err.message);
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'device-unreachable', details: err.message }));
    });

    proxyReq.write(body);
    proxyReq.end();
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname === '/api/current') return proxyCurrent(req, res);
  if (url.pathname === '/api/image-upload' && req.method === 'POST') return proxyImageUpload(req, res);
  serveStatic(req, res, url.pathname);
});

await loadServerConfig();
server.listen(PORT, () => {
  const tag = apiTok ? 'configured' : 'unconfigured';
  console.log(`toggl-web: http://localhost:${PORT} [${tag}]`);
  startAutoUpload();
});

// --- Server-side auto upload ---
let currentEntry = null;
let deviceOnline = false;
let lastDeviceError = 0;
let lastTogglError = 0;

async function fetchTogglEntry() {
  if (!apiUrl || !apiTok) return null;
  try {
    const upstream = apiUrl.startsWith('https://') ? https : http;
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), 8000);

    const res = await new Promise((resolve, reject) => {
      upstream.get(`${apiUrl}/api/v9/me/time_entries/current`, {
        headers: {
          'Authorization': `Basic ${Buffer.from(apiTok + ':api_token').toString('base64')}`,
          'Content-Type': 'application/json',
        },
        signal: ctrl.signal,
      }, resolve).on('error', reject);
    });

    clearTimeout(to);
    const chunks = [];
    for await (const chunk of res) chunks.push(chunk);
    const data = JSON.parse(Buffer.concat(chunks).toString());
    return data?.id ? data : null;
  } catch (err) {
    const now = Date.now();
    if (now - lastTogglError > 30000) {
      console.error('[toggl-fetch]', err.message);
      lastTogglError = now;
    }
    return null;
  }
}

async function uploadToDevice(buffer) {
  if (!deviceUrl) return;
  try {
    const targetUrl = `${deviceUrl}/image/upload`;
    const parsed = new URL(targetUrl);
    const client = parsed.protocol === 'https:' ? https : http;

    await new Promise((resolve, reject) => {
      const req = client.request(targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'image/jpeg',
          'Content-Length': buffer.length,
        },
        timeout: 3000,
      }, resolve);
      req.on('error', reject);
      req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
      req.write(buffer);
      req.end();
    });

    if (!deviceOnline) {
      console.log('[device-upload] device online');
      deviceOnline = true;
    }
  } catch (err) {
    if (deviceOnline) {
      console.error('[device-upload] device offline:', err.message);
      deviceOnline = false;
    }
    const now = Date.now();
    if (now - lastDeviceError > 60000) {
      lastDeviceError = now;
    }
  }
}

function startAutoUpload() {
  if (!apiTok) {
    console.log('[auto-upload] skipped: no API token configured');
    return;
  }

  console.log('[auto-upload] started');

  let togglTimer = null;

  async function tick() {
    currentEntry = await fetchTogglEntry();
    if (!currentEntry) {
      togglTimer = setTimeout(tick, 30000);
      return;
    }

    const buffer = renderTime(currentEntry, theme);
    await uploadToDevice(buffer);

    togglTimer = setTimeout(tick, 1000);
  }

  tick();
}
