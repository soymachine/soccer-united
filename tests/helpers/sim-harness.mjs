// sim-harness.mjs — shared setup for the S6 sim tests (B2/S6a-sim): tuning +
// formations + teams from data/, a fixed input tape (pure function of the
// tick) for golden hashes, and a scripted "human" bot that plays through
// InputFrames only (it reads the state like a player looks at the screen).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeTuning } from '../../src/game/tuning.js';
import { attachFormations, matchSetup } from '../../src/game/teams.js';
import { inputFromVector, createInput } from '../../src/game/state.js';
import { attackGoalY } from '../../src/game/common.js';
import { CX } from '../../src/game/pitch.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));

/** Fresh tuning (with formations) and teams.json, from disk. */
export function loadData(options = {}) {
  const raw = {};
  for (const n of ['render', 'gameplay', 'ai', 'camera', 'anim']) raw[n] = readJson(`data/tuning/${n}.json`);
  const T = makeTuning(raw, options);
  attachFormations(T, readJson('data/formations.json'));
  return { T, teams: readJson('data/teams.json'), raw, formations: readJson('data/formations.json') };
}

export { tapeInput, runSimTape } from './sim-tape.mjs';

/**
 * Scripted human for a slot: run at the ball; with it, run at the goal and
 * shoot (hold fire ~0.3 s) inside 22 m, pass when an opponent is close far
 * from goal; slide at an opposing carrier now and then; take set pieces with
 * a tap. Returns a stateful bot: bot(state) → InputFrame.
 */
export function makeBot(slot) {
  const inp = createInput();
  let holdLeft = 0, cool = 0;
  return function bot(state) {
    const i = state.ctrlOf[slot];
    inp.fire = false; inp.fire2 = false; inp.mag = 0;
    if (i < 0) return inp;
    const p = state.players[i], b = state.ball;
    if (cool > 0) cool--;
    if (holdLeft > 0) { holdLeft--; inp.fire = holdLeft > 0; return aimGoal(state, p, inp, true); }
    if (state.phase !== 'play') {
      if (state.restart && state.restart.takerId === i && state.phaseT > 0.5 && cool === 0) { inp.fire = true; cool = 4; }
      return inp;
    }
    if (b.owner === i) {
      const gy = attackGoalY(p.team, state.half), d = Math.hypot(CX - p.x, gy - p.y);
      if (b.flags & 2 /* HELD: keeper */) { if (state.aux.holdT > 0.5 && cool === 0) { inp.fire = true; cool = 4; } return aimGoal(state, p, inp, true); }
      if (d < 25 && cool === 0) { holdLeft = 18; inp.fire = true; cool = 30; return aimGoal(state, p, inp, true); }
      let near = 1e9;
      for (const q of state.players) if (q.team !== p.team && !q.sentOff) near = Math.min(near, Math.hypot(q.x - p.x, q.y - p.y));
      const gyS = gy < 1 ? -1 : 1;
      if (near < 4 && cool === 0) {                                    // pressed: tap-pass to the best forward team-mate
        let best = null, bs = -1e9;
        for (const q of state.players) {
          if (q.team !== p.team || q === p || q.sentOff || q.role === 'GK') continue;
          const dd = Math.hypot(q.x - p.x, q.y - p.y);
          if (dd < 6 || dd > 25) continue;
          let free = 1e9;
          for (const o of state.players) if (o.team !== p.team) free = Math.min(free, Math.hypot(o.x - q.x, o.y - q.y));
          const sc = (q.y - p.y) * gyS + Math.min(free, 6) * 2 - dd * 0.3;
          if (sc > bs) { bs = sc; best = q; }
        }
        if (best) { inputFromVector(best.x - p.x, best.y - p.y, true, false, inp); cool = 20; return inp; }
      }
      // dribble: least crowded of 5 directions within ±60° of the goal
      const ga = Math.atan2(gy - p.y, CX - p.x); // lint-allow: test bot
      let ba = ga, bsc = -1e9;
      for (let k = -2; k <= 2; k++) {
        const a = ga + k * 0.5, px = p.x + Math.cos(a) * 5, py = p.y + Math.sin(a) * 5; // lint-allow: test bot
        let crowd = 0;
        for (const o of state.players) if (o.team !== p.team) { const dd = Math.hypot(o.x - px, o.y - py); if (dd < 6) crowd += 1 - dd / 6; }
        const sc = Math.cos(a - ga) - crowd * 1.5 - (px < 3 || px > 65 ? 3 : 0); // lint-allow: test bot
        if (sc > bsc) { bsc = sc; ba = a; }
      }
      // a sharp reverse at speed loses the ball (§3.2): let the player slow down first
      const sp = Math.hypot(p.vx, p.vy);
      if (sp > 4 && (p.vx * Math.cos(ba) + p.vy * Math.sin(ba)) / sp < -0.5) { inp.mag = 0; return inp; } // lint-allow: test bot
      inputFromVector(Math.cos(ba), Math.sin(ba), false, false, inp); // lint-allow: test bot
      return inp;
    }
    inputFromVector(b.x + b.vx * 0.35 - p.x, b.y + b.vy * 0.35 - p.y, false, false, inp);   // lead the ball a little
    const opp = b.owner >= 0 && state.players[b.owner].team !== p.team;
    if (opp && Math.hypot(b.x - p.x, b.y - p.y) < 1.4 && cool === 0 && (state.tick % 5) === 0) { inp.fire = true; cool = 90; }
    return inp;
  };
}

function aimGoal(state, p, inp, straight) {
  const gy = attackGoalY(p.team, state.half);
  const wob = straight ? 0 : Math.sin(state.tick / 40) * 6; // lint-allow: test bot only
  const f = inp.fire;
  inputFromVector(CX + wob - p.x, gy - p.y, f, false, inp);
  return inp;
}

export { matchSetup };
