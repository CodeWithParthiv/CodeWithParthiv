// Draws every card in light and dark into profile/cards/ and writes README.md.
import { mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { Card, CHAR_W, esc, fit, wrap, ramp, rng } from './lib/svg.mjs';
import { pixelWord } from './lib/pixelfont.mjs';
import { icon, hasIcon, STAR_PATH } from './lib/icons.mjs';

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
    fetchedAt: today.toISOString(), login: cfg.username, createdAt: days[0].date + 'T00:00:00Z',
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
const fmtDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return `${MONTHS[m - 1]} ${d}, ${y}`; };
const fmtNum = (n) => (n >= 10000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1).replace(/\.0$/, '') + 'k' : n.toLocaleString('en-US'));
const hash7 = (s) => createHash('sha1').update(s).digest('hex').slice(0, 7);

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
  return {
    mode, ...c, sq,
    // 7 shades for the face, from faint to strong.
    face: ramp([sq[1], sq[2], sq[3], sq[4]], 7),
    // 6 language shades, strongest first.
    lang: ramp(mode === 'dark' ? ['#FFC2C3', sq[4], sq[3], sq[2], sq[1]] : ['#5E0609', sq[4], sq[3], sq[2], sq[1]], 6),
  };
}

// ---------- photo ----------
async function faceGrid() {
  const N = 40;
  const { left, top, size } = cfg.photo.crop;
  const { data: px } = await sharp(fileURLToPath(new URL(cfg.photo.path, ROOT)))
    .flatten({ background: '#000000' })
    .extract({ left, top, width: size, height: size })
    .resize(N, N, { kernel: 'lanczos3' })
    .removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const lum = [], col = [];
  for (let i = 0; i < N * N; i++) {
    const [r, g, b] = [px[i * 3], px[i * 3 + 1], px[i * 3 + 2]];
    col.push([r, g, b]);
    lum.push(0.2126 * r + 0.7152 * g + 0.0722 * b);
  }
  // Background: flood fill from the border over pixels close to the border's median colour.
  const border = [];
  for (let k = 0; k < N; k++) border.push(k, (N - 1) * N + k, k * N, k * N + N - 1);
  const med = [0, 1, 2].map((ch) => border.map((i) => col[i][ch]).sort((a, b) => a - b)[border.length >> 1]);
  const near = (i) => Math.hypot(...col[i].map((v, ch) => v - med[ch])) < 34;
  const bg = new Uint8Array(N * N);
  const stack = border.filter(near);
  for (const i of stack) bg[i] = 1;
  while (stack.length) {
    const i = stack.pop(), x = i % N, y = (i / N) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, j = ny * N + nx;
      if (nx >= 0 && ny >= 0 && nx < N && ny < N && !bg[j] && near(j)) { bg[j] = 1; stack.push(j); }
    }
  }
  // Drop lone foreground pixels (noise at the edge of the background).
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < N * N; i++) {
    if (bg[i]) continue;
    const x = i % N, y = (i / N) | 0;
    let n = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < N && ny < N && !bg[ny * N + nx]) n++;
    }
    if (n <= 2) bg[i] = 1;
  }
  // 7 levels by brightness rank, so the face uses the whole range.
  const fg = lum.map((l, i) => [l, i]).filter(([, i]) => !bg[i]).sort((a, b) => a[0] - b[0]);
  const level = new Int8Array(N * N).fill(-1);
  fg.forEach(([, i], k) => { level[i] = Math.min(6, Math.floor((k / fg.length) * 7)); });
  return { N, level };
}

