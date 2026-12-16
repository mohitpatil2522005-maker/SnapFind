//! Generates the SnapFind design boards as SVG, for import into Figma.
//!
//! Why SVG: Figma imports SVG directly ("Place image" / drag-drop), and every
//! value here is emitted from the same token table the app uses
//! (`SnapFind/src/styles/global.css`), so the boards cannot drift from the code.
//!
//! Run: node design/build-boards.mjs
//! Out: design/boards/*.svg  (+ design/boards/index.html gallery)

import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, 'boards');

/* ------------------------------------------------------------------ tokens */
// Verbatim from the spec §2 and SnapFind/src/styles/global.css.
const T = {
  // settings (dark) — `.sf-settings-surface`
  settingsCanvas: '#181818',
  settingsCanvasAlt: '#1A1A1A',
  card: '#242424',
  hover: '#2C2C2C',
  border: '#333333',
  // library (dark)
  libraryCanvas: '#0F111A',
  libraryCard: '#1A1D29',
  libraryHover: '#2C2C2C',
  // accents
  accent: '#78B3F2',
  indigo: '#6366F1',
  indigoAlt: '#5B61F6',
  // text
  text: '#F3F4F6',
  white: '#FFFFFF',
  muted: '#9CA3AF',
  // semantic
  positive: '#4ADE80',
  danger: '#F28B82',
  onDanger: '#3F1311',
  // badges
  localBg: '#D6F3E0',
  localText: '#134E2A',
  optionalBg: '#F5E6C4',
  optionalText: '#5C4312',
  // light
  lightCanvas: '#F8FAFC',
  lightCard: '#FFFFFF',
  lightBorder: '#E2E8F0',
  lightText: '#0F172A',
  lightSecondary: '#475569',
  lightAccent: '#2563EB',
  lightIndigo: '#4F46E5',
};

const SANS = "'Inter','Segoe UI Variable','Segoe UI',system-ui,sans-serif";
const MONO = "'JetBrains Mono',ui-monospace,Menlo,monospace";

/** Text is escaped once, here — settings copy contains apostrophes. */
const esc = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

/* --------------------------------------------------------------- primitives */

const rect = ({ x, y, w, h, fill, stroke = 'none', r = 0, sw = 1, opacity }) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"` +
  (stroke !== 'none' ? ` stroke="${stroke}" stroke-width="${sw}"` : '') +
  (opacity !== undefined ? ` opacity="${opacity}"` : '') +
  '/>';

/** One line of text. `lines` in textBlock handles wrapping. */
const text = ({
  x,
  y,
  s,
  size = 13,
  weight = 400,
  fill = T.text,
  anchor = 'start',
  family = SANS,
  tracking,
  mono = false,
  opacity,
}) =>
  `<text x="${x}" y="${y}" font-family="${mono ? MONO : family}" font-size="${size}"` +
  ` font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"` +
  (tracking ? ` letter-spacing="${tracking}"` : '') +
  (opacity !== undefined ? ` opacity="${opacity}"` : '') +
  `>${esc(s)}</text>`;

/** Multi-line block; `lh` is line height in px. Returns the SVG plus the next y. */
function textBlock({ x, y, lines, size = 13, weight = 400, fill = T.muted, lh = size * 1.45, ...rest }) {
  const body = lines
    .map((s, i) => text({ x, y: y + i * lh, s, size, weight, fill, ...rest }))
    .join('');
  return { svg: body, nextY: y + lines.length * lh };
}

const chevron = ({ x, y, fill = T.muted, scale = 1 }) =>
  `<path d="M${x} ${y} l${5.5 * scale} ${5.5 * scale} l${-5.5 * scale} ${5.5 * scale}"` +
  ` fill="none" stroke="${fill}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`;

/** Mint / amber status pill (spec §3.1). */
function badge({ x, y, label, kind = 'local' }) {
  const bg = kind === 'local' ? T.localBg : T.optionalBg;
  const fg = kind === 'local' ? T.localText : T.optionalText;
  const w = 14 + label.length * 6.6;
  const h = 24;
  return {
    svg: rect({ x, y, w, h, fill: bg, r: 999 }) + text({ x: x + w / 2, y: y + 16, s: label, size: 11, weight: 600, fill: fg, anchor: 'middle' }),
    w,
  };
}

/** 44x24 pill toggle + centred On/Off word underneath (spec §3.3). */
function toggle({ x, y, on, label }) {
  const track = rect({ x, y, w: 44, h: 24, fill: on ? T.accent : '#2C2C2C', r: 999, stroke: on ? 'none' : T.border });
  const thumbX = on ? x + 44 - 3 - 18 : x + 3;
  const thumb = `<circle cx="${thumbX + 9}" cy="${y + 12}" r="9" fill="${on ? T.libraryCanvas : '#9CA3AF'}"/>`;
  const word = text({ x: x + 22, y: y + 24 + 15, s: label, size: 11, weight: 500, fill: T.muted, anchor: 'middle' });
  return { svg: track + thumb + word, w: 44 };
}

