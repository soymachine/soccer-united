// main.js — boot: query params, WebGL2 feature check, data load, scene
// selection, fixed-step loop, and the integer-scaled letterboxed present.
//
// Query params (all optional):
//   ?scene=<name>  scene to run (default 'game': title screen → menus → match; see SCENES below)
//   ?seed=<n|str>  match seed (u32; strings are hashed). Default: random.
//   ?debug[=1|true] debug overlay (fps, scale, tick) + the DEBUG SETTINGS menu (game scene; view/debug-menu.js)
//   ?bench[=1]     benchmark mode flag for tools/qa/perf.mjs (read by scenes)
//   ?fill=0|1      fullscreen variable framebuffer (U2, render/viewport.js). Default: on for
//                  the 'game' scene, off (fixed 320×256 letterboxed frame) for every other scene
//   ?zoom=<n>      initial zoom offset in fill mode (0 = default level, + nearer, − farther)
//   any other key is kept in params.raw for scenes/tools (e.g. ?ticks=).
//
// QA hook: window.__SU = { ready, error, params, T, teams, layout, loop,
// scene, gl, glc, canvas, renderer } (renderer.readLowRes() for refcompare). Playwright waits for __SU.ready === true.
//
// Scene contract (src/scenes/<name>.js or inline):
//   export async function create(ctx) → { step?(dt, tick), render?(alpha, frameDt), dispose?() }
//   ctx = { gl, glc, canvas, T, teams, params, layout, renderer, present, FRAME_W, FRAME_H }
//   ctx.renderer is created lazily on first access (the blank scene never
//   builds the pass graph); renderer timing is on only for ?debug / ?bench.
//   layout = { scale, x, y, w, h, cw, ch, fw, fh } in device px, top-left origin,
//   kept current on resize; fw × fh = the logical framebuffer (320×256 in fixed
//   mode; ceil(cw/scale) × ceil(ch/scale) in fill mode, U2). Renderers resize
//   their targets to it lazily (renderer.frame).
//   Fill mode (U2): ctx.fill = true; ctx.setZoom(z) (offset from the default
//   level), ctx.setUiMode(on) (menus: a level that holds 320×256),
//   ctx.zoomInfo() → { scales, index, def, scale, fw, fh, n }. Scenes draw with `ctx.renderer.frame(view)` (the
//   S1 pass graph, render/renderer.js); `ctx.present(rgb)` is the boot-time
//   blank fill used only by the 'blank' scene.
//   Scenes: blank (default), pitch (S1: scrollable pitch, arrow keys),
//   ref (the ref-frame fixture, data/refscene.json; tools/qa/refscene.mjs).
//
// Runtime errors in scene.step/render stop the loop and are surfaced in
// __SU.error and the #msg overlay (loop.js onError).

import { loadTuning } from './game/tuning.js';
import { createLoop } from './engine/core/loop.js';
import { seedFrom } from './engine/math/prng.js';
import { createGLContext } from './engine/gl/context.js';
import { createRenderer } from './engine/render/renderer.js';
import { setProfile, profileFromTuning, PROFILES } from './game/pitch.js';
import { zoomLevels, levelIndex, menuScale, fillLayout } from './engine/render/viewport.js';

/** Scenes that render at the LEGACY scale profile (ref fixtures, locked style tests). */
export const LEGACY_SCENES = new Set(['ref', 'ref-poses']);

export const FRAME_W = 320, FRAME_H = 256;

/** Scenes by name. Builders add entries here (lazy imports keep boot small). */
export const SCENES = {
  game: () => import('./scenes/game.js'),        // S7: the front end (title, menus, HUD, match flow) — default
  blank: async () => ({ create: createBlankScene }),
  pitch: () => import('./scenes/pitch.js'),      // S1: scrollable pitch (arrow keys)
  ref: () => import('./scenes/ref.js'),          // ref-scene fixture (pitch now; S2/S3 add figures/goal)
  chars: () => import('./scenes/chars.js'),      // S2: character turntable + kit gallery
  anim: () => import('./scenes/anim.js'),        // S4b: animation clip viewer (clip, speed, facing, ×1/×4, pause/step)
  match: () => import('./scenes/match.js'),      // S6: playable match (sim + camera; debug markers until B3 characters)
  poses: () => import('./scenes/poses.js'),      // POSE INSPECTOR: clip × facing sheet, detail + 3D ref, defect reports
  uikit: () => import('./scenes/uikit.js'),      // U21: the new UI layer over the pitch (test screen; ?ui=full|compact)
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
  return { scene: q.get('scene') || 'game', seed, debug: flag('debug'), bench: flag('bench'), raw };
}

