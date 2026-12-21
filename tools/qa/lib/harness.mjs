// harness.mjs — shared plumbing for the QA tools (refscene, shot, perf,
// critic-pack): CLI args, repo static server on a free port (spawns
// tools/qa/serve.mjs), headless Chromium, and opening a scene with the
// engine's QA hook.
//
// QA hook: main.js publishes window.__SU = { ready, error, params, T, loop,
// scene, renderer, ... } (S0/S1). `window.__su` is accepted as an alias. Every
// accessor here tolerates missing pieces and reports them instead of throwing,
// so the tools keep working while streams are still being built.
//
// Hold mode (deterministic capture): an init script queues every
// requestAnimationFrame callback, so the main loop never runs on its own; the
// tool then drives the sim with loop.stepN() and renders with scene.render(1, 0).
// Because the loop never ran a frame, the sim is exactly at tick 0 when the
// scene reports ready.
import net from 'node:net';
import path from 'node:path';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const FRAME_W = 320, FRAME_H = 256;

/** Parse `--key value`, `--key=value` and bare `--flag` into an object (+ `_` positional). */
// Repeatable flags collect into an array (U2-fix: `--param go=match --param zoom=-9` kept only
// the LAST --param, so perf.mjs silently benchmarked the title screen). Other keys: last wins.
const REPEATABLE = new Set(['param']);
export function parseArgs(argv = process.argv.slice(2)) {
  const out = { _: [] };
  const set = (k, v) => { if (REPEATABLE.has(k) && out[k] !== undefined) out[k] = [].concat(out[k], v); else out[k] = v; };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { out._.push(a); continue; }
    const eq = a.indexOf('=');
    if (eq > 0) { set(a.slice(2, eq), a.slice(eq + 1)); continue; }
    const k = a.slice(2), n = argv[i + 1];
    if (n !== undefined && !n.startsWith('--')) { set(k, n); i++; } else set(k, true);
  }
  return out;
}

export const rel = (p) => path.relative(ROOT, p) || '.';
export function ensureDir(d) { fs.mkdirSync(d, { recursive: true }); return d; }

/** A free TCP port on 127.0.0.1 (small race window; startServer retries). */
export function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

/** Spawn `node tools/qa/serve.mjs <port>` on a free port (isolate: COOP/COEP for fine timers). Returns { url, port, close() }. */
export async function startServer({ tries = 3, isolate = false } = {}) {
  let lastErr;
  for (let t = 0; t < tries; t++) {
    const port = await freePort();
    const child = spawn(process.execPath, [path.join(ROOT, 'tools/qa/serve.mjs'), String(port)], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, SU_ISOLATE: isolate ? '1' : '0' } });
    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('serve.mjs did not start within 5 s')), 5000);
        child.stdout.on('data', (d) => { if (String(d).includes('serving')) { clearTimeout(timer); resolve(); } });
        child.on('exit', (code) => { clearTimeout(timer); reject(new Error(`serve.mjs exited (${code})`)); });
      });
      const close = () => new Promise((r) => { if (child.exitCode !== null) return r(); child.once('exit', r); child.kill(); });
      process.once('exit', () => { try { child.kill(); } catch {} });
      return { url: `http://127.0.0.1:${port}`, port, close };
    } catch (e) { lastErr = e; try { child.kill(); } catch {} }
  }
  throw lastErr;
}

/** Headless Chromium. `gpu: true` skips the SwiftShader flags (use the real GPU if there is one). */
export async function launchBrowser({ gpu = false, extraArgs = [] } = {}) {
  let pw;
  try { pw = createRequire(import.meta.url)('playwright'); }
  catch { throw new Error('playwright is not installed (require("playwright") failed)'); }
  const args = gpu ? ['--ignore-gpu-blocklist', '--enable-gpu'] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
  return pw.chromium.launch({ headless: true, args: [...args, ...extraArgs] });
}

/** Console lines that are expected driver noise (readPixels sync in QA reads). */
const NOISE = /GPU stall due to ReadPixels/;

/** Init script: queue rAF callbacks while window.__QA.hold is true. */
const HOLD_SCRIPT = `(() => {
  const QA = (window.__QA = { hold: true, held: [] });
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => { if (QA.hold) { QA.held.push(cb); return -1; } return raf(cb); };
})();`;

/**
 * Open index.html with the given query params and wait for the hook.
 * Returns { page, ok, error, info, console } where info describes which
 * features exist (scene, loop, renderer, passes, readLowRes, ...).
 */