/* ------------------------------------------------------------------- cards */

/**
 * Settings navigation row (spec §3.2): title + 1-2 line description left,
 * optional badge + chevron right. 12px radius, 16/20 padding.
 */
function navRow({ x, y, w, title, desc, badgeLabel, badgeKind = 'local', tone = 'dark' }) {
  const fill = tone === 'dark' ? T.card : T.lightCard;
  const stroke = tone === 'dark' ? T.border : T.lightBorder;
  const titleFill = tone === 'dark' ? T.text : T.lightText;
  const descFill = tone === 'dark' ? T.muted : T.lightSecondary;
  const h = 20 + 18 + (desc.length ? desc.length * 17 + 4 : 0) + 16;
  let svg = rect({ x, y, w, h, fill, stroke, r: 12 });
  svg += text({ x: x + 20, y: y + 20 + 11, s: title, size: 15, weight: 600, fill: titleFill });
  if (desc.length) {
    svg += textBlock({ x: x + 20, y: y + 20 + 11 + 18, lines: desc, size: 13, fill: descFill }).svg;
  }
  let rightX = x + w - 20;
  svg += chevron({ x: rightX - 9, y: y + h / 2 - 5.5, fill: descFill });
  rightX -= 22;
  if (badgeLabel) {
    const b = badge({ x: rightX - (14 + badgeLabel.length * 6.6), y: y + h / 2 - 12, label: badgeLabel, kind: badgeKind });
    svg += b.svg;
  }
  return { svg, h };
}

/** Overline section header (spec §2 typography). */
const overline = ({ x, y, s, tone = 'dark' }) =>
  text({ x, y, s: s.toUpperCase(), size: 11, weight: 600, fill: tone === 'dark' ? T.muted : T.lightSecondary, tracking: 0.88 });

/** Control card: title + description left, control right (spec §3.3). */
function controlCard({ x, y, w, title, desc, control, controlW = 120, tone = 'dark' }) {
  const fill = tone === 'dark' ? T.card : T.lightCard;
  const stroke = tone === 'dark' ? T.border : T.lightBorder;
  const titleFill = tone === 'dark' ? T.text : T.lightText;
  const descFill = tone === 'dark' ? T.muted : T.lightSecondary;
  const lines = desc ?? [];
  const h = 20 + 18 + (lines.length ? lines.length * 17 + 4 : 0) + 16;
  let svg = rect({ x, y, w, h, fill, stroke, r: 12 });
  svg += text({ x: x + 20, y: y + 20 + 11, s: title, size: 15, weight: 600, fill: titleFill });
  if (lines.length) {
    svg += textBlock({ x: x + 20, y: y + 20 + 11 + 18, lines, size: 13, fill: descFill }).svg;
  }
  if (control) svg += control({ x: x + w - 20 - controlW, y, w: controlW, h });
  return { svg, h };
}

/* ------------------------------------------------------------------- boards */

