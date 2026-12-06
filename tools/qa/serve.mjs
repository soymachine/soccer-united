#!/usr/bin/env node
// Minimal zero-dependency static server: node tools/qa/serve.mjs [port] [--host <addr>]
// SU_ISOLATE=1 adds COOP/COEP headers (cross-origin isolation → 5 µs
// performance.now() resolution instead of 100 µs; used by tools/qa/perf.mjs).
//
// Safety: binds to 127.0.0.1 unless --host (or HOST) is given; serves only
// files strictly inside the repo root (no ../ or encoded traversal, no
// symlink escape); refuses dot-paths (.git, .env*, .claude, ...) with 403.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = fs.realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'));
const argv = process.argv.slice(2);
const hostIdx = argv.indexOf('--host');
const HOST = hostIdx >= 0 ? argv.splice(hostIdx, 2)[1] : (process.env.HOST || '127.0.0.1');
const PORT = Number(argv[0] || process.env.PORT || 8080);
const ISO = process.env.SU_ISOLATE === '1' ? { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' } : {};
const T = { '.html':'text/html', '.js':'text/javascript', '.mjs':'text/javascript', '.json':'application/json', '.png':'image/png', '.css':'text/css', '.glsl':'text/plain', '.wav':'audio/wav', '.ogg':'audio/ogg' };

/** Map a URL path to a file inside ROOT, or null when it must be refused. Exported for tests. */
export function resolveSafe(urlPath, root = ROOT) {
  let p;
  try { p = decodeURIComponent(urlPath); } catch { return null; }
  if (p.includes('\0')) return null;
  if (p.endsWith('/')) p += 'index.html';
  // Any dot-segment (.git, .env, .claude, ..) is refused outright.
  if (p.split(/[\\/]+/).some((seg) => seg.startsWith('.'))) return null;
  const f = path.resolve(root, '.' + path.posix.normalize('/' + p));
  if (f !== root && !f.startsWith(root + path.sep)) return null;
  return f;
}

function send(res, code, body = '') { res.writeHead(code, { 'Content-Type': 'text/plain' }); res.end(body); }

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405);
  const f = resolveSafe(new URL(req.url, 'http://x').pathname);
  if (!f) return send(res, 403);
  // Symlinks must not lead outside the root either.
  fs.realpath(f, (e, real) => {
    if (e) return send(res, 404, '404');
    if (real !== ROOT && !real.startsWith(ROOT + path.sep)) return send(res, 403);
    fs.readFile(real, (e2, b) => {
      if (e2) return send(res, 404, '404');
      res.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store', ...ISO });
      res.end(req.method === 'HEAD' ? undefined : b);
    });
  });
});

if (import.meta.url === `file://${process.argv[1]}`) {
  server.listen(PORT, HOST, () => console.log(`serving ${ROOT} on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`));
}