// ---------- cards ----------
async function header(th, face) {
  const c = new Card({ w: 1280, h: 420, theme: th, T: 14, title: `${cfg.name}: ${cfg.role}` });
  // Face: 40x40 squares. Bright pixels get strong shades in dark mode and faint shades in light mode.
  const cell = 9, x0 = 34, y0 = 30, { N, level } = face;
  let s = '';
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const L = level[y * N + x];
    const fill = L < 0 ? th.sq[0] : th.face[th.mode === 'dark' ? L : 6 - L];
    const dist = Math.hypot(x - N / 2, y - N / 2) / (N * 0.71);
    s += `<rect x="${x0 + x * cell}" y="${y0 + y * cell}" width="8" height="8" rx="2" fill="${fill}" class="${c.anim('pop', 0.1 + dist * 2.2)}"/>`;
  }
  c.add(s);

  // Name on a contribution-graph grid.
  const word = pixelWord(cfg.name.slice(0, 8));
  const cols = word.cols + 4, rows = word.rows + 4;
  const gx0 = 440, availW = 1280 - gx0 - 40;
  const g = Math.min(Math.floor(availW / cols), Math.floor(220 / rows));
  const sqz = g - 3, gy0 = 38;
  const r = rng('header:' + cfg.username);
  let bg = '', flash = '', lit = '', clip = '';
  for (let x = 0; x < cols; x++) {
    const tIn = 0.05 + x * 0.02, tLit = 1.7 + x * 0.045;
    for (let y = 0; y < rows; y++) {
      const X = gx0 + x * g, Y = gy0 + y * g;
      const isOn = word.on.has(`${x - 2},${y - 2}`);
      bg += `<rect x="${X}" y="${Y}" width="${sqz}" height="${sqz}" rx="3" fill="${th.sq[r() < 0.07 ? 1 : 0]}" class="${c.anim('pop', tIn)}"/>`;
      const rl = r();
      if (rl < 0.5) {
        const lvl = rl < 0.22 ? 1 : rl < 0.36 ? 2 : rl < 0.45 ? 3 : 4;
        flash += `<rect x="${X}" y="${Y}" width="${sqz}" height="${sqz}" rx="3" fill="${th.sq[lvl]}" opacity="0" class="${c.anim('flash', tIn + 0.05, { end: tLit })}"/>`;
      }
      if (isOn) {
        lit += `<rect x="${X}" y="${Y}" width="${sqz}" height="${sqz}" rx="3" fill="${th.sq[3]}" class="${c.anim('pop', tLit)}"/>`;
        clip += `<rect x="${X}" y="${Y}" width="${sqz}" height="${sqz}" rx="3"/>`;
      }
    }
  }
  const gw = cols * g, band = 150;
  const sweepEnd = 1.7 + cols * 0.045 + 0.4;
  const glow = th.mode === 'dark' ? '#FFFFFF' : '#FFFFFF';
  c.add(bg + flash + lit +
    `<defs><clipPath id="nm">${clip}</clipPath><linearGradient id="sw" x1="0" x2="1" y1="0" y2="0">` +
    `<stop offset="0" stop-color="${glow}" stop-opacity="0"/><stop offset=".5" stop-color="${glow}" stop-opacity=".6"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></linearGradient></defs>` +
    `<g clip-path="url(#nm)"><rect x="${gx0 - band}" y="${gy0}" width="${band}" height="${rows * g}" fill="url(#sw)" opacity="0" class="${c.anim('sweep', sweepEnd, { end: sweepEnd + 1.3, dx: gw + band })}"/></g>`);

  // Role, location, handle.
  let ty = gy0 + rows * g + 54;
  c.add(c.text(gx0 + 4, ty, cfg.role, { size: 30, weight: 700, cls: c.anim('fade', 2.2) }));
  ty += 40;
  if (cfg.location) {
    c.add(`<g class="${c.anim('fade', 2.45)}">${icon('pin', gx0 + 2, ty - 18, 22, th.sq[3])}${c.text(gx0 + 32, ty, cfg.location, { size: 19, fill: th.muted })}</g>`);
    ty += 34;
  }
  c.add(`<g class="${c.anim('fade', 2.7)}">${icon('github', gx0 + 4, ty - 17, 19, th.muted)}${c.text(gx0 + 32, ty, 'github.com/' + cfg.username, { size: 19, fill: th.muted })}</g>`);
  return c;
}