// ---------------------------------------------------------------------------
// Present layout: s = max(1, floor(min(cw/320, ch/256))), centred, letterboxed
// ---------------------------------------------------------------------------
export function computeLayout(cw, ch, minScale = 1, maxScale = Infinity, top = false) {
  const scale = Math.max(minScale, Math.min(maxScale, Math.floor(Math.min(cw / FRAME_W, ch / FRAME_H))));
  const w = FRAME_W * scale, h = FRAME_H * scale;
  // top: portrait touch play (hud.md §4) keeps the frame at the top, controls below
  return { scale, w, h, x: Math.floor((cw - w) / 2), y: top ? 0 : Math.floor((ch - h) / 2), cw, ch };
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

  // ---- WebGL2 feature check (gl/context.js: attributes, caps, context-loss registry) ----
  const glc = createGLContext(canvas);
  const gl = glc?.gl;
  if (!gl) {
    SU.error = 'webgl2';
    showMessage('Soccer United needs WebGL2. Please use a current Chrome, Edge, Firefox or Safari (15+).');
    return;
  }
  SU.gl = gl; SU.glc = glc;

  // ---- Data ----
  const [T, teams] = await Promise.all([
    loadTuning({ base: 'data/tuning/' }),
    fetch('data/teams.json', { cache: 'no-store' }).then((r) => {
      if (!r.ok) throw new Error(`data/teams.json: HTTP ${r.status}`);
      return r.json();
    }),
  ]);
  SU.T = T; SU.teams = teams;
  // Character model v2 (default; ?model=v1 = the original figures): the shared body definition
  // must be loaded before a renderer switches to it (engine/model/body-v2.js).
  if (params.raw.model !== 'v1') {
    try { await (await import('./engine/model/body-v2.js')).loadBodyDef(); } catch (e) { console.warn('model v2 unavailable, v1 figures:', e); }
    if (params.raw.model !== 'v2') { try { await (await import('./engine/model/body-v2.js')).loadAnatDef(); } catch (e) { console.warn('model v3 unavailable, v2 figures:', e); } }
  }

  // ---- Scale profile (U1, D-U1-1) ----
  // The game runs the tuning profile (render.worldScale × gameplay.pitchScale);
  // the ref fixtures keep the LEGACY profile (locked style regression);
  // ?profile=legacy|default overrides. Set before any scene/renderer exists.
  const profParam = params.raw.profile;
  const legacy = profParam ? profParam === 'legacy' : LEGACY_SCENES.has(params.scene);
  SU.profile = setProfile(profParam && profParam !== 'legacy' && PROFILES[profParam] ? profParam : profileFromTuning(T, legacy));

  // ---- Canvas sizing in device pixels ----
  const layout = { scale: 1, x: 0, y: 0, w: FRAME_W, h: FRAME_H, cw: FRAME_W, ch: FRAME_H, fw: FRAME_W, fh: FRAME_H };
  SU.layout = layout;
  // U2 fill mode: the whole canvas is game pixels at an integer zoom scale
  const fill = params.raw.fill != null ? params.raw.fill !== '0' && params.raw.fill !== 'false' : params.scene === 'game';
  let zoom = Number(params.raw.zoom) | 0, uiMode = false, levels = null, levelIdx = 0;
  let devW = 0, devH = 0;
  function resize(entryW, entryH) {
    const dpr = window.devicePixelRatio || 1;
    const estW = Math.round(canvas.clientWidth * dpr), estH = Math.round(canvas.clientHeight * dpr);
    // Prefer the exact device-pixel size from ResizeObserver, but only when it
    // agrees with CSS size × DPR (some emulated/headless setups report CSS px).
    devW = entryW != null && Math.abs(entryW - estW) <= 1 ? entryW : estW;
    devH = entryH != null && Math.abs(entryH - estH) <= 1 ? entryH : estH;
    if (canvas.width !== devW) canvas.width = devW;
    if (canvas.height !== devH) canvas.height = devH;
    if (fill) {
      levels = zoomLevels(devW, devH, T.render.zoom || undefined);
      levelIdx = levelIndex(levels, zoom);
      const s = levels.scales[levelIdx];
      fillLayout(devW, devH, uiMode ? menuScale(levels, devW, devH, s) : s, layout);
    } else {
      Object.assign(layout, computeLayout(devW, devH, T.render.frame.minScale ?? 1, maxScale, frameTop), { fw: FRAME_W, fh: FRAME_H });
    }
  }
  /** Fill mode: zoom offset from the default level (clamped to the screen's levels when applied). */
  function setZoom(z) { zoom = z | 0; if (fill) resize(); return zoomInfo(); }
  /** Fill mode: menus on screen (the frame must hold the 320×256 menu layout). */
  function setUiMode(on) { if (uiMode !== !!on) { uiMode = !!on; if (fill) resize(); } }
  function zoomInfo() {
    if (!fill || !levels) return { scales: [layout.scale], index: 0, def: 0, scale: layout.scale, fw: layout.fw, fh: layout.fh, n: 1, offset: 0 };
    return { scales: levels.scales, index: levelIdx, def: levels.def, scale: layout.scale, fw: layout.fw, fh: layout.fh, n: levels.scales.length, offset: levelIdx - levels.def };
  }
  // Options → PIXEL SCALE (S7): 'auto' = the largest integer scale that fits, n = at most n.
  let maxScale = Infinity, frameTop = false;
  function setPixelScale(v) {
    if (fill) return;   // fill mode: the zoom level is the pixel scale (setZoom)
    maxScale = Number(v) > 0 ? Number(v) : Infinity;
    resize();
  }
  /** Portrait touch play: frame at the top of the screen (hud.md §4). */
  function setFrameTop(on) { if (fill) return; if (frameTop !== !!on) { frameTop = !!on; resize(); } }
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

  // ---- Renderer (S1 pass graph; scenes call renderer.frame(view)) ----
  // Built on first use so scenes that never render through it (blank) do not
  // pay for its ~10 GL resources.
  let renderer = null;
  const getRenderer = () => renderer || (renderer = createRenderer({ glc, T, layout, timing: params.debug || params.bench }));
  // A scene may own its renderers (game.js: one per match): it exposes the one on screen as scene.renderer.
  Object.defineProperty(SU, 'renderer', { get: () => (SU.scene && 'renderer' in SU.scene ? SU.scene.renderer : null) || renderer, enumerable: true, configurable: true });

  // GL restore failures (gl/context.js): the renderer stays a no-op; tell the player.
  glc.onError((err) => {
    console.error(err);
    SU.error = String(err?.message || err);
    showMessage('The graphics context could not be restored. Please reload the page.');
  });

  // ---- Scene ----
  const loader = SCENES[params.scene];
  if (!loader) {
    SU.error = `unknown scene '${params.scene}'`;
    showMessage(`Unknown scene "${params.scene}". Known: ${Object.keys(SCENES).join(', ')}`);
    return;
  }
  const mod = await loader();
  const ctx = { gl, glc, canvas, T, teams, params, layout, present, FRAME_W, FRAME_H, setPixelScale, setFrameTop,
    fill, setZoom, setUiMode, zoomInfo, get renderer() { return getRenderer(); } };
  SU.zoomInfo = zoomInfo;
  const scene = (SU.scene = await mod.create(ctx));

  // ---- Debug overlay ----
  const dbg = document.getElementById('debug');
  if (params.debug) dbg.style.display = 'block';
  let fpsT = 0, fpsN = 0, fps = 0;

  // ---- Loop ----
  const loop = (SU.loop = createLoop({
    hz: T.gameplay.sim?.rate_hz ?? 60,
    step: (dt, tick) => scene.step?.(dt, tick),
    onError: (err) => {
      console.error(err);
      SU.error = String(err?.message || err);
      showMessage(`Game stopped: ${err?.message || err}`);
    },
    render: (alpha, frameDt) => {
      scene.render?.(alpha, frameDt);
      if (params.debug) {
        fpsT += frameDt; fpsN++;
        if (fpsT < 0.5) return;           // text is rebuilt with the fps (2×/s), not every frame
        fps = fpsN / fpsT; fpsT = 0; fpsN = 0;
        const r = SU.renderer, st = r ? r.stats : null;
        dbg.textContent = `scene ${params.scene}  seed ${params.seed}\n` +
          `${layout.cw}x${layout.ch} dev px  scale x${layout.scale}  frame ${layout.fw}x${layout.fh}  fps ${fps.toFixed(0)}  tick ${loop.tick}\n` +
          (st ? `draws ${st.drawCalls}  cpu ${st.cpuMs.toFixed(2)} ms` +
            Object.entries(st.gpuMs).map(([k, v]) => `  ${k} ${v.toFixed(2)}`).join('') : 'renderer off') +
          (scene.view ? `  cam ${scene.view.camPx}  view ${scene.view.debugView}` : '');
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
