// browser.mjs — tiny helpers for Playwright-based tests: a zero-dependency
// static server over the repo root and a Chromium launcher that reports
// "unavailable" instead of throwing, so `node --test` still runs elsewhere.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };

/** Start a static server on a random port (plus an empty page at /__blank). Returns { url, close() }. */
export function serve() {
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p === '/__blank') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<!DOCTYPE html><title>blank</title>'); }
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || f.includes(`${path.sep}.env`)) { res.writeHead(403); return res.end(); }
    fs.readFile(f, (e, b) => {
      if (e) { res.writeHead(404); return res.end('404'); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(b);
    });
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => {
    resolve({ url: `http://127.0.0.1:${srv.address().port}`, close: () => new Promise((r) => srv.close(r)) });
  }));
}

/** Launch headless Chromium, or return null if Playwright/Chromium is missing. */
export async function launchChromium(opts = {}) {
  let pw;
  try { pw = createRequire(import.meta.url)('playwright'); } catch { return null; }
  try {
    return await pw.chromium.launch({ headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], ...opts });
  } catch { return null; }
}
