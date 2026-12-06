// main.js — boot: query params, WebGL2 feature check, data load, scene
// selection, fixed-step loop, and the integer-scaled letterboxed present.
//
// Query params (all optional):
//   ?scene=<name>  scene to run (default 'blank'; see SCENES below)
//   ?seed=<n|str>  match seed (u32; strings are hashed). Default: random.
//   ?debug[=1]     debug overlay (fps, scale, tick)
//   ?bench[=1]     benchmark mode flag for tools/qa/perf.mjs (read by scenes)
//   any other key is kept in params.raw for scenes/tools (e.g. ?ticks=).
//
// QA hook: window.__SU = { ready, error, params, T, teams, layout, loop,
// scene, gl, canvas }. Playwright waits for __SU.ready === true.
//
// Scene contract (src/scenes/<name>.js or inline):
//   export async function create(ctx) → { step?(dt, tick), render?(alpha, frameDt), dispose?() }
//   ctx = { gl, canvas, T, teams, params, layout, FRAME_W, FRAME_H }
//   layout = { scale, x, y, w, h, cw, ch } in device px, top-left origin,
//   kept current on resize. Until the S1 renderer exists, scenes draw with
//   `ctx.present(rgb)` (blank frame) — S1 replaces this with its present pass.

import { loadTuning } from './game/tuning.js';
import { createLoop } from './engine/core/loop.js';
import { seedFrom } from './engine/math/prng.js';

export const FRAME_W = 320, FRAME_H = 256;

/** Scenes by name. Builders add entries here (lazy imports keep boot small). */
export const SCENES = {
  blank: async () => ({ create: createBlankScene }),
  // ref:   () => import('./scenes/ref.js'),     // S1/S9: ref-scene fixture
  // match: () => import('./scenes/match.js'),   // S6/S7
};

// ---------------------------------------------------------------------------
// Query parameters
// ---------------------------------------------------------------------------
export function parseParams(search) {
  const q = new URLSearchParams(search);
  const flag = (k) => q.has(k) && q.get(k) !== '0' && q.get(k) !== 'false';
  const raw = Object.fromEntries(q.entries());
  let seed;
  if (q.has('seed') && q.get('seed') !== '') seed = seedFrom(/^\d+$/.test(q.get('seed')) ? Number(q.get('seed')) : q.get('seed'));
  else seed = crypto.getRandomValues(new Uint32Array(1))[0];
  return { scene: q.get('scene') || 'blank', seed, debug: flag('debug'), bench: flag('bench'), raw };
}

// ---------------------------------------------------------------------------
// Present layout: s = max(1, floor(min(cw/320, ch/256))), centred, letterboxed
// ---------------------------------------------------------------------------
export function computeLayout(cw, ch, minScale = 1) {
  const scale = Math.max(minScale, Math.floor(Math.min(cw / FRAME_W, ch / FRAME_H)));
  const w = FRAME_W * scale, h = FRAME_H * scale;
  return { scale, w, h, x: Math.floor((cw - w) / 2), y: Math.floor((ch - h) / 2), cw, ch };
}

function showMessage(text) {
  const m = document.getElementById('msg');
  m.textContent = text; m.style.display = 'flex';
}

/** Boot-time blank scene: just presents an empty 320×256 frame. */
async function createBlankScene(ctx) {
  const rgb = ctx.T.render.palette.base[0]; // grassA, so the frame area is visible against the letterbox
  return { render() { ctx.present(rgb); } };
}

async function boot() {
  const SU = (window.__SU = { ready: false, error: null });
  const params = (SU.params = parseParams(location.search));
  const canvas = (SU.canvas = document.getElementById('screen'));

  // ---- WebGL2 feature check ----
  const gl = canvas.getContext('webgl2', {
    antialias: false, alpha: false, depth: false, stencil: false,
    premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance',
  });
  if (!gl) {
    SU.error = 'webgl2';
    showMessage('Soccer United needs WebGL2. Please use a current Chrome, Edge, Firefox or Safari (15+).');
    return;
  }
  SU.gl = gl;

  // ---- Data ----
  const [T, teams] = await Promise.all([
    loadTuning({ base: 'data/tuning/' }),
    fetch('data/teams.json', { cache: 'no-store' }).then((r) => r.json()),
  ]);
  SU.T = T; SU.teams = teams;

  // ---- Canvas sizing in device pixels ----
  const layout = { scale: 1, x: 0, y: 0, w: FRAME_W, h: FRAME_H, cw: FRAME_W, ch: FRAME_H };
  SU.layout = layout;
  let devW = 0, devH = 0;
  function resize(entryW, entryH) {
    const dpr = window.devicePixelRatio || 1;
    devW = entryW ?? Math.round(canvas.clientWidth * dpr);
    devH = entryH ?? Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== devW) canvas.width = devW;
    if (canvas.height !== devH) canvas.height = devH;
    Object.assign(layout, computeLayout(devW, devH, T.render.frame.minScale ?? 1));
  }
  resize();
  try {
    // Exact device-pixel size where supported (avoids rounding blur at fractional DPR).
    new ResizeObserver((es) => {
      const e = es[0], d = e.devicePixelContentBoxSize?.[0];
      if (d) resize(d.inlineSize, d.blockSize); else resize();
    }).observe(canvas, { box: 'device-pixel-content-box' });
  } catch { window.addEventListener('resize', () => resize()); }

  // ---- Minimal present (replaced by the S1 renderer's present pass) ----
  const lb = T.render.frame.letterboxRGB;
  function present(rgb) {
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, layout.cw, layout.ch);
    gl.clearColor(lb[0] / 255, lb[1] / 255, lb[2] / 255, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(layout.x, layout.ch - layout.y - layout.h, layout.w, layout.h); // GL origin is bottom-left
    gl.clearColor(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.SCISSOR_TEST);
  }

  // ---- Scene ----
  const loader = SCENES[params.scene];
  if (!loader) {
    SU.error = `unknown scene '${params.scene}'`;
    showMessage(`Unknown scene "${params.scene}". Known: ${Object.keys(SCENES).join(', ')}`);
    return;
  }
  const mod = await loader();
  const ctx = { gl, canvas, T, teams, params, layout, present, FRAME_W, FRAME_H };
  const scene = (SU.scene = await mod.create(ctx));

  // ---- Debug overlay ----
  const dbg = document.getElementById('debug');
  if (params.debug) dbg.style.display = 'block';
  let fpsT = 0, fpsN = 0, fps = 0;

  // ---- Loop ----
  const loop = (SU.loop = createLoop({
    hz: T.gameplay.sim?.rate_hz ?? 60,
    step: (dt, tick) => scene.step?.(dt, tick),
    render: (alpha, frameDt) => {
      scene.render?.(alpha, frameDt);
      if (params.debug) {
        fpsT += frameDt; fpsN++;
        if (fpsT >= 0.5) { fps = fpsN / fpsT; fpsT = 0; fpsN = 0; }
        dbg.textContent = `scene ${params.scene}  seed ${params.seed}\n` +
          `${layout.cw}x${layout.ch} dev px  scale x${layout.scale}  fps ${fps.toFixed(0)}  tick ${loop.tick}`;
      }
    },
  }));
  loop.start();
  SU.ready = true;
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  boot().catch((e) => {
    console.error(e);
    window.__SU = Object.assign(window.__SU || {}, { error: String(e?.message || e) });
    showMessage(`Boot failed: ${e?.message || e}`);
  });
}
