#!/usr/bin/env node
// u11-reception.mjs — U11 (owner: "the ball passes very close to the receiver but he does not
// take it"): headless reception probe on the real sim (Node only).
//
//   node tools/qa/u11-reception.mjs [--grid] [--match] [--matches 6] [--half 150] [--seed0 1]
//        [--set gameplay.dribble.trapDist_m=0.9 ...] [--json FILE]
//
// GRID: a loose ground / low ball (lastTeam 0, from a team-mate 11 m away) passes a player
// at a lateral miss distance d (0.4–1.4 m) and speed v (8–20 m/s) on the ground or dropping through
// knee / waist height; who: H0 = human receiver of the pass (passTo), stick neutral (receive assist);
// HS = human receiver steering at the ball (stick at the ball from 6 m: no assist); HX = human
// receiver running across, away from the line (stick from 3 m);
// HN = human-controlled mate that is not the intended receiver (passTo -1), stick neutral;
// A0 = CPU mate, intended receiver; AN = CPU mate, not intended; OP = an opponent (CPU) in the
// lane of the other team's pass (interception). Result: share received (gained) by him.
// MATCH: makeBot(0) (scripted human, tests/helpers) vs the CPU, n matches: every loose-ball
// spell is followed; a player "passed by" = the ball came within 1.2 m of him with z ≤ 1.0 m.
// Per side (team-mates of the last toucher / opponents) the share of pass-bys that he gained,
// plus passes (team-mate kicks), completion and interceptions.
import fs from 'node:fs';
import { loadData, matchSetup, makeBot } from '../../tests/helpers/sim-harness.mjs';
import { createMatch, createInput, inputFromVector } from '../../src/game/state.js';
import { createSim } from '../../src/game/sim.js';
import { CX, LENGTH } from '../../src/game/pitch.js';
import { isScripted } from '../../src/game/common.js';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const sets = []; argv.forEach((a, i) => { if (a === '--set') sets.push(argv[i + 1]); });
const doGrid = argv.includes('--grid') || !argv.includes('--match');
const doMatch = argv.includes('--match') || !argv.includes('--grid');
const { T, teams } = loadData();
for (const s of sets) {
  const [path, v] = s.split('='); const ks = path.split('.'); let o = T;
  for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]];
  let val; try { val = JSON.parse(v); } catch { val = v; } o[ks.at(-1)] = val;
}
const out = { sets, grid: null, match: null };

function live(seed) {
  const st = createMatch(matchSetup(teams, { seed, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null] })), sim = createSim(T);
  for (let k = 0; k < 2000 && st.phase !== 'play'; k++) sim.step(st, [null, null]);
  return { st, sim };
}
function put(p, x, y, face = 0) { p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.face = face; p.act = 'idle'; p.actT = 0; }
function control(st, i) { if (st.ctrlOf[0] >= 0) st.players[st.ctrlOf[0]].ctrl = -1; st.ctrlOf[0] = i; st.players[i].ctrl = 0; }

/** One grid trial → 1 if `rcv` gained the ball. */
function trial(seed, who, d, v, h, side) {
  const { st, sim } = live(seed);
  st.aux.offRule = 0;
  const R = who === 'OP' ? 14 : 6, passer = 8, far = 5;     // receiver, passer (team 0), the human's player elsewhere
  // everybody else far away (both ends), keepers in their goals
  for (let k = 1; k < 11; k++) { put(st.players[k], 3 + k * 1.2, 4); put(st.players[11 + k], 3 + k * 1.2, LENGTH - 4); }
  const y0 = LENGTH / 2, ang = side * 0.35;                   // ball line slightly diagonal
  const ux = Math.sin(ang), uy = -Math.cos(ang);              // direction of travel (up the pitch, a bit across)
  const rx = CX, ry = y0;
  put(st.players[R], rx, ry, Math.atan2(-uy, -ux));         // facing the passer
  // the ball line passes d m to the side of the receiver (normal n = (-uy, ux))
  const nx = -uy, ny = ux, sx = rx + nx * d - ux * 11, sy = ry + ny * d - uy * 11;
  put(st.players[passer], sx - ux * 0.5, sy - uy * 0.5, Math.atan2(uy, ux));
  const b = st.ball;
  b.owner = -1; b.flags = 0; b.x = sx; b.y = sy; b.spin = 0;
  b.vx = ux * v; b.vy = uy * v;
  // h: 0 ground; 1 / 2 a ball dropping through knee (0.6 m) / waist (0.8 m) height as it reaches him (no bounce before)
  const g = T.gameplay.ball.gravity_mps2, Tr = 11 / v, zr = h === 1 ? 0.6 : 0.8;
  b.z = 0; b.vz = h === 0 ? 0 : (zr + g * Tr * Tr / 2) / Tr;
  b.lastTouch = passer; b.lastTeam = 0; b.at.t = -1e9;
  st.aux.kickId = passer; st.aux.kickT = 0; st.aux.noOwnT = 0; st.aux.shot = 0;
  st.aux.passTo = who === 'H0' || who === 'HS' || who === 'HX' || who === 'A0' ? R : who === 'OP' ? 10 : -1;
  if (who === 'OP') put(st.players[10], 3, 30);
  if (who[0] === 'H') control(st, R); else control(st, far);
  const inp = [createInput(), null];
  for (let t = 0; t < 120; t++) {
    inp[0].fire = inp[0].fire2 = inp[0].shoot = false; inp[0].mag = 0;
    const q = st.players[R], bd = Math.hypot(b.x - q.x, b.y - q.y);
    if (who === 'HS' && bd < 6) inputFromVector(b.x - q.x, b.y - q.y, false, false, inp[0]);    // steers at the ball (no lead)
    if (who === 'HX' && bd < 3) inputFromVector(-nx, -ny, false, false, inp[0]);              // runs across, away from the line
    sim.step(st, inp);
    if (process.env.DBG && t % 4 === 0) console.log(t, who, 'ball', b.x.toFixed(2), b.y.toFixed(2), b.z.toFixed(2), Math.hypot(b.vx, b.vy).toFixed(1), 'R', st.players[R].x.toFixed(2), st.players[R].y.toFixed(2), st.players[R].act, 'own', b.owner, st.phase);
    if (b.owner >= 0) return b.owner === R ? 1 : 0;
    // past him by 4 m: missed
    if ((b.x - st.players[R].x) * ux + (b.y - st.players[R].y) * uy > 4) return 0;
  }
  return 0;
}

