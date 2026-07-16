// Ponytail: vanilla, no framework. Polls Toggl via same-origin proxy that holds the token server-side.
// The browser never sees the API token.

const THEMES = [
  'dracula-night','dracula-day','monokai-night','monokai-day',
  'catppuccin-mocha-night','catppuccin-mocha-day',
  'atom-one-night','atom-one-day',
  'mono-night','mono-day',
  'microsoft-night','microsoft-day',
];
const POLL_RUNNING = 5000;
const POLL_IDLE    = 30000;

const $ = id => document.getElementById(id);

// --- Theme ---
const cfg = { theme: localStorage.getItem('tw_theme') ?? 'dracula-night' };
document.documentElement.dataset.theme = cfg.theme;

{
  const sel = $('theme-select');
  for (const t of THEMES) {
    const opt = document.createElement('option');
    opt.value = t; opt.textContent = t;
    if (t === cfg.theme) opt.selected = true;
    sel.appendChild(opt);
  }
  sel.addEventListener('change', e => {
    cfg.theme = e.target.value;
    localStorage.setItem('tw_theme', cfg.theme);
    document.documentElement.dataset.theme = cfg.theme;
  });
}

// --- Flip clock state --
// Build the flip DOM once at mount; both row and stack share the same 12 .flip cards.
// CSS shows .row or .stack based on media query; flip animation lives on each .flip.
const state = { entry: null, error: null, pollTimer: null, tickTimer: null };

const FLIP_TEMPLATE = `
  <li class="flip-clock-before">
    <a href="#">
      <div class="up">
        <div class="shadow"></div>
        <div class="inn">0</div>
      </div>
      <div class="down">
        <div class="shadow"></div>
        <div class="inn">0</div>
      </div>
    </a>
  </li>
  <li class="flip-clock-active">
    <a href="#">
      <div class="up">
        <div class="shadow"></div>
        <div class="inn">0</div>
      </div>
      <div class="down">
        <div class="shadow"></div>
        <div class="inn">0</div>
      </div>
    </a>
  </li>
`;

function flipCard(key, pos) {
  const el = document.createElement('ul');
  el.className = 'flip';
  el.dataset.key = key;
  el.dataset.pos = String(pos);
  el.innerHTML = FLIP_TEMPLATE;
  return el;
}

function mountFlipClocks() {
  // Row (landscape): H0 H1 : M0 M1 : S0 S1
  const row = document.getElementById('flip-clock-row');
  const rowInner = document.createElement('div');
  rowInner.className = 'flip-row';
  const rowGroups = [
    [['H', 0], ['H', 1]],
    [['M', 0], ['M', 1]],
    [['S', 0], ['S', 1]],
  ];
  const seps = ['H-M', 'M-S'];
  
  // Create a new structure for the row layout with group containers
  const newRowStructure = document.createElement('div');
  newRowStructure.className = 'flip-row';
  
  // Create group containers for HH, MM, SS
  const groupContainers = [
    { key: 'H', cls: 'hh' },
    { key: 'M', cls: 'mm' },
    { key: 'S', cls: 'ss' }
  ];
  
  groupContainers.forEach((container, idx) => {
    if (idx > 0) {
      // Add separator between groups
      const sep = document.createElement('span');
      sep.className = 'flip-sep';
      sep.dataset.sep = `${groupContainers[idx-1].key}-${container.key}`;
      sep.textContent = ':';
      newRowStructure.appendChild(sep);
    }
    
    const groupDiv = document.createElement('div');
    groupDiv.className = `cell ${container.cls}`;
    
    // Add both digits for this group
    for (let p = 0; p < 2; p++) {
      const flipCardElement = flipCard(container.key, p);
      groupDiv.appendChild(flipCardElement);
    }
    
    newRowStructure.appendChild(groupDiv);
  });
  
  row.appendChild(newRowStructure);

  // Stack (portrait): 2x2 grid — HH | (empty) ; MM | SS
  const stack = document.getElementById('flip-clock-stack');
  [['H', 'hh'], ['M', 'mm'], ['S', 'ss']].forEach(([key, cls]) => {
    const cell = document.createElement('div');
    cell.className = `cell ${cls}`;
    [0, 1].forEach(p => cell.appendChild(flipCard(key, p)));
    stack.appendChild(cell);
  });
}

