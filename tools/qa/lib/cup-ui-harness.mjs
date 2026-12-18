// cup-ui-harness.mjs — U21 G2: the v2 cup screens and team editor headless (node): the real
// cup-screens.js / team-editor.js with a fake menus object, the real UI runtime on a font layer,
// synthetic events routed like scenes/game.js (runtime → screen.event → legacy). Used by
// tests/u21-cup-ui.test.mjs and for quick node PNGs (`node tools/qa/lib/cup-ui-harness.mjs out/`).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLayer, HOLE } from '../../../src/engine/render/font.js';
import { createUI } from '../../../src/game/ui/runtime.js';
import { PAL_NODE } from '../../../src/game/ui/palette.js';
import { createCupScreens } from '../../../src/game/view/cup-screens.js';
import { createTeamEditor } from '../../../src/game/view/team-editor.js';
import { cupV2Providers } from '../../../src/game/view/cup-ui/index.js';
import { encodePNG, upscale } from './png.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const TEAMS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/teams.json'), 'utf8'));
const TACT = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/tactics.json'), 'utf8'));

/** A memory localStorage. */
export function memStorage() {
  const s = new Map();
  return { getItem: (k) => (s.has(k) ? s.get(k) : null), setItem: (k, v) => s.set(k, String(v)), removeItem: (k) => s.delete(k), clear: () => s.clear() };
}

export async function cupHarness({ mode = 'full', seed = 5, customs = [] } = {}) {
  if (!globalThis.localStorage) globalThis.localStorage = memStorage();
  const list = TEAMS.teams;
  const m = { screen: 'play', prev: [], sel: 0, t: 0 };
  const log = [];
  let editor = null;
  let custom = customs.slice();
  const go = (s, o = {}) => { if (!o.replace && m.screen !== s) m.prev.push(m.screen); m.screen = s; m.sel = 0; if (s === 'editor') editor.open(); };
  const env = {
    actions: (k, d) => log.push([k, d]), cupSeed: () => seed, touchOnly: () => false, hasSecondDevice: () => false, ui: () => [11, 12],
    textEntry: (on, o) => log.push(['textEntry', on, o?.full || false]),
  };
  const cs = createCupScreens({ m, env, list: () => list, go, drawItems: () => {}, hintLine: () => {}, keysOf: () => ['ENTER', 'ESC'], U: () => [11, 12],
    playMatch: (mt) => log.push(['play', mt.id]), createRoom: () => log.push(['room']) });
  const TI = await import('../../../src/game/teamimport/index.js');
  editor = createTeamEditor({ T: TACT, env: {
    ui: () => [11, 12], lastDevice: () => 'mouse', textEntry: (on, o) => log.push(['textEntry', on, o?.full || false]),
    copy: (t) => log.push(['copy', t.length]), download: (n) => log.push(['download', n]), ink: () => 4,
    fetchText: async () => { throw new Error('offline'); }, importer: async () => TI, wiki: async () => import('../../../src/game/teamimport/wiki.js'),
    shipped: () => TEAMS, customs: () => custom, saveCustoms: (a) => { custom = a.slice(); log.push(['saveCustoms', a.length]); }, onBack: () => { m.screen = 'play'; },
  } });
  Object.defineProperty(m, 'editor', { get: () => editor });
  m.handle = (ev) => { if (cs.has(m.screen)) cs.handle(ev); else if (m.screen === 'editor') editor.handle(ev); };
  const prov = new Map(cupV2Providers(m, cs));
  const screen = () => prov.get(m.screen)?.() || null;
  const [W, H] = mode === 'full' ? [640, 360] : [480, 270];
  const L = createLayer(W, H), ui = createUI({ mode });
  let tick = 0;
  const uctx = { layer: L, mode, device: 'mouse', env };
  const draw = (device = 'mouse') => {
    const scr = screen();
    if (!scr) return null;
    uctx.device = device;
    L.clear(); ui.frame(L, tick++, { device }); scr.draw(ui, uctx); ui.end();
    m.t++;
    return scr;
  };
  /** One event like scenes/game.js routeUi (UI px for pointer events). */
  const ev = (e) => {
    const scr = screen();
    const kind = e.kind || (e.x != null ? 'mouse' : 'key');
    const r = ui.event({ kind, ...e });
    if (r.action != null) scr?.action?.(r.action, e);
    if (r.used) return r;
    if (scr?.event?.(e, r)) return r;
    if (!['tap', 'pdown', 'pmove', 'pup', 'pcancel', 'hover', 'wheel', 'ctx', 'info', 'pageUp', 'pageDown', 'home', 'end'].includes(e.type)) m.handle(e);
    return r;
  };
  /** Click a region centre (mouse): pdown, pup, tap. */
  const click = (id, button = 0) => {
    const g = ui.rect(id);
    if (!g) throw new Error(`no region ${id} on ${m.screen}`);
    const x = (g.x0 + g.x1) >> 1, y = (g.y0 + g.y1) >> 1;
    if (button === 2) { ev({ type: 'ctx', x, y, kind: 'mouse' }); return; }
    ev({ type: 'hover', x, y, kind: 'mouse' });
    ev({ type: 'pdown', x, y, kind: 'mouse', button });
    ev({ type: 'pup', x, y, kind: 'mouse', button });
    ev({ type: 'tap', x, y, kind: 'mouse' });
  };
  const used = () => { let n = 0; for (let i = 0; i < L.px.length; i++) if (L.px[i]) n++; return n / L.px.length; };
  return { m, cs, editor, env, log, ui, L, draw, ev, click, used, screen, uctx, customs: () => custom, list };
}

