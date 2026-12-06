// anim.js (scene) — `?scene=anim`: the S4b clip viewer for critics and builders.
// Renders through the normal pass graph (grass, lines, shadows, ball); the
// panel and the ×4 loupe are DOM dev widgets around the game canvas.
//
// Layout of the 320×256 frame:
//   row 1 (y 40)  the selected clip in the 8 facings (yawStep 0..7, left → right;
//                 0 = facing screen-right, 2 = toward the viewer, 6 = away),
//                 played in place (no root motion, no plant IK)
//   centre        the MAIN figure: really moves over the pitch at `speed` in
//                 its facing (the camera follows it, so the lines scroll and
//                 foot skate is visible); full animator: plant IK below
//                 2.4 m/s, kick contact on the ball, keeper hands, lean, look-at
// One-shot clips loop: each cycle re-plays the clip with its contact key aligned
// to a sim "kick tick" (`contactIn_s` = the clip's own contact time, i.e. no
// warp), the ball sits where the kick foot meets it and rolls off at contact.
// Clips with events.hold (throw-in, gk_catch, gk_throw) draw the ball between
// the hands (animator.heldBall, DESIGN §7.3) and throw it forward afterwards.
// Phase-loop actions (gk_shuffle, celeb_run) move at PHASE_SPEED unless &speed
// is given (they froze at speed 0 in the B2 motion sheets).
//
// Query: &clip=loco|idle|jog|run|sprint|shot|pass|… (default loco)
//        &speed=<m/s> (locomotion; default 5)  &face=0..7 (main figure, default 2)
//        &rate=1|0.5|0.25 (slow motion)  &pause=1  &t=<s> (start time)
//        &stepped=0 (interpolated keys)  &ik=0  &zoom=0 (no ×4 loupe)  &accel=<m/s²> (force the lean layer)
// Keys: Space pause · . step one anim frame (1/12 s) · [ ] facing · − + speed
//       · C / Shift+C next / previous clip · S stepped on/off · I IK on/off · Z loupe
// QA API (tests/browser-anim.test.mjs, critics):
//   scene.set({ clip, speed, face, rate, paused, stepped, ik })  → state()
//   scene.stepFrames(n)            advance n sim ticks (1/60 s) even when paused
//   scene.state()                  { clip, speed, face, t, key, paused, stepped, ik, plant, kick }
//   scene.measure()                renders once and returns the main figure's G-buffer
//                                  bbox { w, h, bbox } and the 8 facing figures' heights

import { SX, SY } from '../game/pitch.js';
import { createCharacterView } from '../game/view/characters.js';
import { createBallView } from '../game/view/ball.js';
import { loadClipLibrary, CLIP_NAMES } from '../engine/anim/clip.js';
import { createAnimator, alignKeyOf } from '../engine/anim/animator.js';

const MAIN_ID = 60, ROW_ID = 61;          // objIds (G-buffer ids) of the main figure and the facing row
const MAIN_SCREEN = [160, 168];           // screen px of the main figure's ground point
const LOCO = ['idle', 'jog', 'run', 'sprint'];
/** Default ground speed (m/s) of phase-loop action clips in the viewer. */
const PHASE_SPEED = { gk_shuffle: 1.5, gk_shuffle_R: 1.5, celeb_run: 5 };