// Track previous digits per (key, pos) so we know which flap to animate.
const prev = { H: ['0','0'], M: ['0','0'], S: ['0','0'] };

const fmt = s => {
  s = Math.max(0, s | 0);
  return [
    String(Math.floor(s / 3600)).padStart(2, '0'),
    String(Math.floor((s % 3600) / 60)).padStart(2, '0'),
    String(s % 60).padStart(2, '0'),
  ];
};

// One .flip element exists in BOTH row and stack layouts (we keep them in sync).
function doFlip(card, newDigit) {
  const before = card.querySelector('.flip-clock-before');
  const active = card.querySelector('.flip-clock-active');

  if (!before || !active) return;

  const beforeUpInn = before.querySelector('.up .inn');
  const beforeDownInn = before.querySelector('.down .inn');
  const activeUpInn = active.querySelector('.up .inn');
  const activeDownInn = active.querySelector('.down .inn');

  // 检查是否已经在动画中
  if (card.classList.contains('play')) return;

  // 检查数字是否变化
  if (activeUpInn.textContent === newDigit) return;

  // 更新active元素为新数字
  activeUpInn.textContent = newDigit;
  activeDownInn.textContent = newDigit;

  // 添加play类触发动画
  card.classList.add('play');

  // 动画完成后（0.8秒），交换before和active
  setTimeout(() => {
    // 移除play类
    card.classList.remove('play');

    // 将active改为before
    active.classList.remove('flip-clock-active');
    active.classList.add('flip-clock-before');

    // 将旧的before改为active
    before.classList.remove('flip-clock-before');
    before.classList.add('flip-clock-active');

    // 更新before的数字为新数字
    beforeUpInn.textContent = newDigit;
    beforeDownInn.textContent = newDigit;
  }, 800);
}

// Final implementation — wires setDigits -> per-card doFlip.
function applyDigits(H, M, S) {
  const want = { H: H.split(''), M: M.split(''), S: S.split('') };
  for (const key of ['H', 'M', 'S']) {
    for (let pos = 0; pos < 2; pos++) {
      const w = want[key][pos];
      const p = prev[key][pos];
      prev[key][pos] = w;
      if (w === p) continue;
      document.querySelectorAll(`.flip[data-key="${key}"][data-pos="${pos}"]`)
        .forEach(card => doFlip(card, w));
    }
  }
}
applyDigits('00', '00', '00');

// --- UI helpers ---
function paintIdle() {
  $('time-entry').classList.remove('running');
  $('project-name').textContent = 'No entry running';
  $('description').textContent = 'Click in Toggl to start tracking';
  $('project-dot').classList.add('hidden');
  for (const k of ['H', 'M', 'S']) prev[k] = ['0', '0'];
  applyDigits('00', '00', '00');
  energyStop();
}

function paintEntry(entry, isNewEntry = false) {
  $('time-entry').classList.add('running');

  // Project name with dot
  const dot = $('project-dot');
  if (entry.project_name) {
    $('project-name').textContent = entry.project_name;
    const dotColor = entry.project_color || '';
    dot.style.background = dotColor;
    dot.style.setProperty('--dot-color', dotColor);
    dot.classList.remove('hidden');
  } else {
    $('project-name').textContent = 'No project';
    dot.classList.add('hidden');
  }

  // Entry description
  $('description').textContent = entry.description || 'No description';
  
  // Reset prev to force update when starting new timer
  if (isNewEntry) {
    for (const k of ['H', 'M', 'S']) prev[k] = ['', ''];

    // Trigger immediate update
    if (entry.start) {
      const [H, M, S] = fmt((Date.now() - new Date(entry.start).getTime()) / 1000);
      applyDigits(H, M, S);
    }

    energyStart(entry);
  }
}

