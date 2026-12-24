// renderer.js — the frame pass graph (SYNTHESIS §4.4 [LOCK order]):
//
//   P0  shadow      → mask     RGBA8 322×258, one channel per light (R = sun), MAX blend
//                                                               [S3 passes/shadow.js; cleared to 0 here]
//   P1a pitch       → gbuf     RGBA8UI (ramp, level, objId, flags) + depth24 texture
//   P1b props       → gbuf     goals + corner flags              [S3 passes/props.js]
//       ball        → gbuf     ball impostor                     [S3 passes/ball.js]
//   P1c characters  → gbuf                                      [S2]
//   P1d particles   → gbuf     U11 weather: rain, snow, wind specks, splashes [passes/weather.js; no-op without view.weather]
//   P2  resolve     → resolve  RGBA8 322×258, 100% palette colours
//   P3  hud         → resolve  view.hudLayer, dim, zoom windows   [S7 passes/hud.js]
//   P4  present     → canvas   integer upscale + letterbox
//   P5  ui          → canvas   U21 UI layer (640×360 / 480×270 at its own scale)  [passes/ui.js;
//                              no-op (no draw, no upload) unless a UI layer is bound and used/dimmed]
//
// U21 (UI-U21.md §1.3): createRenderer({ ..., uiPass = true, uiColours = [] }):
//   uiPass      false = no ui pass in the graph (perf A/B: ?nouipass=1)
//   uiColours   [[name, rgb], ...] registered in this order right after the base palette, so
//               every renderer created with the same list has the same indices (r.uiIdx)
//   r.setUiLayer(layer, layout)   bind the scene's UI layer + uiLayout (engine/ui/scale.js) for
//               every frame (a RenderView's own uiLayer / uiLayout win when present); null unbinds
//
// Frame size (U2, D-U2-front-1): the logical frame is layout.fw × layout.fh
// (320×256 by default; variable in the game's fill mode, render/viewport.js).
// frame() compares it with the targets and re-allocates them (and tells the
// passes via pass.resize?(fw, fh)) when it changed; steady frames do not.
//
// Passes are { name, draw(fc), dispose?(), idle?(fc) } (idle(fc) true = skipped this frame: no bind, no timer). The renderer binds the pass's
// target before draw() (passes may rebind), clears every target once per
// frame, times each pass on the GPU when possible and counts draw calls.
// Other streams insert their passes with addPass(pass, { after: 'pitch' }).
//
//   const r = createRenderer({ glc, T, layout });
//   r.frame(view);                // RenderView (§4.3): camPx, pitch, debugView, ...
//   r.readLowRes()                // Uint8Array(320·256·4) RGBA, top-down (QA only: forces a GPU sync)
//   r.readGBuffer()               // { ramp, level, id, flags } Uint8Arrays 320·256, top-down (QA only)
//   r.stats                       // { frames, drawCalls, cpuMs, gpuMs: {pass: ms}, gpuTimer, timing, renderer }
//   r.setTiming(on)               // CPU prep + GPU pass timing (off by default; main.js turns it on
//                                 // for ?debug / ?bench). Off = no clock reads, no queries.
//   r.debugView = 'grid'          // dev override of view.debugView (applied via fc, view is never mutated)
//
// Steady-state frame() allocates nothing (SYNTHESIS §4.1): fc is reused, the
// pitch pass caches its ramp ids, and timing (performance.now() returns a
// boxed double) only runs when enabled.
//   r.palette                     // PaletteBuilder (add kit colours / ramps; re-uploaded automatically)
//   r.projection(out)             // world m → clip matrix for the current camPx (3D passes)
//   r.charModel / r.setCharModel('v1'|'v2')   // character model (default v3 since U69; `?model=v1` via render/char-model.js).
//                                 // v2 = passes/characters-v2.js + its shadow caster; needs the body
//                                 // definition loaded first (engine/model/body-v2.js loadBodyDef)

import { createTarget, createDataTexture, createEmptyVAO } from '../gl/target.js';
import { createGpuTimer } from '../gl/timer.js';
import { createPalette, RAMP_LEVELS } from './palette.js';
import { matrix } from './projection.js';
import { createPitchPass } from './passes/pitch.js';
import { createShadowPass } from './passes/shadow.js';
import { createPropsPass } from './passes/props.js';
import { createBallPass } from './passes/ball.js';
import { createCharactersPass } from './passes/characters.js';
import { createCharactersV2Pass, characterCasterV2 } from './passes/characters-v2.js';
import { bodyDef, anatDef } from '../model/body-v2.js';
import { defaultCharModel } from './char-model.js';
import { createResolvePass } from './passes/resolve.js';
import { createPresentPass } from './passes/present.js';
import { createHudPass } from './passes/hud.js';
import { createWeatherPass } from './passes/weather.js';
import { createUiPass } from './passes/ui.js';

