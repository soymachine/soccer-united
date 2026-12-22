// match.js (scene) — `?scene=match`: a playable match on the S6 sim
// (src/game/sim.js) at 60 Hz, P1 human vs CPU by default.
//
// Query params:
//   ?home=BRA&away=SCO  teams.json codes (default: first two teams)
//   ?half=<s>           half length in seconds (default gameplay.match.halfLength_s)
//   ?cpu=1              CPU vs CPU (no humans)      ?p2=1  P2 human on the away team
//   ?sim=1              U53: SIMULATION match (aux.sim, its tuning, real pitch) for visual QA
//   ?diff=easy|normal|hard   difficulty               ?form=4-3-3,5-3-2  formations
//   ?seed=<n>           (main.js) match seed
//   ?net=loopback       S8a dev mode: host + guest in one page through the
//                       simulated link (src/net/loopback.js + sync.js). You
//                       play the GUEST (away team) with the P1 keys and see
//                       the guest's predicted/interpolated view; the host's
//                       human (home team) uses the P2 keys (&hostcpu=1: CPU).
//                       &lat=<one-way ms, 75> &jit=<ms, 15> &loss=<0..1, 0.05>
//                       &reorder=<0..1> &netview=host (show the host state)
// Controls: P1 arrows + Space/X = fire (tap pass, hold shoot, aftertouch),
//           Z = fire2 (lob / switch); P2 WASD + F/G. Gamepad 0 → P1, 1 → P2
//           (left stick/d-pad, A = fire, B = fire2).
//
// Rendering: the S1/S3 passes draw the pitch, goals, flags and the ball; the
// 22 animated figures come from game/view/match.js (B3/match-view), installed
// as the default view hook (scene.setViewHook(fn(view, state, prev, alpha,
// frameDt)) replaces it; setViewHook(null) falls back to the debug markers).
// &chars=0 disables the figures (debug markers instead). The 2D overlay's
// player markers are drawn only with ?debug (or without figures); the
// controlled-player marker stays on the overlay until the S7 HUD draws it.
// QA: __SU.match = { state, sim, T, events (counts by kind), stepN(n), setup, view (match view) }.

import { DEFAULT_ADS } from '../engine/render/boards.js';   // U65
import { createMatch, copyInto, inputFromVector, createInput, phaseIndex } from '../game/state.js';
import { createSim } from '../game/sim.js';
import { attachFormations, matchSetup } from '../game/teams.js';
import { applyOptions } from '../game/tuning.js';
import { createCamera } from '../game/camera.js';
import { createBallView } from '../game/view/ball.js';
import { createMatchView } from '../game/view/match.js';
import { loadClipLibrary } from '../engine/anim/clip.js';
import { SX, SY, PX } from '../game/pitch.js';
import { gameMinute } from '../game/rules.js';
import { createLoopback } from '../net/loopback.js';
import { wireLoopback } from '../net/sync.js';

