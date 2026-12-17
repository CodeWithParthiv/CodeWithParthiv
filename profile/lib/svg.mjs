import subsetFont from 'subset-font';
import { readFileSync } from 'node:fs';

const FONT_DIR = new URL('../../node_modules/@fontsource/jetbrains-mono/files/', import.meta.url);
const FONT = {
  400: readFileSync(new URL('jetbrains-mono-latin-400-normal.woff2', FONT_DIR)),
  700: readFileSync(new URL('jetbrains-mono-latin-700-normal.woff2', FONT_DIR)),
};
/** JetBrains Mono advance width is 600/1000 em. */
export const CHAR_W = 0.6;

export const esc = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export const fit = (s, max) => (s.length <= max ? s : s.slice(0, Math.max(1, max - 1)).trimEnd() + '…');

export function wrap(text, max, lines) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const out = [];
  let cur = '';
  for (const w of words) {
    if (!cur) cur = w;
    else if ((cur + ' ' + w).length <= max) cur += ' ' + w;
    else { out.push(cur); cur = w; }
  }
  if (cur) out.push(cur);
  if (out.length > lines) {
    const kept = out.slice(0, lines);
    kept[lines - 1] = fit(kept[lines - 1] + ' ' + out.slice(lines).join(' '), max);
    return kept;
  }
  return out.map((l) => fit(l, max));
}

// ---- colour helpers ----
const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgb2hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();
export function mix(a, b, t) {
  const A = hex2rgb(a), B = hex2rgb(b);
  return rgb2hex(A.map((v, i) => v + (B[i] - v) * t));
}
/** n colours spread evenly along a path of anchor colours. */
export function ramp(anchors, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = (i / (n - 1)) * (anchors.length - 1);
    const k = Math.min(anchors.length - 2, Math.floor(p));
    out.push(mix(anchors[k], anchors[k + 1], p - k));
  }
  return out;
}