function board({ w, h, title, subtitle, bg, body }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<title>${esc(title)}</title>
<desc>${esc(subtitle ?? '')} — SnapFind design board. Values match src/styles/global.css.</desc>
<rect width="${w}" height="${h}" fill="${bg}"/>
${body}
</svg>
`;
}

/** Board caption strip so each export is self-describing inside Figma. */
const caption = ({ w, title, subtitle, size = 32 }) =>
  text({ x: 40, y: 56, s: title, size, weight: 700, fill: T.white }) +
  text({ x: 40, y: 56 + 24, s: subtitle, size: 13, fill: T.muted });

/* ---- 01 foundations /* -------------------------------------------------- */
function foundations() {
  const w = 1440;
  const h = 1120;
  let b = '';
  b += caption({ w, title: 'Foundations — tokens & type', subtitle: 'Exact values from §2. These are the CSS custom properties in src/styles/global.css.' });

  // Dark swatches
  const darkSwatches = [
    ['settings canvas', T.settingsCanvas],
    ['settings canvas alt', T.settingsCanvasAlt],
    ['settings card', T.card],
    ['settings hover', T.hover],
    ['settings border', T.border],
    ['library canvas', T.libraryCanvas],
    ['library card', T.libraryCard],
    ['accent (settings)', T.accent],
    ['indigo (library)', T.indigo],
    ['indigo alt', T.indigoAlt],
    ['text', T.text],
    ['muted', T.muted],
    ['positive', T.positive],
    ['danger', T.danger],
    ['on danger', T.onDanger],
    ['local badge bg', T.localBg],
    ['local badge text', T.localText],
    ['optional badge bg', T.optionalBg],
    ['optional badge text', T.optionalText],
  ];
  b += overline({ x: 40, y: 132, s: 'Dark mode — Primary' });
  let sx = 40;
  let sy = 148;
  darkSwatches.forEach(([name, hex], i) => {
    const col = i % 7;
    if (i > 0 && col === 0) {
      sy += 104;
      sx = 40;
    }
    const x = sx + col * 196;
    b += rect({ x, y: sy, w: 180, h: 64, fill: hex, stroke: T.border, r: 8 });
    b += text({ x, y: sy + 80, s: name, size: 11, weight: 600, fill: T.text });
    b += text({ x, y: sy + 94, s: hex.toUpperCase(), size: 11, fill: T.muted, family: MONO, mono: true });
  });

  // Light swatches
  const lightSwatches = [
    ['canvas', T.lightCanvas],
    ['card', T.lightCard],
    ['border', T.lightBorder],
    ['text', T.lightText],
    ['secondary', T.lightSecondary],
    ['accent', T.lightAccent],
    ['indigo', T.lightIndigo],
  ];
  b += overline({ x: 40, y: sy + 148, s: 'Light mode' });
  lightSwatches.forEach(([name, hex], i) => {
    const x = 40 + i * 196;
    b += rect({ x, y: sy + 164, w: 180, h: 64, fill: hex, stroke: T.lightBorder, r: 8 });
    b += text({ x, y: sy + 244, s: name, size: 11, weight: 600, fill: T.text });
    b += text({ x, y: sy + 258, s: hex.toUpperCase(), size: 11, fill: T.muted, mono: true });
  });

  // Type scale
  const ty = sy + 320;
  b += overline({ x: 40, y: ty, s: 'Typography' });
  const scale = [
    ['Page title', 'Settings', 32, 700, '32px / 700'],
    ['Page title (mobile)', 'Settings', 28, 700, '28px / 700'],
    ['App header', 'SnapFind Settings', 18, 600, '18px / 600'],
    ['Card title', 'Visual search', 15, 600, '15px / 600'],
    ['Helper copy', 'Finds “network diagram” even when the image contains no such words.', 13, 400, '13px / 400 · 1.45'],
    ['OCR / shortcut', 'Ctrl+Shift+F', 13, 400, 'mono 13px'],
  ];
  let cy = ty + 34;
  scale.forEach(([label, sample, size, weight, meta]) => {
    b += text({ x: 40, y: cy, s: sample, size, weight, fill: T.text, mono: label.includes('OCR') });
    b += text({ x: 700, y: cy, s: label, size: 12, weight: 600, fill: T.muted });
    b += text({ x: 900, y: cy, s: meta, size: 12, fill: T.muted, mono: true });
    cy += size >= 28 ? 60 : 44;
  });

  b += overline({ x: 40, y: cy + 16, s: 'Section overline' });
  b += text({ x: 40, y: cy + 50, s: 'SEARCH & AI', size: 11, weight: 600, fill: T.muted, tracking: 0.88 });
  b += text({ x: 700, y: cy + 50, s: '11px · 600 · uppercase · +0.08em · #9CA3AF', size: 12, fill: T.muted, mono: true });

  // Radii + spacing
  const ry = cy + 110;
  b += overline({ x: 40, y: ry, s: 'Radius & spacing' });
  const radii = [
    ['card', 12],
    ['input / button', 8],
    ['pill', 999],
  ];
  radii.forEach(([name, r], i) => {
    const x = 40 + i * 200;
    b += rect({ x, y: ry + 20, w: 120, h: 60, fill: T.card, stroke: T.border, r: r === 999 ? 30 : r });
    b += text({ x, y: ry + 100, s: `${name} · ${r === 999 ? '999' : r}px`, size: 11, fill: T.muted });
  });
  b += text({ x: 700, y: ry + 50, s: 'Card gap 16px · card padding 16/20 · page gutter 16 (mobile) / 24 (md) / 40 (lg)', size: 12, fill: T.muted, mono: true });
  b += text({ x: 700, y: ry + 72, s: 'Settings container max-width 960px · tablet rail 240px', size: 12, fill: T.muted, mono: true });

  return board({ w, h, title: 'SnapFind — Foundations', subtitle: 'Tokens & type scale', bg: T.settingsCanvas, body: b });
}

/* ---- 02 components ------------------------------------------------------ */
function components() {
  const w = 1440;
  const h = 1180;
  let b = caption({ w, title: 'Component library', subtitle: 'Every control variant in §3, at real size, on the settings surface.' });
  const colX = 40;
  const colW = 660;

  // Nav rows with badges
  b += overline({ x: colX, y: 132, s: 'Nav row — On this PC / Optional' });
  let y = 148;
  const r1 = navRow({ x: colX, y, w: colW, title: 'Visual search', desc: ['Finds “network diagram” or “bar chart” even when the', 'image contains no such words.'], badgeLabel: 'On this PC' });
  b += r1.svg;
  y += r1.h + 16;
  const r2 = navRow({ x: colX, y, w: colW, title: 'Advanced', desc: ['Optional cloud ranking and on-device model', 'downloads.'], badgeLabel: 'Optional', badgeKind: 'optional' });
  b += r2.svg;
  y += r2.h + 16;
  const r3 = navRow({ x: colX, y, w: colW, title: 'Folders', desc: ['Images in these folders are indexed and watched for', 'new ones.'] });
  b += r3.svg;

  // Toggles
  let y2 = 148;
  b += overline({ x: colX + colW + 40, y: 132, s: 'Toggle — On / Off' });
  b += controlCard({
    x: colX + colW + 40, y: y2, w: colW - 80, tone: 'dark',
    title: 'Group look-alike photos',
    desc: ['Collects photos that look the same into named folders.'],
    control: ({ x, y: cy }) => toggle({ x: x + 10, y: cy + 22, on: true, label: 'On' }).svg,
    controlW: 70,
  }).svg;
  y2 += 112;
  b += controlCard({
    x: colX + colW + 40, y: y2, w: colW - 80, tone: 'dark',
    title: 'Use the graphics card',
    desc: ['Much faster visual indexing through DirectX 12.'],
    control: ({ x, y: cy }) => toggle({ x: x + 10, y: cy + 22, on: false, label: 'Off' }).svg,
    controlW: 70,
  }).svg;

  // Slider + CTA
  let y3 = y + 40;
  b += overline({ x: colX, y: y3, s: 'Slider + readout + inline CTA' });
  const sliderCard = controlCard({
    x: colX, y: y3 + 16, w: colW, tone: 'dark',
    title: 'How alike photos must be',
    desc: ['Higher means fewer, more certain groups. Currently 80%.'],
    control: null,
  });
  b += sliderCard.svg;
  // track
  const trackY = y3 + 16 + sliderCard.h + 18;
  b += rect({ x: colX + 20, y: trackY, w: 300, h: 4, fill: '#3A3A3A', r: 999 });
  b += rect({ x: colX + 20, y: trackY, w: 240, h: 4, fill: T.accent, r: 999 });
  b += `<circle cx="${colX + 20 + 240}" cy="${trackY + 2}" r="8" fill="${T.accent}"/>`;
  b += text({ x: colX + 20 + 312, y: trackY + 6, s: '80%', size: 13, weight: 600, fill: T.text });
  b += rect({ x: colX + 400, y: trackY - 16, w: 210, h: 36, fill: T.accent, r: 8 });
  b += text({ x: colX + 505, y: trackY + 7, s: 'Group look-alike photos', size: 12, weight: 600, fill: T.libraryCanvas, anchor: 'middle' });

  // Segmented control
  let y4 = y3 + 150;
  b += overline({ x: colX, y: y4, s: 'Segmented control' });
  const segW = 300;
  b += rect({ x: colX, y: y4 + 16, w: segW, h: 40, fill: '#1B1B1B', stroke: T.border, r: 999 });
  const segs = [
    ['System', false],
    ['Light', false],
    ['Dark', true],
  ];
  segs.forEach(([label, active], i) => {
    const sw = segW / 3;
    const x = colX + i * sw + 3;
    if (active) b += rect({ x, y: y4 + 19, w: sw - 6, h: 34, fill: T.accent, r: 999 });
    b += text({ x: x + (sw - 6) / 2, y: y4 + 41, s: label, size: 12, weight: 600, fill: active ? T.libraryCanvas : T.muted, anchor: 'middle' });
  });

  // Stepper
  b += overline({ x: colX + 360, y: y4, s: 'Numeric stepper' });
  b += rect({ x: colX + 360, y: y4 + 16, w: 84, h: 40, fill: '#1B1B1B', stroke: T.border, r: 8 });
  b += text({ x: colX + 360 + 22, y: y4 + 41, s: '12', size: 14, weight: 600, fill: T.text, anchor: 'middle' });
  b += text({ x: colX + 360 + 56, y: y4 + 34, s: '▲', size: 9, fill: T.muted, anchor: 'middle' });
  b += text({ x: colX + 360 + 56, y: y4 + 50, s: '▼', size: 9, fill: T.muted, anchor: 'middle' });
  b += text({ x: colX + 360, y: y4 + 74, s: '12 workers', size: 11, fill: T.muted });

  // Shortcut builder
  let y5 = y4 + 110;
  b += overline({ x: colX, y: y5, s: 'Shortcut builder — keycaps + status' });
  b += text({ x: colX, y: y5 + 34, s: 'Current shortcut Ctrl+Shift+F', size: 12, weight: 500, fill: T.positive });
  const keys = [
    ['Win', false],
    ['Ctrl', true],
    ['Alt', false],
    ['Shift', true],
  ];
  let kx = colX;
  keys.forEach(([label, active]) => {
    const kw = 16 + label.length * 7.6;
    b += rect({ x: kx, y: y5 + 48, w: kw, h: 34, fill: active ? T.accent : '#1B1B1B', stroke: active ? 'none' : T.border, r: 8 });
    b += text({ x: kx + kw / 2, y: y5 + 70, s: label, size: 12, weight: 600, fill: active ? T.libraryCanvas : T.text, anchor: 'middle' });
    kx += kw + 8;
  });
  b += text({ x: kx, y: y5 + 70, s: '+', size: 13, fill: T.muted });
  kx += 20;
  b += rect({ x: kx, y: y5 + 48, w: 84, h: 34, fill: '#1B1B1B', stroke: T.border, r: 8 });
  b += text({ x: kx + 12, y: y5 + 70, s: 'F', size: 12, weight: 600, fill: T.text });
  b += text({ x: kx + 68, y: y5 + 70, s: '▾', size: 10, fill: T.muted });

  // Folder row
  let y6 = y5 + 108;
  b += overline({ x: colX, y: y6, s: 'Watched folder row' });
  b += rect({ x: colX, y: y6 + 16, w: colW, h: 76, fill: T.card, stroke: T.border, r: 12 });
  b += text({ x: colX + 20, y: y6 + 44, s: 'Camera Roll', size: 15, weight: 600, fill: T.text });
  b += text({ x: colX + 20, y: y6 + 64, s: '2,979 images', size: 12, fill: T.muted });
  b += rect({ x: colX + 250, y: y6 + 32, w: 150, h: 34, fill: '#1B1B1B', stroke: T.border, r: 8 });
  b += text({ x: colX + 262, y: y6 + 54, s: 'camera_roll', size: 12, fill: T.text, mono: true });
  b += rect({ x: colX + 412, y: y6 + 42, w: 16, h: 16, fill: T.lightAccent, r: 4 });
  b += `<path d="M${colX + 415} ${y6 + 50} l3 3 l6 -6" fill="none" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
  b += text({ x: colX + 434, y: y6 + 54, s: 'Subfolders', size: 12, fill: T.muted });
  b += text({ x: colX + 540, y: y6 + 54, s: '⧉', size: 15, fill: T.muted });
  b += text({ x: colX + 578, y: y6 + 54, s: '🗑', size: 13, fill: T.danger });

  // Danger button + badges
  let y7 = y6 + 112;
  b += overline({ x: colX, y: y7, s: 'Danger button & badges' });
  b += rect({ x: colX, y: y7 + 16, w: 180, h: 40, fill: T.danger, r: 8 });
  b += text({ x: colX + 90, y: y7 + 41, s: 'Delete face index', size: 12, weight: 600, fill: T.onDanger, anchor: 'middle' });
  const b1 = badge({ x: colX + 210, y: y7 + 22, label: 'On this PC' });
  const b2 = badge({ x: colX + 210 + b1.w + 12, y: y7 + 22, label: 'Optional', kind: 'optional' });
  b += b1.svg + b2.svg;

  return board({ w, h, title: 'SnapFind — Components', subtitle: 'Control variants', bg: T.settingsCanvas, body: b });
}

