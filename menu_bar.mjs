#!/usr/bin/env node
// Toggl menu-bar timer — native macOS status-bar display via AppKit.
// Hallmark · component: status item · theme: macOS native · task first, project color, monospaced text.
// Pre-emit critique: P5 H5 E3 S5 R5 V3 (native visual verification pending).
import {needsAttention} from './workflow/pending.mjs';
import {captureScreens} from './workflow/screen.mjs';
import {interruptShortcut} from './workflow/shortcut.mjs';
import {statusKind,statusFrame,labels as statusLabels} from './workflow/status.mjs';
import { startWorkflow } from './workflow/runtime.mjs';
import {reportState, reportAction} from './workflow/report.mjs';
import { createTray } from './native/menu-bar.mjs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import https from 'node:https';
import http from 'node:http';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CONFIG_FILE = process.env.TOGGL_CONFIG || join(__dirname, 'config.yml');
const TICK_MS = 200;
const ENTRIES_TTL_MS = 30_000;
const SYNC_MS = 15_000;
const MAX_MENU_ENTRIES = 10;

process.title = 'toggl-menu-bar';

let apiUrl = null;
let apiToken = null;
let currentEntry = null;
let todayEntries = [];
let lastEntriesFetch = 0;
let lastCurrentSync = null;
let tickTimer = null;
let syncTimer = null;
let syncing = false;
let offline = false;
let renderedMenu = null;
let renderedColor = null;
let workflow = null;
let workflowError = null;
let reportTray = null;
function openRecovery(recordId){if(workflow&&reportTray)void reportTray.showReport({...reportState(workflow.flow),selectedId:recordId}).catch(e=>console.error(e.message));}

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
    throw err;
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
    return todayEntries;
  }
}

function formatElapsed(startIso, now = Date.now()) {
  const seconds = Math.floor((now - new Date(startIso).getTime()) / 1000);
  return Number.isFinite(seconds) ? formatSeconds(Math.max(0, seconds)) : '—';
}

// An offline timer is a snapshot, not a claim that the session is still running.
function displayTime() {
  return offline && lastCurrentSync !== null ? lastCurrentSync : Date.now();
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
  return formatElapsed(entry.start, displayTime());
}

function buildMenu(entry, entries) {
  const items = [
    { type: 'item', id: 'status', title: offline ? `未同步 · ${lastCurrentSync === null ? '尚未获取计时状态' : '时间停留在上次同步'}` : entry ? `正在计时 · ${formatElapsed(entry.start, displayTime())}` : '暂无计时', enabled: false },
  ];
  if (entry) {
    items.push({ type: 'item', id: 'desc', title: entry.description || '未命名任务', projectColor: entry.project_color || '', enabled: false });
    items.push({ type: 'item', id: 'project', title: `项目 · ${entry.project_name || '未分配'}`, enabled: false });
  }

  items.push({type:'separator',id:'workflow-sep'});
  items.push({type:'item',id:'pause-work',title:'暂停',enabled:!!entry&&!offline&&!!workflow&&!workflow.flow.busy});
  if(workflow){
    const paused=workflow.flow.records.filter(r=>!r.resumedAt);
    for(const r of paused.slice(-5).reverse())items.push({type:'item',id:'resume:'+r.id,title:'恢复 · '+compact(r.entry.description||'未命名工作',25),enabled:!entry&&!offline&&!workflow.flow.busy});
    items.push({type:'item',id:'recovery',title:'Fuck the 打断',enabled:workflow.flow.records.some(needsAttention)});
    items.push({type:'item',id:'screen-permission',title:'允许暂停时截屏…'});
  }else items.push({type:'item',id:'workflow-error',title:'暂停功能不可用：'+(workflowError||'初始化中'),enabled:false});

  const recent = entries
    .slice()
    .sort((a, b) => new Date(b.start).getTime() - new Date(a.start).getTime())
    .slice(0, MAX_MENU_ENTRIES);

  if (recent.length > 0) {
    items.push({ type: 'separator', id: 'sep-entries' });
    items.push({ type: 'item', id: 'entries-header', title: `今日记录 · ${entries.length} 条`, enabled: false });
    for (const e of recent) {
      const desc = compact(e.description || '未命名任务', 42);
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
  items.push({ type: 'item', id: 'refresh', title: '立即刷新' });
  items.push({ type: 'separator', id: 'sep-2' });
  items.push({ type: 'item', id: 'quit', title: '退出接续' });
  return items;
}

function compact(text, limit = 12) {
  const chars = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text.replace(/\s+/g, ' ').trim()), part => part.segment);
  return chars.length > limit ? chars.slice(0, limit).join('') + '…' : chars.join('');
}