async function about(th) {
  const items = cfg.about;
  const h = 150 + (items.length - 1) * 52 + 50;
  const c = new Card({ w: 1280, h, theme: th, T: 12, title: 'About: ' + items.map((i) => i.message).join('; ') });
  // Terminal bar.
  c.add(`<g class="${c.anim('fade', 0)}">` + [th.sq[2], th.sq[3], th.sq[4]].map((f, i) => `<rect x="${26 + i * 22}" y="18" width="13" height="13" rx="3" fill="${f}"/>`).join('') +
    c.text(640, 30, `~/${cfg.username} — about.log`, { size: 14, fill: th.muted, anchor: 'middle' }) + `<line x1="0" y1="48.5" x2="1280" y2="48.5" stroke="${th.border}"/></g>`);
  c.add(c.typed(36, 92, [{ t: '$ ', fill: th.sq[3], weight: 700 }, { t: 'git log --graph --oneline --decorate' }], { size: 19, start: 0.2, perChar: 0.03 }));
  const t0 = 1.5, step = 0.36, y0 = 146, gx = 48;
  const yl = (i) => y0 + i * 52;
  c.add(`<line x1="${gx}" y1="${yl(0) - 7}" x2="${gx}" y2="${yl(items.length - 1) - 7}" stroke="${th.sq[2]}" stroke-width="3" pathLength="1" stroke-dasharray="1" class="${c.anim('draw', t0, { dur: step * (items.length - 1) + 0.2 })}"/>`);
  items.forEach((it, i) => {
    const y = yl(i), t = t0 + i * step;
    c.add(`<rect x="${gx - 8}" y="${y - 15}" width="16" height="16" rx="3" fill="${i === 0 ? th.sq[3] : th.card}" stroke="${th.sq[3]}" stroke-width="2.5" class="${c.anim('pop', t)}"/>`);
    const runs = [{ t: hash7(it.message + '|' + it.date) + ' ', fill: th.sq[3] }];
    if (i === 0) runs.push({ t: '(HEAD -> main) ', fill: th.text, weight: 700 });
    const used = runs.reduce((a, r) => a + r.t.length, 0);
    const date = String(it.date);
    const room = Math.floor((1280 - 40 - 82 - date.length * 20 * CHAR_W - 40) / (20 * CHAR_W)) - used;
    runs.push({ t: fit(it.message, room) });
    c.add(`<g class="${c.anim('fade', t + 0.1)}">${c.runs(82, y, runs, { size: 20 })}${c.text(1240, y, date, { size: 18, fill: th.muted, anchor: 'end' })}</g>`);
  });
  return c;
}

async function stack(th) {
  const tools = cfg.stack.slice(0, 16);
  const per = 8, tile = 136, gap = 16, x0 = 40, y0 = 74;
  const rows = Math.ceil(tools.length / per);
  const c = new Card({ w: 1280, h: y0 + rows * (tile + gap) - gap + 40, theme: th, T: 12, title: 'Stack: ' + tools.map((t) => t.name).join(', ') });
  c.add(c.heading(40, 46, 'stack', '// tools I work with'));
  tools.forEach((t, i) => {
    const x = x0 + (i % per) * (tile + gap), y = y0 + Math.floor(i / per) * (tile + gap);
    let inner = `<rect x="${x}" y="${y}" width="${tile}" height="${tile}" rx="12" fill="${th.sq[0]}" stroke="${th.border}"/>`;
    const sz = 50, ix = x + (tile - sz) / 2, iy = y + 24;
    inner += icon(t.icon, ix, iy, sz, th.text);
    if (!hasIcon(t.icon)) inner += c.text(x + tile / 2, iy + 33, t.name.slice(0, 2), { size: 16, weight: 700, anchor: 'middle' });
    inner += c.text(x + tile / 2, y + tile - 22, fit(t.name, 13), { size: 15, fill: th.muted, anchor: 'middle' });
    c.add(`<g class="${c.anim('flip', 0.35 + i * 0.12)}">${inner}</g>`);
  });
  return c;
}