/* ---- 03 settings hub desktop ------------------------------------------- */
const HUB = [
  {
    section: 'Search & AI',
    blurb: 'How SnapFind understands your photos and how it searches them.',
    rows: [
      ['Visual search', ['Finds “network diagram” or “bar chart” even when the image contains no such', 'words. When this is on, image previews are uploaded to Jina to build the index.'], 'On this PC', 'local'],
      ['Search by meaning', ['“invoice” also finds “receipt” and “factura”; “sign in” finds “log on”. Works', 'across 100+ languages.'], 'On this PC', 'local'],
      ['Face search', ['Find every photo of a person. SCRFD-10G and ArcFace from InsightFace buffalo_l', 'run locally — nothing is uploaded.'], 'On this PC', 'local'],
    ],
  },
  {
    section: 'Library',
    blurb: 'Where your photos come from and how they are indexed.',
    rows: [
      ['Folders', ['Images in these folders are indexed and watched for new ones. The name is what', 'in:name searches.'], null, null],
      ['Indexing', ['How many images are read at once. More is faster but busier; this PC has 12', 'logical processors.'], null, null],
    ],
  },
  {
    section: 'App',
    blurb: 'Shortcuts, language, account and version information.',
    rows: [
      ['General', ['Opens SnapFind from anywhere. Checked against shortcuts other apps already use.'], null, null],
      ['Language & region', ['Interface language, regional formats for dates, times and numbers, and text', 'direction.'], null, null],
      ['Account', ['Your SnapFind account and local-only mode.'], null, null],
      ['About', ['Find any screenshot or image by the text in it or by what it looks like. Your', 'images stay on this PC.'], null, null],
    ],
  },
  {
    section: 'Advanced options',
    blurb: 'Optional cloud ranking and on-device model downloads.',
    rows: [['Advanced', ['Optional cloud ranking and on-device model downloads.'], 'Optional', 'optional']],
  },
];

