// pose-motion.js — "MOVIMIENTO DE PARTIDO" for the pose editor (scenes/poses.js, U59).
// A clip alone only moves the limbs: in a match the SIM also turns and moves the whole player
// (the roulette's 360° spin and its side step live in game/skills.js, not in the clip; the slide's
// travel is actions.js). This module replays that root motion with the SAME code / tuning the match
// uses, so the editor shows the move as it really happens:
//   skills  game/skills.js skillMove + skillDribble on a one-player state (the sim's own kinematics,
//           tick by tick at the sim rate). KNOCK-ON: the mover runs him along the push (skillControl:
//           top × 1.2) and the ball rolls on the ball's rolling model (approximation of the mover).
//   slide   actions.js: v0 = max(v, slideMinV) + slideBoost, −slideDecel for slideDuration, then the
//           'down' drift (× 0.85 a tick) until slideDuration + downTime (the clip's fitted length).
// The clip is played at the match view's rate (view/match.js: clipDur / sim length, rateClamp).
// Presentation / dev tool only: nothing here feeds the sim (Math.* is fine).
//
//   motionOf(name, { T, lib, speed, face }) → null | {
//     name, kind, n (ticks), dt, dur_s, rate, clipDur_s,
//     x[], y[] (m, the player's ground point relative to the start), face[] (rad, unwrapped),
//     bx[], by[] (m, ball, same frame; null when the move has no ball), note (string) }
//   sampleMotion(m, tm) → { x, y, face, bx, by, clipT, i }   (tm = s into the move, clamped)
//   pixelSteps(m, hyst_deg) → yaw steps the pixel figure is drawn at (match facing hysteresis)

import { SK, SK_MIRROR, skillTicks, skillMove, skillDribble } from '../game/skills.js';
import { rouletteLead, rouletteWeight } from '../game/view/skill-ball.js';
import { planSpeed } from '../game/common.js';
import { resolveStep, stepOfAngle } from './pose-inspector.js';

const R2D = 180 / Math.PI;

/** Clip name → the sim move it is drawn for (view/match.js 'skill' / 'slide' mapping). */
export const MOTION_CLIPS = Object.freeze({
  skill_roulette: { kind: SK.ROULETTE, mirror: true }, skill_roulette_R: { kind: SK.ROULETTE, mirror: false },
  skill_elastico: { kind: SK.STEPOVER, mirror: true }, skill_elastico_R: { kind: SK.STEPOVER, mirror: false },
  skill_cut: { kind: SK.CUT, mirror: true }, skill_cut_R: { kind: SK.CUT, mirror: false },
  skill_dragback: { kind: SK.DRAGBACK, mirror: false }, skill_knockon: { kind: SK.KNOCKON, mirror: false },
  slide: { kind: 'slide' }, slide_R: { kind: 'slide' },
  steal: { kind: 'steal' }, steal_R: { kind: 'steal' },   // U72
});

export const hasMotion = (name) => Object.prototype.hasOwnProperty.call(MOTION_CLIPS, name);

