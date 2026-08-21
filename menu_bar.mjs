#!/usr/bin/env node
// Toggl menu-bar timer — native macOS status-bar display via tray-hook.
import { createTray } from 'tray-hook';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import https from 'node:https';
import http from 'node:http';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CONFIG_FILE = join(__dirname, 'config.yml');
const TICK_MS = 1000;

process.title = 'toggl-menu-bar';

let apiUrl = null;
let apiToken = null;
let currentEntry = null;
let tickTimer = null;
let trayInstance = null;

async function loadConfig() {
  try {
    const txt = await readFile(CONFIG_FILE, 'utf8');
    for (const line of txt.split('\n')) {
      const m = line.match(/^\s*(api_url|api_token)\s*:\s*"?([^"]+?)"?\s*$/);
      if (!m) continue;
      const [, key, value] = m;
      if (key === 'api_url') apiUrl = value.trim().replace(/\/$/, '');
      if (key === 'api_token') apiToken = value.trim();
    }
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('[config]', err.message);
  }
}

function fetchJson(url, token) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https:') ? https : http;
    const auth = Buffer.from(`${token}:api_token`).toString('base64');
    const req = client.get(url, {
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      timeout: 8000,
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString();
        if (res.statusCode >= 200 && res.statusCode < 300) {
          try {
            resolve(JSON.parse(body));
          } catch (e) {
            reject(e);
          }
        } else {
          reject(new Error(`HTTP ${res.statusCode}`));
        }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
  });
}

async function fetchCurrent() {
  if (!apiUrl || !apiToken) return null;
  try {
    const data = await fetchJson(`${apiUrl}/api/v9/me/time_entries/current`, apiToken);
    return data?.id ? data : null;
  } catch (err) {
    console.error('[toggl]', err.message);
    return null;
  }
}

function formatElapsed(startIso) {
  const start = new Date(startIso);
  const elapsed = Math.max(0, Math.floor((Date.now() - start.getTime()) / 1000));
  const hh = String(Math.floor(elapsed / 3600)).padStart(2, '0');
  const mm = String(Math.floor((elapsed % 3600) / 60)).padStart(2, '0');
  const ss = String(elapsed % 60).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function buildMenu(entry) {
  const items = [
    { type: 'item', id: 'status', title: entry ? formatElapsed(entry.start) : 'No timer running', enabled: false },
  ];
  if (entry) {
    items.push({ type: 'item', id: 'desc', title: entry.description || 'No description', enabled: false });
    items.push({ type: 'item', id: 'project', title: `Project: ${entry.project_name || 'None'}`, enabled: false });
  }
  items.push({ type: 'separator', id: 'sep-1' });
  items.push({ type: 'item', id: 'refresh', title: 'Refresh' });
  items.push({ type: 'separator', id: 'sep-2' });
  items.push({ type: 'item', id: 'quit', title: 'Quit' });
  return items;
}

async function updateTray(tray) {
  currentEntry = await fetchCurrent();
  const title = currentEntry ? formatElapsed(currentEntry.start) : '⏹';
  await tray.setTrayTitle(title);
  await tray.setMenu(buildMenu(currentEntry));
}

async function main() {
  await loadConfig();
  if (!apiUrl || !apiToken) {
    console.error(`Missing api_url or api_token in ${CONFIG_FILE}`);
    process.exit(1);
  }

  const tray = createTray({ autoRestart: true });
  trayInstance = tray;
  tray.on('error', (err) => console.error('[tray]', err.message));

  tray.on('click', async (id) => {
    if (id === 'quit') {
      if (tickTimer) clearInterval(tickTimer);
      await tray.quit();
      process.exit(0);
    }
    if (id === 'refresh') {
      await updateTray(tray);
    }
  });

  async function shutdown() {
    if (tickTimer) clearInterval(tickTimer);
    try { await tray.quit(); } catch { /* ignore */ }
    process.exit(0);
  }
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  await tray.start();
  await tray.setTooltip('Toggl Timer');
  await updateTray(tray);

  tickTimer = setInterval(() => updateTray(tray), TICK_MS);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