export async function create(ctx) {
  const { T, teams, params, FRAME_W, FRAME_H, layout } = ctx;
  const q = params.raw;
  if (!T.formations) {
    const r = await fetch('data/formations.json', { cache: 'no-store' });
    if (!r.ok) throw new Error(`data/formations.json: HTTP ${r.status}`);
    attachFormations(T, await r.json());
  }
  if (q.diff) applyOptions(T, { difficulty: q.diff });
  const netMode = q.net === 'loopback';
  const humans = netMode ? [q.hostcpu === '1' ? null : { team: 0 }, { team: 1 }]
    : q.cpu === '1' ? [null, null] : [{ team: 0 }, q.p2 === '1' ? { team: 1 } : null];
  const form = q.form ? q.form.split(',') : undefined;
  const setup = matchSetup(teams, {
    home: q.home, away: q.away, seed: params.seed >>> 0, humans,
    halfLength_s: Number(q.half) > 0 ? Number(q.half) : undefined,
    formations: form && form.length === 2 ? form : undefined,
    // U53 (P66 A): ?sim=1 = a SIMULATION match (aux.sim: its own tuning, the real pitch) for visual QA
    ...(q.sim === '1' ? { sim: true, pitchScale: 1 } : {}),
  });
  if (q.sim === '1') setup.sim = true;   // (matchSetup may not copy it, as in scenes/play.js)
  const state = createMatch(setup);
  const prev = createMatch(setup);
  const sim = createSim(T);
  const counts = {};

  // ---- ?net=loopback: host (authoritative `state`) + guest through a simulated link ----
  let net = null, netT = 0;
  if (netMode) {
    const num = (k, d) => (q[k] !== undefined && q[k] !== '' && Number.isFinite(Number(q[k])) ? Number(q[k]) : d);
    const link = createLoopback({ latencyMs: num('lat', 75), jitterMs: num('jit', 15), loss: num('loss', 0.05),
      reorder: num('reorder', 0), seed: (params.seed ^ 0x5eed) >>> 0 });
    const { host, guest } = wireLoopback(link, { T, state, sim }, { T, state: createMatch(setup), now: () => link.now });
    net = { link, host, guest, showHost: q.netview === 'host' };
  }
  // the state the view shows (the guest's view in net mode) and its previous tick
  const shown = net && !net.showHost ? net.guest.view : state;
  const shownPrev = net && !net.showHost ? createMatch(setup) : prev;

  // ---- input: keyboard + gamepads → two InputFrames ----
  const keys = new Set();
  const BIND = [
    { l: 'ArrowLeft', r: 'ArrowRight', u: 'ArrowUp', d: 'ArrowDown', f: [' ', 'x', 'X'], g: ['z', 'Z'] },
    { l: 'a', r: 'd', u: 'w', d: 's', f: ['f', 'F'], g: ['g', 'G'] },
  ];
  const used = new Set(BIND.flatMap((b) => [b.l, b.r, b.u, b.d, b.l.toUpperCase(), b.r.toUpperCase(), b.u.toUpperCase(), b.d.toUpperCase(), ...b.f, ...b.g]));
  const onDown = (e) => { if (used.has(e.key)) { keys.add(e.key.length === 1 ? e.key.toLowerCase() : e.key); e.preventDefault(); } };
  const onUp = (e) => keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key);
  const onBlur = () => keys.clear();
  window.addEventListener('keydown', onDown);
  window.addEventListener('keyup', onUp);
  window.addEventListener('blur', onBlur);
  const inputs = [createInput(), createInput()];
  const has = (k) => keys.has(k.length === 1 ? k.toLowerCase() : k);
  function readInput(s) {
    const B = BIND[s];
    let dx = (has(B.r) ? 1 : 0) - (has(B.l) ? 1 : 0), dy = (has(B.d) ? 1 : 0) - (has(B.u) ? 1 : 0);
    let f = B.f.some(has), g = B.g.some(has);
    const pad = navigator.getGamepads?.()[s];
    if (pad) {
      const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0;
      if (Math.hypot(ax, ay) > 0.25) { dx = ax; dy = ay; }
      const btn = (i) => !!pad.buttons[i]?.pressed;
      if (btn(14)) dx = -1; if (btn(15)) dx = 1; if (btn(12)) dy = -1; if (btn(13)) dy = 1;
      f = f || btn(0); g = g || btn(1);
    }
    return inputFromVector(dx, dy, f, g, inputs[s]);
  }

  // ---- view (S1 RenderView) ----
  const cam = createCamera(T, { w: FRAME_W, h: FRAME_H });
  cam.reset(state);
  const bv = createBallView(T);
  const view = {
    camPx: [0, 0], sun: T.render.light.sunDir,
    pitch: { tileOffset: PX.grassTileOffset, markings: true, type: 'normal' },
    goals: [{ end: 0 }, { end: 1 }], flags: true, ads: DEFAULT_ADS, characters: [], ball: null, hud: [], debugView: 'none',
  };
  let viewHook = null;
  const viewMs = new Float64Array(1);
  // ---- B3/match-view: animated figures (default hook)
  let mv = null;
  if (q.chars !== '0' && ctx.renderer) {
    const lib = await loadClipLibrary();
    mv = createMatchView({ T, palette: ctx.renderer.palette, lib, setup });
    // ?bench / ?debug: time the view update (tools/qa/perf.mjs viewMs); a Float64Array slot, no boxing
    if (params.bench || params.debug) viewHook = (v, s, p, a) => { const t0 = performance.now(); mv.update(v, s, p, a); viewMs[0] = performance.now() - t0; };
    else viewHook = (v, s, p, a) => { mv.update(v, s, p, a); };
  }

  // ---- debug-marker overlay (2D canvas over the GL canvas) ----
  const ov = document.createElement('canvas');
  ov.width = FRAME_W; ov.height = FRAME_H;
  Object.assign(ov.style, { position: 'fixed', pointerEvents: 'none', imageRendering: 'pixelated', zIndex: 2 });
  document.body.appendChild(ov);
  const g2 = ov.getContext('2d');
  const kitCol = setup.teams.map((t, i) => t?.kits?.[setup.kits[i]]?.shirt ?? (i ? '#2050f0' : '#f04020'));
  // score line: rasterized into a small canvas only when its text changes (no per-frame strings)
  const codes = setup.teams.map((t) => t?.code || t?.short || '?');
  const sl = document.createElement('canvas');
  sl.width = 112; sl.height = 9;
  const gs2 = sl.getContext('2d');
  let slKey = -1, styleKey = -1;
  function drawOverlay(alpha) {
    const dpr = window.devicePixelRatio || 1;
    const sk = layout.x * 1e6 + layout.y * 1e3 + layout.w + layout.h * 1e-3 + dpr * 1e-7;
    if (sk !== styleKey) {
      styleKey = sk;
      Object.assign(ov.style, { left: `${layout.x / dpr}px`, top: `${layout.y / dpr}px`, width: `${layout.w / dpr}px`, height: `${layout.h / dpr}px` });
    }
    g2.clearRect(0, 0, FRAME_W, FRAME_H);
    const cx = view.camPx[0], cy = view.camPx[1];
    if (!viewHook || params.debug) {
      for (let i = 0; i < shown.players.length; i++) {
        const p = shown.players[i], o = shownPrev.players[i];
        if (p.sentOff) continue;
        const x = Math.round((o.x + (p.x - o.x) * alpha) * SX - cx), y = Math.round((o.y + (p.y - o.y) * alpha) * SY - cy);
        g2.fillStyle = i % 11 === 0 ? '#30c030' : kitCol[p.team];
        g2.fillRect(x - 2, y - 7, 5, 7);
        if (shown.ctrlOf.includes(i)) { g2.fillStyle = '#ffff40'; g2.fillRect(x - 1, y - 10, 3, 2); }
        if (p.act === 'down' || p.act === 'slide' || p.act === 'dive' || p.act === 'roll' || p.act === 'divehead') { g2.fillStyle = '#000'; g2.fillRect(x - 3, y - 1, 7, 1); }
      }
    } else if (mv) {
      // stopgap controlled-player marker (hud.md §2 position: rows gy−18..gy−15) until the S7 HUD draws it
      for (let s = 0; s < 2; s++) {
        const c = shown.ctrlOf[s];
        if (c < 0 || shown.players[c].sentOff) continue;
        const d = mv.draws[c], x = d.rootPx[0] - cx, y = d.rootPx[1] - cy;
        g2.fillStyle = s ? '#40c0ff' : '#ffff40';
        g2.fillRect(x - 1, y - 18, 3, 2); g2.fillRect(x, y - 16, 1, 1);
      }
    }
    // dev score line (browser monospace font, not the 5x7 HUD font): only with ?debug
    // or the marker fallback, so critic shots of this scene show the rendered frame
    // alone (B3-fix-render; the real HUD lives in scenes/play.js + game/hud.js)
    const scoreLine = params.debug || !viewHook;
    const min = gameMinute(shown, T) | 0, key = ((shown.score[0] * 64 + shown.score[1]) * 256 + min) * 32 + phaseIndex(shown.phase);
    if (scoreLine && key !== slKey) {
      slKey = key;
      gs2.fillStyle = '#000'; gs2.fillRect(0, 0, 112, 9);
      gs2.fillStyle = '#fff'; gs2.font = '8px monospace'; gs2.textBaseline = 'top';
      gs2.fillText(`${codes[0]} ${shown.score[0]}-${shown.score[1]} ${codes[1]}  ${min}'  ${shown.phase}`, 2, 1);
    }
    if (scoreLine) g2.drawImage(sl, 0, 0);
    if (net) {
      const gs = net.guest;
      g2.fillStyle = '#000'; g2.fillRect(0, FRAME_H - 9, 200, 9);
      g2.fillStyle = net.host.link === 'ok' ? '#fff' : '#f44';
      g2.fillText(`NET ${net.showHost ? 'host' : 'guest'} rtt ${gs.rtt | 0} lead ${gs.lead.toFixed(1)} D ${gs.interpDelay.toFixed(1)} off ${gs.offset.toFixed(2)}`, 2, FRAME_H - 8);
    }
  }

  function stepN(n) { for (let k = 0; k < n && state.phase !== 'end'; k++) tick(); }
  function tick() {
    copyInto(prev, state);
    if (shownPrev !== prev) copyInto(shownPrev, shown);
    let ev;
    if (net) {
      // one 60 Hz step of virtual link time: host tick, then a guest frame
      netT += 1000 / 60;
      net.link.advance(netT);
      ev = net.host.tick(humans[0] ? readInput(1) : null, netT) || [];
      net.link.advance(netT);
      net.guest.frame(netT, readInput(0));
    } else ev = sim.step(state, [humans[0] ? readInput(0) : null, humans[1] ? readInput(1) : null]);
    for (let k = 0; k < ev.length; k++) counts[ev[k].kind] = (counts[ev[k].kind] || 0) + 1;
    cam.update(shown, sim.dt);
  }
  // overlay: the 2D debug-marker canvas (FRAME_W×FRAME_H), composited by tools/qa/shot.mjs over readLowRes
  window.__SU && (window.__SU.match = { state, prev, sim, T, setup, events: counts, stepN, cam, net, shown, overlay: ov, view: mv });

  return {
    view, state, cam, net, matchView: mv, viewMs,
    setViewHook(fn) { viewHook = fn; },
    step() { if (state.phase !== 'end') tick(); },
    render(alpha, frameDt) {
      cam.snap(alpha, view.camPx);
      if (viewHook) viewHook(view, shown, shownPrev, alpha, frameDt);
      else { view.ball = bv.update(shown.ball, frameDt || 0, alpha, shownPrev.ball); view.characters.length = 0; }
      ctx.renderer.frame(view);
      drawOverlay(alpha);
    },
    dispose() {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
      ov.remove();
    },
  };
}
