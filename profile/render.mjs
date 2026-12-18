// Draws every card in light and dark into profile/cards/ and writes README.md.
import { mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { Card, SANS_W, esc, fit, mix, ramp, rng, contrast, r2 } from './lib/svg.mjs';
import { pixelWord } from './lib/pixelfont.mjs';
import { icon, brandColor } from './lib/icons.mjs';

const ROOT = new URL('../', import.meta.url);
const P = (p) => new URL(p, ROOT);
const cfg = JSON.parse(await readFile(P('profile/config.json'), 'utf8'));

// ---------- data ----------
function sampleData() {
  const r = rng('sample:' + cfg.username);
  const today = new Date();
  const days = [];
  for (let i = 370; i >= 0; i--) {
    const d = new Date(today.getTime() - i * 864e5);
    const active = r() < 0.55;
    days.push({ date: d.toISOString().slice(0, 10), count: active ? 1 + Math.floor(r() * r() * 12) : 0 });
  }
  const lv = (c) => (c === 0 ? 0 : c < 2 ? 1 : c < 4 ? 2 : c < 7 ? 3 : 4);
  const start = days.findIndex((d) => new Date(d.date + 'T00:00:00Z').getUTCDay() === 0);
  const calendar = [];
  for (let i = start; i < days.length; i += 7) calendar.push(days.slice(i, i + 7).map((d) => ({ ...d, level: lv(d.count) })));
  return {
    fetchedAt: today.toISOString(), login: cfg.username, createdAt: days[0].date + 'T00:00:00Z', followers: 3,
    stats: { commits: 420, prs: 12, issues: 7, stars: 18, repos: 24 },
    repoStars: {},
    languages: [{ name: 'Python', size: 52 }, { name: 'JavaScript', size: 21 }, { name: 'HTML', size: 12 }, { name: 'Java', size: 8 }, { name: 'CSS', size: 4 }, { name: 'C', size: 3 }],
    totalContributions: days.reduce((a, d) => a + d.count, 0),
    calendar, days,
  };
}

const dataFile = P('profile/data/github.json');
const sample = process.env.SAMPLE === '1' || !existsSync(dataFile);
const data = sample ? sampleData() : JSON.parse(await readFile(dataFile, 'utf8'));
if (sample) console.log('No fetched data found: using sample data (cards are labelled "Sample data").');

// ---------- helpers ----------
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dmy = (iso) => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
const fmtNum = (n) => (n >= 10000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1).replace(/\.0$/, '') + 'k' : n.toLocaleString('en-US'));
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

function wrap(text, max) {
  const out = [];
  for (const w of String(text).split(/\s+/).filter(Boolean)) {
    if (out.length && (out.at(-1) + ' ' + w).length <= max) out[out.length - 1] += ' ' + w;
    else out.push(w);
  }
  return out;
}

function streaks(days, todayIso) {
  const list = days.filter((d) => d.date <= todayIso);
  let longest = { len: 0, start: null, end: null };
  let run = 0, runStart = null;
  for (const d of list) {
    if (d.count > 0) { if (run === 0) runStart = d.date; run++; if (run > longest.len) longest = { len: run, start: runStart, end: d.date }; }
    else run = 0;
  }
  let i = list.length - 1;
  if (i >= 0 && list[i].count === 0) i--; // today does not break the streak yet
  let cur = { len: 0, start: null, end: null };
  for (; i >= 0 && list[i].count > 0; i--) { cur.len++; cur.start = list[i].date; cur.end ??= list[i].date; }
  return { longest, current: cur };
}

function theme(mode) {
  const c = cfg.colors[mode];
  const sq = c.squares;
  const dark = mode === 'dark';
  return {
    mode, ...c, sq,
    accent: sq[3],
    str: sq[4],
    hot: dark ? '#FFFFFF' : '#083344',
    panel: dark ? mix(c.card, c.text, 0.035) : mix(c.card, '#FFFFFF', 0.7),
    dot: mix(c.card, c.text, dark ? 0.1 : 0.12),
    lang: [sq[3], sq[4], sq[2], c.text, sq[1], c.muted],
  };
}

/** Pixel-font word as merged horizontal runs (no fill, so <use> can colour it). */
function pixelRuns(word, x0, y0, cell) {
  let s = '';
  for (let y = 0; y < word.rows; y++) {
    let x = 0;
    while (x < word.cols) {
      if (!word.on.has(`${x},${y}`)) { x++; continue; }
      let e = x;
      while (word.on.has(`${e + 1},${y}`)) e++;
      s += `<rect x="${x0 + x * cell}" y="${y0 + y * cell}" width="${(e - x + 1) * cell}" height="${cell}"/>`;
      x = e + 1;
    }
  }
  return s;
}

