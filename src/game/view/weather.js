// view/weather.js — U11 presentation of the match conditions (game/conditions.js) in the
// pixel renderer: per-surface palette ramps for the pitch pass (grass / patches / lines /
// shadows, an orange ball on snow), the weather light as a palette grade, and per frame the
// RenderView fields the pitch and weather passes read (view.pitch.type / mudPx / ripple /
// time, view.weather: rain / snow / wind specks, ball-landing splashes). Plus a small wind
// arrow for the HUD layer. Presentation only: its own frame clock and its own splash ring;
// it reads the state (aux.surf / wthr / windX / windY, events) and never writes it.
//
//   const wv = createWeatherView({ T, palette });   // after the match view (kits) took its colours
//   wv.update(view, state, events)                  // every rendered frame (play.js)
//   wv.drawHud(layer, x, y)                         // wind arrow + strength bars (only with wind)
//   wv.cond                                         // { surface, weather, windDir, windStr } in use
//
// Normal / clear / calm: nothing is defined or drawn (view.pitch.type 'normal', no
// view.weather), so the default frame is byte-identical to the pre-U11 one.
// Colours are on the 12-bit grid; when the palette is full a colour falls back to the
// nearest existing one (the look degrades, the match still renders).

import { condOfAux, isDefaultConditions, dir16 } from '../conditions.js';
import { worldToPx, SX, SY, CX, CY } from '../pitch.js';
import { fillRect, plot } from '../../engine/render/font.js';

/** Surface ramps: [name, [rgb × 4]] (level meaning: game render/passes/pitch.js surfacePatch). */
const SURF_RAMPS = {
  wet: [
    ['grass:wet', [[64, 128, 32], [48, 112, 32], [80, 128, 32], [88, 144, 56]]],      // A, dark, B, gloss
    // U14 (owner: puddles too visible): dark-green water close to the grass value, faint glint
    ['patch:wet', [[52, 112, 36], [58, 120, 36], [72, 136, 52], [84, 144, 64]]],      // water, rim, glint, ripple
  ],
  snow: [
    ['grass:snow', [[208, 224, 240], [192, 208, 224], [224, 224, 240], [240, 240, 240]]],
    ['patch:snow', [[112, 144, 0], [160, 176, 192], [176, 192, 208], [176, 192, 208]]],   // grass through, slush, footprints
    ['line:snow', [[32, 80, 192], [96, 128, 208], [32, 80, 192], [32, 80, 192]]],         // blue paint (lines stay readable)
    ['shadow:snow', [[112, 128, 160], [112, 128, 160], [112, 128, 160], [112, 128, 160]]],
  ],
  hard: [
    ['grass:hard', [[144, 144, 32], [128, 128, 32], [176, 160, 48], [208, 192, 96]]],    // yellowed, straw speckles
    ['patch:hard', [[176, 128, 64], [160, 144, 64], [176, 128, 64], [208, 192, 96]]],    // bare dirt, rim
  ],
  muddy: [
    ['grass:muddy', [[96, 128, 16], [80, 112, 16], [112, 128, 32], [0, 48, 0]]],
    // U12 (owner: mud too contrasted): olive-brown mud close to the grass value, not orange
    ['patch:muddy', [[120, 104, 40], [104, 88, 32], [136, 120, 56], [136, 120, 56]]],      // mud, deep, shine, ripple
  ],
  normal: [],
};
/** Weather particle ramps ('wx:*' are never graded: they stay bright over a dark sky). */
const WX_RAMPS = [
  ['wx:rain', [[152, 176, 184], [112, 136, 144]]],     // U14: dimmer streaks (owner: rain made play hard)
  ['wx:flake', [[240, 240, 240], [192, 208, 224]]],
  ['wx:speck', [[208, 192, 96], [160, 144, 64]]],
  ['wx:splashW', [[120, 152, 136], [96, 128, 104]]],
  ['wx:splashS', [[240, 240, 240], [192, 208, 224]]],
  ['wx:splashM', [[112, 104, 40], [96, 88, 32]]],
];
/** Weather light: palette grade [mr, mg, mb, ar, ag, ab] (render/palette.js setGrade). */
const GRADE = {
  clear: null, wind: null,
  overcast: [0.86, 0.88, 0.94, 0, 0, 8],
  rain: [0.86, 0.88, 0.94, 0, 0, 8],     // U14: lighter grade (was 0.76/0.8/0.9 +10)
  storm: [0.74, 0.77, 0.86, 0, 0, 10],   // U14 (was 0.62/0.66/0.8 +14)
  snow: [0.9, 0.92, 0.98, 0, 0, 10],
};
/** Particles per weather: kind (passes/weather.js), density, ripple density on the pitch. */
const FX = {
  clear: [0, 0, 0], overcast: [0, 0, 0],
  rain: [1, 0.32, 0.2], storm: [1, 0.55, 0.35],   // U14: about half the drops and ripples
  snow: [2, 0.5, 0], wind: [3, 0.3, 0],
};
const SPLASH_N = 8, SPLASH_LIFE = 24;