function showError(type, msg, details) {
  state.error = { type };
  const app = document.getElementById('app');
  app.classList.remove('error-missing-token','error-network','error-api','error-config');
  app.classList.add('error-state', `error-${type}`);
  $('error-message').textContent = msg;
  $('error-details').textContent = details || 'No additional details provided.';
  $('error-container').hidden = false;
}

function clearError() {
  state.error = null;
  const app = document.getElementById('app');
  app.classList.remove('error-state','error-missing-token','error-network','error-api','error-config');
  $('error-container').hidden = true;
}

// --- Network (no token sent) ---
const FETCH_TIMEOUT_MS = 8000;

async function fetchEntry() {
  let resp;
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    resp = await fetch('/api/current', { cache: 'no-store', signal: ctrl.signal });
  } catch (e) {
    const isTimeout = e.name === 'AbortError';
    return showError('network', isTimeout ? 'Network timeout' : 'Network error', String(e));
  } finally {
    clearTimeout(to);
  }
  if (resp.status === 503) {
    return showError('config', 'Server not configured', 'Set TOGGL_URL and TOGGL_TOKEN on the server, or place them in config.yml.');
  }
  if (!resp.ok) {
    return showError('api', `API error ${resp.status}`, resp.status === 401 || resp.status === 403 ? 'Token invalid on the server.' : 'Upstream failure.');
  }
  let data = null;
  try { 
    data = await resp.json(); 
  } catch (e) { 
    return showError('api', 'Bad response', 'Not JSON'); 
  }
  clearError();
  // Check if the response is valid but has no active entry
  if (data === null || (typeof data === 'object' && Object.keys(data).length === 0) || !data.id) {
    state.entry = null;
    paintIdle();
  } else {
    // Check if this is a new entry (different ID or first entry)
    const isNewEntry = !state.entry || state.entry.id !== data.id;
    
    // Valid entry with an ID
    state.entry = data;
    paintEntry(data, isNewEntry);
    tick();
  }
}

function tick() {
  stopTick();
  if (!state.entry?.start) return;
  const apply = () => {
    if (!state.entry?.start) return;
    const [H,M,S] = fmt((Date.now() - new Date(state.entry.start).getTime()) / 1000);
    applyDigits(H, M, S);
  };
  apply();
  state.tickTimer = setInterval(apply, 1000);
}
function stopTick() { if (state.tickTimer) clearInterval(state.tickTimer); state.tickTimer = null; }

// --- Wake Lock (keep screen on) ---
let wakeLock = null;

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
      console.log('Wake Lock active');
      
      wakeLock.addEventListener('release', () => {
        console.log('Wake Lock released');
      });
    }
  } catch (err) {
    console.error('Wake Lock failed:', err);
  }
}

function handleVisibilityChange() {
  if (document.visibilityState === 'visible' && wakeLock === null) {
    requestWakeLock();
  }
}

// ── Energy Curve ──────────────────────────────────────────────────────────────
const energy = {
  sessionId: null,
  E0: 80,
  currentE: 80,
  decayRate: 2.0,
  hrData: [], // rolling array for HR display {t, hr}
  startedAt: null,
  lastResetAt: null, // track when last rest/calibration happened
  curveTimer: null,
  energyCurve: [],
  restEvents: [], // [{type, elapsedMin, energyBefore, energyAfter}]
  hrDevice: null,
  hrCharacteristic: null,
  hrValue: null,
};

function getElapsedMin() {
  if (!energy.startedAt) return 0;
  return (Date.now() - energy.startedAt) / 60000;
}

function getEnergyColor(val) {
  if (val > 20) return 'var(--success)';
  if (val > -20) return 'var(--warning)';
  return 'var(--error)';
}

function formatEnergy(val) {
  return (val > 0 ? '+' : '') + Math.round(val);
}