const iconRow = (c, x, y, key, label, o = {}) =>
  icon(key, x, y - 17, 21, o.iconFill ?? c.th.accent) + c.text(x + 34, y, label, { size: o.size ?? 18, fill: o.fill ?? c.th.text });

/** Falling columns of code characters, clipped to a box. Resting state: columns sit still. */
function codeRain(c, th, { id, x, y, w, h, step = 17, rows = 9, lh = 15, size = 14, min = 2.6, spread = 4 }) {
  c.def(`<clipPath id="${id}"><rect x="${x}" y="${y}" width="${w}" height="${h}"/></clipPath>`);
  c.css(`@keyframes ${id}{from{transform:translateY(-${rows * lh}px)}to{transform:translateY(${h + rows * lh}px)}}`);
  const rr = rng(id + ':' + th.mode), GL = '01{}[]<>/=;$#ABCDEF';
  let out = '';
  for (let cx = x + step / 2 + 4, i = 0; cx < x + w - 8; cx += step, i++) {
    const dur = r2(min + rr() * spread), delay = r2(-rr() * dur);
    let col = '';
    for (let k = 0; k < rows; k++) {
      const ch = GL[Math.floor(rr() * GL.length)];
      c.use('mono', 400, ch);
      col += `<tspan x="${r2(cx)}" dy="${k ? lh : 0}" fill="${k === rows - 1 ? th.text : th.accent}" fill-opacity="${r2(0.12 + 0.88 * (k / (rows - 1)) ** 2)}">${esc(ch)}</tspan>`;
    }
    c.css(`.${id}${i}{animation:${id} ${dur}s linear ${delay}s infinite}`);
    out += `<text y="${y}" font-size="${size}" class="m ${id}${i}">${col}</text>`;
  }
  return `<g clip-path="url(#${id})">${out}</g>`;
}

// ---------- cards ----------
async function hero(th) {
  const c = new Card({ w: 1280, h: 330, theme: th, dots: false, title: `${cfg.name}. ${cfg.tagline}. ${cfg.location}.` });
  c.def(`<radialGradient id="glow" cx="88%" cy="0%" r="75%"><stop offset="0" stop-color="${th.accent}" stop-opacity="${th.mode === 'dark' ? 0.2 : 0.16}"/><stop offset="1" stop-color="${th.accent}" stop-opacity="0"/></radialGradient>`);
  c.add(`<rect x="1" y="1" width="1278" height="328" rx="16" fill="url(#glow)"/>`);
  // Code rain rising out of a glow at the bottom edge, fading out towards the top.
  const dark = th.mode === 'dark';
  c.def(`<linearGradient id="up" x1="0" x2="0" y1="1" y2="0"><stop offset="0" stop-color="${th.accent}" stop-opacity="${dark ? 0.22 : 0.18}"/><stop offset=".6" stop-color="${th.accent}" stop-opacity="0"/></linearGradient>` +
    `<linearGradient id="fade" x1="0" x2="0" y1="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="1"/><stop offset=".75" stop-color="#fff" stop-opacity="0"/></linearGradient>` +
    `<mask id="fadem" maskUnits="userSpaceOnUse" x="0" y="0" width="1280" height="330"><rect width="1280" height="330" fill="url(#fade)"/></mask>`);
  c.add(`<rect x="1" y="1" width="1278" height="328" rx="16" fill="url(#up)"/>`);
  c.add(`<g mask="url(#fadem)" opacity="${dark ? 0.5 : 0.4}">${codeRain(c, th, { id: 'hr', x: 2, y: 2, w: 1276, h: 326, step: 22, rows: 12, lh: 16, size: 14, min: 4, spread: 5 })}</g>`);
  c.add(c.text(64, 62, '~/' + cfg.username.toLowerCase(), { size: 16, fill: th.muted, font: 'mono', cls: c.fx(0) }));

  const word = pixelWord(cfg.name);
  const cell = Math.min(14, Math.floor(1150 / word.cols));
  const x0 = Math.round((1280 - word.cols * cell) / 2) - 3, y0 = 86;
  c.def(`<g id="nm">${pixelRuns(word, x0, y0, cell)}</g>`);
  c.add(`<g class="${c.fx(0.1)}">` +
    `<use href="#nm" x="7" y="7" fill="${th.accent}"/><use href="#nm" x="5" y="5" fill="${th.card}"/>` +
    `<use href="#nm" x="3" y="3" fill="${th.accent}"/><use href="#nm" fill="${th.text}"/></g>`);

  const ty = y0 + word.rows * cell + 60;
  c.add(c.text(640, ty, cfg.tagline, { size: 27, weight: 500, anchor: 'middle', cls: c.fx(0.35) }));
  c.add(c.text(640, ty + 38, `${cfg.location} · ${cfg.openTo}`, { size: 19, fill: th.muted, anchor: 'middle', cls: c.fx(0.5) }));
  return c;
}

