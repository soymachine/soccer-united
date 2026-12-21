// drill.js — U56 (D-U56-3): DRIBBLE PRACTICE (PLAY → DRIBBLE PRACTICE, or ?go=drill). An offline match whose
// state the scene re-arranges after every sim step: P1's player gets the ball in the middle of the pitch, running
// at goal, with ONE defender in front of him; every other outfield player is parked on the touchlines (both
// keepers play). A dead ball is no restart here: play goes on at once with a new rep. A rep ends when he loses
// the ball, he gets within finish_m of the goal line
// (beaten the man) or after maxRep_s; the next one starts after pause_s, alternating the defender's start
// (square / to his left / to his right).
//
// It mutates the sim state from outside the sim (like a test scenario), so it is offline only: no replay, never
// online. Everything it does is a function of the state (no clock, no Math.random), so a drill match is still
// reproducible from its inputs.
//
//   const d = createDribbleDrill(T);  d.after(state)  // after each sim.step; d.reps / d.beaten (HUD / QA)

import { CX, LENGTH } from './pitch.js';
import { attackAngle, attackGoalY } from './common.js';

const DEAD = new Set(['goal', 'throw', 'corner', 'goalkick', 'freekick', 'penalty', 'foul', 'reset', 'sendoff', 'out']);
export const DRILL = Object.freeze({ startDist_m: 26, defAhead_m: 10, finish_m: 20, maxRep_s: 9, pause_s: 0.6, parkY_m: 6 });

export function createDribbleDrill(T, cfg = {}) {
  const D = { ...DRILL, ...cfg };
  let phaseT = 0, armed = false, rep = 0;
  const d = {
    reps: 0, beaten: 0, active: false, defender: -1,
    after(state) {
      // a dead ball (out, foul, goal, …) needs no restart in a practice: straight back to play, a new rep
      if (DEAD.has(state.phase)) {
        state.restart = null; state.phase = 'play'; state.phaseT = 0; state.aux.spWait = 0; state.aux.fsMask = 0;
        for (const q of state.players) if (q.act !== 'idle' && q.act !== 'run') { q.act = 'idle'; q.actT = 0; }
        if (d.active) d.active = false;
        armed = false;
      }
      if (state.phase !== 'play') { d.active = false; armed = false; return; }
      const s = 0, i = state.ctrlOf[s];
      if (i < 0) return;
      const p = state.players[i], b = state.ball, team = p.team;
      const gy = attackGoalY(team, state.half), dir = Math.sign(gy - LENGTH / 2) || 1;
      if (!armed) { armed = true; phaseT = 0; start(state, i, gy, dir); return; }
      park(state, i, gy, dir);
      phaseT++;
      if (!d.active) { if (phaseT >= D.pause_s * 60) { phaseT = 0; start(state, i, gy, dir); } return; }
      const near = Math.abs(gy - p.y) < D.finish_m && b.owner === i;
      const lost = b.owner >= 0 && state.players[b.owner].team !== team;
      const loose = b.owner < 0 && phaseT > 90;
      if (near || lost || loose || phaseT > D.maxRep_s * 60) {
        if (near) d.beaten++;
        d.active = false; phaseT = 0;
      }
    },
  };
  // everybody else stands by the far corner flag (away from the rep)
  function park(state, i, gy, dir) {
    const yFar = gy - dir * (LENGTH - D.parkY_m);
    for (let k = 0; k < state.players.length; k++) {
      const q = state.players[k];
      if (k === i || k === d.defender || k % 11 === 0) continue;   // (k % 11 === 0: the keepers play)
      q.x = 1 + (k % 11) * 0.9 + q.team * 10; q.y = yFar; q.vx = 0; q.vy = 0;
      if (q.act !== 'idle') { q.act = 'idle'; q.actT = 0; }
    }
  }
  function start(state, i, gy, dir) {
    const p = state.players[i], b = state.ball;
    const y0 = gy - dir * D.startDist_m - dir * D.defAhead_m - dir * 6;
    const face = attackAngle(p.team, state.half);
    place(p, CX, y0, face, dir * 1.5);
    b.owner = i; b.flags = 0; b.x = p.x; b.y = p.y + dir * 0.5; b.z = 0; b.vx = 0; b.vy = p.vy; b.vz = 0;
    b.lastTouch = i; b.lastTeam = p.team;
    state.aux.kickId = -1; state.aux.noOwnT = 0;
    // the defender: the opponent outfield player nearest the middle (stable index), alternating his start
    const opp = (1 - p.team) * 11;
    if (d.defender < 0 || state.players[d.defender].sentOff) {
      for (let k = opp + 1; k < opp + 11; k++) if (!state.players[k].sentOff) { d.defender = k; if (k >= opp + 4) break; }
    }
    const side = [0, -1, 1][rep % 3]; rep++;
    place(state.players[d.defender], CX + side * 1.5, y0 + dir * D.defAhead_m, face + Math.PI, 0);
    park(state, i, gy, dir);
    d.reps++; d.active = true;
  }
  return d;
}

function place(p, x, y, face, vy) {
  p.x = x; p.y = y; p.vx = 0; p.vy = vy; p.face = face; p.act = 'run'; p.actT = 0;
  p.spr = 1; p.skCd = 0;
}