function drawHeartbeat() {
  const canvas = $('energy-heartbeat');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  ctx.scale(dpr, dpr);

  const w = rect.width;
  const h = rect.height;
  const energyData = energy.energyCurve;
  const hrData = energy.hrData;

  ctx.clearRect(0, 0, w, h);

  // Show 1 hour window (60 minutes)
  const maxPoints = 60;
  const step = w / (maxPoints - 1);

  // Draw energy curve (purple)
  if (energyData.length >= 2) {
    const currentE = energyData[energyData.length - 1];
    let color = '#50fa7b';
    if (currentE <= -20) color = '#ff5555';
    else if (currentE <= 20) color = '#ffb86c';

    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const visibleData = energyData.slice(-maxPoints);
    const mapY = (val) => h - ((val + 100) / 200) * h;

    ctx.beginPath();
    visibleData.forEach((val, i) => {
      const x = i * step;
      const y = mapY(val);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  // Draw heart rate curve (red)
  if (hrData.length >= 2) {
    ctx.strokeStyle = '#ff5555';
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.7;

    const visibleHR = hrData.slice(-maxPoints);
    const mapHRY = (val) => h - ((val - 40) / 80) * h; // 40-120 BPM range

    ctx.beginPath();
    visibleHR.forEach((point, i) => {
      const x = i * step;
      const y = mapHRY(point.hr);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

// ── Heart Rate (Web Bluetooth) ────────────────────────────────────────────────
async function connectHR() {
  if (!navigator.bluetooth) {
    alert('浏览器不支持 Web Bluetooth，请使用 Chrome/Edge');
    return;
  }

  try {
    console.log('[hr] requesting device...');
    const device = await navigator.bluetooth.requestDevice({
      filters: [{ services: ['heart_rate'] }],
    });

    device.addEventListener('gattserverdisconnected', () => {
      console.log('[hr] disconnected');
      energy.hrDevice = null;
      energy.hrCharacteristic = null;
      energy.hrValue = null;
      $('energy-hr-btn').classList.remove('connected');
      $('energy-hr-value').classList.add('hidden');
      // Hide energy section if no timer running
      if (!energy.sessionId) {
        $('energy-section').hidden = true;
      }
    });

    console.log('[hr] connecting...');
    const server = await device.gatt.connect();
    const service = await server.getPrimaryService('heart_rate');
    const characteristic = await service.getCharacteristic('heart_rate_measurement');

    energy.hrDevice = device;
    energy.hrCharacteristic = characteristic;

    characteristic.addEventListener('characteristicvaluechanged', (event) => {
      const value = event.target.value;
      const flags = value.getUint8(0);
      const heartRate = (flags & 0x01)
        ? value.getUint16(1, true)
        : value.getUint8(1);

      energy.hrValue = heartRate;
      const hrEl = $('energy-hr-value');
      hrEl.textContent = heartRate;
      hrEl.classList.remove('hidden');
    });

    await characteristic.startNotifications();
    $('energy-hr-btn').classList.add('connected');
    // Show energy section when HR connected (even without timer)
    $('energy-section').hidden = false;
    console.log('[hr] connected');
  } catch (e) {
    console.error('[hr] connection failed:', e);
    if (e.name !== 'NotFoundError') {
      alert('心率连接失败: ' + e.message);
    }
  }
}

async function disconnectHR() {
  if (energy.hrDevice?.gatt?.connected) {
    energy.hrDevice.gatt.disconnect();
  }
  energy.hrDevice = null;
  energy.hrCharacteristic = null;
  energy.hrValue = null;
  $('energy-hr-btn').classList.remove('connected');
  $('energy-hr-value').classList.add('hidden');
}

async function energyStart(entry) {
  console.log('[energy] starting session for entry:', entry.id);
  energy.sessionId = entry.id;
  energy.E0 = 80;
  energy.currentE = 80;
  energy.startedAt = new Date(entry.start).getTime();
  energy.lastResetAt = energy.startedAt;
  energy.energyCurve = [80, 80];  // 至少2个点才能画线

  try {
    const startResp = await fetch('/api/energy/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        session_id: entry.id,
        project_id: entry.project_id,
        E0: energy.E0,
      }),
    });
    const startData = await startResp.json();
    
    // If session was restored, use server's current state
    if (startData.restored) {
      energy.currentE = startData.currentE;
      // Set lastResetAt to now so we don't re-decay the already-decayed value
      energy.lastResetAt = Date.now();
      energy.decayRate = startData.decayRate;
      // Only override if server has actual curve data
      if (startData.energyCurve && startData.energyCurve.length > 0) {
        energy.energyCurve = startData.energyCurve;
      }
      energy.restEvents = startData.restEvents || [];
      console.log('[energy] session restored: currentE=', energy.currentE, 'decayRate=', energy.decayRate, 'energyCurve=', energy.energyCurve.length, 'restEvents=', energy.restEvents.length);
    } else {
      // New session, fetch decay rate
      const resp = await fetch(`/api/energy/decay?project_id=${entry.project_id || ''}`);
      const data = await resp.json();
      energy.decayRate = data.project_decay_rate || data.default_decay_rate;
      console.log('[energy] decay rate:', energy.decayRate);
    }
  } catch (e) {
    console.warn('[energy] start failed:', e);
  }

  $('energy-section').hidden = false;
  updateEnergyDisplay();
  drawHeartbeat();  // Draw immediately to show historical data
  energyStartCurve();
  energyScheduleUpdate();
}

function energyStop() {
  // Record stop time on server before clearing session
  if (energy.sessionId) {
    fetch('/api/energy/stop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: energy.sessionId }),
    }).catch(err => console.warn('[energy] stop notify failed:', err));
  }

  energy.sessionId = null;
  energy.startedAt = null;
  energy.energyCurve = [];
  energy.hrData = [];
  $('energy-section').hidden = true;
  if (energy.updateTimer) clearInterval(energy.updateTimer);
  if (energy.curveTimer) clearInterval(energy.curveTimer);
  energy.updateTimer = null;
  energy.curveTimer = null;
}

function energyScheduleUpdate() {
  if (energy.updateTimer) clearInterval(energy.updateTimer);
  energy.updateTimer = setInterval(() => updateEnergyDisplay(), 60000);
}

function energyStartCurve() {
  if (energy.curveTimer) clearInterval(energy.curveTimer);
  energy.curveTimer = setInterval(() => {
    if (!energy.lastResetAt) return;
    const elapsed = (Date.now() - energy.lastResetAt) / 60000;
    const currentE = Math.max(-100, Math.min(100, energy.currentE - energy.decayRate * elapsed));
    energy.energyCurve.push(currentE);
    // Keep data for 1 hour (60 points at 1-min interval)
    if (energy.energyCurve.length > 60) energy.energyCurve = energy.energyCurve.slice(-60);

    // Record HR data every minute
    if (energy.hrValue != null) {
      energy.hrData.push({ hr: energy.hrValue });
      if (energy.hrData.length > 60) energy.hrData = energy.hrData.slice(-60);
    }

    drawHeartbeat();

    // Persist energy curve to server
    if (energy.sessionId) {
      fetch('/api/energy/curve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: energy.sessionId,
          data: energy.energyCurve,
        }),
      }).catch(err => console.warn('[energy] curve persist failed:', err));
    }
  }, 60000); // Update every 1 minute
  drawHeartbeat();
}

