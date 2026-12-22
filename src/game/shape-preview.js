// shape-preview.js — U66 (D-U66-8): where a team would stand with the ball at a given place: the match AI's own shape
// code (ai/shape.js formationTarget) on a throwaway match, for the tactical board. Never touches a running match.
//
//   const pv = createShapePreview(T, team);
//   pv.at({ form, rec, duty, inst, zones, ph, x, d }) → Float64Array(22): [x, d] per slot, slot-frame metres
//   (ph 0 with the ball, 1 without; x, d = the ball)

import { matchSetup } from './teams.js';
import { createMatch } from './state.js';
import { createSim } from './sim.js';
import { prepareShape, formationTarget } from './ai/shape.js';
import { attackSign, ownGoalY } from './common.js';
import { WIDTH, PITCH_SCALE } from './pitch.js';

export function createShapePreview(T, team) {
  const list = { teams: [team, { ...team, code: '***' }] }, sim = createSim(T), out = new Float64Array(22), t = new Float64Array(2);
  let st = null, key = '';
  return {
    at({ form, rec, duty, inst, zones, ph, x, d }) {
      const k = JSON.stringify([form, rec, duty, inst, zones, PITCH_SCALE]);
      if (k !== key) {
        key = k;
        st = createMatch(matchSetup(list, { home: 0, away: 1, seed: 1, humans: [null, null], T, formations: [form, form], tactics: [rec, null], duties: [duty, null], insts: [inst, null], zones: [zones, null], halfLength_s: 90 }));
        sim.step(st, [null, null]);                               // builds the team views and the zone rows
      }
      const sgn = attackSign(0, st.half), og = ownGoalY(0, st.half), b = st.ball;
      st.phase = 'play'; st.restart = null; b.owner = -1; b.lastTeam = ph; st.aux.passTo = -1;
      const bx = x * PITCH_SCALE;
      b.x = sgn < 0 ? bx : WIDTH - bx; b.y = og + sgn * d * PITCH_SCALE; b.z = 0; b.vx = 0; b.vy = 0;
      for (let n = 0; n < 3; n++) {                               // twice more: the offside line depends on where they stand
        prepareShape(sim, st, ph);
        for (let i = 0; i < 22; i++) if (i % 11) { formationTarget(sim, st, i, ph, t); st.players[i].x = t[0]; st.players[i].y = t[1]; }
      }
      for (let i = 0; i < 11; i++) {
        const p = st.players[i];
        out[i * 2] = i ? (sgn < 0 ? p.x : WIDTH - p.x) / PITCH_SCALE : 34 + (x - 34) * 0.12;
        out[i * 2 + 1] = i ? ((p.y - og) * sgn) / PITCH_SCALE : 5;
      }
      return out;
    },
  };
}