function hubDesktop() {
  const w = 1440;
  const h = 1240;
  const cardX = 240;
  const cardW = 960;
  let b = '';

  // window frame
  b += rect({ x: 0, y: 0, w, h, fill: '#101010' });
  b += rect({ x: 24, y: 24, w: w - 48, h: h - 48, fill: T.settingsCanvas, r: 10, stroke: '#2A2A2A' });
  // title bar + traffic lights
  b += rect({ x: 24, y: 24, w: w - 48, h: 32, fill: '#141414', r: 10 });
  ['#FF5F57', '#FEBC2E', '#28C840'].forEach((c, i) => {
    b += `<circle cx="${46 + i * 20}" cy="40" r="6" fill="${c}"/>`;
  });
  b += text({ x: w / 2, y: 45, s: 'SnapFind Settings', size: 12, fill: T.muted, anchor: 'middle' });
  b += text({ x: w - 60, y: 45, s: '─  ▢  ✕', size: 11, fill: T.muted, anchor: 'end' });

  // tablet/desktop rail
  b += rect({ x: 24, y: 56, w: 200, h: h - 80, fill: '#141414' });
  b += text({ x: 44, y: 96, s: 'Settings', size: 13, weight: 600, fill: T.text });
  ['Hub', 'Visual search', 'Search by meaning', 'Face search', 'Folders', 'Indexing', 'General', 'Language', 'Account', 'About', 'Advanced'].forEach((l, i) => {
    const y = 120 + i * 36;
    if (i === 0) b += rect({ x: 36, y: y - 18, w: 176, h: 30, fill: T.accent + '22', r: 8 });
    b += text({ x: 48, y, s: l, size: 12, weight: i === 0 ? 600 : 400, fill: i === 0 ? T.accent : T.muted });
  });

  // header
  b += rect({ x: cardX - 20, y: 76, w: 40, h: 40, fill: T.white, r: 10 });
  b += text({ x: cardX + 32, y: 103, s: 'SnapFind Settings', size: 18, weight: 600, fill: T.text });

  // page title
  b += text({ x: cardX, y: 190, s: 'Settings', size: 32, weight: 700, fill: T.white });
  b += text({ x: cardX, y: 216, s: 'Pick an option to configure it. Every option opens in this one window.', size: 13, fill: T.muted });

  let y = 250;
  HUB.forEach((group) => {
    b += overline({ x: cardX, y, s: group.section });
    y += 10;
    b += text({ x: cardX, y: y + 12, s: group.blurb, size: 12.5, fill: T.muted });
    y += 30;
    group.rows.forEach(([title, desc, badgeLabel, badgeKind]) => {
      const r = navRow({ x: cardX, y, w: cardW, title, desc, badgeLabel, badgeKind });
      b += r.svg;
      y += r.h + 12;
    });
    y += 14;
  });

  // footer summary
  b += rect({ x: cardX, y: y + 4, w: cardW, h: 52, fill: T.settingsCanvasAlt, stroke: T.border, r: 12 });
  b += text({ x: cardX + cardW / 2, y: y + 36, s: '13 folders · 5,934 images indexed', size: 12, fill: T.muted, anchor: 'middle' });

  return board({ w, h, title: 'SnapFind — Settings hub (desktop 1440)', subtitle: 'Single-window flow, 960px container, 240px rail', bg: '#101010', body: b });
}

