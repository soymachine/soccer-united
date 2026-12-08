// view/referee.js — the referee figure (U3 item 8 presentation, D-U3-front-3).
//
// state.referee (sim-owned, D-U3-game-0: { x, y, vx, vy, face, act, actT,
// target }) → one CharacterDraw drawn by the characters pass like a player:
// the same rig, animator (locomotion by speed, head looks at the ball) and
// impostor, in a referee kit, plus an arm override for the signal acts:
//
//   idle / run  locomotion only
//   whistle     right hand at the mouth, facing the fouler (state face)
//   yellow/red  right arm straight up holding the card (the 2×3-px card is
//               drawn by the HUD at `card.px`, hud.js drawRefCard)
//   point       the RIGHT arm points along state face (the pointing direction),
//               raised a little and opened outward; for a sideways point the body
//               turns 90° (arm clear of the body), for a point up / down the screen
//               (free kicks: toward a goal) he faces the camera (a far-side arm
//               would be hidden by the torso)
//
// Kit: the first of KIT_CANDIDATES whose shirt is ≥ kitClashDE (OKLab) from
// both teams' outfield shirts and ≥ gkClashDE from both keepers' shirts, and
// readable on grass (characters.js guard). The default black shirt + grey
// sleeves + black shorts reuses base palette slots 3 / 8 (no palette growth).
//
//   const rv = createRefereeView({ T, cv, lib, teams, kits });
//   rv.update(state, prev, alpha, now)  → the draw (or null: no referee in this state)
//   rv.draw        CharacterDraw (id REF_ID = 22, objId REF_OBJ)
//   rv.card        { on, color: 'yellow'|'red', px: [x, y] world px of the card centre }
//   rv.kit         chosen candidate name
//
// Presentation only, allocation-free per frame.

import { createAnimator } from '../../engine/anim/animator.js';
import { hexToRgb, deltaE } from '../../engine/math/oklab.js';
import { SX, SY, SZ } from '../pitch.js';

export const REF_ID = 22;          // CharacterDraw id (replay slot 22)
export const REF_OBJ = 62;         // G-buffer objId (players 40..61)

/** Referee kit candidates (q12). Sleeves = shirt2 (pattern 'sleeves'): the lighter trim. */
export const KIT_CANDIDATES = Object.freeze([
  { name: 'black', pattern: 'sleeves', q12: { shirt: '#000000', shirt2: '#909090', shorts: '#000000', socks: '#000000' } },
  { name: 'amber', pattern: 'sleeves', q12: { shirt: '#F0A000', shirt2: '#000000', shorts: '#000000', socks: '#000000' } },
  { name: 'teal', pattern: 'sleeves', q12: { shirt: '#00A0A0', shirt2: '#000000', shorts: '#000000', socks: '#000000' } },
  { name: 'purple', pattern: 'sleeves', q12: { shirt: '#7030A0', shirt2: '#000000', shorts: '#000000', socks: '#000000' } },
]);

/** Pick the referee kit for two teams in kits [k0, k1]. Returns { kit, minDE }. */
export function pickRefereeKit(teams, kits, { kitClashDE = 0.2, gkClashDE = 0.12 } = {}) {
  const shirts = [], gks = [];
  for (let t = 0; t < 2; t++) {
    const tm = teams?.[t], k = tm?.kits?.[kits?.[t] || 'home'] || tm?.kits?.home;
    const s = k && (k.q12?.shirt || k.shirt);
    if (s) shirts.push(hexToRgb(s));
    const g = tm?.gk && (tm.gk.q12 || tm.gk.shirt);
    if (g) gks.push(hexToRgb(g));
  }
  let best = null;
  for (const c of KIT_CANDIDATES) {
    const rgb = hexToRgb(c.q12.shirt);
    const dOut = Math.min(9, ...shirts.map((s) => deltaE(rgb, s)));
    const dGk = Math.min(9, ...gks.map((s) => deltaE(rgb, s)));
    const margin = Math.min(dOut - kitClashDE, dGk - gkClashDE);
    if (margin >= 0) return { kit: c, minDE: dOut, gkDE: dGk };
    if (!best || margin > best.margin) best = { kit: c, minDE: dOut, gkDE: dGk, margin };
  }
  return best;
}

const SIGNAL = { whistle: 1, yellow: 2, red: 2, point: 3 };