if (process.env.DBG) { console.log(trial(3, process.env.DBG, +(process.env.DD || 0.4), +(process.env.VV || 12), +(process.env.HH || 0), -1)); process.exit(0); }
if (doGrid) {
  const WHO = ['H0', 'HS', 'HX', 'HN', 'A0', 'AN', 'OP'], D = [0.4, 0.7, 0.9, 1.1, 1.3], V = [8, 12, 16, 20], H = [0, 1, 2];
  const g = {};
  for (const who of WHO) {
    g[who] = { byD: {}, byV: {}, byH: {}, near: [0, 0], all: [0, 0] };
    for (const d of D) for (const v of V) for (const h of H) for (const side of [-1, 1]) {
      const r = trial(3 + (side > 0 ? 1 : 0), who, d, v, h, side);
      for (const [key, k] of [['byD', d], ['byV', v], ['byH', h]]) { const a = (g[who][key][k] ||= [0, 0]); a[0] += r; a[1]++; }
      g[who].all[0] += r; g[who].all[1]++;
      if (d <= 1.1 && v <= 16) { g[who].near[0] += r; g[who].near[1]++; }
    }
  }
  const pc = (a) => `${(100 * a[0] / a[1]).toFixed(0)}%`;
  console.log('GRID received (who: all | d≤1.1 & v≤16 | by d | by v | by h)');
  for (const who of WHO) {
    const x = g[who];
    console.log(`${who}: ${pc(x.all)} | near ${pc(x.near)} | d ${Object.entries(x.byD).map(([k, a]) => `${k}:${pc(a)}`).join(' ')} | v ${Object.entries(x.byV).map(([k, a]) => `${k}:${pc(a)}`).join(' ')} | h ${Object.entries(x.byH).map(([k, a]) => `${k}:${pc(a)}`).join(' ')}`);
  }
  out.grid = g;
}

