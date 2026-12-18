// Checks every card: parses and rasterises it (strict XML), and looks for things GitHub blocks.
// Snapshots of the finished (resting) state go to profile/data/snapshots/ for a quick look.
import { readdir, readFile, mkdir } from 'node:fs/promises';
import sharp from 'sharp';

const dir = new URL('./cards/', import.meta.url);
const snaps = new URL('./data/snapshots/', import.meta.url);
await mkdir(snaps, { recursive: true });

let bad = 0;
const files = (await readdir(dir)).filter((f) => f.endsWith('.svg')).sort();
for (const f of files) {
  const svg = await readFile(new URL(f, dir), 'utf8');
  const problems = [];
  if (/<script/i.test(svg)) problems.push('contains <script>');
  if (/\bon[a-z]+\s*=/i.test(svg)) problems.push('contains an event handler');
  if (/:hover/.test(svg)) problems.push('uses :hover');
  if (/(href|src)\s*=\s*"(?!#|data:)/i.test(svg)) problems.push('links to an outside file');
  if (/url\((?!#|data:)/.test(svg)) problems.push('loads an outside url()');
  if (!/@font-face\{font-family:(JBM|INT)/.test(svg)) problems.push('no embedded font');
  if (!/<title>/.test(svg)) problems.push('no <title>');
  if (!/prefers-reduced-motion/.test(svg)) problems.push('no reduced-motion rule');
  try {
    await sharp(Buffer.from(svg)).png().toFile(new URL(f.replace('.svg', '.png'), snaps).pathname.replace(/^\/([A-Za-z]:)/, '$1').replace(/%20/g, ' '));
  } catch (e) {
    problems.push('does not parse: ' + e.message);
  }
  const kb = (Buffer.byteLength(svg) / 1024).toFixed(0).padStart(4);
  console.log(`${problems.length ? 'FAIL' : ' ok '} ${kb} KB  ${f}${problems.length ? '  -> ' + problems.join('; ') : ''}`);
  if (problems.length) bad++;
}
console.log(`\n${files.length - bad}/${files.length} cards valid.`);
process.exit(bad ? 1 : 0);