async function stats(th) {
  const S = data.stats;
  const items = [['Commits', S.commits], ['PRs', S.prs], ['Issues', S.issues], ['Stars', S.stars], ['Repos', S.repos]];
  const c = new Card({ w: 630, h: 380, theme: th, T: 12, title: 'GitHub stats: ' + items.map(([k, v]) => `${v} ${k.toLowerCase()}`).join(', ') + (sample ? ' (sample data)' : '') });
  c.add(c.heading(30, 46, 'stats', sample ? '' : '// all time'));
  if (sample) c.add(c.sampleBadge());
  const maxRows = 8, blk = 22, gap = 4, base = 318;
  const maxV = Math.max(...items.map(([, v]) => v), 1);
  items.forEach(([label, v], i) => {
    const cx = 85 + i * 115;
    const n = v <= 0 ? 0 : Math.max(1, Math.round((maxRows * Math.log10(v + 1)) / Math.log10(maxV + 1)));
    const t = 0.35 + i * 0.28;
    let s = '';
    if (n === 0) {
      for (let k = 0; k < 2; k++) s += `<rect x="${cx - blk - gap / 2 + k * (blk + gap)}" y="${base - blk}" width="${blk}" height="${blk}" rx="4" fill="${th.sq[0]}" stroke="${th.border}" class="${c.anim('drop', t)}"/>`;
    }
    for (let r = 0; r < n; r++) {
      const lvl = 1 + Math.min(3, Math.floor((r / maxRows) * 4));
      for (let k = 0; k < 2; k++) {
        s += `<rect x="${cx - blk - gap / 2 + k * (blk + gap)}" y="${base - (r + 1) * (blk + gap) + gap}" width="${blk}" height="${blk}" rx="4" fill="${th.sq[lvl]}" class="${c.anim('drop', t + r * 0.08 + k * 0.03)}"/>`;
      }
    }
    const top = base - Math.max(n, 1) * (blk + gap) + gap;
    s += c.text(cx, top - 12, fmtNum(v), { size: 22, weight: 700, anchor: 'middle', cls: c.anim('fade', t + n * 0.08 + 0.2) });
    s += c.text(cx, base + 30, label, { size: 15, fill: th.muted, anchor: 'middle', cls: c.anim('fade', t) });
    c.add(s);
  });
  c.add(`<line x1="30" y1="${base + 6.5}" x2="600" y2="${base + 6.5}" stroke="${th.border}"/>`);
  return c;
}

async function languages(th) {
  const ex = new Set((cfg.languages?.exclude ?? []).map((s) => s.toLowerCase()));
  const all = data.languages.filter((l) => !ex.has(l.name.toLowerCase()) && l.size > 0);
  const total = all.reduce((a, l) => a + l.size, 0) || 1;
  let list = all.slice(0, 5).map((l) => ({ name: l.name, size: l.size }));
  const rest = all.slice(5).reduce((a, l) => a + l.size, 0);
  if (rest > 0) list.push({ name: 'Other', size: rest });
  // Largest remainder so the grid is exactly 100 squares.
  const raw = list.map((l) => (l.size / total) * 100);
  const cells = raw.map(Math.floor);
  let left = 100 - cells.reduce((a, b) => a + b, 0);
  raw.map((v, i) => [v - Math.floor(v), i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0) { cells[i]++; left--; } });
  list = list.map((l, i) => ({ ...l, cells: cells[i], pct: raw[i] }));
  const c = new Card({ w: 630, h: 380, theme: th, T: 12, title: 'Languages by code size: ' + list.map((l) => `${l.name} ${l.pct.toFixed(1)}%`).join(', ') + (sample ? ' (sample data)' : '') });
  c.add(c.heading(30, 46, 'languages', sample ? '' : '// by bytes'));
  if (sample) c.add(c.sampleBadge());
  const cell = 25, x0 = 30, y0 = 78;
  let k = 0, s = '';
  const firstCell = [];
  list.forEach((l, li) => {
    firstCell[li] = k;
    for (let j = 0; j < l.cells; j++, k++) {
      const x = x0 + (k % 10) * cell, y = y0 + Math.floor(k / 10) * cell;
      s += `<rect x="${x}" y="${y}" width="${cell - 4}" height="${cell - 4}" rx="4" fill="${th.lang[li]}" class="${c.anim('pop', 0.35 + k * 0.022)}"/>`;
    }
  });
  c.add(s);
  const lx = 312, ly = 104;
  list.forEach((l, li) => {
    const y = ly + li * 40;
    c.add(`<g class="${c.anim('fade', 0.35 + firstCell[li] * 0.022)}"><rect x="${lx}" y="${y - 15}" width="17" height="17" rx="4" fill="${th.lang[li]}"/>` +
      c.text(lx + 28, y, fit(l.name, 16), { size: 17 }) + c.text(600, y, l.pct.toFixed(1) + '%', { size: 16, fill: th.muted, anchor: 'end' }) + '</g>');
  });
  return c;
}