/** Which target each named pass draws into (null = canvas). Unknown names default to 'gbuf'. */
export const PASS_TARGETS = {
  shadow: 'mask', pitch: 'gbuf', props: 'gbuf', characters: 'gbuf', particles: 'gbuf',
  resolve: 'resolve', hud: 'resolve', present: null, ui: null,
};

/**
 * @param {{ glc:object, T:object, layout:object }} o
 *   glc: gl/context.js context; T: tuning (T.render); layout: live present layout from main.js
 */
export function createRenderer({ glc, T, layout, timing = false, props = true, charModel = defaultCharModel(), uiPass = true, uiColours = null }) {
  const gl = glc.gl;
  const R = T.render;
  const M = R.frame.margin_px;
  let FW = layout?.fw || R.frame.width_px, FH = layout?.fh || R.frame.height_px;
  let TW = FW + 2 * M, TH = FH + 2 * M;

  const targets = {};
  function allocTargets() {
    for (const k in targets) targets[k].dispose();
    targets.mask = createTarget(glc, { name: 'mask', w: TW, h: TH, color: 'rgba8' });   // RGBA: per-light shadow channels (§2.5)
    targets.gbuf = createTarget(glc, { name: 'gbuf', w: TW, h: TH, color: 'rgba8ui', depth: 'texture' });
    targets.resolve = createTarget(glc, { name: 'resolve', w: TW, h: TH, color: 'rgba8' });
  }
  allocTargets();

  const palette = createPalette(R.palette);
  // U21: UI colours in a fixed order right after the base palette (same indices in every renderer)
  const uiIdx = [];
  if (uiColours) for (const [name, rgb] of uiColours) uiIdx.push(palette.add(name, rgb));
  let rampVersion = -1;
  const rampTex = createDataTexture(glc, { name: 'ramps', w: RAMP_LEVELS, h: palette.rampCount, format: 'rgba8', data: palette.rampTexels() });
  rampVersion = palette.version;

  /** Re-upload the ramp table when the palette changed (integer compare when not). */
  function syncRamps() {
    if (palette.version === rampVersion) return;
    rampTex.update(palette.rampTexels(), RAMP_LEVELS, palette.rampCount);
    rampVersion = palette.version;
  }

  const vao = createEmptyVAO(glc);
  const timer = createGpuTimer(glc, { enabled: timing });
  let timeCpu = !!timing;
  const proj = new Float32Array(16);
  const projOpts = { w: TW, h: TH, margin: M };

  // S3 passes (shadow P0, props P1b, ball) are part of the default graph; they
  // draw nothing unless the RenderView has goals / flags / ball / casters.
  const passes = [
    ...(props ? [createShadowPass(glc, { T, margin: M })] : []),   // P0 (S3): shadow mask, before the pitch reads it
    createPitchPass(glc, { margin: M }),
    ...(props ? [createPropsPass(glc, { T, margin: M, palette })] : []),    // P1b (S3): goals + corner flags
    ...(props ? [createBallPass(glc, { T, margin: M, palette })] : []),     // P1b' (S3): ball impostor
    createCharactersPass(glc, { T, margin: M }),   // P1c (S2): draws view.characters, no-op when empty
    createWeatherPass(glc, { margin: M }),         // P1d (U11): rain / snow / wind specks / splashes; no-op without view.weather
    createResolvePass(glc, { margin: M }),
    createHudPass(glc, { margin: M, width: FW, height: FH }),   // resized with the frame (pass.resize)   // P3 (S7): view.hudLayer (no-op without it)
    createPresentPass(glc, { margin: M }),
    ...(uiPass ? [createUiPass(glc, { margin: M })] : []),   // P5 (U21): the UI layer on the canvas; no-op when unused
  ];

  // character model (v2 default since D-MV2-5, v1 via ?model=v1): the v2 pass + shadow caster are built on first use
  const charV = { v1: passes.find((p) => p.name === 'characters'), v2: null, v2Caster: null, v3: null, model: 'v1' };
  function setCharModel(m) {
    const want = m === 'v3' && anatDef() ? 'v3' : m === 'v2' || m === 'v3' ? 'v2' : 'v1';   // U69: v3 = the anatomical body (needs loadAnatDef)
    if (want === charV.model) return charV.model;
    if (want !== 'v1' && !charV.v2) {
      const def = bodyDef();
      if (!def) { console.warn('model v2: body definition not loaded; keeping v1'); return charV.model; }
      charV.v2 = createCharactersV2Pass(glc, { T, margin: M, def });
      charV.v2Caster = characterCasterV2(T, def);
    }
    if (want === 'v3' && !charV.v3) charV.v3 = createCharactersV2Pass(glc, { T, margin: M, def: anatDef(), exact: true });
    const i = passes.indexOf(charV[charV.model]);
    passes[i] = charV[want];
    const sh = passes.find((p) => p.name === 'shadow');
    if (sh && (want === 'v1') !== (charV.model === 'v1')) {   // v2 and v3 share the shadow
      if (want !== 'v1') { sh.removeCaster(sh.builtin.characters); sh.addCaster(charV.v2Caster); }
      else { sh.removeCaster(charV.v2Caster); sh.addCaster(sh.builtin.characters); }
    }
    charV.model = want;
    return want;
  }
  if (charModel === 'v2' || charModel === 'v3') setCharModel(charModel);

  const stats = {
    frames: 0, drawCalls: 0, cpuMs: 0, gpuMs: timer.ms,
    get gpuTimer() { return timer.available; },
    /** True when CPU prep / GPU pass timing is on (cpuMs stays 0 otherwise). */
    get timing() { return timeCpu; },
    get renderer() { return glc.caps.renderer; },
    get software() { return glc.caps.software; },
    lostFrames: 0,
    /** frame() calls after dispose() (ignored; should stay 0, tools/qa/u3-crash.mjs). */
    disposedFrames: 0,
    /** Frame-size changes (target re-allocations) so far. */
    resizes: 0,
  };

  /** Re-allocate the targets for a new frame size (U2: zoom / window resize). */
  function resizeFrame(fw, fh) {
    FW = fw; FH = fh; TW = FW + 2 * M; TH = FH + 2 * M;
    projOpts.w = TW; projOpts.h = TH;
    fc.frameSize[0] = FW; fc.frameSize[1] = FH;
    allocTargets();
    for (let i = 0; i < passes.length; i++) passes[i].resize?.(FW, FH);
    stats.resizes++;
  }

  let disposed = false;
  const clearU = new Uint32Array(4), clearF = new Float32Array(4);

  /** Per-frame context handed to every pass (one object, reused: no per-frame allocation). */
  const fc = {
    gl, glc, targets, palette, rampTex, layout, proj, stats,
    view: null,
    /** Effective debug view this frame: renderer.debugView override, else view.debugView. */
    debugView: 'none',
    letterboxRGB: R.frame.letterboxRGB || [0, 0, 0],
    /** Active shadow-mask channels this frame (1 = sun only); set by the shadow pass (night-mode hook). */
    lightCount: 1,
    frameSize: [FW, FH], margin: M,
    /** U21: the UI layer bound with renderer.setUiLayer (read by passes/ui.js when the view has none). */
    ui: { layer: null, layout: null },
    drawFullscreen() { gl.bindVertexArray(vao.value); gl.drawArrays(gl.TRIANGLES, 0, 3); stats.drawCalls++; },
    drawArrays(mode, first, count) { gl.drawArrays(mode, first, count); stats.drawCalls++; },
    drawArraysInstanced(mode, first, count, n) { gl.drawArraysInstanced(mode, first, count, n); stats.drawCalls++; },
    drawElements(mode, count, type, offset) { gl.drawElements(mode, count, type, offset); stats.drawCalls++; },
    drawElementsInstanced(mode, count, type, offset, n) { gl.drawElementsInstanced(mode, count, type, offset, n); stats.drawCalls++; },
  };

  function clearTargets() {
    gl.disable(gl.SCISSOR_TEST);
    targets.mask.bind();
    clearF.fill(0); gl.clearBufferfv(gl.COLOR, 0, clearF);
    targets.gbuf.bind();
    clearU.fill(0); gl.clearBufferuiv(gl.COLOR, 0, clearU);
    gl.depthMask(true);
    clearF[0] = 1; gl.clearBufferfv(gl.DEPTH, 0, clearF);
    targets.resolve.bind();
    clearF.fill(0); clearF[3] = 1; gl.clearBufferfv(gl.COLOR, 0, clearF);
  }

  function bindFor(pass) {
    const tn = pass.target !== undefined ? pass.target : (pass.name in PASS_TARGETS ? PASS_TARGETS[pass.name] : 'gbuf');
    if (tn) targets[tn].bind(); else { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, layout.cw, layout.ch); }
  }

  const renderer = {
    targets, palette, stats, passes, timer, gl,
    /** U21: palette indices of the uiColours given at creation (in order). */
    uiIdx,
    /** U21: bind (or unbind with null) the UI layer + uiLayout drawn by the ui pass every frame. */
    setUiLayer(layer, layout) { fc.ui.layer = layer || null; fc.ui.layout = layout || null; },
    /** Current logical frame size [w, h] (320×256 unless the layout says otherwise). */
    get frameSize() { return fc.frameSize; },
    /** Optional override of view.debugView (dev keys). */
    debugView: null,

    /** Render one frame. view: RenderView (§4.3); needs integer camPx. */
    frame(view) {
      if (glc.lost || glc.failed) { stats.lostFrames++; return; }
      // U3 (D-U3-front-4): a disposed renderer is inert (a stale owner may still call it)
      if (disposed) { stats.disposedFrames++; return; }
      const t0 = timeCpu ? performance.now() : 0;
      if (layout && layout.fw && (layout.fw !== FW || layout.fh !== FH)) resizeFrame(layout.fw, layout.fh);
      syncRamps();
      fc.view = view;
      fc.lightCount = 1;
      fc.debugView = renderer.debugView || view.debugView || 'none';
      matrix(view.camPx, proj, projOpts);
      stats.drawCalls = 0;
      timer.collect();
      clearTargets();
      for (let i = 0; i < passes.length; i++) {
        const p = passes[i];
        if (p.enabled === false) continue;
        if (p.idle !== undefined && p.idle(fc)) continue;   // U21: a pass with nothing to draw this frame (ui) costs no bind / timer
        // a pass may define ramps lazily (characters: the face ramp, kits): upload
        // them before any later pass (resolve) reads the ramp table this frame
        syncRamps();
        bindFor(p);
        timer.begin(p.name);
        p.draw(fc);
        timer.end();
      }
      gl.bindVertexArray(null);
      stats.frames++;
      if (timeCpu) stats.cpuMs = performance.now() - t0;
    },

    /** Turn CPU prep timing and GPU pass timing on/off. */
    setTiming(on) {
      timeCpu = !!on;
      timer.enabled = timeCpu;
      if (!timeCpu) stats.cpuMs = 0;
    },

    /** Insert a pass: { before: 'name' } or { after: 'name' } (default: before 'resolve'). */
    addPass(pass, { before, after } = {}) {
      let i;
      if (after) i = passes.findIndex((p) => p.name === after) + 1;
      else i = passes.findIndex((p) => p.name === (before || 'resolve'));
      if (i < 0 || (after && i === 0)) throw new Error(`addPass: anchor pass '${after || before}' not found`);
      passes.splice(i, 0, pass);
      return pass;
    },
    removePass(name) {
      const i = passes.findIndex((p) => p.name === name);
      if (i >= 0) passes.splice(i, 1)[0].dispose?.();
    },
    getPass(name) { return passes.find((p) => p.name === name) || null; },
    /** Character model in use ('v2' default | 'v1'). */
    get charModel() { return charV.model; },
    /** Switch the character model (returns the model in use; v2 needs the body definition loaded). */
    setCharModel,

    /** World metres → clip matrix for the given integer camera (copy into out). */
    projection(out = new Float32Array(16), camPx = fc.view?.camPx || [0, 0]) {
      return matrix(camPx, out, projOpts);
    },

    /** QA: the exact frame palette image (RGBA, top-down rows; FW×FH = renderer.frameSize, 320×256 by default). Forces a GPU sync. */
    readLowRes() {
      const out = new Uint8Array(FW * FH * 4);
      if (glc.lost || glc.failed || disposed) return out;
      const tmp = new Uint8Array(FW * FH * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, targets.resolve.fbo);
      gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
      gl.readPixels(M, M, FW, FH, gl.RGBA, gl.UNSIGNED_BYTE, tmp);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      const row = FW * 4;
      for (let y = 0; y < FH; y++) out.set(tmp.subarray((FH - 1 - y) * row, (FH - y) * row), y * row);
      return out;
    },

    /** QA: the G-buffer channels (top-down). */
    readGBuffer() {
      const n = FW * FH, raw = new Uint32Array(n * 4);
      const res = { ramp: new Uint8Array(n), level: new Uint8Array(n), id: new Uint8Array(n), flags: new Uint8Array(n) };
      if (glc.lost || glc.failed || disposed) return res;
      gl.bindFramebuffer(gl.FRAMEBUFFER, targets.gbuf.fbo);
      gl.readPixels(M, M, FW, FH, gl.RGBA_INTEGER, gl.UNSIGNED_INT, raw);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) {
        const s = ((FH - 1 - y) * FW + x) * 4, d = y * FW + x;
        res.ramp[d] = raw[s]; res.level[d] = raw[s + 1]; res.id[d] = raw[s + 2]; res.flags[d] = raw[s + 3];
      }
      return res;
    },

    get disposed() { return disposed; },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const p of passes) p.dispose?.();
      for (const m of ['v1', 'v2', 'v3']) if (charV[m] && !passes.includes(charV[m])) charV[m].dispose?.();
      for (const t of Object.values(targets)) t.dispose();
      rampTex.dispose(); vao.dispose(); timer.dispose();
    },
  };
  return renderer;
}