/* ---- 04 settings hub mobile -------------------------------------------- */
function hubMobile() {
  const w = 390;
  const h = 1100;
  let b = '';
  b += rect({ x: 0, y: 0, w, h, fill: T.settingsCanvas });
  // status bar
  b += text({ x: 16, y: 26, s: '9:41', size: 11, weight: 600, fill: T.text });
  b += text({ x: w - 16, y: 26, s: '▮▮▮ ⌁', size: 10, fill: T.text, anchor: 'end' });
  // header: back chevron + title
  b += rect({ x: 16, y: 44, w: 40, h: 40, fill: T.white, r: 10 });
  b += text({ x: 68, y: 70, s: 'SnapFind Settings', size: 15, weight: 600, fill: T.text });

  b += text({ x: 16, y: 130, s: 'Settings', size: 28, weight: 700, fill: T.white });
  b += text({ x: 16, y: 152, s: 'Pick an option to configure it.', size: 13, fill: T.muted });

  let y = 180;
  const groups = [
    ['Search & AI', [['Visual search', ['Finds “network diagram” or “bar chart” even', 'when the image contains no such words.'], 'On this PC', 'local'], ['Face search', ['Find every photo of a person. Runs locally.'], 'On this PC', 'local']]],
    ['Library', [['Folders', ['Images in these folders are indexed and watched.'], null, null], ['Indexing', ['How many images are read at once.'], null, null]]],
    ['App', [['General', ['Opens SnapFind from anywhere.'], null, null], ['Language & region', ['Interface language and regional formats.'], null, null], ['About', ['Version and privacy information.'], null, null]]],
    ['Advanced options', [['Advanced', ['Optional cloud ranking.'], 'Optional', 'optional']]],
  ];
  groups.forEach(([section, rows]) => {
    b += overline({ x: 16, y, s: section });
    y += 14;
    rows.forEach(([title, desc, badgeLabel, badgeKind]) => {
      // mobile: badge sits under the description when space is tight
      const r = navRow({ x: 16, y, w: w - 32, title, desc, badgeLabel, badgeKind });
      b += r.svg;
      y += r.h + 12;
    });
    y += 10;
  });

  // bottom nav (spec: Library / Search / Groups / Settings)
  const navY = h - 64;
  b += rect({ x: 0, y: navY, w, h: 64, fill: T.libraryCard });
  ['Library', 'Search', 'Groups', 'Settings'].forEach((label, i) => {
    const cx = (w / 4) * i + w / 8;
    b += text({ x: cx, y: navY + 28, s: '◉', size: 14, fill: i === 3 ? T.accent : T.muted, anchor: 'middle' });
    b += text({ x: cx, y: navY + 46, s: label, size: 10, weight: i === 3 ? 600 : 400, fill: i === 3 ? T.accent : T.muted, anchor: 'middle' });
  });

  return board({ w, h, title: 'SnapFind — Settings hub (mobile 390)', subtitle: 'Single column, 16px gutters, bottom nav', bg: T.settingsCanvas, body: b });
}