async function streak(th) {
  const today = data.fetchedAt.slice(0, 10);
  const { longest, current } = streaks(data.days, today);
  const weeks = data.calendar.slice(-53);
  const c = new Card({ w: 1280, h: 350, theme: th, T: 13, title: `Contributions: ${data.totalContributions} total, current streak ${current.len} days, longest streak ${longest.len} days` + (sample ? ' (sample data)' : '') });
  const shown = weeks.length && longest.len > 0 && longest.end >= weeks[0][0].date && longest.start <= weeks.at(-1).at(-1).date;
  c.add(c.heading(40, 46, 'contributions', shown ? '// past year, longest streak lit up' : `// past year (longest streak was in ${longest.start?.slice(0, 4) ?? '-'})`));
  if (sample) c.add(c.sampleBadge());
  const cell = 15, x0 = 40, y0 = 98;
  const inStreak = (d) => longest.len > 0 && d >= longest.start && d <= longest.end;
  let s = '', hi = '', months = '';
  let lastMonth = null;
  const streakDays = [];
  weeks.forEach((w, wi) => {
    const m = Number(w[0].date.slice(5, 7));
    if (m !== lastMonth && wi < weeks.length - 1) {
      if (lastMonth !== null || Number(w[0].date.slice(8)) <= 7) months += c.text(x0 + wi * cell, y0 - 10, MONTHS[m - 1], { size: 12, fill: th.muted });
      lastMonth = m;
    }
    w.forEach((d) => {
      const dow = new Date(d.date + 'T00:00:00Z').getUTCDay();
      const x = x0 + wi * cell, y = y0 + dow * cell;
      s += `<rect x="${x}" y="${y}" width="12" height="12" rx="2.5" fill="${th.sq[d.level]}" class="${c.anim('pop', 0.2 + wi * 0.03)}"/>`;
      if (inStreak(d.date)) streakDays.push({ x, y, date: d.date });
    });
  });
  const st = Math.min(0.14, 2.4 / Math.max(1, streakDays.length));
  streakDays.sort((a, b) => a.date.localeCompare(b.date)).forEach((d, i) => {
    hi += `<rect x="${d.x - 1}" y="${d.y - 1}" width="14" height="14" rx="3" fill="${th.sq[4]}" stroke="${th.text}" stroke-width="1.5" class="${c.anim('pop', 2.1 + i * st)}"/>`;
  });
  const lgY = y0 + 7 * cell + 26;
  let legend = c.text(x0, lgY, 'Less', { size: 12, fill: th.muted });
  for (let i = 0; i < 5; i++) legend += `<rect x="${x0 + 40 + i * 15}" y="${lgY - 11}" width="12" height="12" rx="2.5" fill="${th.sq[i]}"/>`;
  legend += c.text(x0 + 40 + 5 * 15 + 6, lgY, 'More', { size: 12, fill: th.muted });
  legend += `<rect x="${x0 + 170}" y="${lgY - 12}" width="14" height="14" rx="3" fill="${th.sq[4]}" stroke="${th.text}" stroke-width="1.5"/>` + c.text(x0 + 192, lgY, 'longest streak', { size: 12, fill: th.muted });
  c.add(s + hi + months + `<g class="${c.anim('fade', 0.4)}">${legend}</g>`);

  const range = (a, b) => (a ? (a === b ? fmtDate(a) : `${fmtDate(a)} – ${b === today ? 'today' : fmtDate(b)}`) : 'no contributions yet');
  const lastActive = [...data.days].reverse().find((d) => d.count > 0 && d.date <= today)?.date;
  const firstDay = data.days.find((d) => d.count > 0)?.date ?? data.createdAt.slice(0, 10);
  const stat = [
    ['TOTAL CONTRIBUTIONS', fmtNum(data.totalContributions), `${fmtDate(firstDay)} – today`],
    ['CURRENT STREAK', `${current.len} day${current.len === 1 ? '' : 's'}`, current.len ? range(current.start, current.end) : lastActive ? `last active ${fmtDate(lastActive)}` : 'no contributions yet'],
    ['LONGEST STREAK', `${longest.len} day${longest.len === 1 ? '' : 's'}`, range(longest.start, longest.end)],
  ];
  c.add(`<line x1="878.5" y1="76" x2="878.5" y2="${c.h - 30}" stroke="${th.border}" class="${c.anim('fade', 0.3)}"/>`);
  stat.forEach(([label, value, sub], i) => {
    const y = 90 + i * 84;
    c.add(`<g class="${c.anim('fade', 0.6 + i * 0.3)}">` + c.text(910, y, label, { size: 13, fill: th.muted }) +
      c.text(910, y + 34, value, { size: 28, weight: 700, fill: i === 2 ? th.sq[3] : th.text }) +
      c.text(910, y + 57, sub, { size: 13, fill: th.muted }) + '</g>');
  });
  return c;
}

