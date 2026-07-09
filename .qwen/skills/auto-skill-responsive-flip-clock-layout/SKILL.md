---
name: responsive-flip-clock-layout
description: Implement responsive flip clock layouts with adjustable card sizes, adaptive spacing, and correct two-layer flip animation (before/active pattern) for different screen orientations
source: auto-skill
extracted_at: '2026-07-08T09:30:00.000Z'
---

# Responsive Flip Clock Layout Skill

## Overview
This skill provides a methodology for implementing responsive flip clock layouts that adapt to different screen orientations (landscape/portrait) with adjustable card sizes and adaptive spacing.

## Implementation Approach

### 1. HTML Structure
- Maintain shared flip card elements for both landscape and portrait layouts
- Use CSS Grid and Flexbox to control layout in different orientations
- Ensure each flip card has consistent data attributes (data-key, data-pos) for synchronization
- Create separate containers for HH, MM, and SS groups to enable independent spacing controls

### 2. JavaScript Structure
- Modify the mountFlipClocks function to create separate div containers for HH, MM, and SS groups
- Each group container holds its respective digit pairs (H0, H1 for HH group, etc.)
- Maintain the flip card creation function to ensure proper data attributes
- Add separators between groups while keeping digits within groups in their own containers

### 2. CSS Layout for Different Orientations

#### Landscape Mode (Row Layout)
```css
.flip-clock.row {
  display: flex;
  gap: calc(var(--flip-w) * 0.4); /* Original spacing between groups */
}
.flip-clock.row .flip-row {
  gap: calc(var(--flip-w) * 0.18); /* Original spacing between HH/MM */
}

/* Enlarge specific cards in landscape */
.flip-clock.row .flip[data-key="H"],
.flip-clock.row .flip[data-key="M"] {
  width: calc(var(--flip-w) * 1.5); /* 1.5x larger than default */
  height: calc(var(--flip-h) * 1.5);
  --flip-font: calc(var(--flip-h) * 1.5);
  --flip-rad: calc(var(--flip-w) * 1.5 * 0.08);
}

/* Adjust S cards to remain smaller */
.flip-clock.row .flip[data-key="S"] {
  width: calc(var(--flip-w) * 0.55);
  height: calc(var(--flip-h) * 0.45);
  --flip-font: calc(var(--flip-h) * 0.45);
  --flip-rad: calc(var(--flip-w) * 0.55 * 0.08);
  align-self: flex-end;
}

/* Reduce gap between S0 and S1 digits */
.flip-clock.row .cell.ss {
  gap: calc(var(--flip-w) * 0.05) !important;
  display: flex !important;
  align-items: flex-end !important;
}
```

#### Portrait Mode (Stack Layout)
```css
@media (max-aspect-ratio: 8/10) {
  .flip-clock.row { display: none; }
  .flip-clock.stack {
    display: grid;
    grid-template-areas:
      "hh hh"
      "mm ss";
    grid-template-columns: min-content min-content;
    grid-template-rows: auto auto;
    column-gap: calc(var(--flip-w) * 0.25);
    row-gap: calc(var(--flip-w) * 0.35);
    justify-content: start;
    align-items: end;
  }

  .flip-clock.stack .cell.hh {
    grid-area: hh;
    justify-self: start;
  }
  .flip-clock.stack .cell.mm {
    grid-area: mm;
    justify-self: start;
    justify-content: flex-start;
    display: flex;
  }
  .flip-clock.stack .cell.ss {
    grid-area: ss;
    justify-self: start;
    justify-content: flex-start;
    display: flex;
  }

  /* Enlarge specific cards in portrait */
  .flip-clock.stack .flip[data-key="H"],
  .flip-clock.stack .flip[data-key="M"] {
    width: min(calc(var(--flip-w) * 2), 100vw);
    height: min(calc(var(--flip-h) * 2), 25vh);
    --flip-font: min(calc(var(--flip-h) * 2), 25vh);
    --flip-rad: min(calc(var(--flip-w) * 2 * 0.08), 1.6vh);
  }
  
  /* Override the default S card size in portrait mode to maintain smaller size */
  .flip-clock.stack .flip[data-key="S"] {
    width: min(calc(var(--flip-w) * 0.55), 30vw) !important;
    height: min(calc(var(--flip-h) * 0.45), 15vh) !important;
    --flip-font: min(calc(var(--flip-h) * 0.45), 15vh) !important;
    --flip-rad: min(calc(var(--flip-w) * 0.55 * 0.08), 1.32vh) !important;
    align-self: flex-end !important;
  }
}
```