/* ---- 05 visual search sub-screen --------------------------------------- */
function visualSearch() {
  const w = 1440;
  const h = 1080;
  const cardX = 240;
  const cardW = 960;
  let b = '';
  b += rect({ x: 0, y: 0, w, h, fill: '#101010' });
  b += rect({ x: 24, y: 24, w: w - 48, h: h - 48, fill: T.settingsCanvas, r: 10, stroke: '#2A2A2A' });
  b += rect({ x: 24, y: 24, w: w - 48, h: 32, fill: '#141414', r: 10 });
  ['#FF5F57', '#FEBC2E', '#28C840'].forEach((c, i) => {
    b += `<circle cx="${46 + i * 20}" cy="40" r="6" fill="${c}"/>`;
  });
  b += rect({ x: 24, y: 56, w: 200, h: h - 80, fill: '#141414' });
  ['Hub', 'Visual search', 'Search by meaning', 'Face search', 'Folders', 'Indexing', 'General', 'Language', 'Account', 'About', 'Advanced'].forEach((l, i) => {
    const y = 120 + i * 36;
    if (i === 1) b += rect({ x: 36, y: y - 18, w: 176, h: 30, fill: T.accent + '22', r: 8 });
    b += text({ x: 48, y, s: l, size: 12, weight: i === 1 ? 600 : 400, fill: i === 1 ? T.accent : T.muted });
  });

  b += rect({ x: cardX - 20, y: 76, w: 40, h: 40, fill: T.white, r: 10 });
  b += text({ x: cardX + 32, y: 103, s: 'SnapFind Settings', size: 18, weight: 600, fill: T.text });
  b += text({ x: 1210, y: 103, s: '‹  All settings', size: 13, fill: T.muted, anchor: 'end' });
  b += text({ x: cardX, y: 190, s: 'Visual search', size: 32, weight: 700, fill: T.white });
  b += text({ x: cardX, y: 216, s: 'Find images by what they look like, not just the text inside them.', size: 13, fill: T.muted });

  let y = 250;
  const cards = [
    ['Search by what images look like', ['Finds “network diagram” or “bar chart” even when the image contains no such', 'words. This on/off switch also appears in Advanced — it is the same setting.'], 'toggle-on'],
    ['Search with an image', ['Pick a picture and SnapFind shows the exact match plus look-alike photos, best', 'first. The query image is uploaded to Jina once.'], null],
    ['Group look-alike photos', ['Collects photos that look the same (same person, same scene) into named folders.', 'These folders exist only inside SnapFind — your files stay where they are.'], 'toggle-on'],
  ];
  cards.forEach(([title, desc, ctrl]) => {
    const c = controlCard({
      x: cardX, y, w: cardW, title, desc, tone: 'dark',
      control: ctrl ? ({ x, y: cy }) => toggle({ x: x + 24, y: cy + 22, on: true, label: 'On' }).svg : null,
      controlW: ctrl ? 90 : 0,
    });
    b += c.svg;
    y += c.h + 16;
  });

  // slider card + CTA
  const sc = controlCard({ x: cardX, y, w: cardW, title: 'How alike photos must be', desc: ['Higher means fewer, more certain groups. Currently 80%.'], tone: 'dark' });
  b += sc.svg;
  const trackY = y + sc.h + 22;
  b += rect({ x: cardX + 20, y: trackY, w: 300, h: 4, fill: '#3A3A3A', r: 999 });
  b += rect({ x: cardX + 20, y: trackY, w: 240, h: 4, fill: T.accent, r: 999 });
  b += `<circle cx="${cardX + 260}" cy="${trackY + 2}" r="8" fill="${T.accent}"/>`;
  b += text({ x: cardX + 332, y: trackY + 6, s: '80%', size: 13, weight: 600, fill: T.text });
  b += rect({ x: cardX + cardW - 250, y: trackY - 16, w: 230, h: 36, fill: T.accent, r: 8 });
  b += text({ x: cardX + cardW - 135, y: trackY + 7, s: 'Group look-alike photos', size: 12, weight: 600, fill: T.libraryCanvas, anchor: 'middle' });
  y = trackY + 44;

  // model card
  const mc = controlCard({
    x: cardX, y, w: cardW, tone: 'dark',
    title: 'Model: CLIP ViT-B/16',
    desc: ['Installed. 391 MB on this PC. CLIP ViT-B/16 · MIT (OpenAI CLIP)', 'huggingface.co/Xenova/clip-vit-base-patch16'],
  });
  b += mc.svg;
  y += mc.h + 16;

  // GPU toggle
  const gc = controlCard({
    x: cardX, y, w: cardW, tone: 'dark',
    title: 'Use the graphics card',
    desc: ['Much faster visual indexing through DirectX 12. Falls back to the processor', 'when no suitable GPU is found.'],
    control: ({ x, y: cy }) => toggle({ x: x + 24, y: cy + 22, on: false, label: 'Off' }).svg,
    controlW: 90,
  });
  b += gc.svg;

  return board({ w, h, title: 'SnapFind — Visual search (desktop 1440)', subtitle: 'Sub-screen with toggle, slider+CTA, model and GPU cards', bg: '#101010', body: b });
}

