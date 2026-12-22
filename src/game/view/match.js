// view/match.js — MatchState → RenderView for the real match (B3/match-view).
//
// Builds, every render frame, the parts of the RenderView (SYNTHESIS §4.3)
// that come from the match: the 22 animated figures (view.characters), the
// ball (view.ball, via view/ball.js) and the held-ball override. Goals and
// flags are static RenderView fields set by the scene.
//
//   const mv = createMatchView({ T, palette: renderer.palette, lib, setup });
//   scene.setViewHook((view, state, prev, alpha, frameDt) => mv.update(view, state, prev, alpha));
//   mv.draws[i]       CharacterDraw of player i (rootPx = snapped ground point; HUD markers anchor on it)
//   mv.animators[i]   its animator (QA: .action, .actionTime)
//   mv.kits           ['home'|'away', …] after the kit-clash check
//   mv.stats          { actions: {clip: count}, resets }
//
// Per player there is one CharacterDraw (game/view/characters.js) and one
// animator (engine/anim/animator.js). The animator is driven ONLY by the
// state the view is given (the local sim, or the net guest's interpolated
// view), never by sim events, so it works the same for host, guest and
// replays. Each frame:
//   1. position  prev → cur lerp by the loop alpha (no lerp across a
//                teleport, e.g. a restart re-spot: the animator resets),
//                snapped to the world-px grid so planted feet stay on a pixel;
//   2. speed     from the per-tick displacement (the guest view does not
//                carry other players' velocities);
//   3. act edges sim act changes (or an act restarted: actT went back) start
//                animator clips, see onAct();
//   4. animate   animator.update with the drawn (quantized + hysteresis)
//                facing, the ball for the kick-foot / keeper-hand IK and head
//                look-at, then cv.pose() writes the draw.
// Animation time is SIM time (tick + alpha), not wall time: capture tools
// that step the sim and render with frameDt 0 still see the clips advance,
// and a paused game freezes the figures.
//
// Act → animation (tuning: data/tuning/anim.json matchView):
//   idle/run/dribble   locomotion blend by speed, head looks at the ball
//   windup (human)     'shot' held at its windup key (animator hold)
//   kick               windup → release(): contact releaseIn_s later (≈ the kick tick);
//                      otherwise 'shot' or 'pass' (by the launched ball) started AT the
//                      contact key on the kick tick (follow-through); from a throw-in →
//                      release the throw; from a keeper hold → 'gk_throw' (or 'shot' for a punt)
//   slide              'slide' (left leg leads) / 'slide_R' (right leg, U13): the leg on the ball's side of
//                      the slide line, else the leg nearer the camera; includes the ground + get-up keys
//                      (covers the 'down' after it); fades in in 0.03 s (the tackle frame at once)
//   down               U4: 'fall' to its last ground key, HELD there while 'down' (a fouled
//                      player lies on the pitch); after a slide the slide's ground key is held;
//                      after a dive the dive keeps going
//   getup              U4: the held clip resumes with its get-up keys fitted to foulSeq.getup_s
//   header             'header' (headContact ≈ the jump apex), rate headerRate
//   divehead           U13: 'divehead' fitted to header.dive.flight_s + down_s; its ground keys are held
//                      through the 'down' after it, its get-up keys play on 'getup' (as a slide)
//   roll               U13: 'roll' (tumble) fitted to foulRoll.time_s up to its ground keys, held through
//                      the 'down' after it, get-up keys on 'getup'
//   dive               'dive' / 'dive_R' by the side of the dive vs the facing, fitted to
//                      diveTime + diveGround
//   catch / hold       'gk_catch' held on its last key; the ball is drawn in the hands
//   throwin            'throwin' held at its windup key, ball above the head
//   celebrate          pickCelebration(seed): 'celeb_run' (loop) or 'celeb_kneeslide'
//   skill              U16/R1: 'skill_cut' (to his left; 'skill_cut_R' to his right) / 'skill_knockon' /
//                      'skill_dragback' by p.skill (skills.js), fitted to gameplay.skill.<kind>.dur_s;
//                      U17/R2: 'skill_stepover(_R)', 'skill_roulette(_R)'; kind 6 (bitten defender) = the cut clip
//                      as a lunge, fitted to stepover.bite_s
//   trap               U22 (D-U22-B1): 'ctrl_thigh' / 'ctrl_chest' by p.actDir & 3, fitted to dribble.firstTouch.act_s
//
// Presentation only: never writes the MatchState. Allocation-free per frame
// after creation (reused input objects, draws and arrays).

import { createCharacterView } from './characters.js';
import { createBallView } from './ball.js';
import { createRefereeView } from './referee.js';
import { createAnimator, pickCelebration } from '../../engine/anim/animator.js';
import { hexToRgb, deltaE } from '../../engine/math/oklab.js';
import { SX, SY, WIDTH, LENGTH, PLAYER_SCALE } from '../pitch.js';
import { BALL_FLAGS } from '../state.js';
import { rouletteLead, rouletteWeight } from './skill-ball.js';
import { animFigure } from '../../engine/model/body-v2.js';

