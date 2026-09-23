import { createCanvas, GlobalFonts } from '@napi-rs/canvas';

// 注册字体
GlobalFonts.registerFromPath('/Users/maira_yuki_/Library/Fonts/DIN Condensed Bold.ttf', 'DIN Condensed');
GlobalFonts.registerFromPath('/System/Library/Fonts/STHeiti Medium.ttc', 'STHeiti');

const CANVAS_W = 142;
const CANVAS_H = 428;

const THEMES = {
  'dracula-night': { background: '#282a36', surface: '#44475a', primary: '#bd93f9', text: '#f8f8f2', textMuted: '#6272a4' },
  'dracula-day': { background: '#f8f9fa', surface: '#e9ecef', primary: '#8b5cf6', text: '#212529', textMuted: '#6c757d' },
  'monokai-night': { background: '#272822', surface: '#3e3d32', primary: '#f92672', text: '#f8f8f2', textMuted: '#75715e' },
  'monokai-day': { background: '#f5f5f5', surface: '#e0e0e0', primary: '#e74c3c', text: '#333333', textMuted: '#75715e' },
  'catppuccin-mocha-night': { background: '#1e1e2e', surface: '#313244', primary: '#cba6f7', text: '#cdd6f4', textMuted: '#a6adc8' },
  'catppuccin-mocha-day': { background: '#eff1f5', surface: '#e6e9ef', primary: '#8839ef', text: '#4c4f69', textMuted: '#6c6f85' },
  'npcent-night': { background: '#0a0a0a', surface: '#1a1a1a', primary: '#ff5624', text: '#f9fafb', textMuted: '#9ca3af' },
  'npcent-day': { background: '#f9fafb', surface: '#e5e7eb', primary: '#ff5624', text: '#111827', textMuted: '#6b7280' },
  'sspai-night': { background: '#1a1a1a', surface: '#2a2a2a', primary: '#d82020', text: '#f5f5f7', textMuted: '#999999' },
  'sspai-day': { background: '#ffffff', surface: '#f5f5f7', primary: '#d82020', text: '#333333', textMuted: '#999999' },
};

function fmt(s) {
  s = Math.max(0, s | 0);
  return [
    String(Math.floor(s / 3600)).padStart(2, '0'),
    String(Math.floor((s % 3600) / 60)).padStart(2, '0'),
    String(s % 60).padStart(2, '0'),
  ];
}

function truncateText(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let truncated = text;
  while (truncated.length > 0 && ctx.measureText(truncated + '...').width > maxWidth) {
    truncated = truncated.slice(0, -1);
  }
  return truncated + '...';
}

export function renderTime(entry, themeName = 'dracula-night') {
  const colors = THEMES[themeName] || THEMES['dracula-night'];
  const canvas = createCanvas(CANVAS_W, CANVAS_H);
  const ctx = canvas.getContext('2d');

  let hh = '00', mm = '00', ss = '00';
  let projectName = 'No project';
  let description = 'No entry running';

  if (!entry?.start) {
    // ponytail: waiting state — same pulse as the browser canvas, e-ink safe (1Hz).
    const phase = Math.floor(Date.now() / 1000) % 2;
    ctx.fillStyle = colors.background;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    ctx.fillStyle = colors.textMuted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `500 18px "STHeiti", sans-serif`;
    ctx.fillText('等待计时开始', CANVAS_W / 2, CANVAS_H / 2 - 30);

    ctx.fillStyle = phase === 0 ? colors.primary : colors.textMuted;
    ctx.beginPath();
    ctx.arc(CANVAS_W / 2, CANVAS_H / 2 + 10, 6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = colors.textMuted;
    ctx.font = `400 11px "STHeiti", sans-serif`;
    ctx.fillText('waiting for timer', CANVAS_W / 2, CANVAS_H - 20);
    return canvas.toBuffer('image/jpeg', { quality: 0.9 });
  }

  const elapsed = (Date.now() - new Date(entry.start).getTime()) / 1000;
  [hh, mm, ss] = fmt(elapsed);
  projectName = entry.project_name || 'No project';
  description = entry.description || 'No description';

  // Background
  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // Layout: vertical time blocks
  const centerX = CANVAS_W / 2;
  const startY = 100;
  const blockHeight = 70;
  const gap = 28;

  function drawTimeBlock(value, label, y) {
    ctx.fillStyle = colors.primary;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 56px "DIN Condensed", sans-serif`;
    ctx.fillText(value, centerX, y);

    const lineY = y + 22;
    ctx.strokeStyle = colors.textMuted;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(centerX - 30, lineY);
    ctx.lineTo(centerX + 30, lineY);
    ctx.stroke();

    ctx.fillStyle = colors.textMuted;
    ctx.font = `400 14px "STHeiti", sans-serif`;
    ctx.fillText(label, centerX, lineY + 20);
  }

  drawTimeBlock(hh, '小时', startY);
  drawTimeBlock(mm, '分钟', startY + blockHeight + gap);
  drawTimeBlock(ss, '秒钟', startY + (blockHeight + gap) * 2);

  // Bottom section
  const bottomY = CANVAS_H - 45;
  const maxTextWidth = CANVAS_W - 20;

  ctx.fillStyle = colors.text;
  ctx.font = `600 13px "STHeiti", sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(truncateText(ctx, description, maxTextWidth), centerX, bottomY);

  const projY = bottomY + 18;
  const dotRadius = 4;
  const dotColor = entry?.project_color || colors.primary;
  const projText = entry?.project_name || 'No project';

  ctx.font = `400 11px "STHeiti", sans-serif`;
  ctx.textBaseline = 'middle';
  const projMaxWidth = maxTextWidth - dotRadius * 2 - 6;
  const displayText = truncateText(ctx, projText, projMaxWidth);
  const textWidth = ctx.measureText(displayText).width;
  const totalWidth = dotRadius * 2 + 6 + textWidth;
  const startX = centerX - totalWidth / 2;

  ctx.fillStyle = dotColor;
  ctx.beginPath();
  ctx.arc(startX + dotRadius, projY, dotRadius, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = colors.textMuted;
  ctx.textAlign = 'left';
  ctx.fillText(displayText, startX + dotRadius * 2 + 6, projY);

  return canvas.toBuffer('image/jpeg', { quality: 0.9 });
}