/** Layer → RGBA over a dimmed pitch stand-in. */
export function layerRGBA(L) {
  const out = new Uint8Array(L.w * L.h * 4);
  for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
    const i = y * L.w + x, v = L.px[i];
    const c = v === 0 || v === HOLE ? (((x / 24) | 0) % 2 ? [48, 64, 0] : [64, 64, 0]) : PAL_NODE[v - 1] || [255, 0, 255];
    out[i * 4] = c[0]; out[i * 4 + 1] = c[1]; out[i * 4 + 2] = c[2]; out[i * 4 + 3] = 255;
  }
  return out;
}
export function savePNG(L, file, s = 2) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, encodePNG(upscale(layerRGBA(L), L.w, L.h, s), L.w * s, L.h * s));
}

// ---- dev: node PNGs of every screen
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = path.resolve(process.argv[2] || 'out');
  for (const mode of ['full', 'compact']) {
    const h = await cupHarness({ mode });
    const shot = (n, dev = 'mouse') => { h.draw(dev); h.draw(dev); savePNG(h.L, path.join(out, `${mode}_${n}.png`)); };
    h.cs.open(); shot('mode');
    h.cs.v2.fire('cupmode', '1 PLAYER'); shot('pick');
    h.cs.pick = 3; shot('pick2');
    h.cs.newCup('ESP'); shot('draw');
    h.cs.v2.hub(); shot('hub');
    h.cs.v2.fire('cuphub', 'SIMULATE MATCH'); shot('results');
    h.cs.v2.hub(); shot('hub2');
    h.cs.v2.to('cupgroups'); shot('groups');
    h.cs.v2.to('cupscorers'); shot('scorers');
    h.cs.v2.to('cupsquad'); shot('squad');
    h.cs.v2.hub(); for (let i = 0; i < 8 && h.cs.cup.status === 'playing'; i++) h.cs.v2.fire('cuphub', 'SIMULATE MATCH');
    h.cs.v2.hub(); shot('hub_end');
    h.cs.v2.to('cupbracket'); shot('bracket');
    h.cs.v2.to('cup'); h.cs.saved = h.cs.cup; shot('entry');
    h.m.screen = 'editor'; h.editor.open(); await new Promise((r) => setTimeout(r, 50)); shot('editor_list');
    h.editor.v2.openImport(); shot('editor_import');
    h.editor.startEdit(JSON.parse(JSON.stringify(TEAMS.teams[0])), -1); shot('editor_edit');
  }
  console.log('wrote', out);
}