/**
 * Kit clash threshold (OKLab shirt dE). B3-fix-render raised it from 0.12:
 * NED-DEN (0.140, same white shorts) and SCO-FRA (0.177) read as one team at
 * 1x; with 0.20 all 552 ordered pairs resolve to shirts >= 0.20 apart.
 */
export const KIT_CLASH_DE = 0.20;

/** objId of player i in the G-buffer (40..61; props use 240+). */
export const PLAYER_OBJ_BASE = 40;

const LOCO_ACTS = { idle: 1, run: 1, dribble: 1, windup: 0 };

/**
 * Kit choice with a clash check (DESIGN.md §4, teams.js pickKits): start from
 * the preferred kits (setup.kits) and, if the two shirts are closer than
 * minDE in OKLab, try the other combinations (away team in its away kit
 * first) and keep the one with the largest shirt distance. Shorts break ties.
 * Returns { kits: [k0, k1], deltaE }.
 */
export function resolveKits(teamA, teamB, preferred = ['home', 'home'], minDE = KIT_CLASH_DE) {
  const col = (t, k, part) => {
    const kit = t?.kits?.[k];
    if (!kit) return null;
    const v = kit.q12?.[part] ?? kit[part] ?? kit.q12?.shirt ?? kit.shirt;
    return v ? hexToRgb(v) : null;
  };
  const score = (ka, kb) => {
    const a = col(teamA, ka, 'shirt'), b = col(teamB, kb, 'shirt');
    if (!a || !b) return null;
    const sa = col(teamA, ka, 'shorts'), sb = col(teamB, kb, 'shorts');
    return { s: deltaE(a, b), t: sa && sb ? deltaE(sa, sb) : 0 };
  };
  const first = score(preferred[0], preferred[1]);
  if (!first) return { kits: preferred.slice(), deltaE: 0 };
  if (first.s >= minDE) return { kits: preferred.slice(), deltaE: first.s };
  let best = { kits: preferred.slice(), deltaE: first.s, t: first.t };
  for (const [ka, kb] of [[preferred[0], 'away'], ['away', preferred[1]], ['away', 'away'], ['home', 'home']]) {
    const sc = score(ka, kb);
    if (!sc) continue;
    // the first combination that clears minDE wins (keeps the home team at home);
    // otherwise the largest shirt distance (shorts as tie-break)
    if (sc.s >= minDE && best.deltaE < minDE) { best = { kits: [ka, kb], deltaE: sc.s, t: sc.t }; break; }
    if (sc.s > best.deltaE + 1e-9 || (Math.abs(sc.s - best.deltaE) < 1e-9 && sc.t > best.t)) best = { kits: [ka, kb], deltaE: sc.s, t: sc.t };
  }
  return { kits: best.kits, deltaE: best.deltaE };
}

/**
 * @param {object} o
 * @param {object} o.T        tuning (T.anim.matchView, T.gameplay, T.render)
 * @param {object} o.palette  renderer.palette (per-match ramps are registered here)
 * @param {object} o.lib      clip library (engine/anim/clip.js loadClipLibrary)
 * @param {object} o.setup    teams.matchSetup() result ({ teams, kits, seed })
 * @param {object} [o.cv]     an existing character view (default: a new one on the palette)
 */