if (doMatch) {
  const n = +opt('matches', 6), half = +opt('half', 150), seed0 = +opt('seed0', 1);
  const pairs = [['ENG', 'FRA'], ['BRA', 'ARG'], ['GER', 'ITA'], ['ESP', 'NED']];
  // tot[side][team]: pass-bys / gained by him; side 0 = team-mates of the last toucher, 1 = opponents
  const M = { cat: {}, catch: { human: [0, 0], cpu: [0, 0], opp: [0, 0] }, passBy: [[0, 0], [0, 0]], gained: [[0, 0], [0, 0]], kicks: [0, 0], completed: [0, 0], intercepted: [0, 0], goals: [0, 0], ticks: 0 };
  for (let m = 0; m < n; m++) {
    const [home, away] = pairs[m % pairs.length];
    const st = createMatch(matchSetup(teams, { seed: seed0 + m, home, away, humans: [{ team: 0 }, null], halfLength: half }));
    st.aux.halfLen = half;
    const sim = createSim(T), bot = makeBot(0);
    const minD = new Float64Array(22), minV = new Float64Array(22), minZ = new Float64Array(22), minH = new Uint8Array(22);
    let spell = false, team = -1, kicker = -1, kickSpell = false;
    const endSpell = (gainer) => {
      if (gainer >= 0) {   // the gain tick: the ball was taken after this tick's move (count it at that distance)
        const q = st.players[gainer], dd = Math.hypot(st.ball.x - q.x, st.ball.y - q.y);
        if (dd < minD[gainer]) { minD[gainer] = dd; minV[gainer] = Math.min(minV[gainer] || 0, 18); minZ[gainer] = 0; minH[gainer] = q.ctrl >= 0 ? 1 : 0; }
      }
      for (let j = 0; j < 22; j++) {
        if (minD[j] > 1.2) continue;
        const side = st.players[j].team === team ? 0 : 1, tm = st.players[j].team;
        M.passBy[side][tm]++; if (gainer === j) M.gained[side][tm]++;
        // breakdown: side / team / human-controlled at the closest point / distance band / speed band
        const key = `${side ? 'opp' : 'mate'} t${tm} ${minH[j] ? 'human' : 'cpu'} d${minD[j] <= 0.9 ? '≤0.9' : '0.9-1.2'} v${minV[j] <= 10 ? '≤10' : minV[j] <= 18 ? '10-18' : '>18'} z${minZ[j] <= 0.5 ? '≤.5' : '>.5'}`;
        const c = (M.cat[key] ||= [0, 0]); c[1]++; if (gainer === j) c[0]++;
        // catchable pass-by (the owner's case): relative speed ≤ 18 m/s
        if (minV[j] <= 18) { const h = M.catch[side ? 'opp' : minH[j] ? 'human' : 'cpu']; h[1]++; if (gainer === j) h[0]++; }
      }
      if (kickSpell && team >= 0) {
        if (gainer >= 0 && st.players[gainer].team === team) M.completed[team]++;
        else if (gainer >= 0) M.intercepted[team]++;
      }
      spell = false;
    };
    for (let t = 0; t < 400000 && st.phase !== 'end'; t++) {
      const kId = st.aux.kickId, kT = st.aux.kickT;
      const ev = sim.step(st, [bot(st), null]);
      for (const e of ev) {
        if (e.kind === 'kick' && e.to >= 0) { M.kicks[st.players[e.by].team]++; }
        if (e.kind === 'goal') M.goals[e.team ?? 0]++;
      }
      const b = st.ball;
      const kicked = st.aux.kickId >= 0 && (st.aux.kickId !== kId || st.aux.kickT < kT);
      if (st.phase !== 'play') { if (spell) endSpell(-2); continue; }
      M.ticks++;
      if (b.owner >= 0) { if (spell) endSpell(b.owner); continue; }
      if (!spell || kicked) {
        if (spell) endSpell(-1);
        spell = true; team = b.lastTeam; kicker = st.aux.kickId; minD.fill(1e9);
        kickSpell = (kicked || (kicker >= 0 && st.aux.kickT < 0.05)) && st.aux.passTo >= 0;   // only passes with a named receiver count as passes
      }
      if (b.z <= 1.0) for (let j = 0; j < 22; j++) {
        const q = st.players[j];
        // only players who could take it: not the kicker (0.25 s), not one who just lost it, not on the floor / sliding / heading
        if (q.sentOff || isScripted(q.act) || (j === st.aux.kickId && st.aux.kickT < 0.25) || (j === st.aux.noOwnId && st.aux.noOwnT > 0)) continue;
        const dd = Math.hypot(b.x - q.x, b.y - q.y);
        if (dd < minD[j]) { minD[j] = dd; minV[j] = Math.hypot(b.vx - q.vx, b.vy - q.vy); minZ[j] = b.z; minH[j] = q.ctrl >= 0 ? 1 : 0; }
      }
    }
    M.score = (M.score || []).concat([st.score.join('-')]);
  }
  const r = (a, b) => (b ? (100 * a / b).toFixed(1) + '%' : '-');
  console.log(`MATCH ${n} × half ${half}s (team 0 = scripted human bot, team 1 = CPU)`);
  for (const tm of [0, 1]) {
    console.log(` team ${tm}: mate pass-bys ${M.passBy[0][tm]}, gained ${r(M.gained[0][tm], M.passBy[0][tm])} (miss ${r(M.passBy[0][tm] - M.gained[0][tm], M.passBy[0][tm])}); opp pass-bys ${M.passBy[1][tm]}, intercepted ${r(M.gained[1][tm], M.passBy[1][tm])}; passes ${M.kicks[tm]}, completed ${r(M.completed[tm], M.kicks[tm])}, lost to opp ${r(M.intercepted[tm], M.kicks[tm])}`);
  }
  console.log(` catchable pass-bys (≤1.2 m, z ≤ 1 m, v_rel ≤ 18): human-controlled mate n ${M.catch.human[1]} miss ${r(M.catch.human[1] - M.catch.human[0], M.catch.human[1])}; CPU mate n ${M.catch.cpu[1]} miss ${r(M.catch.cpu[1] - M.catch.cpu[0], M.catch.cpu[1])}; opponent n ${M.catch.opp[1]} intercepted ${r(M.catch.opp[0], M.catch.opp[1])}`);
  console.log(' scores', M.score.join(' '));
  if (argv.includes('--cat')) for (const k of Object.keys(M.cat).sort()) console.log(`  ${k.padEnd(40)} n ${String(M.cat[k][1]).padStart(4)} gained ${r(M.cat[k][0], M.cat[k][1])}`);
  out.match = M;
}
if (opt('json')) fs.writeFileSync(opt('json'), JSON.stringify(out, null, 1));