### 3. Responsive Units
- Use `min()` function with `calc()` to ensure cards don't exceed reasonable screen proportions
- Combine CSS variables with viewport units for truly responsive sizing
- Example: `width: min(calc(var(--flip-w) * 2), 100vw)` ensures cards are 2x larger but don't exceed viewport

### 4. Adaptive Spacing
- Adjust gaps between element groups based on screen size
- Use proportional spacing calculations that scale with card sizes
- Example: `gap: calc(var(--flip-w) * 0.25)` maintains proportion to card size
- For small gaps between digits: `gap: calc(var(--flip-w) * 0.05)` for tighter spacing

### 5. Small Screen Adaptations
```css
/* Extra small screens adaptation */
@media (max-aspect-ratio: 8/10) and (max-width: 480px) {
  .flip-clock.stack .flip[data-key="H"],
  .flip-clock.stack .flip[data-key="M"] {
    width: min(calc(var(--flip-w) * 1.5), 80vw);
    height: min(calc(var(--flip-h) * 1.5), 20vh);
  }

  .flip-clock.stack {
    column-gap: calc(var(--flip-w) * 0.15);
    row-gap: calc(var(--flip-w) * 0.20);
  }
}

/* Small screens adaptation for landscape mode */
@media (min-aspect-ratio: 9/10) and (max-width: 768px) {
  .flip-clock.row .flip[data-key="H"],
  .flip-clock.row .flip[data-key="M"] {
    width: calc(var(--flip-w) * 1.2) !important;
    height: calc(var(--flip-h) * 1.2) !important;
    --flip-font: calc(var(--flip-h) * 1.2) !important;
    --flip-rad: calc(var(--flip-w) * 1.2 * 0.08) !important;
  }
  
  .flip-clock.row .flip[data-key="S"] {
    width: calc(var(--flip-w) * 0.35) !important;
    height: calc(var(--flip-h) * 0.30) !important;
    --flip-font: calc(var(--flip-h) * 0.30) !important;
    --flip-rad: calc(var(--flip-w) * 0.35 * 0.08) !important;
  }
  
  .flip-clock.row .cell.ss {
    gap: calc(var(--flip-w) * 0.05) !important;
    display: flex !important;
    align-items: flex-end !important;
  }
  
  .flip-clock.row {
    gap: calc(var(--flip-w) * 0.30);
  }
  
  .flip-clock.row .flip-row {
    gap: calc(var(--flip-w) * 0.18);
  }
}
```

### 6. Card Sizing Considerations
- Maintain aspect ratios when scaling cards
- Apply `!important` selectively to override default styles when necessary
- Preserve smaller card sizes for specific elements (e.g., seconds cards) in both orientations
- Use consistent border radius scaling: `--flip-rad: calc(var(--flip-w) * 1.5 * 0.08)` maintains proportions
- For seconds cards in landscape, maintain original proportions relative to enlarged hour/minute cards

### 7. Alignment Strategies
- Use `justify-content: start` for left-alignment in both orientations
- Apply `align-self: flex-end` for proper vertical alignment of smaller elements
- Leverage CSS Grid's `grid-area` for precise element positioning in portrait mode
- Target specific digit pairs (like S0 and S1) with container adjustments for tighter spacing

## Key Principles
- Consistency: Shared flip card elements work across both orientations
- Proportionality: Maintain visual relationships between elements at different scales
- Responsiveness: Use viewport units and min/max functions to ensure proper sizing
- Adaptability: Account for various screen sizes with targeted media queries
- Balance: Adjust spacing to complement larger card sizes without overwhelming the layout
- Precision: Fine-tune spacing between specific digit pairs for optimal visual presentation
- Grouping: Create separate containers for HH, MM, and SS groups to enable independent spacing controls
- Layout Control: Use flexbox for grouping digits within containers and between containers for optimal spacing