async function about(th) {
  const A = cfg.about;
  const LH = 31, GAP = 14, MAXC = 58;
  const q = (s) => `"${s}"`;
  // Code lines as rich-text runs.
  const lines = [[{ t: 'const ', fill: th.accent }, { t: A.variable, weight: 700 }, { t: ' = {', fill: th.muted }]];
  for (const f of A.fields) {
    if (!f) { lines.push(null); continue; }
    const [k, v] = f;
    const key = { t: '  ' + k, fill: th.accent }, colon = { t: ': ', fill: th.muted }, comma = { t: ',', fill: th.muted };
    if (!Array.isArray(v)) { lines.push([key, colon, { t: q(v), fill: th.str }, comma]); continue; }
    const one = `  ${k}: [${v.map(q).join(', ')}],`;
    if (one.length <= MAXC) {
      const runs = [key, colon, { t: '[', fill: th.muted }];
      v.forEach((s, i) => runs.push({ t: q(s), fill: th.str }, { t: i < v.length - 1 ? ', ' : '],', fill: th.muted }));
      lines.push(runs);
      continue;
    }
    lines.push([key, colon, { t: '[', fill: th.muted }]);
    for (let i = 0; i < v.length; i += 2) {
      const runs = [{ t: '    ' }];
      v.slice(i, i + 2).forEach((s, j) => runs.push({ t: q(s), fill: th.str }, { t: j === 0 && i + 1 < v.length ? ', ' : ',', fill: th.muted }));
      lines.push(runs);
    }
    lines.push([{ t: '  ],', fill: th.muted }]);
  }
  lines.push([{ t: '};', fill: th.muted }]);
  const codeH = lines.reduce((a, l) => a + (l ? LH : GAP), 0);
  const panelH = 88 + codeH + 10;
  const quoteY = 24 + panelH + 16, quoteH = 118;
  const H = quoteY + quoteH + 24;
  const c = new Card({ w: 1280, h: H, theme: th, title: `About ${A.variable}: ` + A.fields.filter(Boolean).map(([k, v]) => `${k}: ${[].concat(v).join(', ')}`).join('; ') + '. ' + A.tiles.map((t) => `${t.value} ${t.label}`).join('; ') + '.' });

  // Code panel.
  let s = c.panel(24, 24, 776, panelH);
  [th.accent, th.sq[2], th.muted].forEach((f, i) => { s += `<circle cx="${52 + i * 20}" cy="52" r="6" fill="${f}"/>`; });
  s += c.text(772, 57, 'about.js', { size: 14, fill: th.muted, anchor: 'end', font: 'mono' });
  let y = 108;
  for (const l of lines) {
    if (!l) { y += GAP; continue; }
    s += c.runs(52, y, l, { size: 19 });
    y += LH;
  }
  c.add(`<g class="${c.fx(0.1)}">${s}</g>`);

  // Quote.
  c.add(`<g class="${c.fx(0.45)}">${c.panel(24, quoteY, 776, quoteH)}<rect x="24" y="${quoteY + 26}" width="4" height="${quoteH - 52}" rx="2" fill="${th.accent}"/>` +
    c.text(56, quoteY + 52, A.quote[0], { size: 26, weight: 500 }) + c.text(56, quoteY + 88, A.quote[1], { size: 26, weight: 500, fill: th.accent }) + '</g>');

  // Tiles: 2 x 2, bottom right.
  const tw = 210, tg = 16, thh = 124;
  const tilesY = H - 24 - (2 * thh + tg);
  A.tiles.slice(0, 4).forEach((t, i) => {
    const x = 820 + (i % 2) * (tw + tg), ty = tilesY + Math.floor(i / 2) * (thh + tg);
    const hl = t.highlight;
    let g = c.panel(x, ty, tw, thh, hl ? { fill: mix(th.panel, th.accent, 0.12), stroke: th.accent } : {});
    g += c.text(x + 24, ty + 56, t.value, { size: 40, weight: 500, fill: th.accent });
    wrap(t.label, 22).slice(0, 2).forEach((ln, k) => { g += c.text(x + 24, ty + 86 + k * 21, ln, { size: 15, fill: hl ? th.text : th.muted }); });
    c.add(`<g class="${c.fx(0.55 + i * 0.1)}">${g}</g>`);
  });

  // Terminal: code rain on top, commands typed in a loop below.
  const ph = tilesY - 16 - 24, px = 820, pw = 436, T = 14;
  let p = c.panel(px, 24, pw, ph);
  [th.accent, th.sq[2], th.muted].forEach((f, i) => { p += `<circle cx="${px + 28 + i * 20}" cy="52" r="6" fill="${f}"/>`; });
  p += c.text(px + pw - 28, 57, '~/lab — zsh', { size: 14, fill: th.muted, anchor: 'end', font: 'mono' });
  const rainY = 74, rainH = 112;
  p += codeRain(c, th, { id: 'rain', x: px + 1, y: rainY, w: pw - 2, h: rainH }) + `<line x1="${px}" y1="${rainY + rainH + 0.5}" x2="${px + pw}" y2="${rainY + rainH + 0.5}" stroke="${th.border}"/>`;

  // Typed lines: a cover rect over each line shrinks away (steps per character), then everything resets.
  const pct = (t) => r2(Math.min(100, (t / T) * 100)) + '%';
  const term = [];
  for (const l of cfg.terminal) { term.push({ t: l.cmd, cmd: true }); if (l.out) term.push({ t: l.out }); }
  term.push({ t: '', cmd: true, last: true });
  const fsz = 13.5, cw = fsz * 0.6, tx = px + 24;
  let t = 0.6, ty = rainY + rainH + 32;
  term.forEach((l, i) => {
    const typedCmd = l.cmd && !l.last;
    const runs = l.cmd ? [{ t: '$ ', fill: th.accent, weight: 700 }, { t: l.t }] : [{ t: l.t, fill: th.muted }];
    const n = (l.cmd ? 2 : 0) + l.t.length;
    const d = typedCmd ? Math.max(0.3, l.t.length * 0.045) : 0.05;
    p += c.runs(tx, ty, runs, { size: fsz });
    if (l.last) p += `<rect x="${r2(tx + 2 * cw + 2)}" y="${ty - 12}" width="8" height="15" fill="${th.accent}" class="blink"/>`;
    const steps = typedCmd ? `;animation-timing-function:steps(${l.t.length},end)` : '';
    c.css(`@keyframes tl${i}{0%,${pct(t)}{transform:scaleX(1)${steps}}${pct(t + d)},${pct(T - 0.8)}{transform:scaleX(0)}${pct(T - 0.75)},100%{transform:scaleX(1)}}` +
      `.tl${i}{transform:scaleX(0);transform-box:fill-box;transform-origin:right center;animation:tl${i} ${T}s infinite}`);
    // The prompt "$ " of a typed command shows first; the cover hides only the command text.
    const cx = tx + (typedCmd ? 2 * cw : 0) - 1, cwid = n * cw + (l.last ? 14 : 6) - (typedCmd ? 2 * cw : 0);
    p += `<rect x="${r2(cx)}" y="${ty - 15}" width="${r2(cwid)}" height="21" fill="${th.panel}" class="tl${i}"/>`;
    t += d + (l.cmd ? 0.55 : 0.35);
    ty += 24;
  });
  c.css('@keyframes bl{50%{opacity:0}}.blink{animation:bl 1s steps(1) infinite}');
  c.add(`<g class="${c.fx(0.3)}">${p}</g>`);
  return c;
}