async function projectsHead(th) {
  const c = new Card({ w: 1280, h: 120, theme: th, T: 12, title: 'Projects' });
  c.add(c.heading(40, 46, 'projects', `// ${cfg.projects.length} repositories, click a card to open it`));
  c.add(c.typed(40, 90, [{ t: '$ ', fill: th.sq[3], weight: 700 }, { t: 'ls ~/projects' }], { size: 19, start: 0.5, perChar: 0.06 }));
  const names = cfg.projects.map((p) => p.name).join('  ');
  c.add(c.text(40 + 16 * 19 * CHAR_W + 20, 90, fit(names, 70), { size: 15, fill: th.muted, cls: c.anim('fade', 1.6) }));
  return c;
}

async function project(th, p, idx) {
  const stars = sample ? null : data.repoStars?.[p.name];
  const c = new Card({ w: 630, h: 220, theme: th, T: 12, title: `Project ${p.name}: ${p.description}` });
  // repo mark: 2x2 squares
  [[0, 0, 3], [1, 0, 2], [0, 1, 1], [1, 1, 4]].forEach(([x, y, l], i) =>
    c.add(`<rect x="${28 + x * 13}" y="${26 + y * 13}" width="11" height="11" rx="2.5" fill="${th.sq[l]}" class="${c.anim('pop', 0.15 + i * 0.08)}"/>`));
  const room = stars ? 30 : 36;
  c.add(c.text(70, 48, fit(p.name, room), { size: 23, weight: 700, cls: c.anim('fade', 0.4) }));
  if (stars) {
    const sx = 600 - String(stars).length * 17 * CHAR_W;
    c.add(`<g class="${c.anim('fade', 0.55)}"><g transform="translate(${sx - 24} 32) scale(.75)"><path d="${STAR_PATH}" fill="${th.sq[3]}"/></g>${c.text(600, 48, String(stars), { size: 17, fill: th.muted, anchor: 'end' })}</g>`);
  }
  wrap(p.description, 55, 3).forEach((line, i) => c.add(c.text(30, 92 + i * 25, line, { size: 17, fill: th.muted, cls: c.anim('fade', 0.7 + i * 0.15) })));
  const by = 186;
  c.add(`<g class="${c.anim('pop', 1.25)}"><rect x="30" y="${by - 13}" width="14" height="14" rx="3" fill="${th.sq[3]}"/></g>`);
  c.add(c.text(52, by, p.language, { size: 16, cls: c.anim('fade', 1.3) }));
  let tx = 52 + p.language.length * 16 * CHAR_W + 22;
  (p.tags ?? []).slice(0, 3).forEach((tag, j) => {
    const w = tag.length * 14 * CHAR_W + 20;
    if (tx + w > 610) return;
    c.add(`<g class="${c.anim('pop', 1.5 + j * 0.15)}"><rect x="${tx}" y="${by - 19}" width="${w}" height="26" rx="6" fill="${th.sq[0]}" stroke="${th.border}"/>${c.text(tx + w / 2, by - 1, tag, { size: 14, fill: th.sq[3], anchor: 'middle' })}</g>`);
    tx += w + 10;
  });
  return c;
}