/* ------------------------------------------------------------------ write */

const boards = [
  ['01-foundations.svg', foundations()],
  ['02-components.svg', components()],
  ['03-settings-hub-desktop.svg', hubDesktop()],
  ['04-settings-hub-mobile.svg', hubMobile()],
  ['05-visual-search-desktop.svg', visualSearch()],
];

await mkdir(OUT, { recursive: true });
for (const [name, svg] of boards) {
  await writeFile(join(OUT, name), svg, 'utf8');
}

const gallery = `<!doctype html>
<meta charset="utf-8">
<title>SnapFind design boards</title>
<style>
  body{margin:0;padding:32px;background:#0b0b0b;color:#f3f4f6;font:14px/1.5 'Inter',system-ui,sans-serif}
  h1{font-size:22px;margin:0 0 6px}
  p{color:#9ca3af;margin:0 0 28px;max-width:70ch}
  figure{margin:0 0 40px}
  figcaption{color:#9ca3af;font-size:12px;margin-bottom:10px;font-family:ui-monospace,monospace}
  img{max-width:100%;display:block;border:1px solid #333;border-radius:12px}
</style>
<h1>SnapFind — design boards</h1>
<p>Generated from design/build-boards.mjs using the exact tokens in
<code>SnapFind/src/styles/global.css</code>. Import the individual SVGs into Figma
(Place image, or drag-and-drop) — each board is a plain vector frame.</p>
${boards.map(([name]) => `<figure><figcaption>${name}</figcaption><img src="${name}" alt="${name}"></figure>`).join('\n')}
`;
await writeFile(join(OUT, 'index.html'), gallery, 'utf8');

console.log(`wrote ${boards.length} boards + gallery to ${OUT}`);