async function stack(th) {
  const rows = cfg.stack;
  const RH = 116, top = 26;
  const c = new Card({ w: 1280, h: top + rows.length * RH + 14, theme: th, title: 'Tech stack. ' + rows.map((r) => `${r.group}: ${r.items.map((i) => i.name).join(', ')}`).join('. ') + '.' });
  const tile = 64, step = 108, x0 = 262;
  rows.forEach((r, ri) => {
    const y = top + ri * RH;
    let s = c.text(48, y + tile / 2 + 8, r.group, { size: 22, weight: 500, fill: th.accent });
    r.items.forEach((it, i) => {
      const x = x0 + i * step;
      const brand = brandColor(it.icon);
      const fill = brand && contrast(brand, th.panel) >= 2.2 ? brand : th.text;
      s += c.panel(x, y, tile, tile, { rx: 14 }) + icon(it.icon, x + 15, y + 15, 34, fill);
      s += c.text(x + tile / 2, y + tile + 24, fit(it.name, 14), { size: 15, fill: th.muted, anchor: 'middle' });
    });
    c.add(`<g class="${c.fx(0.1 + ri * 0.12)}">${s}</g>`);
  });
  return c;
}

/** Smooth path through points (Catmull-Rom), control points clamped to [minY, maxY]. */
function smooth(pts, minY, maxY) {
  const cl = (v) => Math.max(minY, Math.min(maxY, v));
  let d = `M${r2(pts[0][0])} ${r2(pts[0][1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [p0, p1, p2, p3] = [pts[i - 1] ?? pts[i], pts[i], pts[i + 1], pts[i + 2] ?? pts[i + 1]];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, cl(p1[1] + (p2[1] - p0[1]) / 6)];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, cl(p2[1] - (p3[1] - p1[1]) / 6)];
    d += ` C${r2(c1[0])} ${r2(c1[1])} ${r2(c2[0])} ${r2(c2[1])} ${r2(p2[0])} ${r2(p2[1])}`;
  }
  return d;
}

function niceMax(v) {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return v;
}

const lastYear = () => {
  const weeks = data.calendar.slice(-53);
  const days = weeks.flat();
  return { weeks, days, total: days.reduce((a, d) => a + d.count, 0), active: days.filter((d) => d.count > 0).length };
};

async function analytics(th) {
  const S = data.stats, ly = lastYear();
  const since = data.createdAt.slice(0, 7).split('-');
  const H = 24 + 290 + 20 + 300 + 24;
  const c = new Card({ w: 1280, h: H, theme: th, title: `GitHub analytics for ${cfg.username}: ${ly.total} contributions in the last year, ${S.repos} public repos, ${S.commits} commits, ${S.stars} stars, languages by code size and contributions per week. Rebuilt daily from the GitHub API.` + (sample ? ' (sample data)' : '') });
  if (sample) c.add(c.sampleBadge());

  // Top panel: facts + weekly line chart.
  let s = c.panel(24, 24, 1232, 290);
  s += c.text(56, 78, cfg.username, { size: 30, weight: 500, fill: th.accent });
  [['activity', `${fmtNum(ly.total)} contributions in the last year`], ['repo', `${S.repos} public repos`],
    ['calendar', `On GitHub since ${MONTHS[Number(since[1]) - 1]} ${since[0]}`], ['pin', cfg.location]]
    .forEach(([k, t], i) => { s += iconRow(c, 56, 128 + i * 42, k, t); });

  const weekly = ly.weeks.slice(-52).map((w) => ({ date: w[0].date, n: w.reduce((a, d) => a + d.count, 0) }));
  const cx0 = 560, cx1 = 1176, cy0 = 70, cy1 = 250;
  const yMax = niceMax(Math.max(...weekly.map((w) => w.n), 1));
  s += c.text(cx0, 58, 'Contributions per week', { size: 16, fill: th.muted });
  for (let k = 0; k <= 4; k++) {
    const y = cy1 - (k / 4) * (cy1 - cy0);
    s += `<line x1="${cx0}" y1="${r2(y)}" x2="${cx1}" y2="${r2(y)}" stroke="${th.border}"/>`;
    s += c.text(cx1 + 14, y + 4, String(Math.round((k / 4) * yMax)), { size: 12, fill: th.muted, font: 'mono' });
  }
  const X = (i) => cx0 + (i / (weekly.length - 1)) * (cx1 - cx0);
  const Y = (n) => cy1 - (n / yMax) * (cy1 - cy0);
  const pts = weekly.map((w, i) => [X(i), Y(w.n)]);
  const line = smooth(pts, cy0 - 6, cy1);
  c.def(`<linearGradient id="area" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${th.accent}" stop-opacity=".35"/><stop offset="1" stop-color="${th.accent}" stop-opacity="0"/></linearGradient>`);
  s += `<path d="${line} L${cx1} ${cy1} L${cx0} ${cy1}Z" fill="url(#area)"/><path d="${line}" fill="none" stroke="${th.accent}" stroke-width="2.6" stroke-linejoin="round"/>`;
  let last = null;
  weekly.forEach((w, i) => {
    const m = Number(w.date.slice(5, 7));
    if (m !== last && i > 1 && i < weekly.length - 2 && m % 2 === 1) s += c.text(X(i), cy1 + 24, MONTHS[m - 1], { size: 12, fill: th.muted, font: 'mono', anchor: 'middle' });
    last = m;
  });
  const pk = weekly.reduce((b, w, i) => (w.n > weekly[b].n ? i : b), 0);
  if (weekly[pk].n > 0) {
    const [px, py] = pts[pk];
    s += `<circle cx="${r2(px)}" cy="${r2(py)}" r="5.5" fill="${th.hot}" stroke="${th.accent}" stroke-width="2"/>`;
    const label = `${weekly[pk].n} in a week`;
    const right = px + 12 + label.length * 14 * SANS_W < cx1;
    s += c.text(right ? px + 12 : px - 12, py + 5, label, { size: 14, fill: th.text, anchor: right ? 'start' : 'end' });
  }
  c.add(`<g class="${c.fx(0.1)}">${s}</g>`);

  // Languages donut.
  const ex = new Set((cfg.languages?.exclude ?? []).map((x) => x.toLowerCase()));
  const all = data.languages.filter((l) => !ex.has(l.name.toLowerCase()) && l.size > 0);
  const total = all.reduce((a, l) => a + l.size, 0) || 1;
  const list = all.slice(0, 5).map((l) => ({ name: l.name, size: l.size }));
  const rest = all.slice(5).reduce((a, l) => a + l.size, 0);
  if (rest > 0) list.push({ name: 'Other', size: rest });
  const by = 334;
  let g = c.panel(24, by, 608, 300) + c.text(56, by + 52, 'Languages by code', { size: 24, weight: 500, fill: th.accent });
  list.forEach((l, i) => {
    const y = by + 100 + i * 34;
    const pct = (l.size / total) * 100;
    g += `<rect x="56" y="${y - 14}" width="16" height="16" rx="4" fill="${th.lang[i]}"/>` + c.text(84, y, fit(l.name, 18), { size: 18 }) +
      c.text(320, y, pct < 1 ? '<1%' : Math.round(pct) + '%', { size: 14, fill: th.muted, anchor: 'end', font: 'mono' });
  });
  const dcx = 474, dcy = by + 162, R = 92, C = 2 * Math.PI * R;
  let acc = 0;
  list.forEach((l, i) => {
    const len = (l.size / total) * C;
    const gap = list.length > 1 ? Math.min(3, len / 2) : 0;
    g += `<circle cx="${dcx}" cy="${dcy}" r="${R}" fill="none" stroke="${th.lang[i]}" stroke-width="32" stroke-dasharray="${r2(len - gap)} ${r2(C)}" stroke-dashoffset="${r2(-acc)}" transform="rotate(-90 ${dcx} ${dcy})"/>`;
    acc += len;
  });
  c.add(`<g class="${c.fx(0.25)}">${g}</g>`);

  // Stats + monogram.
  let t = c.panel(648, by, 608, 300) + c.text(680, by + 52, 'Stats', { size: 24, weight: 500, fill: th.accent });
  [['star', 'Stars earned', S.stars], ['commit', 'Commits, all time', S.commits], ['repo', 'Public repos', S.repos],
    ['activity', 'Pull requests', S.prs], ['users', 'Followers', data.followers ?? 0]].forEach(([k, label, v], i) => {
    const y = by + 100 + i * 36;
    t += iconRow(c, 680, y, k, label, { iconFill: th.muted }) + c.text(1000, y, fmtNum(v), { size: 18, weight: 600, anchor: 'end' });
  });
  const mcx = 1134, mcy = by + 162;
  t += `<circle cx="${mcx}" cy="${mcy}" r="80" fill="${th.card}" stroke="${th.border}" stroke-width="1.5"/>`;
  const mono = pixelWord('PM'), mc = 6;
  const mx = mcx - (mono.cols * mc) / 2 - 6, my = mcy - (mono.rows * mc) / 2;
  t += `<g fill="${th.text}">${pixelRuns(mono, mx, my, mc)}</g><rect x="${mx + mono.cols * mc + 6}" y="${my + 5 * mc}" width="${mc * 2}" height="${mc * 2}" fill="${th.accent}"/>`;
  c.add(`<g class="${c.fx(0.4)}">${t}</g>`);
  return c;
}

