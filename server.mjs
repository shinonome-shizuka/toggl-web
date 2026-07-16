// Ponytail: zero-dep proxy. Avoids CORS by adding the Basic auth server-side.
// Token lives in CONFIG_YML (server-side only) so the browser never sees plaintext.
// Static files served from ./public. GET /api/current forwards to Toggl.
import http from 'node:http';
import https from 'node:https';
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { join, extname, dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, 'public');
const PORT = process.env.PORT || 8787;

// Lazy server-side config — small built-in YAML-ish parser is enough for 3 fields.
// Ponytail: never log or expose api_token to the browser.
let apiUrl = process.env.TOGGL_URL   || null;
let apiTok = process.env.TOGGL_TOKEN || null;

async function loadServerConfig() {
  // Try ENV first — that's how deployers ship secrets safely.
  if (process.env.TOGGL_URL && process.env.TOGGL_TOKEN) {
    apiUrl = process.env.TOGGL_URL;
    apiTok = process.env.TOGGL_TOKEN;
    return;
  }
  // Else try config.yml at project root. If missing, /api/current returns 503.
  try {
    const txt = await readFile(join(__dirname, 'config.yml'), 'utf8');
    let parsedUrl = null, parsedTok = null;
    txt.split('\n').forEach((line, i) => {
      const m = line.match(/^\s*(api_url|api_token)\s*:\s*"?([^"]+?)"?\s*$/);
      if (!m) return;
      const [, k, v] = m;
      if (k === 'api_url')   parsedUrl = v;
      if (k === 'api_token') parsedTok = v;
    });
    if (parsedUrl) apiUrl = parsedUrl;
    if (parsedTok) apiTok = parsedTok;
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

// ── Energy Curve ──────────────────────────────────────────────────────────────
const ENERGY_DIR  = join(__dirname, 'data');
const ENERGY_FILE = join(ENERGY_DIR, 'energy-curve.json');
const ALPHA = 0.2;
const K_MIN = 0.05;
const K_MAX = 8.0;
const CALIBRATION_CAP = 200;
const MIN_ELAPSED = 0.5;
const MIN_DELTA = 5;
const LEARN_THRESHOLD = 3;

const defaultEnergyData = () => ({
  default_decay_rate: 2.0,
  projects: {},
  calibrations: [],
  sessions: {}, // sessionId -> { projectId, startedAt, events: [] }
});

let _energyCache = null;

async function readEnergyData() {
  if (_energyCache) return _energyCache;
  try {
    const txt = await readFile(ENERGY_FILE, 'utf8');
    _energyCache = JSON.parse(txt);
  } catch (err) {
    if (err.code === 'ENOENT') {
      _energyCache = defaultEnergyData();
      await writeEnergyData(_energyCache);
    } else {
      console.warn('[energy] read failed:', err.message);
      _energyCache = defaultEnergyData();
    }
  }
  return _energyCache;
}

async function writeEnergyData(data) {
  await mkdir(ENERGY_DIR, { recursive: true });
  await writeFile(ENERGY_FILE, JSON.stringify(data, null, 2), 'utf8');
  _energyCache = data;
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString())); }
      catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

