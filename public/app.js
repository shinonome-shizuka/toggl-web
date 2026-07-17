const THEMES = [
  'dracula-night','dracula-day','monokai-night','monokai-day',
  'catppuccin-mocha-night','catppuccin-mocha-day',
  'npcent-night','npcent-day',
  'sspai-night','sspai-day',
];

const UPLOAD_URL = '/api/image-upload';
const UPLOAD_INTERVAL = 1000;
const CANVAS_W = 142;
const CANVAS_H = 428;
const POLL_RUNNING = 5000;
const POLL_IDLE    = 30000;
const FETCH_TIMEOUT_MS = 8000;

const $ = id => document.getElementById(id);

// --- Theme ---
let currentTheme = localStorage.getItem('tw_theme') ?? 'dracula-night';
document.documentElement.dataset.theme = currentTheme;

{
  const sel = $('theme-select');
  for (const t of THEMES) {
    const opt = document.createElement('option');
    opt.value = t;
    opt.textContent = t;
    if (t === currentTheme) opt.selected = true;
    sel.appendChild(opt);
  }
  sel.addEventListener('change', e => {
    currentTheme = e.target.value;
    localStorage.setItem('tw_theme', currentTheme);
    document.documentElement.dataset.theme = currentTheme;
  });
}

// --- Canvas renderer ---
const canvas = $('canvas');
const ctx = canvas.getContext('2d');

function getThemeColors() {
  const style = getComputedStyle(document.documentElement);
  return {
    background: style.getPropertyValue('--background').trim(),
    primary: style.getPropertyValue('--primary').trim(),
    text: style.getPropertyValue('--text').trim(),
    textMuted: style.getPropertyValue('--text-muted').trim(),
  };
}

const fmt = s => {
  s = Math.max(0, s | 0);
  return [
    String(Math.floor(s / 3600)).padStart(2, '0'),
    String(Math.floor((s % 3600) / 60)).padStart(2, '0'),
    String(s % 60).padStart(2, '0'),
  ];
};

// --- Toggl state ---
const toggl = { entry: null, pollTimer: null, lastSeenEntryId: null };

async function fetchEntry() {
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const resp = await fetch('/api/current', { cache: 'no-store', signal: ctrl.signal });
    clearTimeout(to);
    if (!resp.ok) return;
    const data = await resp.json();
    if (data === null || !data.id) {
      toggl.entry = null;
    } else {
      toggl.entry = data;
    }
    onEntryChanged();
  } catch (e) {
    console.error('[toggl]', e.message);
  } finally {
    clearTimeout(to);
  }
}

// ponytail: detect running→stopped transition and push one waiting frame,
// then halt the stream until a new timer starts.
function onEntryChanged() {
  const id = toggl.entry?.id ?? null;
  const wasRunning = toggl.lastSeenEntryId != null;
  toggl.lastSeenEntryId = id;
  if (id) return; // still running — nothing to do
  if (!wasRunning) return;
  if (!uploadTimer) return;
  uploadFrame();       // render waiting screen, push it
  stopUpload();        // then stop the stream
  setStatus('idle', 'device: idle · timer not running');
}

function schedulePoll() {
  if (toggl.pollTimer) clearTimeout(toggl.pollTimer);
  const delay = toggl.entry ? POLL_RUNNING : POLL_IDLE;
  toggl.pollTimer = setTimeout(async () => {
    await fetchEntry();
    schedulePoll();
  }, delay);
}

