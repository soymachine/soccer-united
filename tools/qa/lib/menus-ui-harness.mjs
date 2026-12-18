// menus-ui-harness.mjs — U21 G1: the v2 general menus headless (node): the real menus.js +
// view/menus-ui/* with a fake env, the real UI runtime on a font layer, events routed like
// scenes/game.js (runtime → screen.event → menus.handle for the legacy types). Used by
// tests/u21-menus-ui.test.mjs and for quick node PNGs:
//   node tools/qa/lib/menus-ui-harness.mjs <outDir>   (every screen, full 640×360 + compact 480×270, ×2)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLayer, HOLE } from '../../../src/engine/render/font.js';
import { createUI } from '../../../src/game/ui/runtime.js';
import { UI, PAL_NODE } from '../../../src/game/ui/palette.js';
import { createMenus, DEFAULT_OPTIONS } from '../../../src/game/menus.js';
import { encodePNG, upscale } from './png.mjs';
import { loadData } from '../../../tests/helpers/sim-harness.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const TEAMS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/teams.json'), 'utf8'));
const PTR = new Set(['tap', 'pdown', 'pmove', 'pup', 'pcancel']);
const NEW = new Set(['hover', 'ctx', 'wheel', 'info', 'pageUp', 'pageDown', 'home', 'end']);

export function memStorage() {
  const s = new Map();
  return { getItem: (k) => (s.has(k) ? s.get(k) : null), setItem: (k, v) => s.set(k, String(v)), removeItem: (k) => s.delete(k), clear: () => s.clear() };
}

/**
 * h = menusHarness({ mode, w, h, env }) → { m, ui, L, acts, draw(device), ev(e) → result, regions(prefix), at(id) }
 * env overrides are merged into a fake env (actions are recorded in acts).
 */
export function menusHarness({ mode = 'full', w = mode === 'compact' ? 480 : 640, h = mode === 'compact' ? 270 : 360, env = {}, options = {} } = {}) {
  if (!globalThis.localStorage) globalThis.localStorage = memStorage();
  const acts = [];
  const T = loadData().T;
  let bindings = null, capture = false;
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const baseEnv = {
    actions: (k, d) => acts.push([k, d]), T: () => T, lastDevice: () => 'key', ui: () => [UI.Y, UI.CY],
    bindings: () => bindings || undefined, setBindings: (b) => { bindings = b; }, captureKey: (on) => { capture = on; },
    copy: () => Promise.resolve(), textEntry: () => {}, isOnline: () => false,
    roomApi: async () => ({ createRoom: async () => ({ code: 'K7MQX', on() {}, close() {}, setSolo() {} }), joinRoom: async () => { throw new Error('not-found'); } }),
    ...env,
  };
  const m = createMenus({ teams: TEAMS, options: opts, env: baseEnv });
  const L = createLayer(w, h);
  let ui = createUI({ pal: UI, mode });
  let tick = 0, figs = [];
  const uctx = {
    layer: L, mode, tick: 0, device: 'mouse', env: baseEnv, menus: m,
    figWin: env.figWin === false ? undefined : (side, x0, y0, x1, y1) => { figs[side] = [x0, y0, x1, y1]; return [x0 + 4, y0 + 4, x1 - 4, y1 - 4]; },
  };
  const H = {
    m, L, acts, opts, uctx, get ui() { return ui; }, get capture() { return capture; }, get figs() { return figs; },
    setMode(md) { mode = md; uctx.mode = md; L.resize(md === 'compact' ? 480 : 640, md === 'compact' ? 270 : 360); ui = createUI({ pal: UI, mode: md }); },
    /** Draw the current v2 screen (null when the screen is legacy). */
    draw(device = 'mouse') {
      const v2 = m.v2Screen(); if (!v2) return null;
      tick += 6; uctx.tick = tick; uctx.device = device;
      L.origin?.(0, 0); L.clear(); figs = [];
      ui.frame(L, tick, { device });
      v2.draw(ui, uctx);
      ui.end();
      return v2;
    },
    /** Route one event like the scene bridge; returns 'ui' | 'screen' | 'legacy' | 'none'. */
    ev(e) {
      const v2 = m.v2Screen();
      if (!v2) { m.handle(e); return 'legacy'; }
      const r = ui.event(e);
      if (r.action != null) v2.action?.(r.action, e);
      if (r.used) return 'ui';
      if (v2.event?.(e, r)) return 'screen';
      if (!NEW.has(e.type) && !PTR.has(e.type)) { m.handle(e); return 'legacy'; }
      return 'none';
    },
    /** Click (pdown + pup + tap) at the centre of region id; returns false when absent. */
    click(id, button = 0) {
      const r = ui.rect(id); if (!r) return false;
      const x = (r.x0 + r.x1) >> 1, y = (r.y0 + r.y1) >> 1;
      if (button === 2) { H.ev({ type: 'ctx', x, y, kind: 'mouse' }); return true; }
      H.ev({ type: 'pdown', x, y, kind: 'mouse', button: 0 }); H.ev({ type: 'pup', x, y, kind: 'mouse' }); H.ev({ type: 'tap', x, y, kind: 'mouse' });
      return true;
    },
    hover(id) { const r = ui.rect(id); if (!r) return false; H.ev({ type: 'hover', x: (r.x0 + r.x1) >> 1, y: (r.y0 + r.y1) >> 1, kind: 'mouse' }); return true; },
    rect: (id) => ui.rect(id),
    /** PNG (RGBA ×k) of the layer over a dimmed pitch. */
    png(k = 2) {
      const out = new Uint8Array(L.w * L.h * 4);
      for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
        const i = y * L.w + x, v = L.px[i];
        const c = v === HOLE ? [96, 144, 0] : v === 0 ? (((x / 24) | 0) % 2 ? [48, 64, 0] : [64, 64, 0]) : PAL_NODE[v - 1] || [255, 0, 255];
        out[i * 4] = c[0]; out[i * 4 + 1] = c[1]; out[i * 4 + 2] = c[2]; out[i * 4 + 3] = 255;
      }
      return encodePNG(upscale(out, L.w, L.h, k), L.w * k, L.h * k);
    },
  };
  return H;
}

