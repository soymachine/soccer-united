// B1/B1-fix-gl: loop error surfacing, GL restore failure handling, the pooled
// GPU timer, the shared G-buffer include, and the static server's path guard.
// Node-only (fake GL objects); the browser side is in browser-pitch.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createLoop } from '../src/engine/core/loop.js';
import { createGLContext } from '../src/engine/gl/context.js';
import { createGpuTimer } from '../src/engine/gl/timer.js';
import { resolveIncludes } from '../src/engine/gl/program.js';
import { FLAGS, GBUFFER_GLSL } from '../src/engine/render/gbuffer.js';
import { FLAGS as RESOLVE_FLAGS } from '../src/engine/render/passes/resolve.js';
import { resolveSafe } from '../tools/qa/serve.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('loop: an exception in render stops the RAF loop and reaches onError', () => {
  let cb = null, errs = [];
  const loop = createLoop({
    step() {}, render() { throw new Error('boom'); },
    raf: (f) => { cb = f; return 1; }, caf: () => {}, now: () => 0, keepRunningHidden: true,
    onError: (e) => errs.push(e.message),
  });
  loop.start();
  const f = cb; cb = null;
  f();                                   // throws inside → caught
  assert.deepEqual(errs, ['boom']);
  assert.equal(loop.running, false);
  assert.equal(loop.error.message, 'boom');
  assert.equal(cb, null, 'no new frame requested after the error');
  assert.throws(() => loop.advance(1 / 60), /boom/, 'advance() (tests) still propagates');
});

/** Minimal fake WebGL2 + canvas with lose/restore events. */
function fakeGL({ timerExt = false } = {}) {
  const listeners = {};
  let nextId = 1;
  const live = new Set();
  const ext = { TIME_ELAPSED_EXT: 0x88bf, GPU_DISJOINT_EXT: 0x8fbb };
  const results = new Map();
  const gl = {
    RENDERER: 1, MAX_TEXTURE_SIZE: 2, MAX_FRAGMENT_UNIFORM_VECTORS: 3, QUERY_RESULT_AVAILABLE: 4, QUERY_RESULT: 5,
    getExtension: (n) => (n === 'EXT_disjoint_timer_query_webgl2' ? (timerExt ? ext : null) : null),
    getParameter: (p) => (p === ext.GPU_DISJOINT_EXT ? false : p === 1 ? 'fake' : 4096),
    createQuery: () => { const q = { id: nextId++ }; live.add(q); return q; },
    deleteQuery: (q) => live.delete(q),
    beginQuery: () => {}, endQuery: () => {},
    getQueryParameter: (q, p) => (p === 4 ? true : (results.get(q) ?? 2e6)),
  };
  const canvas = {
    addEventListener: (t, f) => { listeners[t] = f; },
    removeEventListener: () => {},
    getContext: () => gl,
    lose() { live.clear(); listeners.webglcontextlost({ preventDefault() {} }); },   // a lost context frees every object
    restore() { listeners.webglcontextrestored(); },
  };
  return { gl, canvas, live, ext };
}

test('context: a throwing create() on restore sets glc.failed, reports once, and keeps rebuilding the rest', () => {
  const { canvas } = fakeGL();
  const glc = createGLContext(canvas);
  let flaky = false, hooks = 0;
  const a = glc.resource({ name: 'a', create: () => ({ a: 1 }) });
  const b = glc.resource({ name: 'b', create: () => { if (flaky) throw new Error('compile failed'); return { b: 1 }; } });
  const c = glc.resource({ name: 'c', create: () => ({ c: 1 }) });
  glc.onRestore(() => hooks++);
  const errors = [];
  glc.onError((e, phase) => errors.push([phase, e.message]));
  canvas.lose(); flaky = true; canvas.restore();
  assert.equal(glc.failed, true);
  assert.equal(errors.length, 1);
  assert.match(errors[0][1], /b: compile failed/);
  assert.ok(a.value && c.value, 'other resources were still re-created');
  assert.equal(b.value, null);
  assert.equal(hooks, 0, 'restore hooks are skipped after a failed rebuild');
  canvas.lose(); flaky = false; canvas.restore();
  assert.equal(glc.failed, false, 'a clean restore clears failed');
  assert.ok(b.value);
  assert.equal(hooks, 1);
  assert.equal(glc.resourceCount, 3, 'restores do not add registry entries');
});