async function calendar(th) {
  const ly = lastYear();
  const today = data.fetchedAt.slice(0, 10);
  const { longest, current } = streaks(data.days, today);
  const max = Math.max(1, ...ly.days.map((d) => d.count));
  const peak = ly.days.reduce((b, d) => (d.count > b.count ? d : b), ly.days[0]);
  const lastActive = [...ly.days].reverse().find((d) => d.count > 0 && d.date <= today)?.date;
  const avg = ly.active ? (ly.total / ly.active).toFixed(1) : '0';
  const c = new Card({ w: 1280, h: 610, theme: th, title: `3D contribution calendar for the last year: ${ly.total} contributions on ${ly.active} active days. Best streak ${longest.len} days, highest in a day ${max}. Rebuilt daily from the GitHub API.` + (sample ? ' (sample data)' : '') });
  if (sample) c.add(c.sampleBadge());

  // Isometric grid: weeks run down-right, weekdays down-left.
  const WX = 12, WY = 6.3, ox = 72 + 7 * WX, oy = 196, e = 0.12;
  const Pt = (w, d, z) => `${r2(ox + (w - d) * WX)},${r2(oy + (w + d) * WY - z)}`;
  const shade = (col, k) => mix(col, '#000000', k);
  const cells = [];
  ly.weeks.forEach((wk, w) => wk.forEach((d) => cells.push({ w, d: new Date(d.date + 'T00:00:00Z').getUTCDay(), day: d })));
  cells.sort((a, b) => a.w + a.d - (b.w + b.d));
  let s = '';
  for (const { w, d, day } of cells) {
    const h = 3 + (day.count ? 6 + 150 * Math.sqrt(day.count / max) : 0);
    const col = day === peak && day.count ? th.hot : day.count ? th.sq[Math.max(1, day.level)] : th.sq[0];
    const a = [w + e, d + e], b = [w + 1 - e, d + e], cc = [w + 1 - e, d + 1 - e], dd = [w + e, d + 1 - e];
    s += `<polygon points="${Pt(...b, h)} ${Pt(...cc, h)} ${Pt(...cc, 0)} ${Pt(...b, 0)}" fill="${shade(col, 0.45)}"/>`;
    s += `<polygon points="${Pt(...dd, h)} ${Pt(...cc, h)} ${Pt(...cc, 0)} ${Pt(...dd, 0)}" fill="${shade(col, 0.25)}"/>`;
    s += `<polygon points="${Pt(...a, h)} ${Pt(...b, h)} ${Pt(...cc, h)} ${Pt(...dd, h)}" fill="${col}"/>`;
  }
  c.add(`<g class="${c.fx(0.1)}">${s}</g>`);

  const sd = (iso) => { const [, m, dd] = iso.split('-').map(Number); return `${dd} ${MONTHS[m - 1]}`; };
  let r = c.text(880, 74, 'Commit streaks', { size: 22, weight: 500, fill: th.accent });
  [['calendar', lastActive ? `Last active ${sd(lastActive)}` : 'No contributions yet'], ['flame', `Current streak ${plural(current.len, 'day')}`],
    ['star', `Best streak ${plural(longest.len, 'day')}`]].forEach(([k, t], i) => { r += iconRow(c, 880, 118 + i * 36, k, t, { iconFill: th.muted }); });
  r += c.text(880, 250, 'Contributions per day', { size: 22, weight: 500, fill: th.accent });
  [['trend', `Highest in a day ${max}`], ['activity', `Average on active days ${avg}`]].forEach(([k, t], i) => { r += iconRow(c, 880, 294 + i * 36, k, t, { iconFill: th.muted }); });
  c.add(`<g class="${c.fx(0.3)}">${r}</g>`);

  c.add(`<g class="${c.fx(0.45)}">` + c.text(48, 510, fmtNum(ly.total), { size: 76, weight: 400, fill: th.accent }) +
    c.text(50, 546, 'contributions in the last year', { size: 18 }) +
    c.text(50, 574, `${ly.active} active days · peak day highlighted`, { size: 15, fill: th.muted }) + '</g>');
  c.add(c.text(1240, 582, `Updated ${dmy(today)}`, { size: 13, fill: th.muted, anchor: 'end', font: 'mono' }));
  return c;
}

