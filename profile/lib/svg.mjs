import subsetFont from 'subset-font';
import { readFileSync } from 'node:fs';

const MONO = new URL('../../node_modules/@fontsource/jetbrains-mono/files/', import.meta.url);
const SANS = new URL('../../node_modules/@fontsource/inter/files/', import.meta.url);
const FONT = {
  'mono:400': readFileSync(new URL('jetbrains-mono-latin-400-normal.woff2', MONO)),
  'mono:700': readFileSync(new URL('jetbrains-mono-latin-700-normal.woff2', MONO)),
  'sans:400': readFileSync(new URL('inter-latin-400-normal.woff2', SANS)),
  'sans:500': readFileSync(new URL('inter-latin-500-normal.woff2', SANS)),
  'sans:600': readFileSync(new URL('inter-latin-600-normal.woff2', SANS)),
  'sans:700': readFileSync(new URL('inter-latin-700-normal.woff2', SANS)),
};
const FAMILY = { mono: 'JBM', sans: 'INT' };
/** JetBrains Mono advance width is 600/1000 em. */
export const CHAR_W = 0.6;
/** Rough average advance for Inter, used only to keep text inside boxes. */
export const SANS_W = 0.56;

export const esc = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export const fit = (s, max) => (s.length <= max ? s : s.slice(0, Math.max(1, max - 1)).trimEnd() + '…');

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
const lum = (h) => {
  const [r, g, b] = hex2rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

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
async function fontFace(key, chars) {
  const text = [...new Set([' ', ...chars])].sort().join('');
  const ck = key + ':' + text;
  if (!fontCache.has(ck)) {
    const [fam, weight] = key.split(':');
    const buf = await subsetFont(FONT[key], text, { targetFormat: 'woff2' });
    fontCache.set(ck, `@font-face{font-family:${FAMILY[fam]};font-weight:${weight};src:url(data:font/woff2;base64,${buf.toString('base64')}) format("woff2")}`);
  }
  return fontCache.get(ck);
}

export const r2 = (n) => Math.round(n * 100) / 100;

/**
 * One SVG card. Elements fade in once on load (`fx(delay)`); the resting state is the
 * finished card, so renderers without animation (and reduced motion) show everything.
 */
export class Card {
  constructor({ w, h, theme, title, frame = true, dots = true }) {
    Object.assign(this, { w, h, th: theme, title, frame, dots });
    this.parts = [];
    this.defs = [];
    this.chars = new Map();
    this.delays = new Set();
    this.rawCss = [];
  }

  /** Extra CSS rules (looping animations). Resting state must be the finished look. */
  css(s) { this.rawCss.push(s); return this; }

  add(s) { this.parts.push(s); return this; }
  def(s) { this.defs.push(s); return this; }

  /** Class for a one-shot fade-up that starts after `d` seconds. */
  fx(d = 0) {
    const k = Math.round(d * 20);
    this.delays.add(k);
    return 'f' + k;
  }

  use(font, weight, str) {
    const key = `${font}:${weight}`;
    if (!FONT[key]) throw new Error('no font ' + key);
    if (!this.chars.has(key)) this.chars.set(key, new Set());
    for (const ch of String(str)) this.chars.get(key).add(ch);
  }

  text(x, y, str, o = {}) {
    const { size = 16, weight = 400, fill = this.th.text, anchor = 'start', cls = '', font = 'sans', extra = '' } = o;
    const s = String(str);
    this.use(font, weight, s);
    const classes = [font === 'mono' ? 'm' : '', cls].filter(Boolean).join(' ');
    return `<text x="${r2(x)}" y="${r2(y)}" font-size="${size}"${weight !== 400 ? ` font-weight="${weight}"` : ''} fill="${fill}"${anchor !== 'start' ? ` text-anchor="${anchor}"` : ''}${classes ? ` class="${classes}"` : ''}${extra}>${esc(s)}</text>`;
  }

  /** Rich text from [{t, fill?, weight?}] runs. */
  runs(x, y, runs, o = {}) {
    const { size = 16, cls = '', font = 'mono' } = o;
    const spans = runs.map((r) => {
      const w = r.weight ?? 400;
      this.use(font, w, r.t);
      return `<tspan fill="${r.fill ?? this.th.text}"${w !== 400 ? ` font-weight="${w}"` : ''}>${esc(r.t)}</tspan>`;
    }).join('');
    const classes = [font === 'mono' ? 'm' : '', cls].filter(Boolean).join(' ');
    return `<text x="${r2(x)}" y="${r2(y)}" font-size="${size}" xml:space="preserve"${classes ? ` class="${classes}"` : ''}>${spans}</text>`;
  }

  panel(x, y, w, h, o = {}) {
    const { fill = this.th.panel, stroke = this.th.border, rx = 14, cls = '' } = o;
    return `<rect x="${r2(x) + 0.5}" y="${r2(y) + 0.5}" width="${r2(w - 1)}" height="${r2(h - 1)}" rx="${rx}" fill="${fill}" stroke="${stroke}"${cls ? ` class="${cls}"` : ''}/>`;
  }

  sampleBadge() {
    const label = 'Sample data';
    const w = label.length * 13 * CHAR_W + 20;
    const x = this.w - 24 - w;
    return `<g><rect x="${r2(x)}" y="16" width="${r2(w)}" height="24" rx="6" fill="none" stroke="${this.th.muted}" stroke-dasharray="3 3"/>` +
      this.text(x + w / 2, 32.5, label, { size: 13, fill: this.th.muted, anchor: 'middle', font: 'mono' }) + '</g>';
  }

  async toSVG() {
    const faces = [];
    for (const [key, set] of this.chars) if (set.size) faces.push(await fontFace(key, set));
    const css = faces.join('') +
      'text{font-family:INT,ui-sans-serif,system-ui,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}' +
      '.m{font-family:JBM,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}' +
      '@keyframes up{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}' +
      [...this.delays].sort((a, b) => a - b).map((k) => `.f${k}{animation:up .7s cubic-bezier(.2,.7,.2,1) ${k / 20}s both}`).join('') + this.rawCss.join('') +
      '@media (prefers-reduced-motion:reduce){*{animation:none!important}}';
    const { w, h, th } = this;
    const dots = `<pattern id="dots" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r="1.1" fill="${th.dot}"/></pattern>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(this.title)}">` +
      `<title>${esc(this.title)}</title><style>${css}</style><defs>${dots}${this.defs.join('')}</defs>` +
      (this.frame ? `<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="16" fill="${th.card}" stroke="${th.border}"/>` +
        (this.dots ? `<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="16" fill="url(#dots)"/>` : '') : '') +
      this.parts.join('') + '</svg>';
  }
}