async function link(th, l) {
  const c = new Card({ w: 300, h: 84, theme: th, T: 12, title: `${l.label}: ${l.handle ?? l.url}` });
  c.add(`<g class="${c.anim('pop', 0.2)}"><rect x="16" y="16" width="52" height="52" rx="10" fill="${th.sq[0]}" stroke="${th.border}"/>${icon(l.icon, 28, 28, 28, th.sq[3])}</g>`);
  c.add(c.text(82, 40, l.label, { size: 20, weight: 700, cls: c.anim('fade', 0.45) }));
  if (l.handle) c.add(c.text(82, 62, fit(l.handle, 32), { size: Math.min(13, Math.floor((206 / (Math.min(l.handle.length, 32) * CHAR_W)) * 10) / 10), fill: th.muted, cls: c.anim('fade', 0.6) }));
  return c;
}

async function footer(th) {
  const c = new Card({ w: 1280, h: 230, theme: th, T: 12, title: 'git push origin main: Everything up-to-date' });
  c.add(c.typed(40, 58, [{ t: '$ ', fill: th.sq[3], weight: 700 }, { t: 'git push origin main' }], { size: 20, start: 0.2, perChar: 0.04 }));
  c.add(c.text(40, 106, 'Writing objects:', { size: 18, fill: th.muted, cls: c.anim('fade', 1.1) }));
  const n = 36, bx = 40 + 17 * 18 * CHAR_W + 18, cell = 22;
  for (let k = 0; k < n; k++) {
    const lvl = 1 + Math.min(3, Math.floor((k / n) * 4));
    c.add(`<rect x="${bx + k * cell}" y="91" width="18" height="18" rx="3" fill="${th.sq[lvl]}" class="${c.anim('pop', 1.25 + k * 0.035)}"/>`);
  }
  c.add(c.text(bx + n * cell + 10, 106, '100%', { size: 18, weight: 700, cls: c.anim('fade', 1.25 + n * 0.035 + 0.1) }));
  c.add(c.text(40, 152, 'Everything up-to-date', { size: 22, weight: 700, fill: th.sq[3], cls: c.anim('fade', 2.75) }));
  const note = sample ? 'Rendered from sample data · refreshed daily by GitHub Actions' : `Data from ${fmtDate(data.fetchedAt.slice(0, 10))} · refreshed daily by GitHub Actions`;
  c.add(c.text(40, 196, note, { size: 14, fill: th.muted, cls: c.anim('fade', 3.0) }));
  return c;
}

// ---------- write ----------
const face = await faceGrid();
const outDir = P('profile/cards/');
await mkdir(outDir, { recursive: true });
for (const f of await readdir(outDir)) if (f.endsWith('.svg')) await rm(new URL(f, outDir));

const cards = [
  ['header', (th) => header(th, face)],
  ['about', about],
  ['stack', stack],
  ['stats', stats],
  ['languages', languages],
  ['streak', streak],
  ['projects', projectsHead],
  ...cfg.projects.slice(0, 4).map((p, i) => [`project-${i + 1}`, (th) => project(th, p, i)]),
  ...cfg.links.slice(0, 4).map((l, i) => [`link-${i + 1}`, (th) => link(th, l)]),
  ['footer', footer],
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

const pic = (name, width) =>
  `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><img src="profile/cards/${name}-light.svg" width="${width}" alt="${esc(alts[name])}"></picture>`;
const linked = (url, name, width) => `<a href="${esc(url)}">${pic(name, width)}</a>`;

const readme = `<!-- Generated by profile/render.mjs. Edit profile/config.json instead. -->
<p align="center">
  ${pic('header', '100%')}
</p>
<p align="center">
  ${pic('about', '100%')}
</p>
<p align="center">
  ${pic('stack', '100%')}
</p>
<p align="center">
  ${pic('stats', '49%')}
  ${pic('languages', '49%')}
</p>
<p align="center">
  ${pic('streak', '100%')}
</p>
<p align="center">
  ${pic('projects', '100%')}
</p>
<p align="center">
  ${cfg.projects.slice(0, 4).map((p, i) => linked(p.url, `project-${i + 1}`, '49%')).join('\n  ')}
</p>
<p align="center">
  ${cfg.links.slice(0, 4).map((l, i) => linked(l.url, `link-${i + 1}`, '23%')).join('\n  ')}
</p>
<p align="center">
  ${pic('footer', '100%')}
</p>
`;
await writeFile(P('README.md'), readme);
console.log(`Rendered ${cards.length * 2} cards into profile/cards/ and wrote README.md.`);