async function flagship(th) {
  const F = cfg.flagship;
  const c = new Card({ w: 1280, h: 230, theme: th, title: `${F.name} pipeline: ` + F.steps.map((s) => `${s.title} (${s.sub})`).join(', then ') + '.' });
  c.add(c.panel(24, 24, 1232, 182, { fill: 'none' }));
  c.add(c.text(52, 60, F.label, { size: 13, fill: th.muted, font: 'mono', extra: ' letter-spacing="1"' }));
  const n = F.steps.length, gap = 30, x0 = 52, bw = (1280 - 2 * x0 - (n - 1) * gap) / n, y = 84, bh = 94;
  F.steps.forEach((st, i) => {
    const x = x0 + i * (bw + gap);
    const hl = st.highlight;
    let g = c.panel(x, y, bw, bh, { fill: hl ? th.accent : th.panel, stroke: hl ? th.accent : th.border, rx: 12 });
    g += c.text(x + bw / 2, y + 42, st.title, { size: 19, weight: 500, anchor: 'middle', fill: hl ? th.card : th.text });
    g += c.text(x + bw / 2, y + 68, st.sub, { size: 14, anchor: 'middle', fill: hl ? th.card : th.muted });
    if (i < n - 1) {
      const ax = x + bw + 4, ay = y + bh / 2;
      g += `<path d="M${r2(ax)} ${ay}H${r2(ax + gap - 9)}" stroke="${th.muted}" stroke-width="1.6"/><path d="M${r2(ax + gap - 13)} ${ay - 4.5}L${r2(ax + gap - 7)} ${ay}L${r2(ax + gap - 13)} ${ay + 4.5}" fill="none" stroke="${th.muted}" stroke-width="1.6" stroke-linejoin="round"/>`;
    }
    c.add(`<g class="${c.fx(0.1 + i * 0.12)}">${g}</g>`);
  });
  return c;
}