## Flip Clock Animation — Reference Implementation

### How real flip clocks work
A real flip clock card has two faces: front shows current digit, back shows next digit. The card rotates around the horizontal center axis. We simulate this with two stacked `<li>` layers.

### HTML structure (based on FlipClock.js reference)
Each `.flip` is a `<ul>` containing two `<li>` elements — one for the old digit (before), one for the new digit (active). Each `<li>` has `.up` and `.down` halves with `.inn` for the digit text.

```html
<ul class="flip" data-key="H" data-pos="0">
  <li class="flip-clock-before">
    <a href="#">
      <div class="up"><div class="shadow"></div><div class="inn">0</div></div>
      <div class="down"><div class="shadow"></div><div class="inn">0</div></div>
    </a>
  </li>
  <li class="flip-clock-active">
    <a href="#">
      <div class="up"><div class="shadow"></div><div class="inn">0</div></div>
      <div class="down"><div class="shadow"></div><div class="inn">0</div></div>
    </a>
  </li>
</ul>
```

### CSS structure
```css
.flip { /* the <ul> */
  position: relative;
  list-style: none; margin: 0; padding: 0;
  /* ... card sizing, background, shadow, border-radius ... */
}

.flip li {
  position: absolute; left: 0; top: 0;
  width: 100%; height: 100%;
  z-index: 1;
}
.flip li.flip-clock-before { z-index: 2; }
.flip li.flip-clock-active { z-index: 3; }

.flip li .up,
.flip li .down {
  position: absolute; left: 0; width: 100%; height: 50%; overflow: hidden;
}
.flip li .up {
  top: 0;
  transform-origin: 50% 100%; /* bottom edge = center line */
}
.flip li .down {
  bottom: 0;
  transform-origin: 50% 0; /* top edge = center line */
}

/* Digit fills 200% height, positioned to show only matching half */
.flip li .inn {
  position: absolute; left: 0; width: 100%; height: 200%;
  text-align: center;
}
.flip li .up .inn { top: 0; }
.flip li .down .inn { bottom: 0; }
```

### CSS animation (triggered by `.play` class)
```css
/* CRITICAL: before must get higher z-index during play so its flip is visible over active */
.flip.play li.flip-clock-before { z-index: 3; }

.flip.play li.flip-clock-before .up {
  animation: flip-top .4s linear both;
}
.flip.play li.flip-clock-active .down {
  animation: flip-bot .4s .4s linear both; /* delay = top animation duration */
}

@keyframes flip-top {
  0%   { transform: rotateX(0deg); }
  100% { transform: rotateX(-90deg); }
}
@keyframes flip-bot {
  0%   { transform: rotateX(90deg); }
  100% { transform: rotateX(0deg); }
}
```

### Animation sequence
1. **Before animation:** `before` li shows old digit (both up and down). `active` li is updated to new digit.
2. **Stage 1 (0–0.4s):** `before`'s `.up` rotates 0°→-90° around center line. Old digit's top half flips away.
3. **Stage 2 (0.4–0.8s):** `active`'s `.down` rotates 90°→0° around center line. New digit's bottom half flips into view.
4. **After animation (JS setTimeout):** Swap classes — `active` becomes `before`, old `before` becomes `active`. Update `before`'s digits to new digit.

### JavaScript logic
```javascript
function doFlip(card, newDigit) {
  const before = card.querySelector('.flip-clock-before');
  const active = card.querySelector('.flip-clock-active');
  if (!before || !active) return;

  const activeUpInn = active.querySelector('.up .inn');
  if (card.classList.contains('play')) return; // skip if animating
  if (activeUpInn.textContent === newDigit) return; // no change

  // Update active layer to new digit
  active.querySelector('.up .inn').textContent = newDigit;
  active.querySelector('.down .inn').textContent = newDigit;

  // Trigger animation
  card.classList.add('play');

  // After animation completes, swap layers
  setTimeout(() => {
    card.classList.remove('play');
    active.classList.replace('flip-clock-active', 'flip-clock-before');
    before.classList.replace('flip-clock-before', 'flip-clock-active');
    before.querySelector('.up .inn').textContent = newDigit;
    before.querySelector('.down .inn').textContent = newDigit;
  }, 800); // MUST match CSS total: flip duration + delay
}
```