export async function create(ctx) {
  const { renderer, T, params, FRAME_W, FRAME_H } = ctx;
  const P = params.raw;
  const lib = await loadClipLibrary();
  const cv = createCharacterView({ T, palette: renderer.palette });
  const bv = createBallView(T);
  const names = ['loco', ...CLIP_NAMES.filter((n) => lib.get(n)), ...lib.names().filter((n) => n.endsWith('_R'))];

  // ---- options
  const opt = {
    clip: names.includes(P.clip) ? P.clip : 'loco',
    speed: Number.isFinite(+P.speed) && P.speed !== undefined ? +P.speed : 5,
    speedGiven: P.speed !== undefined && Number.isFinite(+P.speed),
    face: P.face !== undefined && Number.isFinite(+P.face) ? ((Math.round(+P.face) % 8) + 8) % 8 : 2,
    rate: +P.rate > 0 ? +P.rate : 1,
    paused: P.pause === '1',
    stepped: P.stepped !== '0',
    ik: P.ik !== '0',
    zoom: P.zoom !== '0',
    accel: Number.isFinite(+P.accel) ? +P.accel : undefined,   // forced forward accel m/s² (lean QA); default: from speed changes
  };

  // ---- view
  const view = {
    camPx: [0, 0], sun: T.render.light.sunDir,
    pitch: { markings: true, type: 'normal' },
    goals: [], characters: [], ball: null, hud: [], debugView: 'none',
  };
  const kit = cv.kitRamps({ shirt: 4, shirt2: 4, shorts: 3, socks: 4, boots: 3 }, 'anim:white', { guard: false });
  const red = cv.kitRamps({ shirt: 9, shirt2: 9, shorts: 4, socks: 9, boots: 3 }, 'anim:red', { guard: false });
  const skin = cv.skinRamp(1), hair = cv.hairRamp('black');
  const mkDraw = (id, ramps) => {
    const d = cv.createDraw(id); d.objId = id;
    d.ramps = { ...ramps, skin, hair, glove: skin }; d.pattern = 'plain';
    return d;
  };
  const main = { d: mkDraw(MAIN_ID, red), an: null, x: 34, y: 60, t: 0, cycleT: 0, ball: { x: 0, y: 0, z: 0, vx: 0, vy: 0, spin: 0 }, kicked: false,
    held: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, spin: 0 }, holding: false, thrown: false };
  const heldOff = new Float64Array(3);
  const row = Array.from({ length: 8 }, (_, k) => ({ d: mkDraw(ROW_ID + k, kit), an: null, face: k * Math.PI / 4 }));
  view.characters = [...row.map((r) => r.d), main.d];

  // ---- animators (rebuilt when the clip or the toggles change)
  function animatorFor(plant) {
    const isLoco = LOCO.includes(opt.clip);
    return createAnimator({
      lib, T,
      blend: isLoco ? [[opt.clip, 0]] : null,
      tuning: { stepped: opt.stepped, footPlant: plant && opt.ik },
    });
  }
  const isAction = () => opt.clip !== 'loco' && !LOCO.includes(opt.clip);
  const clipOf = () => lib.get(opt.clip);
  /** Locomotion speed of the selected clip (an action clip plays on the spot, except phase loops). */
  function speedNow() {
    if (opt.clip === 'idle') return 0;
    if (!isAction()) return opt.speed;
    const c = clipOf();
    if (!(c && c.mode === 'phase' && c.cycleLength_m)) return 0;
    if (opt.speedGiven || !(opt.clip in PHASE_SPEED)) return opt.speed > 0 ? opt.speed : PHASE_SPEED[opt.clip] ?? 2 * c.cycleLength_m;
    return PHASE_SPEED[opt.clip];
  }
  function startCycle() {
    const c = clipOf();
    main.cycleT = 0; main.kicked = false; main.holding = false; main.thrown = false;
    const ak = alignKeyOf(c);
    const inS = ak >= 0 ? ak / c.fps : undefined;            // no warp: the clip's own timing
    main.an.play(opt.clip, { contactIn_s: inS, holdEnd: false });
    for (const r of row) r.an.play(opt.clip, { contactIn_s: inS, fade: false });
    placeBall();
  }
  /** Ball where the kick foot meets it at the contact key (0.4 m ahead, on the kick-foot side). */
  function placeBall() {
    const c = clipOf();
    view.ball = null;
    if (c && c.events.hold && c.events.catch < 0) {       // throw-in / keeper throw: the ball starts in the hands
      Object.assign(main.ball, { x: main.x, y: main.y, z: 0, vx: 0, vy: 0 });
      view.ball = bv.update(main.ball, 0);
      return;
    }
    if (!c || !(c.events.contact || c.events.catch >= 0 || c.source === 'dive' || c.events.headContact >= 0)) return;
    const f = faceOf(), cf = Math.cos(f), sf = Math.sin(f);
    let fwd = 0.42, side = 0, z = 0;
    if (c.events.contact) side = (c.events.contact.foot ? 1 : -1) * 0.12;
    else if (c.events.catch >= 0) { fwd = 0.35; z = 0.95; }
    else if (c.events.headContact >= 0) { fwd = 0.25; z = 1.75; }
    else { fwd = 0; side = (c.mirrored ? 1 : -1) * 1.0; z = 0.6; }      // dive to his left (R = mirror)
    // char right = (−sin f, cos f)
    Object.assign(main.ball, { x: main.x + cf * fwd - sf * side, y: main.y + sf * fwd + cf * side, z, vx: 0, vy: 0 });
    view.ball = bv.update(main.ball, 0);
  }
  const faceOf = () => opt.face * Math.PI / 4;
  function rebuild() {
    main.an = animatorFor(true);
    for (const r of row) r.an = animatorFor(false);
    main.t = 0; bv.reset();
    if (isAction()) startCycle(); else view.ball = null;
    tick(0);                                   // pose at t = 0 (a paused viewer shows key 0, not an empty pose)
  }
  rebuild();

  // ---- simulation of the viewer (fixed 60 Hz steps)
  function tick(dt) {
    const sp = speedNow(), f = faceOf(), cf = Math.cos(f), sf = Math.sin(f);
    main.t += dt;
    // Move the main figure; wrap back every 12 m (locks move with it).
    main.x += cf * sp * dt; main.y += sf * sp * dt;
    const wx = main.x - 34, wy = main.y - 60;
    if (Math.abs(wx) > 12 || Math.abs(wy) > 12) {
      main.x -= wx; main.y -= wy;
      for (const pl of main.an.state.plant) { pl.x -= wx; pl.y -= wy; }
      if (view.ball) { main.ball.x -= wx; main.ball.y -= wy; }
    }
    // Snapped root (what the renderer draws) → the animator, so planted feet stay on their pixel.
    const sx = Math.round(SX * main.x) / SX, sy = Math.round(SY * main.y) / SY;
    const c = clipOf();
    const ballIn = view.ball && !main.kicked ? main.ball : null;
    main.an.update(dt, { speed: sp, face: f, x: sx, y: sy, accel: opt.accel, ball: opt.ik ? ballIn : null });
    for (const r of row) r.an.update(dt, { speed: sp, face: r.face, accel: opt.accel });
    if (isAction() && c) {
      main.cycleT += dt;
      const ak = alignKeyOf(c);
      if (!main.kicked && ak >= 0 && main.cycleT >= ak / c.fps - 1e-9 && c.events.contact) {
        main.kicked = true; main.ball.vx = cf * 9; main.ball.vy = sf * 9;     // roll off at contact
      }
      if (main.kicked) { main.ball.x += main.ball.vx * dt; main.ball.y += main.ball.vy * dt; }
      // Held ball: drawn between the hands; after the hold it is thrown forward (viewer only).
      const h = main.held;
      if (main.an.heldBall(heldOff)) {
        main.holding = true;
        h.x = sx + heldOff[0]; h.y = sy + heldOff[1]; h.z = heldOff[2];
      } else if (main.holding && !main.thrown && c.events.catch < 0) {
        main.thrown = true; h.vx = cf * 10; h.vy = sf * 10; h.vz = 3;
      }
      if (main.thrown) {
        h.x += h.vx * dt; h.y += h.vy * dt; h.vz -= 9.8 * dt; h.z = Math.max(0, h.z + h.vz * dt);
        if (h.z === 0) h.vz = 0;
      }
      if (view.ball) view.ball = bv.update(main.holding || main.thrown ? h : main.ball, dt);
      const len = c.mode === 'phase' ? 2.5 : c.duration_s + 0.5;
      if (main.cycleT >= len) startCycle();
    }
  }

  function poseAll() {
    const f = faceOf();
    view.camPx[0] = Math.round(SX * main.x) - MAIN_SCREEN[0];
    view.camPx[1] = Math.round(SY * main.y) - MAIN_SCREEN[1];
    cv.pose(main.d, { x: main.x, y: main.y, face: f, pose: main.an.pose });
    row.forEach((r, k) => cv.pose(r.d, { face: r.face, pose: r.an.pose,
      rootPx: [view.camPx[0] + 24 + k * 38, view.camPx[1] + 44] }));
  }

  // ---- DOM panel + ×4 loupe (dev widgets only)
  const ui = buildPanel();
  function buildPanel() {
    if (typeof document === 'undefined') return null;
    const box = document.createElement('div');
    box.id = 'anim-panel';
    box.style.cssText = 'position:fixed;bottom:4px;right:4px;z-index:10;background:rgba(0,0,0,.75);color:#eee;' +
      'font:12px monospace;padding:6px;display:flex;flex-direction:column;gap:4px;max-width:200px';
    const sel = document.createElement('select');
    for (const n of names) { const o = document.createElement('option'); o.value = o.textContent = n; sel.append(o); }
    const spd = Object.assign(document.createElement('input'), { type: 'range', min: 0, max: 9, step: 0.1 });
    const fac = document.createElement('select');
    ['E 0', 'SE 1', 'S 2', 'SW 3', 'W 4', 'NW 5', 'N 6', 'NE 7'].forEach((n, i) => { const o = document.createElement('option'); o.value = i; o.textContent = n; fac.append(o); });
    const rate = document.createElement('select');
    [1, 0.5, 0.25].forEach((r) => { const o = document.createElement('option'); o.value = r; o.textContent = `×${r}`; rate.append(o); });
    const btn = (label, fn) => { const b = document.createElement('button'); b.textContent = label; b.onclick = fn; return b; };
    const info = document.createElement('pre'); info.style.margin = '0';
    const loupe = document.createElement('canvas'); loupe.width = 160; loupe.height = 200;
    loupe.style.cssText = 'image-rendering:pixelated;width:160px;height:200px;background:#000';
    const lctx = loupe.getContext('2d');
    const src = document.createElement('canvas'); src.width = 40; src.height = 50;   // 1× crop, scaled into the loupe
    const sctx = src.getContext('2d'); const img = sctx.createImageData(40, 50);
    sel.onchange = () => api.set({ clip: sel.value });
    spd.oninput = () => api.set({ speed: +spd.value });
    fac.onchange = () => api.set({ face: +fac.value });
    rate.onchange = () => api.set({ rate: +rate.value });
    const row1 = document.createElement('div');
    row1.append(btn('⏯', () => api.set({ paused: !opt.paused })), btn('step', () => stepAnimFrame()),
      btn('key', () => api.set({ stepped: !opt.stepped })), btn('IK', () => api.set({ ik: !opt.ik })), btn('×4', () => api.set({ zoom: !opt.zoom })));
    box.append(sel, spd, fac, rate, row1, loupe, info);
    document.body.append(box);
    return { box, sel, spd, fac, rate, info, loupe, lctx, src, sctx, img };
  }
  function syncPanel() {
    if (!ui) return;
    ui.sel.value = opt.clip; ui.spd.value = opt.speed; ui.fac.value = opt.face; ui.rate.value = opt.rate;
    ui.loupe.style.display = opt.zoom ? 'block' : 'none';
  }
  let loupeN = 0;
  function drawLoupe() {
    if (!ui || !opt.zoom || (loupeN++ % 3)) return;      // readLowRes forces a GPU sync: every 3rd frame
    const px = renderer.readLowRes(), W = FRAME_W, d = ui.img.data;
    const x0 = MAIN_SCREEN[0] - 20, y0 = MAIN_SCREEN[1] - 34;
    for (let y = 0; y < 50; y++) for (let x = 0; x < 40; x++) {
      const sx = x0 + x, sy = y0 + y, o = (y * 40 + x) * 4;
      const ok = sx >= 0 && sy >= 0 && sx < W && sy < FRAME_H, i = (sy * W + sx) * 4;
      d[o] = ok ? px[i] : 0; d[o + 1] = ok ? px[i + 1] : 0; d[o + 2] = ok ? px[i + 2] : 0; d[o + 3] = 255;
    }
    ui.sctx.putImageData(ui.img, 0, 0);
    ui.lctx.imageSmoothingEnabled = false;
    ui.lctx.drawImage(ui.src, 0, 0, 40, 50, 0, 0, 160, 200);
  }
  let infoN = 0;
  function drawInfo() {
    if (!ui || (infoN++ % 10)) return;
    const s = api.state();
    ui.info.textContent = `${s.clip}  t ${s.t.toFixed(2)} key ${s.key}\nspeed ${s.speed} m/s  face ${s.face}\n` +
      `${s.paused ? 'PAUSED' : 'play'} ×${s.rate}  ${s.stepped ? 'stepped' : 'smooth'}  IK ${s.ik ? 'on' : 'off'}\n` +
      `plant L ${s.plant[0].toFixed(1)} R ${s.plant[1].toFixed(1)}  kick ${s.kick.toFixed(2)}`;
  }

  // ---- keys
  const onKey = (e) => {
    if (e.target && e.target.tagName === 'SELECT') return;
    const k = e.key;
    if (k === ' ') { api.set({ paused: !opt.paused }); e.preventDefault(); }
    else if (k === '.') stepAnimFrame();
    else if (k === '[') api.set({ face: (opt.face + 7) % 8 });
    else if (k === ']') api.set({ face: (opt.face + 1) % 8 });
    else if (k === '-') api.set({ speed: Math.max(0, +(opt.speed - 0.5).toFixed(1)) });
    else if (k === '+' || k === '=') api.set({ speed: Math.min(9, +(opt.speed + 0.5).toFixed(1)) });
    else if (k === 'c' || k === 'C') api.set({ clip: names[(names.indexOf(opt.clip) + (e.shiftKey ? names.length - 1 : 1)) % names.length] });
    else if (k === 's' || k === 'S') api.set({ stepped: !opt.stepped });
    else if (k === 'i' || k === 'I') api.set({ ik: !opt.ik });
    else if (k === 'z' || k === 'Z') api.set({ zoom: !opt.zoom });
  };
  if (typeof window !== 'undefined') window.addEventListener('keydown', onKey);

  let acc = 0;
  /** One anim frame (1/animFps s) in 1/60-s ticks, even when paused. */
  function stepAnimFrame() { const n = Math.round(60 / (T.anim.animFps_hz || 12)); for (let i = 0; i < n; i++) tick(1 / 60); }

  const api = {
    view, lib, main, row, opt,
    set(o = {}) {
      const re = (o.clip !== undefined && o.clip !== opt.clip) || (o.stepped !== undefined && o.stepped !== opt.stepped) ||
        (o.ik !== undefined && o.ik !== opt.ik) || (o.face !== undefined && o.face !== opt.face && isAction());
      for (const k of Object.keys(opt)) if (o[k] !== undefined) opt[k] = k === 'clip' ? (names.includes(o.clip) ? o.clip : opt.clip) : o[k];
      if (re) rebuild();
      syncPanel();
      return api.state();
    },
    stepFrames(n = 1) { for (let i = 0; i < n; i++) tick(1 / 60); },
    state() {
      const an = main.an, c = isAction() ? clipOf() : null;
      const t = c ? Math.max(0, an.actionTime) : main.t;
      return {
        clip: opt.clip, speed: speedNow(), face: opt.face, rate: opt.rate, paused: opt.paused, stepped: opt.stepped, ik: opt.ik,
        t, key: c ? Math.floor(t * c.fps + 1e-6) : Math.floor(an.state.phase * 8 + 1e-6),
        plant: [an.state.ik.plant[0], an.state.ik.plant[1]], kick: an.state.ik.kick, kickMiss: an.state.ik.kickMiss,
        lean: an.state.lean, x: main.x, y: main.y,
      };
    },
    measure() {
      poseAll(); renderer.frame(view);
      const g = renderer.readGBuffer(), W = FRAME_W;
      const box = (id) => {
        let x0 = W, y0 = FRAME_H, x1 = -1, y1 = -1;
        for (let i = 0; i < g.id.length; i++) if (g.id[i] === id) {
          const x = i % W, y = (i / W) | 0;
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
        return x1 < 0 ? null : { w: x1 - x0 + 1, h: y1 - y0 + 1, bbox: [x0, y0, x1, y1] };
      };
      return { main: box(MAIN_ID), row: row.map((_, k) => box(ROW_ID + k)) };
    },
    step(dt) {
      if (opt.paused) return;
      acc += dt * opt.rate;
      while (acc >= 1 / 60 - 1e-9) { tick(1 / 60); acc -= 1 / 60; }
    },
    render() {
      poseAll();
      renderer.frame(view);
      drawLoupe(); drawInfo();
    },
    dispose() {
      if (typeof window !== 'undefined') window.removeEventListener('keydown', onKey);
      ui?.box.remove();
    },
  };
  syncPanel();
  if (+P.t > 0) api.stepFrames(Math.round(+P.t * 60));
  return api;
}