// ---------- write ----------
const outDir = P('profile/cards/');
await mkdir(outDir, { recursive: true });
for (const f of await readdir(outDir)) if (f.endsWith('.svg')) await rm(new URL(f, outDir));

const cards = [
  ['hero', hero],
  ['about', about],
  ['stack', stack],
  ['analytics', analytics],
  ['calendar', calendar],
  ['flagship', flagship],
];

const alts = {};
for (const mode of ['light', 'dark']) {
  const th = theme(mode);
  for (const [name, fn] of cards) {
    const card = await fn(th);
    alts[name] = card.title;
    await writeFile(new URL(`${name}-${mode}.svg`, outDir), await card.toSVG());
  }
}

const pic = (name) => `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg">
  <img alt="${esc(alts[name])}" src="profile/cards/${name}-light.svg" width="100%">
</picture>`;

// The LinkedIn mark is not in shields.io's logo set, so it is passed as a data URI.
const LINKEDIN = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#fff" d="M20.45 20.45h-3.55v-5.57c0-1.33-.03-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zM7.12 20.45H3.56V9h3.56v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z"/></svg>').toString('base64');
const badge = (b) => {
  const logo = b.logo === 'linkedin' ? encodeURIComponent(LINKEDIN) : b.logo;
  const label = encodeURIComponent(b.label.replace(/-/g, '--'));
  return `[![${b.label}](https://img.shields.io/badge/${label}-0891B2?style=for-the-badge&logo=${logo}&logoColor=white)](${b.url})`;
};

