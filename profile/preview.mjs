// Local preview: README.md in light and dark, side by side, at GitHub's README width.
// Run: node profile/preview.mjs  ->  http://localhost:4173
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const PORT = Number(process.env.PORT) || 4173;
const TYPES = { '.svg': 'image/svg+xml', '.png': 'image/png', '.html': 'text/html; charset=utf-8' };

// Markdown between the cards is shown as raw text; this preview is for the cards.
const PIC = /<picture>\s*<source media="\(prefers-color-scheme: dark\)" srcset="([^"]+)">\s*<img alt="[^"]*" src="([^"]+)"/g;

async function page() {
  const md = await readFile(ROOT + 'README.md', 'utf8');
  const body = md.replace(/<!--[\s\S]*?-->/g, '');
  const light = body.replace(PIC, '<picture><img src="/$2"');
  const dark = body.replace(PIC, '<picture><img src="/$1"');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Profile preview</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  body{margin:0;font:14px -apple-system,Segoe UI,Helvetica,Arial,sans-serif;background:#888;color:#1f2328}
  header{padding:12px 20px;background:#1f2328;color:#fff;display:flex;gap:16px;align-items:center;flex-wrap:wrap}
  header label{cursor:pointer}
  main{display:flex;gap:24px;padding:24px;justify-content:center;flex-wrap:wrap}
  .col h2{font-size:13px;margin:0 0 8px;color:#fff;font-weight:600}
  .box{width:830px;max-width:calc(100vw - 48px);box-sizing:border-box;padding:32px;border-radius:6px;border:1px solid}
  .light .box{background:#fff;border-color:#d1d9e0}
  .dark .box{background:#0d1117;border-color:#3d444d}
  .box p{margin:0 0 16px} .box img{max-width:100%;box-sizing:content-box}
  .box a{text-decoration:none}
  body.still img{visibility:hidden}
</style></head><body>
<header><strong>Profile README preview</strong><span>Both columns are 830px wide, like the README on your GitHub profile. Cards are loaded as &lt;img&gt;, the same way GitHub loads them.</span>
<label><input type="checkbox" id="r"> reload cards (restart animations)</label></header>
<main><div class="col light"><h2>Light</h2><div class="box">${light}</div></div>
<div class="col dark"><h2>Dark</h2><div class="box">${dark}</div></div></main>
<script>document.getElementById('r').onchange=()=>{const t=Date.now();document.querySelectorAll('img').forEach(i=>i.src=i.src.split('?')[0]+'?'+t);document.getElementById('r').checked=false}</script>
</body></html>`;
}

createServer(async (req, res) => {
  try {
    const url = decodeURIComponent(req.url.split('?')[0]);
    if (url === '/' || url === '/index.html') {
      res.writeHead(200, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-store' });
      return res.end(await page());
    }
    const rel = normalize(url).replace(/^[\\/]+/, '');
    if (!rel.startsWith('profile') || rel.includes('..')) throw new Error('not found');
    const buf = await readFile(ROOT + rel);
    res.writeHead(200, { 'Content-Type': TYPES[extname(rel)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(buf);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(PORT, () => console.log(`Preview: http://localhost:${PORT}`));