export async function openScene(browser, baseUrl, params, { hold = false, viewport = { width: 640, height: 512 }, timeoutMs = 20000, init = null } = {}) {
  const page = await browser.newPage({ viewport });
  if (init) await page.addInitScript(init.fn, init.arg);   // U56: extra init script (e.g. a fetch override)
  const consoleMsgs = [];
  page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !NOISE.test(m.text())) consoleMsgs.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => consoleMsgs.push(`pageerror: ${e.message}`));
  if (hold) await page.addInitScript(HOLD_SCRIPT);
  const q = new URLSearchParams(params).toString();
  await page.goto(`${baseUrl}/index.html${q ? '?' + q : ''}`);
  let state;
  try {
    await page.waitForFunction(() => { const S = window.__su || window.__SU; return S && (S.ready === true || S.error); }, null, { timeout: timeoutMs, polling: 50 }); // not rAF polling: hold mode queues rAF
    state = await page.evaluate(() => { const S = window.__su || window.__SU; return { ready: !!S.ready, error: S.error || null }; });
  } catch {
    state = await page.evaluate(() => { const S = window.__su || window.__SU; return S ? { ready: !!S.ready, error: S.error || 'timeout waiting for ready' } : { ready: false, error: 'no window.__SU / window.__su QA hook' }; });
  }
  const info = state.ready ? await describe(page) : null;
  return { page, ok: state.ready && !state.error, error: state.error, info, console: consoleMsgs };
}

/** Feature report of the running page (all fields optional). */
export function describe(page) {
  return page.evaluate(() => {
    const S = window.__su || window.__SU || {};
    const r = S.renderer;
    return {
      scene: S.params?.scene ?? null,
      seed: S.params?.seed ?? null,
      hasLoop: !!S.loop, hasStepN: typeof S.loop?.stepN === 'function', tick: S.loop?.tick ?? null,
      hasRenderer: !!r, hasReadLowRes: typeof r?.readLowRes === 'function',
      passes: Array.isArray(r?.passes) ? r.passes.map((p) => p.name) : [],
      rendererString: r?.stats?.renderer ?? null, software: r?.stats?.software ?? null, gpuTimer: r?.stats?.gpuTimer ?? null,
      sceneApi: S.scene ? Object.keys(S.scene).filter((k) => typeof S.scene[k] === 'function') : [],
      sceneReport: typeof S.scene?.report === 'function' ? S.scene.report() : null,
    };
  });
}

/**
 * Hold mode: apply the tape for ticks [tick, target) and step there, then
 * render once at alpha 1. Tape: { events: [{ tick, type: 'keydown'|'keyup', key }],
 * inputs: [{ tick, p: [InputFrame, InputFrame] }] } (inputs go to scene.setInputs).
 * Returns { tick, warnings }.
 */
export function stepTo(page, target, tape = null) {
  return page.evaluate(({ target, tape }) => {
    const S = window.__su || window.__SU;
    const warnings = [];
    if (!S.loop?.stepN) return { tick: null, warnings: ['loop.stepN missing: cannot step'] };
    const evs = (tape?.events || []).slice().sort((a, b) => a.tick - b.tick);
    const ins = (tape?.inputs || []).slice().sort((a, b) => a.tick - b.tick);
    if (ins.length && typeof S.scene?.setInputs !== 'function') warnings.push('tape.inputs ignored: scene has no setInputs()');
    while (S.loop.tick < target) {
      const t = S.loop.tick;
      for (const e of evs) if (e.tick === t) window.dispatchEvent(new KeyboardEvent(e.type || 'keydown', { key: e.key, code: e.code || e.key, bubbles: true }));
      for (const i of ins) if (i.tick === t && S.scene?.setInputs) S.scene.setInputs(i.p);
      S.loop.stepN(1);
    }
    if (typeof S.scene?.render === 'function') S.scene.render(1, 0);
    else warnings.push('scene.render missing: frame not re-rendered');
    return { tick: S.loop.tick, warnings };
  }, { target, tape });
}

/** Read the exact 320×256 low-res image (RGBA top-down) via renderer.readLowRes(). */
export async function readLowRes(page) {
  const b64 = await page.evaluate(() => {
    const S = window.__su || window.__SU;
    const r = S?.renderer;
    if (typeof r?.readLowRes !== 'function') return null;
    const px = r.readLowRes();
    let s = '';
    for (let i = 0; i < px.length; i += 0x8000) s += String.fromCharCode.apply(null, px.subarray(i, i + 0x8000));
    return btoa(s);
  });
  if (b64 === null) throw new Error('renderer.readLowRes() is not available (S1 renderer missing?)');
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

/** Run a command, resolve { code, stdout, stderr }. */
export function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    const c = spawn(cmd, args, { cwd: ROOT, ...opts });
    let stdout = '', stderr = '';
    c.stdout?.on('data', (d) => { stdout += d; if (opts.echo) process.stdout.write(d); });
    c.stderr?.on('data', (d) => { stderr += d; if (opts.echo) process.stderr.write(d); });
    c.on('error', (e) => resolve({ code: -1, stdout, stderr: stderr + String(e) }));
    c.on('exit', (code) => resolve({ code, stdout, stderr }));
  });
}