export function createWeatherView({ T, palette }) {
  let cond = { surface: 'normal', weather: 'clear', windDir: 0, windStr: 0 };
  let key = '';
  const W = {
    kind: 0, density: 0, time: 0, drift: [0, 0], rampMain: 0,
    splash: new Float32Array(4 * SPLASH_N).fill(-1), rampSplash: [0, 0, 0],
  };
  let splashI = 0, splashKind = 0, time = 0, active = false;
  const mudPx = [0, 0, 1, 1, 1, 1, 0];
  const tmp = [0, 0];
  let ink = { arrow: 4, dim: 8, back: 3 };

  function colour(name, rgb) {
    try { return palette.add(name, rgb); } catch { return palette.nearest(rgb); }
  }
  function ramp(name, rgbs) {
    const idx = rgbs.map((c, i) => colour(`${name}.${i}`, c));
    return palette.defineRamp(name, idx);
  }

  /** (Re)build the ramps / grade for the conditions of `aux` (once per match; again if they change). */
  function setup(aux) {
    const c = condOfAux(aux);
    const k = `${c.surface}/${c.weather}/${c.windDir}/${c.windStr}`;
    if (k === key) return;
    key = k; cond = c;
    active = !isDefaultConditions(c);
    if (!active) { palette.setGrade?.(null); return; }
    for (const [n, rgbs] of SURF_RAMPS[c.surface] || []) ramp(n, rgbs);
    if (c.surface === 'snow' && palette.hasRamp('ball')) palette.defineRamp('ball', [5, 6, 3, 3]);   // orange ball on snow (base orange / brown / black)
    palette.setGrade?.(GRADE[c.weather] || null);
    const fx = FX[c.weather] || FX.clear;
    W.kind = fx[0]; W.density = fx[1];
    if (W.kind === 3 && !c.windStr) W.kind = 0;
    splashKind = c.surface === 'wet' ? 1 : c.surface === 'snow' ? 2 : c.surface === 'muddy' ? 3 : 0;
    // only the particle ramps this match draws (palette slots are scarce: kits fill most of 48)
    const need = [W.kind === 1 && 'wx:rain', W.kind === 2 && 'wx:flake', W.kind === 3 && 'wx:speck',
      splashKind === 1 && 'wx:splashW', splashKind === 2 && 'wx:splashS', splashKind === 3 && 'wx:splashM'];
    for (const [n, rgbs] of WX_RAMPS) if (need.includes(n)) ramp(n, rgbs);
    const rid = (n) => (palette.hasRamp(n) ? palette.ramp(n) : 0);
    W.rampMain = rid(W.kind === 1 ? 'wx:rain' : W.kind === 2 ? 'wx:flake' : 'wx:speck');
    W.rampSplash[0] = rid('wx:splashW'); W.rampSplash[1] = rid('wx:splashS'); W.rampSplash[2] = rid('wx:splashM');
    // wind (m/s²) → screen drift (px per frame) of the particles
    const wx = aux.windX || 0, wy = aux.windY || 0;
    W.drift[0] = wx * 0.9; W.drift[1] = wy * 0.6;
    // mud patches (gameplay.json pitchTypes.muddy.mud, metres → world px; as the sim's)
    const M = T.gameplay.pitchTypes?.muddy?.mud;
    if (M) {
      mudPx[0] = SX * CX; mudPx[1] = SY * CY; mudPx[2] = SX * M.centreR_m; mudPx[3] = SY * M.centreR_m;
      mudPx[4] = SX * M.goalRx_m; mudPx[5] = SY * M.goalRy_m; mudPx[6] = SY * M.goalDepth_m;
    }
    ink = { arrow: 4, dim: 8, back: 3 };
  }

  return {
    get cond() { return cond; },
    get active() { return active; },
    /** Per rendered frame: set the view's pitch / weather fields from the state (+ splashes from events). */
    update(view, state, events = null) {
      if (state?.aux) setup(state.aux);
      if (!active) { if (view.weather) view.weather = null; view.pitch.type = 'normal'; return; }
      time++;
      view.pitch.type = cond.surface;
      view.pitch.mudPx = mudPx;
      view.pitch.ripple = FX[cond.weather]?.[2] || 0;
      view.pitch.time = time;
      W.time = time;
      // splashes: age the ring, add one per ball bounce on a wet / snow / muddy pitch
      const sp = W.splash;
      for (let i = 0; i < SPLASH_N; i++) {
        if (sp[i * 4 + 2] < 0) continue;
        sp[i * 4 + 2] += 1;
        if (sp[i * 4 + 2] > SPLASH_LIFE) sp[i * 4 + 2] = -1;
      }
      if (events) this.onEvents(events);
      view.weather = W;
    },
    /** Sim events of a tick (play.js step): a ball bounce on a wet / snow / muddy pitch splashes. */
    onEvents(events) {
      if (!active || !splashKind || !events) return;
      const sp = W.splash;
      for (let i = 0; i < events.length; i++) {
        const e = events[i];
        if (e.kind !== 'bounce' || !(e.speed > 1.5)) continue;
        worldToPx(e.x, e.y, 0, tmp);
        const o = (splashI++ % SPLASH_N) * 4;
        sp[o] = tmp[0]; sp[o + 1] = tmp[1]; sp[o + 2] = 0; sp[o + 3] = splashKind;
      }
    },
    /**
     * Wind indicator (HUD layer): a 13×13 dark box with an arrow pointing where the wind
     * blows (screen axes) and 1–3 strength bars under it. No-op without wind.
     */
    drawHud(L, x, y) {
      if (!active || !cond.windStr || !L) return;
      const dir = cond.windDir;   // 0 = +x (right), 4 = +y (down the screen)
      fillRect(L, x, y, x + 12, y + 16, ink.back);
      const [dx, dy] = dir16(dir);
      // shaft
      for (let k = -4; k <= 4; k++) plot(L, x + 6 + Math.round(dx * k), y + 6 + Math.round(dy * k), ink.arrow);
      // head: two short strokes back from the tip at ±45° (compass steps 8 ± 2)
      const tx = x + 6 + Math.round(dx * 4), ty = y + 6 + Math.round(dy * 4);
      for (let s = -2; s <= 2; s += 4) {
        const [bx, by] = dir16(dir + 8 + s);
        for (let k = 1; k <= 2; k++) plot(L, tx + Math.round(bx * k), ty + Math.round(by * k), ink.arrow);
      }
      for (let i = 0; i < 3; i++) fillRect(L, x + 2 + 3 * i, y + 13, x + 3 + 3 * i, y + 14, i < cond.windStr ? ink.arrow : ink.dim);
    },
  };
}