function json(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

// Pure: predict energy at time t given start E0 and decay rate k
function calcDecay(E0, k, t) {
  return E0 - k * t;
}

// Pure: build discrete series points for charting
function calcSeries(E0, k, calibrations, maxT) {
  const pts = [];
  const sessionCalibs = calibrations
    .filter(c => c.elapsed_min <= maxT)
    .sort((a, b) => a.elapsed_min - b.elapsed_min);

  let currentE0 = E0;
  let currentK = k;
  let lastT = 0;

  // Build segments between calibration points
  const segments = [{ from: 0, to: maxT, e0: currentE0, k: currentK }];

  for (const cal of sessionCalibs) {
    const lastSeg = segments[segments.length - 1];
    // Segment before this calibration
    lastSeg.to = cal.elapsed_min;
    // New segment after calibration
    segments.push({
      from: cal.elapsed_min,
      to: maxT,
      e0: cal.user_e,
      k: currentK,
    });
  }

  // Generate points for each segment
  const step = Math.max(1, Math.floor(maxT / 60)); // ~60 points max
  for (const seg of segments) {
    for (let t = seg.from; t <= seg.to; t += step) {
      pts.push({ t: Math.round(t * 10) / 10, e: Math.round(calcDecay(seg.e0, seg.k, t - seg.from)) });
    }
  }

  // Ensure we have the endpoint
  if (pts.length === 0 || pts[pts.length - 1].t < maxT) {
    const lastSeg = segments[segments.length - 1];
    pts.push({ t: Math.round(maxT * 10) / 10, e: Math.round(calcDecay(lastSeg.e0, lastSeg.k, maxT - lastSeg.from)) });
  }

  // Add calibration markers
  const calibPts = sessionCalibs.map(c => ({
    t: Math.round(c.elapsed_min * 10) / 10,
    e: c.user_e,
  }));

  return { series: pts, calibrations: calibPts };
}

// Pure: learn new k from a calibration point
function learnDecay(currentK, E0, userE, elapsedMin, heartRate) {
  if (elapsedMin < MIN_ELAPSED) return { k: currentK, skipped: 'elapsed_too_short' };
  const delta = Math.round(calcDecay(E0, currentK, elapsedMin)) - userE;
  if (Math.abs(delta) < MIN_DELTA) return { k: currentK, skipped: 'delta_too_small' };

  const observedK = (E0 - userE) / elapsedMin;
  // HR adjustment: higher HR = faster decay observed
  const hrFactor = heartRate ? Math.max(0.8, Math.min(1.5, heartRate / 120)) : 1;
  const adjustedK = observedK * hrFactor;
  const clampedObserved = Math.max(K_MIN, Math.min(K_MAX, adjustedK));
  const newK = (1 - ALPHA) * currentK + ALPHA * clampedObserved;
  return { k: Math.round(Math.max(K_MIN, Math.min(K_MAX, newK)) * 1000) / 1000, delta, observedK: clampedObserved };
}

// In-memory session tracker: sessionId → { projectId, E0, startedAt }
// Persisted to disk so sessions survive server restarts
const activeSessions = new Map();
const SESSIONS_FILE = join(ENERGY_DIR, 'active-sessions.json');

async function loadSessions() {
  try {
    const txt = await readFile(SESSIONS_FILE, 'utf8');
    const data = JSON.parse(txt);
    for (const [id, session] of Object.entries(data)) {
      activeSessions.set(id, session);
    }
    console.log('[energy] loaded', activeSessions.size, 'active sessions');
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn('[energy] load sessions failed:', err.message);
  }
}

async function saveSessions() {
  await mkdir(ENERGY_DIR, { recursive: true });
  const data = Object.fromEntries(activeSessions);
  await writeFile(SESSIONS_FILE, JSON.stringify(data, null, 2), 'utf8');
}

async function handleEnergyStart(req, res) {
  try {
    const body = await parseBody(req);
    console.log('[energy] start:', body);
    const { session_id, project_id, E0 = 80 } = body;
    if (!session_id) return json(res, 400, { error: 'session_id required' });
    
    // Check if session already exists (e.g., after page refresh)
    const existingSession = activeSessions.get(String(session_id));
    if (existingSession) {
      // Migrate old sessions that lack currentE or lastRestAt
      if (existingSession.currentE == null) {
        existingSession.currentE = existingSession.E0;
      }
      if (!existingSession.lastRestAt) {
        existingSession.lastRestAt = existingSession.startedAt;
      }

      // Check if Toggl timer was stopped for more than 1 hour
      if (existingSession.stoppedAt) {
        const stoppedDuration = (Date.now() - new Date(existingSession.stoppedAt).getTime()) / 60000;
        if (stoppedDuration > 60) {
          console.log('[energy] timer stopped for', stoppedDuration.toFixed(1), 'min, resetting to default E0');
          existingSession.currentE = E0;
          existingSession.lastRestAt = new Date().toISOString();
          delete existingSession.stoppedAt;
          await saveSessions();
        }
      }

      // Calculate current energy based on elapsed time
      const data = await readEnergyData();
      const k = (existingSession.projectId && data.projects[existingSession.projectId]?.decay_rate) || data.default_decay_rate;
      const baseE = existingSession.currentE;
      const lastReset = new Date(existingSession.lastRestAt).getTime();
      const elapsedMin = (Date.now() - lastReset) / 60000;

      // If session is too old (more than 4 hours), reset it
      if (elapsedMin > 240) {
        console.log('[energy] session too old, resetting:', String(session_id));
        activeSessions.delete(String(session_id));
      } else {
        const currentEnergy = Math.max(-100, Math.min(100, baseE - k * elapsedMin));
        console.log('[energy] session already exists, restoring:', String(session_id), 'elapsed:', elapsedMin.toFixed(1), 'min');

        // Get session events from persistent storage
        const sessionData = data.sessions?.[String(session_id)] || { events: [] };
        // Get energy curve data
        const energyCurve = data.energyCurve?.[String(session_id)] || [];

        json(res, 200, {
          ok: true,
          session_id,
          currentE: currentEnergy,
          lastRestAt: existingSession.lastRestAt,
          decayRate: k,
          events: sessionData.events || [],
          energyCurve: energyCurve,
          restored: true
        });
        return;
      }
    }

    // Create new session
    const startedAt = new Date().toISOString();
    activeSessions.set(String(session_id), {
      projectId: project_id ? String(project_id) : null,
      E0: Math.max(-100, Math.min(100, E0)),
      currentE: Math.max(-100, Math.min(100, E0)),
      startedAt: startedAt,
      lastRestAt: startedAt,
    });
    
    // Initialize session in persistent storage with start event
    const data = await readEnergyData();
    if (!data.sessions) data.sessions = {};
    data.sessions[String(session_id)] = {
      projectId: project_id ? String(project_id) : null,
      startedAt: startedAt,
      events: [{ type: 'start', t: 0, e: E0, ts: startedAt }]
    };
    await writeEnergyData(data);
    
    await saveSessions();
    console.log('[energy] session registered:', String(session_id));
    json(res, 200, { ok: true, session_id, E0 });
  } catch (e) {
    console.error('[energy] start error:', e);
    json(res, 400, { error: 'bad request' });
  }
}

async function handleEnergyCalibrate(req, res) {
  try {
    const body = await parseBody(req);
    console.log('[energy] calibrate request:', body);
    const { session_id, elapsed_min, user_e, heart_rate } = body;
    if (!session_id || elapsed_min == null || user_e == null) {
      console.warn('[energy] calibrate missing fields:', { session_id, elapsed_min, user_e });
      return json(res, 400, { error: 'session_id, elapsed_min, user_e required' });
    }

    const session = activeSessions.get(String(session_id));
    console.log('[energy] session lookup:', String(session_id), '→', session ? 'found' : 'NOT FOUND');
    const E0 = session?.E0 ?? 80;
    const projectId = session?.projectId ?? null;

    const data = await readEnergyData();
    const k = (projectId && data.projects[projectId]?.decay_rate) || data.default_decay_rate;

    const predictedE = Math.round(calcDecay(E0, k, elapsed_min) * 10) / 10;
    const delta = Math.round(predictedE) - user_e;

    // Log heart rate if available
    if (heart_rate != null) {
      console.log(`[energy] HR=${heart_rate} BPM, E_predicted=${predictedE}, E_user=${user_e}, delta=${delta}`);
    }

    // Record calibration with heart rate
    const calib = {
      session_id: Number(session_id),
      project_id: projectId,
      elapsed_min,
      predicted_e: predictedE,
      user_e,
      delta,
      heart_rate: heart_rate ?? null,
      ts: new Date().toISOString(),
    };
    data.calibrations.push(calib);
    if (data.calibrations.length > CALIBRATION_CAP) {
      data.calibrations = data.calibrations.slice(-CALIBRATION_CAP);
    }

    // Add calibrate event to session
    if (!data.sessions) data.sessions = {};
    if (!data.sessions[String(session_id)]) {
      data.sessions[String(session_id)] = { projectId, startedAt: new Date().toISOString(), events: [] };
    }
    data.sessions[String(session_id)].events.push({
      type: 'calibrate',
      t: elapsed_min,
      e: user_e,
      predicted: predictedE,
      hr: heart_rate ?? null,
      ts: calib.ts
    });

    // Learn: update project-level k if enough calibrations for this project
    const prevK = k;
    if (projectId) {
      const projCalibs = data.calibrations.filter(c => c.project_id === projectId);
      if (!data.projects[projectId]) {
        data.projects[projectId] = { decay_rate: data.default_decay_rate, last_seen_at: calib.ts, calibration_count: 0 };
      }
      data.projects[projectId].calibration_count = projCalibs.length;
      data.projects[projectId].last_seen_at = calib.ts;

      if (projCalibs.length >= LEARN_THRESHOLD) {
        const result = learnDecay(data.projects[projectId].decay_rate, E0, user_e, elapsed_min, heart_rate);
        if (!result.skipped) {
          data.projects[projectId].decay_rate = result.k;
        }
      }
    }

    // Update default k from weighted average of recent calibrations
    const recentCalibs = data.calibrations.slice(-20);
    if (recentCalibs.length >= LEARN_THRESHOLD) {
      let weightedSum = 0, weightTotal = 0;
      for (let i = 0; i < recentCalibs.length; i++) {
        const c = recentCalibs[i];
        const w = Math.pow(0.9, recentCalibs.length - 1 - i); // exponential recency weight
        if (c.elapsed_min >= MIN_ELAPSED) {
          const obsK = Math.max(K_MIN, Math.min(K_MAX, (80 - c.user_e) / c.elapsed_min));
          // HR adjustment: higher HR = faster decay
          const hrFactor = c.heart_rate ? Math.max(0.8, Math.min(1.5, c.heart_rate / 120)) : 1;
          weightedSum += obsK * w * hrFactor;
          weightTotal += w;
        }
      }
      if (weightTotal > 0) {
        data.default_decay_rate = Math.round(Math.max(K_MIN, Math.min(K_MAX, weightedSum / weightTotal)) * 1000) / 1000;
      }
    }

    await writeEnergyData(data);

    const newK = (projectId && data.projects[projectId]?.decay_rate) || data.default_decay_rate;
    const response = {
      predicted_e: predictedE,
      delta,
      decay_rate: newK,
      previous_decay_rate: prevK,
      heart_rate: heart_rate ?? null,
    };
    console.log('[energy] calibrate response:', response);
    json(res, 200, response);
  } catch (e) {
    console.error('[energy] calibrate error:', e);
    json(res, 400, { error: 'bad request' });
  }
}

async function handleEnergyStop(req, res) {
  try {
    const body = await parseBody(req);
    const { session_id } = body;
    if (!session_id) {
      return json(res, 400, { error: 'session_id required' });
    }

    const session = activeSessions.get(String(session_id));
    if (session) {
      session.stoppedAt = new Date().toISOString();
      await saveSessions();
      console.log('[energy] session stopped:', String(session_id), 'at', session.stoppedAt);
    }

    json(res, 200, { ok: true });
  } catch (e) {
    console.error('[energy] stop error:', e);
    json(res, 400, { error: 'bad request' });
  }
}

async function handleEnergyRest(req, res) {
  try {
    const body = await parseBody(req);
    console.log('[energy] rest request:', body);
    const { session_id, rest_type } = body;
    if (!session_id || !rest_type) {
      return json(res, 400, { error: 'session_id, rest_type required' });
    }

    const session = activeSessions.get(String(session_id));
    if (!session) {
      return json(res, 404, { error: 'session not found' });
    }

    // Calculate recovery amount
    let recovery;
    if (rest_type === 'small') {
      recovery = 10 + Math.random() * 10; // +10~20
    } else if (rest_type === 'large') {
      recovery = 50 + Math.random() * 10; // +50~60
    } else {
      return json(res, 400, { error: 'rest_type must be "small" or "large"' });
    }

    // Get current decay rate
    const data = await readEnergyData();
    const k = (session.projectId && data.projects[session.projectId]?.decay_rate) || data.default_decay_rate;

    // Calculate current energy on server side
    const baseE = session.currentE ?? session.E0;
    const lastReset = session.lastRestAt ? new Date(session.lastRestAt).getTime() : new Date(session.startedAt).getTime();
    const elapsedMin = (Date.now() - lastReset) / 60000;
    const currentEnergy = Math.max(-100, Math.min(100, baseE - k * elapsedMin));

    // Update session energy
    session.currentE = Math.min(100, currentEnergy + recovery);
    session.lastRestAt = new Date().toISOString();
    await saveSessions();

    // Add rest event to session
    const data2 = await readEnergyData();
    if (!data2.sessions) data2.sessions = {};
    if (!data2.sessions[String(session_id)]) {
      data2.sessions[String(session_id)] = { projectId: session.projectId, startedAt: session.startedAt, events: [] };
    }
    data2.sessions[String(session_id)].events.push({
      type: 'rest',
      subtype: rest_type,
      t: elapsedMin,
      eBefore: currentEnergy,
      eAfter: session.currentE,
      recovery: recovery,
      ts: session.lastRestAt
    });
    await writeEnergyData(data2);

    console.log(`[energy] ${rest_type} rest: base=${currentEnergy.toFixed(1)}, +${recovery.toFixed(1)}, new E=${session.currentE.toFixed(1)}`);

    json(res, 200, {
      recovery: Math.round(recovery * 10) / 10,
      current_e: Math.round(session.currentE * 10) / 10,
      rest_type,
    });
  } catch (e) {
    console.error('[energy] rest error:', e);
    json(res, 400, { error: 'bad request' });
  }
}

async function handleEnergyCurve(req, res) {
  try {
    const body = await parseBody(req);
    const { session_id, data } = body;
    if (!session_id || !Array.isArray(data)) {
      return json(res, 400, { error: 'session_id and data array required' });
    }

    const energyData = await readEnergyData();
    energyData.energyCurve = energyData.energyCurve || {};
    energyData.energyCurve[String(session_id)] = data.slice(-60); // Keep last 60 points
    await writeEnergyData(energyData);

    json(res, 200, { ok: true });
  } catch (e) {
    console.error('[energy] curve error:', e);
    json(res, 400, { error: 'bad request' });
  }
}

async function handleEnergySeries(req, res, sessionId) {
  const session = activeSessions.get(sessionId);
  const E0 = session?.E0 ?? 80;
  const projectId = session?.projectId ?? null;

  const data = await readEnergyData();
  const k = (projectId && data.projects[projectId]?.decay_rate) || data.default_decay_rate;

  // Calculate elapsed time from session start
  let maxT = 60; // default 60 min window
  if (session?.startedAt) {
    maxT = Math.max(1, (Date.now() - new Date(session.startedAt).getTime()) / 60000);
  }

  const sessionCalibs = data.calibrations.filter(c => String(c.session_id) === sessionId);
  const result = calcSeries(E0, k, sessionCalibs, maxT);

  json(res, 200, { ...result, current_e: Math.round(calcDecay(E0, k, maxT)), decay_rate: k, E0 });
}

async function handleEnergyDecay(req, res) {
  const data = await readEnergyData();
  const url = new URL(req.url, `http://${req.headers.host}`);
  const projectId = url.searchParams.get('project_id');

  const projectK = projectId ? data.projects[projectId]?.decay_rate : null;
  json(res, 200, {
    default_decay_rate: data.default_decay_rate,
    project_decay_rate: projectK,
    project_id: projectId,
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const path = url.pathname;

  if (path === '/api/current') return proxyCurrent(req, res);

  // Energy curve API
  if (path === '/api/energy/start' && req.method === 'POST') return handleEnergyStart(req, res);
  if (path === '/api/energy/calibrate' && req.method === 'POST') return handleEnergyCalibrate(req, res);
  if (path === '/api/energy/rest' && req.method === 'POST') return handleEnergyRest(req, res);
  if (path === '/api/energy/stop' && req.method === 'POST') return handleEnergyStop(req, res);
  if (path === '/api/energy/curve' && req.method === 'POST') return handleEnergyCurve(req, res);
  if (path.startsWith('/api/energy/series/')) {
    const sessionId = path.split('/').pop();
    return handleEnergySeries(req, res, sessionId);
  }
  if (path === '/api/energy/decay' && req.method === 'GET') return handleEnergyDecay(req, res);

  serveStatic(req, res, url.pathname);
});

await loadServerConfig();
await loadSessions();
server.listen(PORT, () => {
  const tag = apiTok ? 'configured' : 'unconfigured';
  console.log(`toggl-web: http://localhost:${PORT} [${tag}]`);
});
