// Ponytail: vanilla, no framework. Polls Toggl via same-origin proxy that holds the token server-side.
// The browser never sees the API token.

const THEMES = [
  'dracula-night','dracula-day','monokai-night','monokai-day',
  'catppuccin-mocha-night','catppuccin-mocha-day',
  'ios-night','ios-day','microsoft-night','microsoft-day',
];
const POLL_RUNNING = 5000;
const POLL_IDLE    = 30000;

const $ = id => document.getElementById(id);

// --- Theme ---
const cfg = { theme: localStorage.getItem('tw_theme') ?? 'dracula-night' };
document.documentElement.dataset.theme = cfg.theme;

// Function to determine if current theme is dark mode
function isDarkTheme(theme) {
  return theme.endsWith('-night');
}

// Function to toggle between day and night versions of the same theme family
function toggleDayNight(currentTheme, isDark) {
  if (isDark) {
    // Switch to day version
    return currentTheme.replace(/-night$/, '-day');
  } else {
    // Switch to night version
    return currentTheme.replace(/-day$/, '-night');
  }
}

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
    
    // Update dark mode toggle checkbox based on new theme
    const darkToggle = $('dark-mode-toggle');
    darkToggle.checked = isDarkTheme(cfg.theme);
  });
  
  // Initialize dark mode toggle checkbox
  const darkToggle = $('dark-mode-toggle');
  darkToggle.checked = isDarkTheme(cfg.theme);
  
  // Add event listener for dark mode toggle
  darkToggle.addEventListener('change', e => {
    const isCurrentlyDark = isDarkTheme(cfg.theme);
    const wantDark = e.target.checked;
    
    // Only update if we need to change
    if (isCurrentlyDark !== wantDark) {
      cfg.theme = toggleDayNight(cfg.theme, !wantDark); // Pass the opposite because toggleDayNight flips
      localStorage.setItem('tw_theme', cfg.theme);
      document.documentElement.dataset.theme = cfg.theme;
      
      // Update the theme selector to reflect the new theme
      sel.value = cfg.theme;
    }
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
}

function paintEntry(entry, isNewEntry = false) {
  $('time-entry').classList.add('running');
  $('project-name').textContent = entry.description || 'No description';

  const dot = $('project-dot');
  if (entry.project_name) {
    dot.style.background = entry.project_color || '';
    dot.classList.remove('hidden');
    $('description').textContent = entry.project_name;
  } else {
    dot.classList.add('hidden');
    $('description').textContent = 'No project';
  }
  
  // Reset prev to force update when starting new timer
  if (isNewEntry) {
    for (const k of ['H', 'M', 'S']) prev[k] = ['', ''];
    
    // Trigger immediate update
    if (entry.start) {
      const [H, M, S] = fmt((Date.now() - new Date(entry.start).getTime()) / 1000);
      applyDigits(H, M, S);
    }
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
})();