function updateEnergyDisplay() {
  if (!energy.lastResetAt) return;
  const elapsed = (Date.now() - energy.lastResetAt) / 60000;
  // Calculate current energy: start from currentE (which includes rest recovery), apply decay
  const currentE = Math.max(-100, Math.min(100, energy.currentE - energy.decayRate * elapsed));
  const valEl = $('energy-value');
  valEl.textContent = formatEnergy(currentE);
  valEl.style.color = getEnergyColor(currentE);
}

function schedulePoll() {
  if (state.pollTimer) clearTimeout(state.pollTimer);
  const delay = state.entry ? POLL_RUNNING : POLL_IDLE;
  state.pollTimer = setTimeout(async () => {
    await fetchEntry();
    schedulePoll();
  }, delay);
}

(async () => {
  mountFlipClocks();
  await fetchEntry();
  schedulePoll();

  // Request wake lock to keep screen on
  await requestWakeLock();
  document.addEventListener('visibilitychange', handleVisibilityChange);

  // Rotation button
  const rotateBtn = $('rotate-btn');
  if (rotateBtn) {
    rotateBtn.addEventListener('click', () => {
      document.body.classList.toggle('rotated');
    });
  }

  // Touch devices: toggle theme bar on blank area tap
  const isTouchDevice = matchMedia('(hover: none) and (pointer: coarse)').matches;
  if (isTouchDevice) {
    const themeBar = document.querySelector('.theme-bar');
    document.addEventListener('click', (e) => {
      // Check if click target has interactive elements
      const interactive = e.target.closest('button, select, input, a, .theme-bar');
      if (!interactive) {
        themeBar.classList.toggle('theme-bar-visible');
      }
    });
  }

  // Heart rate connect/disconnect
  const hrBtn = $('energy-hr-btn');
  if (hrBtn) {
    hrBtn.addEventListener('click', () => {
      if (energy.hrDevice?.gatt?.connected) {
        disconnectHR();
      } else {
        connectHR();
      }
    });
  }

  // Energy calibration button + input + confirm
  const calibrateBtn = $('energy-calibrate-btn');
  const calibrateInput = $('energy-input');
  const calibrateConfirm = $('energy-calibrate-confirm');

  if (calibrateBtn && calibrateInput && calibrateConfirm) {
    // Click calibrate button to expand/collapse input
    calibrateBtn.addEventListener('click', () => {
      if (calibrateBtn.classList.contains('active')) {
        // Collapse
        calibrateBtn.classList.remove('active');
        calibrateInput.classList.add('hidden');
        calibrateInput.value = '';
        calibrateConfirm.classList.add('hidden');
      } else {
        // Expand
        calibrateBtn.classList.add('active');
        calibrateInput.classList.remove('hidden');
        calibrateInput.focus();
      }
    });

    // Show confirm button when input has value
    calibrateInput.addEventListener('input', () => {
      if (calibrateInput.value.trim() !== '') {
        calibrateConfirm.classList.remove('hidden');
      } else {
        calibrateConfirm.classList.add('hidden');
      }
    });

    // Click confirm to submit
    calibrateConfirm.addEventListener('click', async () => {
      const val = parseInt(calibrateInput.value, 10);
      if (isNaN(val) || val < -100 || val > 100) {
        calibrateInput.style.borderColor = 'var(--error)';
        setTimeout(() => calibrateInput.style.borderColor = '', 1000);
        return;
      }
      if (!energy.sessionId) {
        console.warn('[energy] no active session');
        return;
      }
      try {
        const resp = await fetch('/api/energy/calibrate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            session_id: energy.sessionId,
            elapsed_min: Math.round(getElapsedMin() * 10) / 10,
            user_e: val,
            heart_rate: energy.hrValue,
          }),
        });
        const data = await resp.json();
        console.log('[energy] calibrate response:', data);
        if (data.decay_rate && data.decay_rate !== data.previous_decay_rate) {
          energy.decayRate = data.decay_rate;
        }
        // Reset UI state
        calibrateInput.value = '';
        calibrateInput.classList.add('hidden');
        calibrateConfirm.classList.add('hidden');
        calibrateBtn.classList.remove('active');
        updateEnergyDisplay();
      } catch (err) {
        console.warn('[energy] calibrate failed:', err);
      }
    });
  }

  // Rest buttons
  const restSmallBtn = $('energy-rest-small');
  const restLargeBtn = $('energy-rest-large');

  async function handleRest(restType) {
    if (!energy.sessionId) {
      console.warn('[energy] no active session');
      return;
    }
    try {
      const resp = await fetch('/api/energy/rest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: energy.sessionId,
          rest_type: restType,
        }),
      });
      const data = await resp.json();
      console.log('[energy] rest response:', data);
      // Update currentE and reset the decay reference point
      energy.currentE = data.current_e;
      energy.lastResetAt = Date.now();
      updateEnergyDisplay();
    } catch (err) {
      console.warn('[energy] rest failed:', err);
    }
  }

  if (restSmallBtn) {
    restSmallBtn.addEventListener('click', () => handleRest('small'));
  }
  if (restLargeBtn) {
    restLargeBtn.addEventListener('click', () => handleRest('large'));
  }
})();
