#!/usr/bin/env node
// shape-metrics.mjs — how far apart a team's lines stand (open play, CPU v CPU or a scripted human at home).
//   node tools/qa/shape-metrics.mjs [--pitch huge] [--half 120] [--seeds 2] [--human] [--part 0/4] [--json]
// Per side and phase (with / without the ball): mean depth of DF, MF, FW from the own goal, DF-FW and bank gaps, block
// length (deepest to highest outfield player), width, nearest team-mate. A/B runs: SU_TUNE_PATCH (tests/helpers).
import { loadData, matchSetup, makeBot } from '../../tests/helpers/sim-harness.mjs';
import { createMatch } from '../../src/game/state.js';
import { createSim } from '../../src/game/sim.js';
import { setProfile, pitchPreset, LENGTH, WIDTH } from '../../src/game/pitch.js';
import { ownGoalY } from '../../src/game/common.js';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const has = (k) => process.argv.includes('--' + k);
setProfile('default');
const { T, teams } = loadData();
const ps = pitchPreset(arg('pitch', 'huge')).pitchScale, half = +arg('half', 120), nSeeds = +arg('seeds', 2);
const PAIRS = [['BRA', 'GER'], ['ARG', 'ITA'], ['FRA', 'NED'], ['ESP', 'ENG'], ['POR', 'GRE'], ['MEX', 'DEN']];
const [part, parts] = arg('part', '0/1').split('/').map(Number);
const KEYS = ['n', 'df', 'mf', 'fw', 'dffw', 'dfmf', 'mffw', 'len', 'wid', 'near', 'over60'];
const out = {};
let g = 0, shots = 0, job = 0, L = 0;
for (const [h, a] of PAIRS) for (let q = 0; q < nSeeds; q++) {
  if (job++ % parts !== part) continue;
  const hum = has('human');
  const st = createMatch(matchSetup(teams, { seed: 11 + q, home: q % 2 ? a : h, away: q % 2 ? h : a, halfLength_s: half, pitchScale: ps, T,
    humans: [hum ? { team: 0 } : null, null], auto: [!hum, true] }));
  const sim = createSim(T), bot = hum ? makeBot(0) : null; L = LENGTH;
  for (let t = 0; t < 60 * half * 4 && st.phase !== 'end'; t++) {
    sim.step(st, [bot ? bot(st) : null, null]);
    if (st.phase !== 'play' || t % 6) continue;
    const poss = st.ball.owner >= 0 ? st.players[st.ball.owner].team : st.ball.lastTeam;
    if (poss < 0) continue;
    for (let s = 0; s < 2; s++) {
      const og = ownGoalY(s, st.half), D = (p) => Math.abs(p.y - og), P = st.players.slice(s * 11 + 1, s * 11 + 11).filter((p) => !p.sentOff);
      const m = (r) => { const v = P.filter((p) => p.role === r); return v.reduce((x, p) => x + D(p), 0) / v.length; };
      const df = m('DF'), mf = m('MF'), fw = m('FW'), d = P.map(D), x = P.map((p) => p.x);
      if (!(df + mf + fw > 0)) continue;
      const len = Math.max(...d) - Math.min(...d);
      const near = P.reduce((z, p) => z + Math.min(...P.filter((o) => o !== p).map((o) => Math.hypot(o.x - p.x, o.y - p.y))), 0) / P.length;
      const v = [1, df, mf, fw, fw - df, mf - df, fw - mf, len, Math.max(...x) - Math.min(...x), near, len > 60 ? 1 : 0];
      const third = Math.min(2, Math.floor((3 * Math.abs(st.ball.y - og)) / LENGTH));
      for (const k of [`${st.teams?.[s]?.code ?? (s === (q % 2) ? h : a)} ${st.form[s]} ${poss === s ? 'with' : 'without'}`, `ALL ${poss === s ? 'with' : 'without'}`,
        `ALL ${poss === s ? 'with' : 'without'} ball in ${['own', 'middle', 'final'][third]} third`, ...(hum ? [`${s ? 'CPU' : 'HUMAN'} ${poss === s ? 'with' : 'without'}`] : [])]) {
        const o = (out[k] ??= KEYS.map(() => 0)); for (let i = 0; i < v.length; i++) o[i] += v[i];
      }
    }
  }
  g += st.score[0] + st.score[1]; shots += st.aux.shots0 + st.aux.shots1;
}
console.log(JSON.stringify({ L, W: WIDTH, matches: Math.ceil((PAIRS.length * nSeeds - part) / parts), g, shots, out }));