### Critical gotchas
- **z-index during `.play`:** `flip-clock-before` must be raised to z-index 3 during animation, otherwise its `.up` flip is hidden behind `flip-clock-active` (which defaults to z-index 3)
- **setTimeout must match CSS:** If CSS animation is 0.4s + 0.4s delay = 0.8s total, JS setTimeout must be 800ms. Mismatch causes digit jumps or skipped frames
- **Skip if already playing:** Check `card.classList.contains('play')` before starting — prevents animation stacking
- **Shadow elements:** Keep `.shadow` divs at `opacity: 0` by default, only animate opacity during `.play` to avoid visual artifacts
- **Do NOT use `.flip-flap`:** The two-`<li>` approach replaces the old single-flap design entirely
- **Do NOT animate both halves simultaneously:** Bottom half must have `animation-delay` equal to top half's duration
- **Refresh on new timer:** When starting a new timer, reset the `prev` tracking array to force digit updates: `for (const k of ['H', 'M', 'S']) prev[k] = ['', ''];` then immediately call `applyDigits()` with current time

### iPhone Safari optimizations
```css
/* Fix 100vh issue */
html { height: -webkit-fill-available; }
body { min-height: -webkit-fill-available; }

/* Safe area support for notched devices */
@supports (padding: max(0px)) {
  body {
    padding-left: max(24px, env(safe-area-inset-left));
    padding-right: max(24px, env(safe-area-inset-right));
    padding-top: max(24px, env(safe-area-inset-top));
    padding-bottom: max(24px, env(safe-area-inset-bottom));
  }
}

/* Improve touch targets (44px minimum) */
@media (hover: none) and (pointer: coarse) {
  .theme-bar select, .theme-bar input, #save-btn {
    min-height: 44px;
    padding: 8px 12px;
  }
  .theme-bar { opacity: 1; pointer-events: auto; } /* Always visible on touch */
}

/* Prevent iOS bounce and disable scrolling */
html, body {
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: none;
  overflow: hidden;
}

/* Prevent input zoom on focus */
@media screen and (max-width: 430px) {
  input, select, textarea { font-size: 16px !important; }
  .theme-bar input, .theme-bar select { font-size: 11px !important; }
}
```

### Optional: Screen Wake Lock (keep screen on)
```javascript
let wakeLock = null;

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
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

// Initialize on page load
await requestWakeLock();
document.addEventListener('visibilitychange', handleVisibilityChange);
```

**Note:** Wake Lock API is supported in iOS Safari 16.4+ and most modern browsers. Gracefully degrades on unsupported browsers.

### Optional: Landscape Rotation Button
Add a button to rotate the landscape view 90° for better viewing angles:

**HTML:**
```html
<button id="rotate-btn" title="Rotate 90°">↻</button>
```

**CSS:**
```css
#rotate-btn {
  background: var(--surface); color: var(--text); border: 1px solid var(--border);
  border-radius: 4px; padding: 4px 8px; font-size: 14px; cursor: pointer;
  transition: background 0.2s;
}
#rotate-btn:hover {
  background: var(--primary); color: var(--background);
}

body.rotated {
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}

body.rotated #app {
  transform: rotate(90deg);
  transform-origin: center center;
  width: 100vh;
  height: 100vw;
  max-width: 100vh;
  max-height: 100vw;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}

body.rotated .widget-container {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}

body.rotated .widget-content {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}
```

**JavaScript:**
```javascript
const rotateBtn = document.getElementById('rotate-btn');
if (rotateBtn) {
  rotateBtn.addEventListener('click', () => {
    document.body.classList.toggle('rotated');
  });
}
```

**Key points:**
- Swaps `width: 100vh` and `height: 100vw` to maintain proper aspect ratio after rotation
- Uses `overflow: hidden` on body to prevent scrollbars
- Nested flex containers ensure content stays centered after rotation
- Toggle class allows user to switch between normal and rotated views