// ---- seeded random ----
export function rng(seedStr) {
  let h = 1779033703;
  for (const ch of String(seedStr)) h = Math.imul(h ^ ch.charCodeAt(0), 3432918353), h = (h << 13) | (h >>> 19);
  let a = h >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- fonts ----
const fontCache = new Map();
async function fontFace(weight, chars) {
  const text = [...new Set([' ', ...chars])].sort().join('');
  const key = weight + ':' + text;
  if (!fontCache.has(key)) {
    const buf = await subsetFont(FONT[weight], text, { targetFormat: 'woff2' });
    fontCache.set(key, `@font-face{font-family:JBM;font-weight:${weight};src:url(data:font/woff2;base64,${buf.toString('base64')}) format("woff2")}`);
  }
  return fontCache.get(key);
}

const r2 = (n) => Math.round(n * 100) / 100;
const q = (s) => Math.max(0, Math.round(s * 20) / 20); // 0.05 s buckets

/**
 * One SVG card. Every animation is a CSS keyframe on a shared loop of T seconds:
 * an element is hidden until its start time, pops in, holds, and clears near the end
 * of the loop. Without animation (or with reduced motion) each element shows its
 * finished state, so the resting state is always the finished card.
 */
export class Card {
  constructor({ w, h, theme, T = 12, title }) {
    Object.assign(this, { w, h, th: theme, T, title });
    this.H = T - 1.6; // when clearing starts
    this.parts = [];
    this.chars = { 400: new Set(), 700: new Set() };
    this.css = new Map();
  }

  add(s) { this.parts.push(s); return this; }

  pct(t) { return r2(Math.min(100, Math.max(0, (t / this.T) * 100))) + '%'; }

  frames(list) {
    // list of [seconds, css]; keeps order, drops duplicate times (last wins)
    const m = new Map();
    for (const [t, c] of list) m.set(this.pct(t), c);
    return [...m].map(([p, c]) => `${p}{${c}}`).join('');
  }

  /** Register an animation and return its class name. */
  anim(kind, start, o = {}) {
    const s = q(start);
    const d = o.dur ?? { pop: 0.35, fade: 0.5, drop: 0.45, flip: 0.45, draw: 1, wipe: 1, flash: 0.15, sweep: 1.2 }[kind];
    const end = o.end != null ? q(o.end) : null;
    const name = `${kind}${Math.round(s * 20)}${o.dur != null ? 'd' + Math.round(o.dur * 20) : ''}${end != null ? 'e' + Math.round(end * 20) : ''}${o.steps ? 's' + o.steps : ''}${o.dx ? 'x' + Math.round(o.dx) : ''}`;
    if (this.css.has(name)) return name;
    const h = this.H + Math.min(s, 5) * 0.1; // clear ripples in the same order as the build
    const out = h + 0.3;
    const T = this.T;
    let kf, extra = '';
    const box = 'transform-box:fill-box;transform-origin:center;';
    switch (kind) {
      case 'pop': {
        const hid = 'opacity:0;transform:scale(.2)';
        kf = this.frames([[0, hid], [s, hid], [s + d * 0.6, 'opacity:1;transform:scale(1.18)'], [s + d, 'opacity:1;transform:scale(1)'], [h, 'opacity:1;transform:scale(1)'], [out, hid], [T, hid]]);
        extra = box; break;
      }
      case 'fade': {
        const hid = 'opacity:0;transform:translateY(6px)';
        kf = this.frames([[0, hid], [s, hid], [s + d, 'opacity:1;transform:translateY(0)'], [h, 'opacity:1;transform:translateY(0)'], [out, 'opacity:0;transform:translateY(0)'], [T, 'opacity:0']]);
        break;
      }
      case 'drop': {
        const hid = 'opacity:0;transform:translateY(-70px)';
        kf = this.frames([[0, hid], [s, hid], [s + d * 0.7, 'opacity:1;transform:translateY(3px)'], [s + d, 'opacity:1;transform:translateY(0)'], [h, 'opacity:1;transform:translateY(0)'], [out, 'opacity:0;transform:translateY(0)'], [T, 'opacity:0']]);
        break;
      }
      case 'flip': {
        const hid = 'opacity:0;transform:scaleX(0)';
        kf = this.frames([[0, hid], [s, hid], [s + d * 0.65, 'opacity:1;transform:scaleX(1.06)'], [s + d, 'opacity:1;transform:scaleX(1)'], [h, 'opacity:1;transform:scaleX(1)'], [out, hid], [T, hid]]);
        extra = box; break;
      }
      case 'draw': // element needs pathLength="1" stroke-dasharray="1"
        kf = this.frames([[0, 'stroke-dashoffset:1'], [s, 'stroke-dashoffset:1'], [s + d, 'stroke-dashoffset:0;opacity:1'], [h, 'stroke-dashoffset:0;opacity:1'], [out, 'stroke-dashoffset:0;opacity:0'], [T, 'stroke-dashoffset:1;opacity:0']]);
        break;
      case 'wipe': { // a cover rect over typed text; resting state: scaleX(0)
        const st = o.steps ? `;animation-timing-function:steps(${o.steps},end)` : '';
        kf = this.frames([[0, 'transform:scaleX(1)'], [s, 'transform:scaleX(1)' + st], [s + d, 'transform:scaleX(0)'], [h, 'transform:scaleX(0)'], [h + 0.01, 'transform:scaleX(1)'], [T, 'transform:scaleX(1)']]);
        extra = 'transform:scaleX(0);transform-box:fill-box;transform-origin:right center;';
        break;
      }
      case 'flash': // visible only between start and end; resting state hidden (set opacity="0" on the element)
        kf = this.frames([[0, 'opacity:0'], [s, 'opacity:0'], [s + d, 'opacity:1'], [end, 'opacity:1'], [end + 0.35, 'opacity:0'], [T, 'opacity:0']]);
        break;
      case 'sweep': // moves dx px between start and end; resting state hidden
        kf = this.frames([[0, 'opacity:0;transform:translateX(0)'], [s, 'opacity:0;transform:translateX(0)'], [s + 0.05, 'opacity:1;transform:translateX(0)'], [end, `opacity:1;transform:translateX(${o.dx}px)`], [end + 0.05, `opacity:0;transform:translateX(${o.dx}px)`], [T, `opacity:0;transform:translateX(${o.dx}px)`]]);
        break;
      default: throw new Error('unknown animation ' + kind);
    }
    this.css.set(name, `@keyframes ${name}{${kf}}.${name}{${extra}animation:${name} ${T}s infinite}`);
    return name;
  }

  text(x, y, str, o = {}) {
    const { size = 16, weight = 400, fill = this.th.text, anchor = 'start', cls = '', extra = '' } = o;
    const s = String(str);
    for (const ch of s) this.chars[weight].add(ch);
    return `<text x="${r2(x)}" y="${r2(y)}" font-size="${size}"${weight !== 400 ? ` font-weight="${weight}"` : ''} fill="${fill}"${anchor !== 'start' ? ` text-anchor="${anchor}"` : ''}${cls ? ` class="${cls}"` : ''}${extra}>${esc(s)}</text>`;
  }

  /** Rich text from [{t, fill?, weight?}] runs. */
  runs(x, y, runs, o = {}) {
    const { size = 16, cls = '' } = o;
    const spans = runs.map((r) => {
      const w = r.weight ?? 400;
      for (const ch of r.t) this.chars[w].add(ch);
      return `<tspan fill="${r.fill ?? this.th.text}"${w !== 400 ? ` font-weight="${w}"` : ''}>${esc(r.t)}</tspan>`;
    }).join('');
    return `<text x="${r2(x)}" y="${r2(y)}" font-size="${size}" xml:space="preserve"${cls ? ` class="${cls}"` : ''}>${spans}</text>`;
  }

  /** Typed text: the text plus a cover rect that wipes away character by character. */
  typed(x, y, runs, { size = 18, start = 0.2, perChar = 0.045 } = {}) {
    const n = runs.reduce((a, r) => a + r.t.length, 0);
    const w = n * size * CHAR_W + 4;
    const cover = `<rect x="${r2(x - 1)}" y="${r2(y - size)}" width="${r2(w)}" height="${r2(size * 1.35)}" fill="${this.th.card}" class="${this.anim('wipe', start, { dur: n * perChar, steps: n })}"/>`;
    return this.runs(x, y, runs, { size }) + cover;
  }

  heading(x, y, title, sub = '', start = 0.1) {
    const a = this.anim('fade', start);
    let s = `<g class="${a}"><rect x="${x}" y="${y - 15}" width="14" height="14" rx="3" fill="${this.th.sq[3]}"/>` + this.text(x + 24, y - 2, title, { size: 22, weight: 700 });
    if (sub) s += this.text(x + 24 + (title.length + 1) * 22 * CHAR_W, y - 2, sub, { size: 15, fill: this.th.muted });
    return s + '</g>';
  }

  sampleBadge() {
    const label = 'Sample data';
    const w = label.length * 13 * CHAR_W + 20;
    const x = this.w - 24 - w;
    return `<g><rect x="${r2(x)}" y="20" width="${r2(w)}" height="24" rx="6" fill="none" stroke="${this.th.sq[2]}" stroke-dasharray="3 3"/>` +
      this.text(x + w / 2, 36.5, label, { size: 13, fill: this.th.muted, anchor: 'middle' }) + '</g>';
  }

  async toSVG() {
    const faces = [];
    for (const wgt of [400, 700]) if (this.chars[wgt].size) faces.push(await fontFace(wgt, this.chars[wgt]));
    const css = faces.join('') +
      'text{font-family:JBM,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}' +
      [...this.css.values()].join('') +
      '@media (prefers-reduced-motion:reduce){*{animation:none!important}}';
    const { w, h, th } = this;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(this.title)}">` +
      `<title>${esc(this.title)}</title><style>${css}</style>` +
      `<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="14" fill="${th.card}" stroke="${th.border}"/>` +
      this.parts.join('') + '</svg>';
  }
}