/** Root motion of clip `name` played as in a match, starting along `face` (rad) at `speed` m/s. */
export function motionOf(name, { T, lib, speed = 5, face = 0 } = {}) {
  const spec = MOTION_CLIPS[name];
  if (!spec || !T) return null;
  const G = T.gameplay, MV = T.anim?.matchView || {};
  const dt = 1 / (G.sim?.rate_hz ?? 60);
  const clip = lib?.get?.(name) || null;
  const clipDur = clip ? clip.duration_s : 1;
  const [rLo, rHi] = MV.rateClamp || [0.6, 2.5];
  const ctx = { T, dt };
  const p = { x: 0, y: 0, vx: 0, vy: 0, face, actDir: face, actT: 0, act: 'skill', skill: 0, team: 0, attr: { speed: 7, dribbling: 7 }, spr: 1 };
  const b = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, owner: 0, at: { t: 0 }, spin: 0 };
  const state = { players: [p], ball: b, phase: 'demo', aux: {} };
  const X = [], Y = [], F = [], BX = [], BY = [];
  let unwrapped = face, n, note, withBall = true;
  const push = () => {
    // unwrap the facing so a 360° spin interpolates as a spin
    let d = p.face - (unwrapped % (2 * Math.PI));
    d = ((d + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
    unwrapped += d;
    X.push(p.x); Y.push(p.y); F.push(unwrapped); BX.push(b.x); BY.push(b.y);
  };
  const cosF = Math.cos(face), sinF = Math.sin(face);
  if (spec.kind === 'steal') {   // U72: actions.startSteal / stepActs 'steal'
    const S = G.steal, v0 = speed;
    p.vx = cosF * v0; p.vy = sinF * v0; n = Math.round(S.dur_s / dt); withBall = false;
    push();
    for (let t = 0; t < n; t++) { p.x += p.vx * dt; p.y += p.vy * dt; if ((t + 1) * dt > S.hit_s[1]) { p.vx *= 0.88; p.vy *= 0.88; } push(); }
    note = `robo de pie: ${v0.toFixed(1)} m/s de zancada, ${S.dur_s} s`;
  } else if (spec.kind === 'slide') {
    const Tk = G.tackle;
    const v0 = Math.max(speed, Tk.slideMinV_mps) + Tk.slideBoost_mps;
    p.vx = cosF * v0; p.vy = sinF * v0;
    const total = (Tk.slideDuration_s ?? 0.5) + (Tk.downTime_s ?? 0.45);
    n = Math.round(total / dt); withBall = false;
    push();
    for (let t = 0; t < n; t++) {
      p.actT = (t + 1) * dt;
      if (p.actT <= Tk.slideDuration_s + 1e-9) {
        const s = Math.hypot(p.vx, p.vy), ns = s - Tk.slideDecel_mps2 * dt, k = ns > 0 && s > 1e-9 ? ns / s : 0;
        p.vx *= k; p.vy *= k;
      } else { p.vx *= 0.85; p.vy *= 0.85; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      push();
    }
    note = `entrada: ${v0.toFixed(1)} m/s al arrancar, ${Tk.slideDuration_s} s deslizando + ${Tk.downTime_s} s en el suelo`;
  } else {
    const k = spec.kind, top = planSpeed(T, p) * G.player.withBallMul;
    const v = Math.min(speed, top);
    p.skill = k | (spec.mirror ? SK_MIRROR : 0);
    p.vx = cosF * v; p.vy = sinF * v;
    const D = G.dribble;
    b.x = cosF * D.leadStill_m; b.y = sinF * D.leadStill_m;
    n = skillTicks(ctx, k);
    push();
    if (k === SK.KNOCKON) {
      const K = G.skill.knockon, B = G.ball, run = planSpeed(T, p);
      const pv = run * 1.2, bv0 = run + K.add_mps;
      p.vx = cosF * pv; p.vy = sinF * pv;
      let bv = bv0;
      for (let t = 0; t < n; t++) {
        p.x += p.vx * dt; p.y += p.vy * dt;
        b.x += cosF * bv * dt; b.y += sinF * bv * dt;
        bv = Math.max(0, bv - (B.rollLinear_hz * bv + B.rollConst_mps2) * dt);
        push();
      }
      note = `autopase: balón a ${bv0.toFixed(1)} m/s, él detrás a ${pv.toFixed(1)} m/s (aproximación del movimiento del partido)`;
    } else {
      for (let t = 0; t < n; t++) {
        p.actT = t * dt;
        skillMove(ctx, state, 0);
        p.actT = (t + 1) * dt;
        skillDribble(ctx, state, 0);
        b.x += b.vx * dt; b.y += b.vy * dt;
        push();
      }
      if (k === SK.ROULETTE) {   // U71: the ball as the match draws it
        const u = face + (spec.mirror ? -1 : 1) * G.skill.roulette.drift_deg / R2D;
        for (let t = 0; t <= n; t++) { const w = rouletteWeight(t / n), L = rouletteLead(t / n); BX[t] += (X[t] + Math.cos(u) * L - BX[t]) * w; BY[t] += (Y[t] + Math.sin(u) * L - BY[t]) * w; }
      }
      const turn = (F[F.length - 1] - F[0]) * R2D;
      note = `${name}: ${(n * dt).toFixed(2)} s, se desplaza ${Math.hypot(p.x, p.y).toFixed(2)} m, gira ${turn.toFixed(0)}° (game/skills.js)`;
    }
  }
  const dur = n * dt;
  const rate = Math.min(rHi, Math.max(rLo, clipDur / (dur || clipDur)));
  return { name, kind: spec.kind, n, dt, dur_s: dur, rate, clipDur_s: clipDur, x: X, y: Y, face: F, bx: withBall ? BX : null, by: withBall ? BY : null, note };
}

/** The motion at tm seconds into the move (linear between ticks; clipT = the clip time drawn then). */
export function sampleMotion(m, tm) {
  const u = Math.max(0, Math.min(m.n, tm / m.dt)), i = Math.min(m.n - 1, Math.floor(u)), f = u - i;
  const L = (a) => a[i] + (a[Math.min(m.n, i + 1)] - a[i]) * f;
  return {
    i: Math.round(u), x: L(m.x), y: L(m.y), face: L(m.face),
    bx: m.bx ? L(m.bx) : null, by: m.by ? L(m.by) : null,
    clipT: Math.min(m.clipDur_s, Math.max(0, tm) * m.rate),
  };
}

/** Yaw step per tick the match draws (non-locomotion act: at once, with boundary hysteresis). */
export function pixelSteps(m, hyst_deg = 6) {
  const out = [];
  let prev = stepOfAngle(m.face[0] * R2D);
  for (let i = 0; i <= m.n; i++) { prev = resolveStep(m.face[i] * R2D, prev, hyst_deg); out.push(prev); }
  return out;
}