export function createMatchView({ T, palette, lib, setup, cv = null }) {
  cv = cv || createCharacterView({ T, palette });
  const MV = (T.anim && T.anim.matchView) || {};
  const G = T.gameplay || {};
  const depthScale = T.anim?.rig?.figureDepthScale ?? 1;
  const simDt = 1 / ((G.sim && G.sim.hz) || 60);
  const shotSpeed = MV.shotSpeed_mps ?? 17, shotVz = MV.shotVz_mps ?? 4;
  const releaseIn = MV.releaseIn_s ?? 0.034, headerRate = MV.headerRate ?? 1.6;
  const rateLo = (MV.rateClamp || [0.6, 2.5])[0], rateHi = (MV.rateClamp || [0.6, 2.5])[1];
  const teleport = MV.teleport_m ?? 3, maxDt = MV.maxAnimDt_s ?? 0.1;
  const lookAtBall = MV.lookAtBall ?? true, holdWalk = MV.holdWalk_mps ?? 0.8;
  // drawn-facing filter (B3-fix-render, motion critic: A→B→A facing flicker)
  const faceHold = MV.facingHoldTicks ?? 3, faceInstant = MV.facingInstantSpeed_mps ?? 1.5;
  const faceSteps = (T.render && T.render.characters && T.render.characters.facingSteps) || 8;
  const Kp = G.keeper || {}, Tk = G.tackle || {}, Sk = G.skill || {};   // U16/R1: dribbling-move lengths
  const diveTotal = (Kp.diveTime_s ?? 0.5) + (Kp.diveGround_s ?? 0.6);
  const LOW_DIVE_Z = 0.55;   // U15: ball height (m) where it meets the keeper below which he dives flat ('dive_low')
  let curState = null;       // U15: the state being drawn (a human keeper's chosen dive height, ctl.gkH)
  const slideTotal = (Tk.slideDuration_s ?? 0.5) + (Tk.downTime_s ?? 0.45);
  const clipDur = (n) => { const c = lib.get(n); return c ? c.duration_s : 1; };
  // U4 (D-U4-front-1, contract D-U4-game-0): every knock-down is 'down' (fall + lie) then
  // 'getup' (getup_s). 'down' plays the clip to its last ground key and HOLDS it there;
  // 'getup' releases it and plays the get-up keys (events.getup .. last key) fitted to getup_s.
  // Clips without a getup event (dive) keep running as before.
  const getupS = (G.foulSeq && G.foulSeq.getup_s) ?? 0.6;
  const clipKeys = (n) => { const c = lib.get(n); return c ? { fps: c.fps, n: c.nKeys, getup: c.events?.getup ?? -1 } : null; };
  const FALLK = clipKeys('fall'), SLIDEK = clipKeys('slide'), DIVEHK = clipKeys('divehead'), ROLLK = clipKeys('roll');
  const Hd = (G.header && G.header.dive) || {}, Rl = G.foulRoll || {};
  const diveHeadTotal = (Hd.flight_s ?? 0.35) + (Hd.down_s ?? 1);
  const rollGround = (() => { const c = lib.get('roll'); return c && c.events.ground ? c.events.ground[0] / c.fps : 0.5; })();
  /** U13: clips whose ground keys are held through 'down' and whose get-up keys play on 'getup'. */
  const keysOfFloor = (cur) => (cur === 'fall' ? FALLK : cur === 'slide' || cur === 'slide_R' ? SLIDEK : cur === 'divehead' ? DIVEHK : cur === 'roll' ? ROLLK : null);
  /** Clip time of the last ground key (the hold point: stepped sampling floors to key getup − 1). */
  const holdOf = (k) => (k.getup - 0.5) / k.fps;
  /** Playback rate that fits the get-up keys into getup_s. */
  const getupRateOf = (k) => { const r = (k.n - k.getup) / k.fps / getupS; return r < 0.4 ? 0.4 : r > 2 ? 2 : r; };
  const fallRate = MV.fallRate ?? 1;
  /** 'getup': the rest of the running fall / slide clip (the get-up keys, plus any keys not yet
   *  shown when the sim's 'down' was short) fitted into getup_s. */
  function fitGetup(an, cur) {
    const k = keysOfFloor(cur);
    if (!k) return;
    const left = k.n / k.fps - an.actionTime;
    an.setRate(left > 0 ? Math.min(3, Math.max(getupRateOf(k), left / getupS)) : 1);
  }
  const clampRate = (r) => (r < rateLo ? rateLo : r > rateHi ? rateHi : r);

  // ---- kits (clash check) and per-team ramps
  const teams = setup.teams;
  const kr = resolveKits(teams[0], teams[1], setup.kits || ['home', 'home'], MV.kitClashDE ?? KIT_CLASH_DE);
  const kits = kr.kits;
  const kitR = [0, 1].map((t) => {
    const team = teams[t] || {};
    const kit = team.kits?.[kits[t]] || team.kits?.home || { shirt: t ? '#2050F0' : '#F04020' };
    const tag = `${team.code || 'T' + t}:${kits[t]}`;
    return { out: cv.kitRamps(kit, tag), gk: cv.keeperRamps(team, team.code || 'T' + t) };
  });
  // skins/hair after the kits: the palette is capped (48); fall back to the ref ramps when full
  const skin1 = cv.skinRamp(1), black = cv.hairRamp('black');
  const tryRamp = (fn, arg, fb) => { try { return fn(arg); } catch { return fb; } };

  // ---- per-player records
  const N = 22;
  const draws = [], animators = [], P = [];
  for (let i = 0; i < N; i++) {
    const t = i < 11 ? 0 : 1, team = teams[t] || {};
    const keeper = i % 11 === 0;
    const d = cv.createDraw(i);
    d.objId = PLAYER_OBJ_BASE + i;
    d.kind = keeper ? 'keeper' : 'outfield';
    P.push({
      team: t, keeper, num: 0, look: null,
      lastAct: '', lastActT: 0, lastTick: -1, animT: -1,
      speed: 0, x: 0, y: 0, init: false, wasDive: false, wasSlide: false,
      downHold: false,                                    // U4: the clip is held on its last ground key until 'getup'
      pendStep: -1, pendTick: 0, mv0: -1, mv1: -1,      // drawn-facing filter: candidate yaw step and the tick it appeared
    });
    draws.push(d);
    animators.push(createAnimator({ lib, T, figure: animFigure(PLAYER_SCALE) }));
  }
  /** Apply look + ramps of the teams.json player with shirt number `num` (or the slot). */
  function applyLook(i, num) {
    const r = P[i], d = draws[i], team = teams[r.team] || {};
    const list = team.players || [];
    let pl = null;
    for (let k = 0; k < list.length; k++) if (list[k].num === num) { pl = list[k]; break; }
    const look = (pl && pl.look) || {};
    const skin = tryRamp(cv.skinRamp, look.skin ?? 1, skin1);
    const hc = look.hairColor;
    const hair = hc && hc !== 'none' ? tryRamp(cv.hairRamp, hc, black) : black;
    const k = r.keeper ? kitR[r.team].gk : kitR[r.team].out;
    const R = d.ramps;
    R.shirt = k.shirt; R.shirt2 = k.shirt2; R.shorts = k.shorts; R.socks = k.socks; R.boots = k.boots;
    R.skin = skin; R.hair = hair; R.glove = r.keeper ? (k.glove ?? skin) : skin;
    d.pattern = k.pattern || 'plain';
    d.look.hairStyle = hc === 'none' ? 'bald' : (look.hairStyle || 'short');
    d.look.height = look.height ?? 1;
    r.num = num; r.look = look;
  }

  const ballView = createBallView(T);
  // U3 (D-U3-front-3): the referee figure (state.referee), kit clear of both teams
  const ref = createRefereeView({ T, cv, lib, teams, kits });
  const sentOffDrawX = MV.sentOffDrawMinX_m ?? -2;   // a sent-off player is drawn while he walks off
  // reused animator inputs
  const BALL = { x: 0, y: 0, z: 0 };
  const LOOK = [0, 0, 0.5];
  // Allocation notes (D-ORC-5): dt travels in INP.dt (a Double field) instead of as an
  // argument; POSE.face / INP.face start as null (tagged fields) so the facing, a shared
  // heap number from resolveFaceOf's step table, is stored and re-read by reference.
  const THROW_S = 0.3, THROW = new Float64Array([-99, 0, 0, 0]);   // time of the last held throw-in frame, hands − sim ball
  const INP = { dt: 0.5, speed: 0.5, face: null, x: 0.5, y: 0.5, ball: BALL, lookAt: null, hold: false, heightClass: 1 };
  const HELD = [0, 0, 0];
  const POSE = { x: 0.5, y: 0.5, face: null, faceResolved: true, pose: null };
  const stats = { actions: {}, resets: 0, frames: 0 };
  const count = (name) => { stats.actions[name] = (stats.actions[name] || 0) + 1; };

  /** Start a clip and count it (QA). */
  function play(an, name, opts) { if (an.play(name, opts)) count(name); }

  /** U72: seconds until the ball comes within `reach` of the head of p, `fwd` m ahead of him (0..max; 0 = it is there). */
  function headIn(p, ball, reach, fwd, max) {
    const hx = ball.x - p.x - Math.cos(p.face) * fwd, hy = ball.y - p.y - Math.sin(p.face) * fwd, vx = ball.vx - p.vx, vy = ball.vy - p.vy;   // lint-allow: presentation (view only)
    let bt = 0, bd = hx * hx + hy * hy;
    for (let t = 0; t <= max && bd > reach * reach; t += simDt) { const x = hx + vx * t, y = hy + vy * t, d = x * x + y * y; if (d < bd) { bd = d; bt = t; } }
    return bt;
  }

  /** U72: the standing steal, the leg on the ball's side ('steal' = right, 'steal_R' = its mirror). */
  function playSteal(an, p, ball) {
    const left = Math.sin(p.face) * (ball.x - p.x) - Math.cos(p.face) * (ball.y - p.y) > 0.1;   // lint-allow: presentation (view only)
    play(an, left ? 'steal_R' : 'steal', { rate: clampRate(clipDur('steal') / (G.steal?.dur_s || clipDur('steal'))) });
  }

  /**
   * An act edge for player i (act changed, or restarted): start / release / stop clips.
   * `from` is the previous act seen by the view (may skip short acts at low fps).
   */
  function onAct(i, p, from, ball, pb) {
    const an = animators[i], r = P[i], cur = an.action;
    // U4: off the floor — 'getup' (or anything else: never stuck lying) releases the ground hold
    if (r.downHold && p.act !== 'down') {
      an.release(); r.downHold = false;
      if (p.act === 'getup' && keysOfFloor(cur)) {
        // the rest of the clip (the get-up keys, plus any fall / slide keys not yet shown when the
        // sim's 'down' was short) fitted into getup_s
        fitGetup(an, cur);
        r.wasSlide = false; r.wasDive = false; return;
      }
    }
    // U3-fix-front (D-U3-front-5): a windup released on a tick whose kick was answered at
    // once (the pass saved / deflected back to the kicker, or out of play for a restart)
    // never shows act 'kick' to the view: windup → dribble / idle / run. If he had the ball
    // on the previous tick and was its last toucher, the kick happened: release the held
    // shot clip (or start it at contact) instead of stopping it with no kick drawn.
    if (from === 'windup' && p.act !== 'kick' && p.act !== 'windup' && p.act !== 'down' && p.act !== 'slide'
      && pb && pb.owner === i && ball.lastTouch === i) {
      if (cur === 'shot') an.release(0); else play(an, 'shot', { contactIn_s: 0 });
      r.wasDive = false; r.wasSlide = false;
      return;
    }
    switch (p.act) {
      case 'windup':
        play(an, 'shot', {});                         // held at the windup key while act === 'windup'
        break;
      case 'kick': {
        if (cur === 'shot' && from === 'windup') { an.release(releaseIn); break; }
        if (from === 'throwin' && cur === 'throwin') { an.release(releaseIn); break; }
        const bs = Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy);
        if (from === 'hold' || from === 'catch') {
          if (ball.vz > shotVz && bs > 12) play(an, 'shot', { contactIn_s: 0 });               // punt
          else { const g = lib.get('gk_throw'); play(an, 'gk_throw', { at: g ? g.events.windup / g.fps : 0, contactIn_s: releaseIn }); }
          break;
        }
        play(an, bs > shotSpeed || ball.vz > shotVz ? 'shot' : 'pass', { contactIn_s: 0 });
        break;
      }
      case 'slide': {
        // U13: the leg on the ball's side of the slide line leads ('slide' = left, 'slide_R' = right);
        // a ball on the line: the leg nearer the camera (+y world = down-screen = the camera side)
        const c = Math.cos(p.actDir), sn = Math.sin(p.actDir);   // lint-allow: presentation (view only)
        const bx = ball.x - p.x, by = ball.y - p.y, right = -sn * bx + c * by, along = c * bx + sn * by;
        const useR = along > -0.5 && Math.abs(right) > 0.25 && bx * bx + by * by < 64 ? right > 0 : c > 0 || (c === 0 && sn > 0);
        play(an, useR && lib.get('slide_R') ? 'slide_R' : 'slide', { rate: clampRate(clipDur('slide') / slideTotal) });
        r.wasSlide = true;
        break;
      }
      case 'down': {
        if ((cur === 'dive' || cur === 'dive_R' || cur === 'dive_low' || cur === 'dive_low_R') && r.wasDive) break;   // keeps going (no get-up keys)
        if ((cur === 'slide' || cur === 'slide_R') && r.wasSlide) {
          // the slide's own ground keys, held until 'getup'
          if (SLIDEK && SLIDEK.getup > 0) { an.holdAt(holdOf(SLIDEK)); r.downHold = true; }
          break;
        }
        if ((cur === 'divehead' || cur === 'roll') && r.downHold) break;   // U13: already held on its ground keys
        if (FALLK && FALLK.getup > 0) { play(an, 'fall', { rate: fallRate, holdAt_s: holdOf(FALLK) }); r.downHold = true; }
        else play(an, 'fall', { rate: clampRate(clipDur('fall') / Math.max(0.3, p.actDir + 0.25)) });
        break;
      }
      case 'getup':
        if (keysOfFloor(cur)) { fitGetup(an, cur); break; }   // no ground hold (a short 'down')
        // reached without a held 'down' (a guest view that skipped it, a reset): rise from the floor
        if (cur !== 'dive' && cur !== 'dive_R' && cur !== 'dive_low' && cur !== 'dive_low_R' && cur !== 'header' && FALLK && FALLK.getup > 0) play(an, 'fall', { at: FALLK.getup / FALLK.fps, rate: getupRateOf(FALLK) });
        break;
      case 'header':
        // the sim heads / volleys the ball on (or right after) the header start tick:
        // land the headContact key now, the descent plays over the rest of the jump
        // U72: or when the ball gets to him (a human jumps a moment before it); alignNow at the contact itself
        play(an, 'header', { contactIn_s: headIn(p, ball, 0.4, 0, G.header?.jumpTime_s ?? 0.35), rate: headerRate });
        break;
      case 'divehead':                                // U13: flight + chest landing, ground keys held on 'down'
        play(an, 'divehead', { contactIn_s: headIn(p, ball, Hd.reach_m ?? 0.7, Hd.headFwd_m ?? 0.8, Hd.flight_s ?? 0.35), rate: clampRate(clipDur('divehead') / diveHeadTotal), holdAt_s: DIVEHK && DIVEHK.getup > 0 ? holdOf(DIVEHK) : -1 });
        r.downHold = !!(DIVEHK && DIVEHK.getup > 0);
        break;
      case 'roll': {                                  // U13: tumble up to the ground keys in foulRoll.time_s, held on 'down'
        const rr = rollGround / (Rl.time_s ?? 0.5);
        play(an, 'roll', { rate: rr < 0.5 ? 0.5 : rr > 2 ? 2 : rr, holdAt_s: ROLLK && ROLLK.getup > 0 ? holdOf(ROLLK) : -1 });
        r.downHold = !!(ROLLK && ROLLK.getup > 0);
        break;
      }
      case 'dive': {
        // left of the facing (kicker's-left normal (sin f, −cos f)) → 'dive' (to HIS left), else the mirror
        const side = Math.sin(p.face - p.actDir);   // lint-allow: presentation (view only, never feeds the sim)
        // U15 (owner: a low shot went under a mid-height dive): a ball that reaches him low (its height
        // where it meets him, gravity only) or a human LOW dive (ctl.gkH 1) plays the flat 'dive_low'
        let low = false;
        const hk = p.ctrl >= 0 && curState && curState.ctl ? curState.ctl[p.ctrl]?.gkH ?? 0 : 0;
        if (hk === 1) low = true;
        else if (hk !== 2) {
          const dx = ball.x - p.x, dy = ball.y - p.y, v = Math.hypot(ball.vx, ball.vy);   // lint-allow: presentation (view only)
          const t = v > 1 ? Math.min(1.2, Math.hypot(dx, dy) / v) : 0;                   // lint-allow: presentation (view only)
          const z = ball.z + ball.vz * t - 0.5 * ((G.ball?.gravity_mps2 ?? 13) + (ball.flags & BALL_FLAGS.DIP ? G.ball?.dip_mps2 ?? 0 : 0)) * t * t;
          low = (z < 0 ? 0 : z) < LOW_DIVE_Z;
        }
        const nm = low && lib.get('dive_low') ? 'dive_low' : 'dive';
        play(an, side >= 0 ? nm : nm + '_R', { rate: clampRate(clipDur(nm) / diveTotal) });
        r.wasDive = true;
        break;
      }
      case 'catch':
        if (cur !== 'gk_catch') play(an, 'gk_catch', { contactIn_s: 0, holdEnd: true });
        break;
      case 'hold':
        if (cur !== 'gk_catch') play(an, 'gk_catch', { at: clipDur('gk_catch'), holdEnd: true });
        break;
      case 'throwin':
        play(an, 'throwin', {});                      // held at its windup key (ball over the head)
        break;
      case 'skill': {                                 // U16/R1: a dribbling move, fitted to its sim length (skills.js)
        const k = (p.skill ?? 0) & 7, L = (p.skill & 8) !== 0;
        // U17/R2: 4 stepover / 5 roulette (bit 3 = to his left = the unmirrored clip); 6 = a defender biting on a
        // stepover: the cut clip as a lunge (facing the carrier, the carrier's left is his right)
        const nm = k === 1 ? (L ? 'skill_cut' : 'skill_cut_R') : k === 2 ? 'skill_knockon' : k === 3 ? 'skill_dragback'
          : k === 4 ? (L ? 'skill_elastico' : 'skill_elastico_R')   // U60: kind 4 = the elastico
          : k === 5 ? (L ? 'skill_roulette' : 'skill_roulette_R')
          : k === 6 ? (L ? 'skill_cut_R' : 'skill_cut') : '';
        const dur = k === 1 ? Sk.cut?.dur_s : k === 2 ? Sk.knockon?.dur_s : k === 3 ? Sk.dragback?.dur_s
          : k === 4 ? Sk.stepover?.dur_s : k === 5 ? Sk.roulette?.dur_s : k === 6 ? Sk.stepover?.bite_s : 0;
        if (nm && lib.get(nm)) play(an, nm, { rate: clampRate(clipDur(nm) / (dur || clipDur(nm))) });
        break;
      }
      case 'steal': playSteal(an, p, ball); break;    // U72: standing steal
      case 'trap': {                                  // U22 (D-U22-B1): thigh / chest first touch (p.actDir & 3: 1 thigh, 2 chest)
        const nm = ((p.actDir | 0) & 3) === 2 ? 'ctrl_chest' : 'ctrl_thigh';
        if (lib.get(nm)) play(an, nm, { rate: clampRate(clipDur(nm) / (G.dribble?.firstTouch?.act_s || clipDur(nm))) });
        break;
      }
      case 'celebrate': {
        const c = pickCelebration(((setup.seed >>> 0) ^ Math.imul(p.num + 1, 0x9e3779b1) ^ r.lastTick) >>> 0);
        play(an, c, c === 'celeb_kneeslide' ? { holdEnd: true } : {});
        break;
      }
      default:
        // back to locomotion: stop held / looping clips; one-shots that are
        // still running finish on their own (fall get-up, kick follow-through)
        if (cur === 'gk_catch' || cur === 'throwin' || cur === 'celeb_run' || cur === 'celeb_kneeslide' || cur === 'gk_throw'
          || (cur === 'shot' && from === 'windup')) an.stop();
        r.wasDive = false; r.wasSlide = false;
        break;
    }
    if (p.act !== 'down') { if (p.act !== 'dive') r.wasDive = false; if (p.act !== 'slide') r.wasSlide = false; }
  }

  /**
   * Drawn facing of player p (a shared step-angle heap number, allocation-free).
   * cv.resolveFaceOf quantizes p.face to a yaw step with boundary hysteresis;
   * that cannot filter a 135–180° one-tick flip of the sim facing (idle players
   * re-aiming, a run turning for a tick: 1088 A→B→A per minute, B3 motion
   * critic). A new step is therefore drawn only when
   *   - the animator was just reset (first frame / teleport), or
   *   - it is a human-controlled player (his facing is his stick: no lag), or
   *   - the act is not locomotion (kick aim, dive side, slide: at once), or
   *   - the player moved faster than facingInstantSpeed_mps in that step's
   *     direction on this and the previous tick (a real turn while running
   *     stays near-immediate; a one-tick reversal at kick-off does not), or
   *   - it has held for facingHoldTicks sim ticks.
   */
  function drawnFace(d, r, p, fresh, tick, human) {
    const shown = d.yawStep;
    const f = cv.resolveFaceOf(d, p, true);
    const cand = d.yawStep;
    if (cand === shown || fresh || human || LOCO_ACTS[p.act] !== 1) { r.pendStep = -1; return f; }
    if (r.mv0 === cand && r.mv1 === cand) { r.pendStep = -1; return f; }   // running that way for 2 ticks
    if (r.pendStep !== cand) { r.pendStep = cand; r.pendTick = tick; }
    if (tick - r.pendTick >= faceHold) { r.pendStep = -1; return f; }
    d.yawStep = shown;                                // keep the drawn step for now
    return cv.stepAngle(shown);
  }

  /**
   * Fill view.characters and view.ball from the state (cur) and the previous
   * tick (prev), interpolated by alpha. Returns view.
   */
  function update(view, state, prev, alpha = 1) {
    stats.frames++;
    const a = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
    curState = state;
    const b = state.ball, pb = prev ? prev.ball : b;
    // ball: rolling view + interpolated centre for IK / look-at
    // U3 (D-U3-front-1): roll by the elapsed sim time (was dt 0: the pattern never moved)
    const vb = ballView.updateAt(b, (state.tick + a) * simDt, a, pb);
    BALL.x = vb.x; BALL.y = vb.y; BALL.z = vb.z;
    LOOK[0] = vb.x; LOOK[1] = vb.y; LOOK[2] = vb.z + 0.11;
    const now = (state.tick + a) * simDt;
    if (!view.characters) view.characters = [];
    // view.characters is rewritten by index: `length = 0` would drop V8's backing
    // store and the 22 pushes would re-grow it every frame (~260 B/frame)
    const list = view.characters;
    let n = 0;
    let heldBy = -1;
    const co = state.ctrlOf;

    for (let i = 0; i < N; i++) {
      const p = state.players[i], o = prev ? prev.players[i] : p, r = P[i], an = animators[i], d = draws[i];
      // U3: a sent-off player is drawn on his walk-off (sim: run toward x ≈ −3), then dropped
      // U4: he may leave by either touchline (or a goal line): dropped once sentOffDrawMinX_m
      // past any line of the pitch
      if (p.sentOff && (p.x < sentOffDrawX || p.x > WIDTH - sentOffDrawX || p.y < sentOffDrawX || p.y > LENGTH - sentOffDrawX)) { r.init = false; continue; }
      if (r.num !== p.num) applyLook(i, p.num);
      // 1. position (no lerp across a teleport)
      const dx = p.x - o.x, dy = p.y - o.y, jump = dx * dx + dy * dy > teleport * teleport;
      const x = jump ? p.x : o.x + dx * a, y = jump ? p.y : o.y + dy * a;
      const sx = Math.round(SX * x) / SX, sy = Math.round(SY * y) / SY;
      // 2. speed from the tick displacement (smoothed lightly)
      if (state.tick !== r.lastTick) {
        const v = jump ? 0 : Math.sqrt(dx * dx + dy * dy) / simDt;
        r.speed = r.init ? r.speed + (v - r.speed) * 0.6 : v;
        // yaw step of this tick's motion (skeleton.yawStepOf inlined: no boxed double argument)
        r.mv1 = r.mv0; r.mv0 = -1;
        if (v > faceInstant) {
          const k = Math.round(Math.atan2(dy, dx) / (2 * Math.PI / faceSteps));   // lint-allow: presentation (view only)
          r.mv0 = ((k % faceSteps) + faceSteps) % faceSteps;
        }
      }
      let dt = r.init ? now - r.animT : 0;
      if (dt < 0 || jump) dt = 0;
      if (dt > maxDt) dt = maxDt;
      r.animT = now;
      const fresh = !r.init || jump;
      if (fresh) {
        if (r.init) stats.resets++;
        an.reset(); r.lastAct = ''; r.init = true;
      }
      // 3. act edges
      // (the edge happened on this tick: a clip started now must not advance this frame,
      // so a contact key started with contactIn 0 is drawn exactly on the kick tick)
      if (p.act !== r.lastAct || p.actT + 1e-9 < r.lastActT) { onAct(i, p, r.lastAct, b, pb); dt = 0; }
      // U72: the ball taken off an opponent's feet without a slide (the automatic steal, CPU or human): the same clip, view only
      if (state.tick !== r.lastTick && b.owner === i && pb.owner >= 0 && pb.owner !== i && (pb.owner < 11) !== (i < 11) && LOCO_ACTS[p.act] === 1 && !an.action && !r.keeper) { playSteal(an, p, b); dt = 0; }
      else if ((an.action === 'header' || an.action === 'divehead') && state.tick !== r.lastTick && b.lastTouch === i && state.aux.kickId === i && state.aux.kickT < 1.5 * simDt) { an.alignNow(); dt = 0; }   // U72: drawn on its key at the contact
      r.lastAct = p.act; r.lastActT = p.actT; r.lastTick = state.tick;
      // keeper walking with the ball in his hands: locomotion (the ball stays at the chest)
      const cur = an.action;
      if (cur === 'gk_catch' && p.act === 'hold' && r.speed > holdWalk) an.stop();
      else if (p.act === 'hold' && !cur && r.speed <= holdWalk * 0.5) play(an, 'gk_catch', { at: clipDur('gk_catch'), holdEnd: true });
      // 4. animate + pose
      const f = drawnFace(d, r, p, fresh, state.tick, co !== undefined && (co[0] === i || co[1] === i));
      INP.speed = r.speed; INP.face = f; INP.x = sx; INP.y = sy;
      INP.hold = p.act === 'windup' || p.act === 'throwin';
      INP.heightClass = d.look.height;
      INP.lookAt = lookAtBall && LOCO_ACTS[p.act] === 1 ? LOOK : null;
      INP.dt = dt;
      an.update(undefined, INP);
      POSE.x = sx; POSE.y = sy; POSE.face = f; POSE.pose = an.pose;
      cv.pose(d, POSE);
      list[n++] = d;
      if (b.owner === i && (p.act === 'hold' || p.act === 'catch' || p.act === 'throwin')) heldBy = i;
    }
    // U3: the referee (after the players: HUD markers index draws by player)
    const rd = ref.update(state, prev, a, now, BALL);
    if (rd) list[n++] = rd;
    if (list.length !== n) list.length = n;
    // held ball: between the drawn hands (throw-in, keeper catch/hold)
    if (heldBy >= 0 && animators[heldBy].heldBall(HELD)) {
      const d = draws[heldBy];
      const hx = d.rootPx[0] / SX + HELD[0], hy = d.rootPx[1] / SY + HELD[1];
      if (state.players[heldBy].act === 'throwin') { THROW[0] = now; THROW[1] = hx - vb.x; THROW[2] = hy - vb.y; THROW[3] = HELD[2] - vb.z; }
      vb.x = hx; vb.y = hy; vb.z = HELD[2];
    } else if (now >= THROW[0] && now < THROW[0] + THROW_S) {   // U70: a throw leaves from the drawn hands and joins the sim's path
      const k = 1 - (now - THROW[0]) / THROW_S;
      vb.x += THROW[1] * k; vb.y += THROW[2] * k; vb.z += THROW[3] * k + 1.8 * k * (1 - k);   // (an arc: over the head, not through it)
    }
    // U71: a roulette's ball under his soles (skill-ball.js), depth-squashed like the feet it is drawn with
    const w = b.owner, sk = w >= 0 ? state.players[w] : null;
    if (sk && sk.act === 'skill' && (sk.skill & 7) === 5) {
      const K = G.skill.roulette, x = (sk.actT - (1 - a) * simDt) / K.dur_s, k = rouletteWeight(x);
      if (k > 0) {
        const u = sk.actDir + (sk.skill & 8 ? -1 : 1) * K.drift_deg * Math.PI / 180, L = rouletteLead(x), d = draws[w];
        vb.x += (d.rootPx[0] / SX + Math.cos(u) * L - vb.x) * k;   // lint-allow: presentation only
        vb.y += (d.rootPx[1] / SY + Math.sin(u) * L * depthScale - vb.y) * k;   // lint-allow: presentation only
      }
    }
    view.ball = vb;
    return view;
  }

  /** Drop all animation state (e.g. after a replay seek). */
  function reset() { for (let i = 0; i < N; i++) { P[i].init = false; P[i].num = -1; P[i].downHold = false; } ballView.reset(); ref.reset(); THROW[0] = -99; }
  for (let i = 0; i < N; i++) P[i].num = -1;

  return { update, reset, draws, animators, kits, kitDeltaE: kr.deltaE, cv, ballView, stats, players: P, referee: ref };
}