async function renderTray(tray) {
  const entry = currentEntry;
  const color = entry?.project_color || '';
  if (color !== renderedColor) {
    await tray.setProjectColor(color);
    renderedColor = color;
  }
  const elapsed = entry ? formatElapsed(entry.start, displayTime()) : '';
  const task = entry?.description?.trim() || '未命名任务';
  const kind=statusKind({entry,offline,flow:workflow?.flow,error:workflowError});
  const title = `${statusFrame(kind)}${entry ? ` ${compact(task)}  ${elapsed}` : ''}`;
  await tray.setTrayTitle(title);
  const detail = entry ? `${task}\n${entry.project_name || '未分配项目'} · ${elapsed}` : '点击查看恢复卡、补认事件或开始下一项工作';
  await tray.setTooltip(`${statusLabels[kind]}\n${detail}`.slice(0, 256));
  const menu = buildMenu(entry, todayEntries);
  // Rebuild only when structure changes; update durations without closing the menu.
  const structure = menu.map(({ title, ...item }) => item);
  if (JSON.stringify(structure) !== JSON.stringify(renderedMenu?.map(({ title, ...item }) => item))) {
    await tray.setMenu(menu);
  } else {
    for (let i = 0; i < menu.length; i++) {
      if (menu[i].title !== renderedMenu[i].title) await tray.rename(menu[i].id, menu[i].title);
    }
  }
  renderedMenu = menu;
}

async function updateTray(tray, force = false) {
  if (syncing) return;
  syncing = true;
  try {
    currentEntry = await fetchCurrent();
    offline = false;
    lastCurrentSync = Date.now();
    if (force || Date.now() - lastEntriesFetch >= ENTRIES_TTL_MS) {
      todayEntries = await fetchTodayEntries();
      lastEntriesFetch = Date.now();
    }
  } catch (err) {
    offline = true;
    console.error('[toggl]', err.message);
  } finally {
    syncing = false;
  }
}

async function main() {
  await loadConfig();
  if (!apiUrl || !apiToken) {
    console.error(`Missing api_url or api_token in ${CONFIG_FILE}`);
    process.exit(1);
  }

  try{workflow=await startWorkflow(apiUrl,apiToken,{onChange:()=>updateTray(null,true)});}catch(e){workflowError=e.message;console.error('[workflow]',e.message);}

  let activeTray = null;

  function makeTray() {
    const instance = createTray();
    const tray = instance;
    reportTray = tray;
    if(workflow)workflow.flow.captureScreens=(r,root)=>captureScreens(r,root,{run:path=>tray.captureScreens(path)});
    tray.on('workflow', async input => {
      await reportAction(workflow.flow,input);
      await tray.showReport(reportState(workflow.flow),false);
      await updateTray(tray,true);
    });
    tray.on('exit', () => {
      if (activeTray === instance) activeTray = null;
    });

    tray.on('error', (err) => console.error('[tray]', err.message));

    tray.on('hotkey-status', status => {
      if(status.ok)console.log('[hotkey] Hyper+0 registered');
      else console.error('[hotkey] Hyper+0 registration failed: '+status.code);
    });
    tray.on('click', async (id) => {
      if(id==='interrupt-shortcut'){
        if(!workflow){console.error('[hotkey] workflow unavailable');return;}
        try{await interruptShortcut(workflow.flow,openRecovery);}
        catch(e){workflow.flow.lastError=e.message;openRecovery();}
        await updateTray(tray,true);return;
      }
      if(id==='recovery'){openRecovery();return;}
      if(id==='pause-work'||id.startsWith('resume:')){
        try{if(workflow.flow.handoffBusy)throw Error('操作处理中');if(id==='pause-work')await workflow.flow.pause();else{const r=workflow.flow.records.find(r=>r.id===id.slice(7));if(!r)throw Error('暂停记录已不存在');openRecovery(r.id);}}
        catch(e){workflow.flow.lastError=e.message;console.error('[workflow]',e.message);openRecovery();}
        await updateTray(tray,true);return;
      }
      if (id === 'quit') {
        if (tickTimer) clearInterval(tickTimer);
        if (syncTimer) clearInterval(syncTimer);
        await tray.quit();
        process.exit(0);
      }
      if (id === 'refresh') {
        await updateTray(tray, true);
      }
    });

    return tray;
  }

  async function shutdown() {
    if (tickTimer) clearInterval(tickTimer);
    if (syncTimer) clearInterval(syncTimer);
    activeTray?.destroy();
    process.exit(0);
  }
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  await updateTray(null, true);

  let lastReport = '';
  setInterval(()=>{if(!workflow||!reportTray)return;const state=reportState(workflow.flow);const key=JSON.stringify(state);if(key!==lastReport){lastReport=key;void reportTray.showReport(state,false).catch(()=>{});}},1000);
  let rendering = false;
  const render = async () => {
    if (rendering) return;
    rendering = true;
    try {
      if (!activeTray) {
        activeTray = makeTray();
        renderedMenu = null;
        renderedColor = null;
        try { await activeTray.start(); }
        catch (err) { activeTray?.destroy(); activeTray = null; throw err; }
      }
      await renderTray(activeTray);
    }
    catch (err) { console.error('[render]', err.message); }
    finally { rendering = false; }
  };
  await render();
  tickTimer = setInterval(render, TICK_MS);
  syncTimer = setInterval(() => updateTray(activeTray), SYNC_MS);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