const F = cfg.flagship;
const repo = (name) => `https://github.com/${cfg.username}/${name}`;
const timeline = cfg.experience.map((x, i) => {
  const last = i === cfg.experience.length - 1;
  return `${x.year} ──●  ${x.role}\n${last ? '          ' : '       │  '}${x.note}`.replace(/\s+$/, '') + (last ? '' : '\n       │');
}).join('\n');

const readme = `<!-- Generated by profile/render.mjs. Edit profile/config.json instead. -->
<div align="center">

${pic('hero')}

${cfg.badges.map(badge).join(' ')}

</div>

## About

${pic('about')}

## Tech stack

${pic('stack')}

## GitHub analytics

${pic('analytics')}

<br>

${pic('calendar')}

## Flagship · ${F.name}

**${F.title}.** ${F.summary}

${pic('flagship')}

${F.bullets.map((b) => `- ${b}`).join('\n')}

> **[Code](${F.url})** &nbsp;·&nbsp; **[Live demo](${F.demo})**
>
> ${F.tags.map((t) => '`' + t + '`').join(' ')}

## More

<details>
<summary><b>Experience</b></summary>
<br>

\`\`\`text
${timeline}
\`\`\`

</details>

${cfg.projects.map((g) => `<details>
<summary><b>${esc(g.group)}</b></summary>
<br>

| Project | What it is |
|:--|:--|
${g.items.map((p) => `| [**${p.name}**](${repo(p.name)}) | ${p.what} |`).join('\n')}

</details>`).join('\n\n')}

<details>
<summary><b>Education</b></summary>
<br>

${cfg.education.map(([deg, school]) => `- **${deg}**, ${school}`).join('\n')}

</details>

<br>

<div align="center">

${cfg.openTo}.

Email **[${cfg.email}](mailto:${cfg.email})** &nbsp;·&nbsp; demos on **[Hugging Face](https://huggingface.co/parthiv404)**

</div>

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/${cfg.username}/${cfg.username}/output/github-snake-dark.svg">
  <img alt="Contribution graph, eaten by a snake. Rebuilt daily." src="https://raw.githubusercontent.com/${cfg.username}/${cfg.username}/output/github-snake.svg" width="100%">
</picture>
`;
await writeFile(P('README.md'), readme);
console.log(`Rendered ${cards.length * 2} cards into profile/cards/ and wrote README.md.`);