// ---- CLI: node PNGs of every screen ----
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const out = path.resolve(process.argv[2] || 'out-menus-ui');
  fs.mkdirSync(out, { recursive: true });
  for (const mode of ['full', 'compact']) {
    const go = (h, ...names) => { h.m.go('title'); for (const n of names) h.m.go(n); };
    const shots = [
      ['play', (h) => go(h, 'play')],
      ['options', (h) => go(h, 'play', 'options')],
      ['controls', (h) => go(h, 'play', 'options', 'controls')],
      ['howto', (h) => go(h, 'play', 'options', 'controls', 'howto')],
      ['ball', (h) => go(h, 'play', 'options', 'ball')],
      ['teams', (h) => { go(h, 'play'); h.m.openTeams('cpu'); }],
      ['teams2', (h) => { go(h, 'play'); h.m.openTeams('local2'); }],
      ['join', (h) => { go(h, 'play', 'join'); h.m.handle({ type: 'paste', text: 'K7M' }); }],
      ['create', (h) => { go(h, 'play'); h.m.room.code = 'K7MQX'; h.m.go('create'); h.m.room.status = 'WAITING FOR FRIEND'; }],
      ['left', (h) => { h.m.leftWhy = 'peer-left'; h.m.go('left'); }],
      ['pick', (h) => { go(h, 'play'); h.m.openTeams('cpu', null, true); h.m.ts.locked = [true, true]; h.m.handle({ type: 'pause' }); }],
    ];
    for (const [name, prep] of shots) {
      const h = menusHarness({ mode });
      prep(h);
      for (const dev of ['mouse', 'key']) { h.draw(dev); h.draw(dev); }
      fs.writeFileSync(path.join(out, `${mode}_${name}.png`), h.png(2));
    }
  }
  console.log('wrote', out);
}
