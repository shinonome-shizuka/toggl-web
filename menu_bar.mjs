#!/usr/bin/env node
// Toggl menu-bar timer — native macOS status-bar display via tray-hook.
import { createTray } from 'tray-hook';
import { createCanvas } from '@napi-rs/canvas';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import https from 'node:https';
import http from 'node:http';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CONFIG_FILE = join(__dirname, 'config.yml');
const TICK_MS = 1000;
const ENTRIES_TTL_MS = 30_000;
const MAX_MENU_ENTRIES = 10;

process.title = 'toggl-menu-bar';

let apiUrl = null;
let apiToken = null;
let currentEntry = null;
let todayEntries = [];
let lastEntriesFetch = 0;
let currentIconColor = null;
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

function formatDate(d) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getTodayRange() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return { start: formatDate(start), end: formatDate(end) };
}

async function fetchTodayEntries() {
  if (!apiUrl || !apiToken) return [];
  const { start, end } = getTodayRange();
  try {
    const data = await fetchJson(`${apiUrl}/api/v9/me/time_entries?start_date=${start}&end_date=${end}`, apiToken);
    return Array.isArray(data) ? data : [];
  } catch (err) {
    console.error('[entries]', err.message);
    return [];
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

function formatSeconds(seconds) {
  const hh = Math.floor(Math.abs(seconds) / 3600);
  const mm = String(Math.floor((Math.abs(seconds) % 3600) / 60)).padStart(2, '0');
  const ss = String(Math.abs(seconds) % 60).padStart(2, '0');
  if (hh > 0) return `${hh}:${mm}:${ss}`;
  return `${mm}:${ss}`;
}

function formatEntryDuration(entry) {
  if (!entry) return '';
  if (entry.stop) {
    const start = new Date(entry.start).getTime();
    const stop = new Date(entry.stop).getTime();
    return formatSeconds(Math.floor((stop - start) / 1000));
  }
  return formatElapsed(entry.start);
}

async function generateIconBase64(color) {
  const canvas = createCanvas(16, 16);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(8, 8, 2, 0, Math.PI * 2);
  ctx.fill();
  const buf = await canvas.toBuffer('image/png');
  return buf.toString('base64');
}

function buildMenu(entry, entries) {
  const items = [
    { type: 'item', id: 'status', title: entry ? formatElapsed(entry.start) : 'No timer running', enabled: false },
  ];
  if (entry) {
    items.push({ type: 'item', id: 'desc', title: entry.description || 'No description', enabled: false });
    items.push({ type: 'item', id: 'project', title: `Project: ${entry.project_name || 'None'}`, enabled: false });
  }

  const recent = entries
    .slice()
    .sort((a, b) => new Date(b.start).getTime() - new Date(a.start).getTime())
    .slice(0, MAX_MENU_ENTRIES);

  if (recent.length > 0) {
    items.push({ type: 'separator', id: 'sep-entries' });
    items.push({ type: 'item', id: 'entries-header', title: `Today (${recent.length})`, enabled: false });
    for (const e of recent) {
      const desc = e.description || 'No description';
      const duration = formatEntryDuration(e);
      const prefix = e.stop ? '' : '● ';
      items.push({
        type: 'item',
        id: `entry-${e.id}`,
        title: `${prefix}${desc}  ${duration}`,
        enabled: false,
      });
    }
  }

  items.push({ type: 'separator', id: 'sep-1' });
  items.push({ type: 'item', id: 'refresh', title: 'Refresh' });
  items.push({ type: 'separator', id: 'sep-2' });
  items.push({ type: 'item', id: 'quit', title: 'Quit' });
  return items;
}

function entryStructureChanged(a, b) {
  const aId = a?.id ?? null;
  const bId = b?.id ?? null;
  if (aId !== bId) return true;
  if (!aId) return false;
  return a.description !== b.description || a.project_name !== b.project_name || a.project_color !== b.project_color;
}

function entriesChanged(a, b) {
  const key = (e) => `${e.id}|${e.start}|${e.stop ?? ''}`;
  const as = [...a].sort((x, y) => x.id - y.id).map(key).join('\n');
  const bs = [...b].sort((x, y) => x.id - y.id).map(key).join('\n');
  return as !== bs;
}

async function updateTray(tray, force = false) {
  const entry = await fetchCurrent();
  const title = entry ? formatElapsed(entry.start) : '⏹';
  await tray.setTrayTitle(title);

  // Update tray icon to match project color.
  const color = entry?.project_color || '#9ca3af';
  if (force || currentIconColor !== color) {
    try {
      const iconBase64 = await generateIconBase64(color);
      await tray.setIconData(iconBase64);
      currentIconColor = color;
    } catch (err) {
      console.error('[icon]', err.message);
    }
  }

  // Refresh today's entries periodically.
  const now = Date.now();
  let entriesDirty = false;
  if (force || now - lastEntriesFetch > ENTRIES_TTL_MS) {
    const fresh = await fetchTodayEntries();
    entriesDirty = entriesChanged(todayEntries, fresh);
    todayEntries = fresh;
    lastEntriesFetch = now;
  }

  if (force || entryStructureChanged(currentEntry, entry) || entriesDirty) {
    await tray.setMenu(buildMenu(entry, todayEntries));
  } else if (entry?.start) {
    await tray.rename('status', formatElapsed(entry.start));
  } else {
    await tray.rename('status', 'No timer running');
  }

  currentEntry = entry;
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
      await updateTray(tray, true);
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
  await updateTray(tray, true);

  tickTimer = setInterval(() => updateTray(tray), TICK_MS);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