export function createRefereeView({ T, cv, lib, teams, kits }) {
  const MV = (T.anim && T.anim.matchView) || {};
  const RV = (T.anim && T.anim.referee) || {};
  const simDt = 1 / ((T.gameplay?.sim?.hz) || 60);
  const teleport = MV.teleport_m ?? 3, maxDt = MV.maxAnimDt_s ?? 0.1;
  const pick = pickRefereeKit(teams, kits, { kitClashDE: MV.kitClashDE ?? 0.2, gkClashDE: RV.gkClashDE ?? 0.12 });
  const k = cv.kitRamps(pick.kit, `ref:${pick.kit.name}`);
  const d = cv.createDraw(REF_ID);
  d.objId = REF_OBJ;
  d.kind = 'outfield';
  d.armFree = true;           // the characters pass does not clamp his arms (signals reach out)
  const R = d.ramps;
  R.shirt = k.shirt; R.shirt2 = k.shirt2; R.shorts = k.shorts; R.socks = k.socks; R.boots = k.boots;
  let skin = 0, hair = 0;
  try { skin = cv.skinRamp(RV.skin ?? 1); } catch { /* palette full */ }
  try { hair = cv.hairRamp(RV.hair ?? 'black'); } catch { /* palette full */ }
  R.skin = skin; R.hair = hair; R.glove = skin;
  d.pattern = pick.kit.pattern;
  d.look.hairStyle = RV.hairStyle ?? 'short';
  d.look.height = RV.height ?? 1;

  const an = createAnimator({ lib, T });
  const INP = { dt: 0.5, speed: 0.5, face: null, x: 0.5, y: 0.5, ball: { x: 0, y: 0, z: 0 }, lookAt: null, hold: false, heightClass: 1 };
  const POSE = { x: 0.5, y: 0.5, face: null, faceResolved: true, pose: null };
  const LOOK = [0, 0, 0.5];
  const r = { init: false, animT: 0, lastTick: -1, speed: 0 };
  const card = { on: false, color: 'yellow', px: [0, 0] };
  const tmpFace = { face: 0 };

  const J = d.joints;
  const pointOut = RV.pointOut ?? 0.8;
  const yStretch = Math.min(2, 1 / (T.anim?.rig?.figureDepthScale ?? 0.5));
  const TG = new Float64Array(6);                      // target elbow xyz, hand xyz
  function dist(a, b) {
    const x = J[a * 3] - J[b * 3], y = J[a * 3 + 1] - J[b * 3 + 1], z = J[a * 3 + 2] - J[b * 3 + 2];
    return Math.sqrt(x * x + y * y + z * z);
  }

  /**
   * Arm override for a signal (after cv.pose): the right elbow / hand move from the
   * animated pose to the signal pose over raise_s. kind 1 whistle, 2 card up,
   * 3 point (dir = pointing angle, rad).
   */
  function signal(kind, dir, t) {
    const sh = 7, el = 8, ha = 9;                       // shR, elR, haR
    const Lu = dist(sh, el) || 0.28, Lf = dist(el, ha) || 0.26;
    const sx = J[sh * 3], sy = J[sh * 3 + 1], sz = J[sh * 3 + 2];
    // outward = shoulder away from the neck (2) in the ground plane
    let ox = sx - J[6], oy = sy - J[7];
    const on = Math.sqrt(ox * ox + oy * oy) || 1; ox /= on; oy /= on;
    if (kind === 2) {                                   // straight up, a little outward (card clear of the head)
      TG[0] = sx + ox * 0.05; TG[1] = sy + oy * 0.05; TG[2] = sz + Lu;
      TG[3] = sx + ox * 0.08; TG[4] = sy + oy * 0.08; TG[5] = sz + Lu + Lf;
    } else if (kind === 3) {
      // along dir, opened outward (pointOut) so an arm pointing up / down the screen (free
      // kicks always point toward a goal) stands off the body instead of covering it; the
      // y part is stretched by 1/figureDepthScale so the arm keeps its length on screen
      const sd = Math.sin(dir);                         // lint-allow: presentation (view only)
      let c = Math.cos(dir) + ox * pointOut, s = sd + oy * pointOut;   // lint-allow: presentation (view only)
      const n = Math.sqrt(c * c + s * s) || 1; c /= n; s = s / n * yStretch;
      TG[0] = sx + c * Lu; TG[1] = sy + s * Lu; TG[2] = sz + 0.03 - 0.08 * sd;
      TG[3] = sx + c * (Lu + Lf); TG[4] = sy + s * (Lu + Lf); TG[5] = sz + 0.05 - 0.2 * sd;   // up the screen: raised; down: lowered
    } else {                                            // whistle: hand in front of the mouth, elbow out and down
      const f = d.face, fx = Math.cos(f), fy = Math.sin(f);   // lint-allow: presentation (view only)
      TG[0] = sx + ox * 0.10 + fx * 0.12; TG[1] = sy + oy * 0.10 + fy * 0.12; TG[2] = sz - 0.16;
      TG[3] = J[9] + fx * 0.12; TG[4] = J[10] + fy * 0.12; TG[5] = J[11] - 0.07;
    }
    let k = t / (RV.raise_s ?? 0.18);
    if (k > 1) k = 1; else if (k < 0) k = 0;
    for (let i = 0; i < 3; i++) {
      J[el * 3 + i] += (TG[i] - J[el * 3 + i]) * k;
      J[ha * 3 + i] += (TG[3 + i] - J[ha * 3 + i]) * k;
    }
  }

  /**
   * Fill the draw from state.referee (interpolated from prev by alpha).
   * now = sim time (s) of this frame. Returns the draw, or null without a referee.
   */
  function update(state, prev, alpha, now, ball) {
    const rf = state.referee;
    card.on = false;
    if (!rf) { r.init = false; return null; }
    const o = (prev && prev.referee) || rf;
    const dx = rf.x - o.x, dy = rf.y - o.y, jump = dx * dx + dy * dy > teleport * teleport;
    const x = jump ? rf.x : o.x + dx * alpha, y = jump ? rf.y : o.y + dy * alpha;
    const sx = Math.round(SX * x) / SX, sy = Math.round(SY * y) / SY;
    if (state.tick !== r.lastTick) {
      const v = jump ? 0 : Math.sqrt(dx * dx + dy * dy) / simDt;
      r.speed = r.init ? r.speed + (v - r.speed) * 0.6 : v;
      r.lastTick = state.tick;
    }
    let dt = r.init ? now - r.animT : 0;
    if (dt < 0 || jump) dt = 0;
    if (dt > maxDt) dt = maxDt;
    r.animT = now;
    if (!r.init || jump) { an.reset(); r.init = true; }
    const sig = SIGNAL[rf.act] || 0;
    // facing: the state face; while pointing the body turns so the right arm points along it
    // (pointing up / down the screen, toward a goal, he faces the camera instead: a right
    // arm on the far side of a side-on body is hidden by the torso)
    tmpFace.face = sig !== 3 ? rf.face : Math.abs(Math.cos(rf.face)) > 0.5 ? rf.face - Math.PI / 2 : Math.PI / 2;   // lint-allow: presentation (view only)
    const f = cv.resolveFaceOf(d, tmpFace, true);
    INP.speed = sig ? 0 : r.speed; INP.face = f; INP.x = sx; INP.y = sy;
    INP.hold = false; INP.heightClass = d.look.height; INP.dt = dt;
    if (ball) { INP.ball.x = ball.x; INP.ball.y = ball.y; INP.ball.z = ball.z; LOOK[0] = ball.x; LOOK[1] = ball.y; LOOK[2] = ball.z + 0.11; INP.lookAt = sig ? null : LOOK; }
    // U4 (D-U4-game-0): running to the offender to show a card (act 'run', target ≥ 0): he looks at him
    const tp = rf.act === 'run' && rf.target >= 0 && state.players ? state.players[rf.target] : null;
    if (tp) { LOOK[0] = tp.x; LOOK[1] = tp.y; LOOK[2] = 1.6; INP.lookAt = LOOK; }
    an.update(undefined, INP);
    POSE.x = sx; POSE.y = sy; POSE.face = f; POSE.pose = an.pose;
    cv.pose(d, POSE);
    if (sig) {
      signal(sig, rf.face, rf.actT + alpha * simDt);
      if (sig === 2) {
        card.on = true; card.color = rf.act;
        // card centre just above the hand (world px; the pass's figure depth squash on y)
        const ds = T.anim?.rig?.figureDepthScale ?? 0.5;
        card.px[0] = d.rootPx[0] + Math.round(SX * J[27]);
        card.px[1] = d.rootPx[1] + Math.round(SY * ds * J[28] - SZ * J[29]) - 2;
      }
    }
    return d;
  }

  function reset() { r.init = false; an.reset(); }

  return { draw: d, card, update, reset, kit: pick.kit.name, kitDE: pick.minDE, kitGkDE: pick.gkDE, animator: an };
}
