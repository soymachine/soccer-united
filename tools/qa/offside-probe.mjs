#!/usr/bin/env node
// offside-probe.mjs — how often the team with the ball has men in an offside position (U73).
//   node tools/qa/offside-probe.mjs [--pitch huge] [--trap] [--human] [--part 0/4]     --trap: the other side plays a high line + trap
import fs from 'node:fs';
import { loadData, matchSetup, makeBot } from '../../tests/helpers/sim-harness.mjs';
import { createMatch } from '../../src/game/state.js';
import { createSim } from '../../src/game/sim.js';
import { setProfile, pitchPreset, LENGTH } from '../../src/game/pitch.js';
import { offsideSnapshot } from '../../src/game/actions.js';
import { autoTactic, attachTactics } from '../../src/game/tactics.js';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; }, has = (k) => process.argv.includes('--' + k);
setProfile('default');
const { T, teams } = loadData();
attachTactics(T, JSON.parse(fs.readFileSync(new URL('../../data/tactics.json', import.meta.url), 'utf8')));
if (process.env.SU_TUNE_PATCH) { const mg = (a, b) => { for (const k in b) if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k]) mg(a[k], b[k]); else a[k] = b[k]; }; mg(T, JSON.parse(process.env.SU_TUNE_PATCH)); }
const [part, parts] = arg('part', '0/1').split('/').map(Number);
const PAIRS = [['BRA', 'GER'], ['ARG', 'ITA'], ['FRA', 'NED'], ['ESP', 'ENG'], ['POR', 'GRE'], ['MEX', 'DEN'], ['ITA', 'POR'], ['ENG', 'ARG']];
let own = 0, any = 0, men = 0, calls = 0, m = 0;
PAIRS.forEach(([h, a], k) => {
  if (k % parts !== part) return;
  const setup = { seed: 5 + k, home: h, away: a, halfLength_s: 150, pitchScale: pitchPreset(arg('pitch', 'huge')).pitchScale, T, humans: [has('human') ? { team: 0 } : null, null], auto: [true, true] };
  if (has('trap')) { const t = teams.teams.find((x) => x.code === a), r = autoTactic(T, t, teams.teams.find((x) => x.code === h), { difficulty: 'normal' }).rec; setup.tactics = [null, { ...r, block: 4, line: 4, lineMode: 2 }]; }
  const st = createMatch(matchSetup(teams, setup)), sim = createSim(T), bot = has('human') ? makeBot(0) : null; m++;
  for (let i = 0; i < 60 * 900 && st.phase !== 'end'; i++) {
    const ev = sim.step(st, [bot ? bot(st) : null, null]);
    for (const e of ev || []) { if (e.kind === 'offside' && e.team === 0) calls++; }
    if (st.phase !== 'play' || i % 6 || st.ball.owner < 0 || st.players[st.ball.owner].team !== 0) continue;
    const x = st.aux, keep = [x.offMask, x.offTeam, x.offBy], mask = offsideSnapshot(st, st.ball.owner, 0.3);
    [x.offMask, x.offTeam, x.offBy] = keep;
    own++; if (mask) any++; for (let b = mask; b; b &= b - 1) men++;
  }
});
console.log(JSON.stringify({ m, own, any, men, calls }));