function renderTime() {
  const colors = getThemeColors();

  // ponytail: waiting state — no timer running. Pulse a dot so the e-ink panel
  // doesn't show a frozen "00:00:00" frame. Phase from wall clock → e-ink safe
  // (≈1 Hz, two-step, never sub-100ms flicker).
  if (!toggl.entry?.start) {
    const phase = Math.floor(Date.now() / 1000) % 2; // 0 / 1, 1s cadence
    ctx.fillStyle = colors.background;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    ctx.fillStyle = colors.textMuted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `500 18px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    ctx.fillText('等待计时开始', CANVAS_W / 2, CANVAS_H / 2 - 30);

    // Pulse dot — e-ink friendly 2-state animation
    ctx.fillStyle = phase === 0 ? colors.primary : colors.textMuted;
    ctx.beginPath();
    ctx.arc(CANVAS_W / 2, CANVAS_H / 2 + 10, 6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = colors.textMuted;
    ctx.font = `400 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    ctx.fillText('waiting for timer', CANVAS_W / 2, CANVAS_H - 20);
    return;
  }

  // Calculate elapsed time from Toggl entry
  let hh = '00', mm = '00', ss = '00';
  let projectName = 'No project';
  let description = 'No entry running';

  const elapsed = (Date.now() - new Date(toggl.entry.start).getTime()) / 1000;
  [hh, mm, ss] = fmt(elapsed);
  projectName = toggl.entry.project_name || 'No project';
  description = toggl.entry.description || 'No description';

  // Background
  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // Layout: vertical time blocks
  const centerX = CANVAS_W / 2;
  const startY = 100;
  const blockHeight = 70;
  const gap = 28;

  // Draw time block
  function drawTimeBlock(value, label, y) {
    // Large number
    ctx.fillStyle = colors.primary;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 56px "DIN Condensed", "DIN", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    ctx.fillText(value, centerX, y);

    // Separator line
    const lineY = y + 22;
    ctx.strokeStyle = colors.textMuted;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(centerX - 30, lineY);
    ctx.lineTo(centerX + 30, lineY);
    ctx.stroke();

    // Label
    ctx.fillStyle = colors.textMuted;
    ctx.font = `400 14px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    ctx.fillText(label, centerX, lineY + 20);
  }

  // Draw HH, MM, SS
  drawTimeBlock(hh, '小时', startY);
  drawTimeBlock(mm, '分钟', startY + blockHeight + gap);
  drawTimeBlock(ss, '秒钟', startY + (blockHeight + gap) * 2);

  // Helper: truncate text with ellipsis
  function truncateText(text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let truncated = text;
    while (truncated.length > 0 && ctx.measureText(truncated + '...').width > maxWidth) {
      truncated = truncated.slice(0, -1);
    }
    return truncated + '...';
  }

  // Bottom section: Project & Description
  const bottomY = CANVAS_H - 45;
  const maxTextWidth = CANVAS_W - 20;
  ctx.fillStyle = colors.text;
  ctx.font = `600 13px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(truncateText(description, maxTextWidth), centerX, bottomY);

  // Project dot + name
  const projY = bottomY + 18;
  const dotRadius = 4;
  const dotColor = toggl.entry?.project_color || colors.primary;
  const projText = toggl.entry?.project_name || 'No project';

  ctx.font = `400 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
  ctx.textBaseline = 'middle';
  const projMaxWidth = maxTextWidth - dotRadius * 2 - 6;
  const displayText = truncateText(projText, projMaxWidth);
  const textWidth = ctx.measureText(displayText).width;
  const totalWidth = dotRadius * 2 + 6 + textWidth;
  const startX = centerX - totalWidth / 2;

  // Draw dot
  ctx.fillStyle = dotColor;
  ctx.beginPath();
  ctx.arc(startX + dotRadius, projY, dotRadius, 0, Math.PI * 2);
  ctx.fill();

  // Draw project name
  ctx.fillStyle = colors.textMuted;
  ctx.textAlign = 'left';
  ctx.fillText(displayText, startX + dotRadius * 2 + 6, projY);
}

// --- Upload loop ---
let uploadTimer = null;
let uploading = false;

async function uploadFrame() {
  if (uploading) return;
  uploading = true;

  try {
    renderTime();

    const blob = await new Promise(resolve => {
      canvas.toBlob(resolve, 'image/jpeg', 0.9);
    });

    if (!blob) return;

    await fetch(UPLOAD_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'image/jpeg' },
      body: blob,
    });
    setStatus('online', 'device: streaming 1 fps');
  } catch (err) {
    console.error('[upload]', err.message);
    setStatus('error', `device: offline (${err.message})`);
  } finally {
    uploading = false;
  }
}

function setStatus(state, text) {
  const el = $('status');
  if (!el) return;
  el.dataset.state = state;
  el.textContent = text;
}

function startUpload() {
  if (uploadTimer) return;
  uploadFrame();
  uploadTimer = setInterval(uploadFrame, UPLOAD_INTERVAL);
  $('upload-toggle').classList.add('active');
  $('upload-toggle').setAttribute('aria-pressed', 'true');
  $('upload-toggle').textContent = 'Stop';
  setStatus('online', 'device: starting…');
}

function stopUpload() {
  if (uploadTimer) {
    clearInterval(uploadTimer);
    uploadTimer = null;
  }
  $('upload-toggle').classList.remove('active');
  $('upload-toggle').setAttribute('aria-pressed', 'false');
  $('upload-toggle').textContent = 'Auto';
  setStatus('idle', 'device: paused');
}

// --- Manual send ---
$('send-btn').addEventListener('click', () => {
  uploadFrame();
});

// --- Init ---
$('upload-toggle').addEventListener('click', () => {
  if (uploadTimer) {
    stopUpload();
  } else {
    startUpload();
  }
});

// Start Toggl polling
(async () => {
  await fetchEntry();
  setStatus(toggl.entry ? 'online' : 'idle',
            toggl.entry ? `timer: ${toggl.entry.description || toggl.entry.project_name || 'running'}` : 'device: idle · timer not running');
  schedulePoll();
})();

// Initial render
renderTime();

// Update canvas every second (for elapsed time calculation)
setInterval(renderTime, 1000);