test('timer: off by default; pooled queries are reused, survive restore, and are deleted by dispose()', () => {
  const { canvas, live } = fakeGL({ timerExt: true });
  const glc = createGLContext(canvas);
  const off = createGpuTimer(glc);
  assert.equal(off.available, false);
  off.begin('x'); off.end(); off.collect();
  assert.equal(live.size, 0, 'disabled timer creates no queries');

  const t = createGpuTimer(glc, { enabled: true, capacity: 8 });
  assert.equal(t.available, true);
  assert.equal(live.size, 8, 'pool built once at enable');
  for (let f = 0; f < 100; f++) {
    t.collect();
    for (const name of ['pitch', 'resolve', 'present']) { t.begin(name); t.end(); }
  }
  t.collect();
  assert.equal(live.size, 8, 'no new queries per frame');
  assert.ok(Math.abs(t.ms.pitch - 2) < 1e-9, `smoothed ms ${t.ms.pitch}`);
  canvas.lose(); canvas.restore();
  t.begin('pitch'); t.end(); t.collect();
  assert.ok(t.ms.pitch > 0);
  t.dispose();
  assert.equal(live.size, 0, 'dispose deletes every pooled/pending query');
});

test('gbuffer include: one FLAGS source, generated GLSL consts, resolves in a shader', () => {
  assert.equal(RESOLVE_FLAGS, FLAGS, 'resolve.js re-exports the shared FLAGS');
  for (const [k, v] of Object.entries(FLAGS)) assert.ok(GBUFFER_GLSL.includes(`const uint FLAG_${k} = ${v}u;`), k);
  const src = resolveIncludes('#include "gbuffer"\nvoid main() {}');
  for (const fn of ['bayer2', 'bayer4', 'targetToWorld']) assert.ok(src.includes(`${fn}(`), fn);
});

test('serve.mjs: traversal, encoded traversal, sibling prefix and dot-paths are refused', async () => {
  const root = ROOT;
  assert.equal(resolveSafe('/index.html', root), path.join(root, 'index.html'));
  assert.equal(resolveSafe('/', root), path.join(root, 'index.html'));
  for (const bad of ['/../etc/passwd', '/..%2F..%2Fetc%2Fpasswd', `/..%2F${path.basename(root)}-x%2Ft.txt`,
    '/.git/config', '/.env', '/src/.env.local', '/%2e%2e/x', '/a%00b']) {
    assert.equal(resolveSafe(bad, root), null, bad);                       // raw path
    assert.notEqual(resolveSafe(new URL(bad, 'http://x').pathname, root)?.startsWith(root + path.sep), false, bad); // URL-normalised: inside root or refused
  }
  // Live: binds 127.0.0.1 and answers 403 for /.git/config.
  const port = 20000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, [path.join(ROOT, 'tools/qa/serve.mjs'), String(port)], { stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    const line = await new Promise((res, rej) => { child.stdout.on('data', (d) => res(String(d))); child.on('exit', rej); });
    assert.match(line, /http:\/\/127\.0\.0\.1:/);
    const get = (p) => new Promise((res, rej) => http.get({ host: '127.0.0.1', port, path: p }, (r) => { r.resume(); res(r.statusCode); }).on('error', rej));
    assert.equal(await get('/index.html'), 200);
    assert.equal(await get('/.git/config'), 403);
    assert.equal(await get(`/..%2F${path.basename(ROOT)}-x%2Ft.txt`), 403);
  } finally { child.kill(); }
});
