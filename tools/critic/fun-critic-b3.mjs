#!/usr/bin/env node
// fun-critic-b3.mjs — B3 gameplay/fun critic probes (read-only; nothing here
// changes the sim). Complements tools/qa/fun.mjs (§3.6 acceptance) with:
//
//   goals     AI-vs-AI goal anatomy per difficulty: goal type (header/volley,
//             penalty, direct free kick, long shot ≥ 20 m, curler |spin| ≥ 0.25,
//             set-piece origin ≤ 8 s after a corner/free kick/throw, tap-in
//             < 8 m, own goal), shots per team per match (min / p10),
//             open-play shotless spells (p50 / p95 / max per match), set
//             pieces per match, home/away goal split with a two-sided
//             binomial p-value.
//   human     scripted human (tests/helpers makeBot) vs CPU at easy / normal /
//             hard, plus a "skilled" variant (closer shots, aimed at the far
//             post with aftertouch curl): goals for / against, win rate.
//
//   node tools/critic/fun-critic-b3.mjs [--only goals,human] [--matches 100]
//        [--human 20] [--levels easy,normal,hard] [--json FILE]
//
// Deterministic (seeded). Node built-ins only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
const { loadAll, pairFor } = await imp('tools/qa/fun.mjs');
const { createMatch, createInput, inputFromVector } = await imp('src/game/state.js');
const { createSim } = await imp('src/game/sim.js');
const { matchSetup } = await imp('src/game/teams.js');
const PITCH = await imp('src/game/pitch.js');   // live bindings (U2: CX follows setPitchScale)
const { attackGoalY } = await imp('src/game/common.js');
const { makeBot } = await imp('tests/helpers/sim-harness.mjs');

const SET_ORIGIN = new Set(['corner', 'freekick', 'throw']);
const SHOTLIKE = new Set(['shot', 'volley', 'header', 'penalty']);

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const pct = (a, q) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const r2 = (v) => Math.round(v * 100) / 100;

/** Two-sided exact binomial p-value for k successes of n at p = 0.5 (log-space). */
export function binomP(k, n) {
  const lf = (m) => { let s = 0; for (let i = 2; i <= m; i++) s += Math.log(i); return s; };
  const lfn = lf(n), pmf = (i) => Math.exp(lfn - lf(i) - lf(n - i) - n * Math.LN2);
  const pk = pmf(k); let p = 0;
  for (let i = 0; i <= n; i++) { const q = pmf(i); if (q <= pk * (1 + 1e-9)) p += q; }
  return Math.min(1, p);
}

/**
 * One match with goal anatomy. o = { seed, home, away, half, bot0: fn|null }.
 * Returns per-match record.
 */
export function anatomyMatch(T, teams, o) {
  const humans = o.bot0 ? [{ team: 0 }, null] : [null, null];
  const st = createMatch(matchSetup(teams, { seed: o.seed, home: o.home, away: o.away, halfLength_s: o.half, humans }));
  const sim = createSim(T), inputs = [null, null], dt = sim.dt;
  const m = { seed: o.seed, score: [0, 0], shots: [0, 0], set: { corner: 0, freekick: 0, penalty: 0, throw: 0, goalkick: 0 },
    goals: [], spells: [], playS: 0 };
  let last = null, lastRestart = null, lastRestartEnd = -1e9, spellStart = 0, ticks = 0;
  const kicksByTeam = [null, null];
  while (st.phase !== 'end' && ticks++ < 400000) {
    if (o.bot0) inputs[0] = o.bot0(st);
    const ph = st.phase;
    const evs = sim.step(st, inputs);
    for (const e of evs) {
      if (e.kind === 'phase') {
        if (e.phase in m.set) { m.set[e.phase]++; lastRestart = e.phase; }
        if (e.prev !== 'play' && e.phase === 'play' && SET_ORIGIN.has(e.prev)) lastRestartEnd = m.playS;
        if (e.phase === 'kickoff' || e.phase === 'halftime') { if (m.playS - spellStart > 0) m.spells.push(m.playS - spellStart); spellStart = m.playS; }
      } else if (e.kind === 'kick') {
        const p = st.players[e.by], gy = attackGoalY(p.team, st.half);
        last = { type: e.type, team: e.team, phase: ph, d: Math.hypot(PITCH.CX - p.x, gy - p.y), spin: 0, tick: st.tick, restart: lastRestart };
        kicksByTeam[e.team] = last;
      } else if (e.kind === 'goal') {
        const k = kicksByTeam[e.team];
        const g = { team: e.team, own: e.own, type: k ? k.type : '?', d: k ? r2(k.d) : -1, spin: k ? r2(k.spin) : 0,
          fromSet: k ? (k.phase !== 'play' ? k.phase : (m.playS - lastRestartEnd <= 8 && SET_ORIGIN.has(k.restart) ? 'after-' + k.restart : '')) : '' };
        m.goals.push(g);
      }
    }
    // track max |spin| on the ball during the first 1.5 s after the last kick (aftertouch builds it)
    if (last && st.tick - last.tick < 90 && Math.abs(st.ball.spin) > Math.abs(last.spin)) last.spin = st.ball.spin;
    if (st.phase === 'play') m.playS += dt;
    const sN = st.aux.shots0 + st.aux.shots1;
    if (sN !== m.shots[0] + m.shots[1]) { m.spells.push(m.playS - spellStart); spellStart = m.playS; m.shots = [st.aux.shots0, st.aux.shots1]; }
  }
  m.spells.push(m.playS - spellStart);
  m.score = [st.score[0], st.score[1]];
  return m;
}

function classify(g) {
  if (g.own) return 'own';
  if (g.type === 'penalty') return 'penalty';
  if (g.fromSet === 'freekick') return 'directFK';
  if (g.type === 'header' || g.type === 'volley') return g.type;
  if (Math.abs(g.spin) >= 0.25) return 'curler';
  if (g.d >= 20) return 'long';
  if (g.d < 8) return 'tapin';
  return 'box';
}

function goalsProbe(levels, n) {
  const out = {};
  for (const lvl of levels) {
    const { T, teams } = loadAll({ difficulty: lvl });
    const ms = [];
    for (let k = 0; k < n; k++) { const [home, away] = pairFor(teams, k); ms.push(anatomyMatch(T, teams, { seed: 1 + k, home, away, half: 150 })); }
    const types = {}, setOrigin = {};
    let goals = 0, home = 0, away = 0, longD = [];
    for (const m of ms) for (const g of m.goals) {
      goals++; const c = classify(g); types[c] = (types[c] || 0) + 1;
      if (g.fromSet) setOrigin[g.fromSet] = (setOrigin[g.fromSet] || 0) + 1;
      if (!g.own) longD.push(g.d);
    }
    for (const m of ms) { home += m.score[0]; away += m.score[1]; }
    const perTeamShots = ms.flatMap((m) => m.shots);
    const spellMax = ms.map((m) => Math.max(...m.spells));
    const allSpells = ms.flatMap((m) => m.spells);
    const set = {}; for (const k of Object.keys(ms[0].set)) set[k] = r2(ms.reduce((s, m) => s + m.set[k], 0) / n);
    const draws = ms.filter((m) => m.score[0] === m.score[1]).length, nil = ms.filter((m) => m.score[0] + m.score[1] === 0).length;
    out[lvl] = {
      matches: n, goals, goalsPerMatch: r2(goals / n), home, away, homeAwayP: r2(binomP(home, home + away)),
      types, setOrigin, maxGoalDist_m: r2(Math.max(...longD)), medianGoalDist_m: r2(pct(longD, 0.5)),
      shotsPerTeam: { mean: r2(perTeamShots.reduce((a, b) => a + b, 0) / perTeamShots.length), min: Math.min(...perTeamShots), p10: pct(perTeamShots, 0.1) },
      spells_s: { p50: r2(pct(allSpells, 0.5)), p95: r2(pct(allSpells, 0.95)), max: r2(Math.max(...spellMax)), matchesOver90s: spellMax.filter((v) => v > 90).length },
      setPiecesPerMatch: set, draws, nilNil: nil,
      biggestMargin: Math.max(...ms.map((m) => Math.abs(m.score[0] - m.score[1]))),
    };
    console.error(lvl, JSON.stringify(out[lvl]));
  }
  return out;
}

/** "Skilled" human: closer shots (< 16 m) aimed at the far post, with lateral aftertouch for 0.3 s. */
function makeSkilledBot(slot) {
  const base = makeBot(slot), inp = createInput();
  let hold = 0, after = 0, side = 1, cool = 0;
  return function bot(st) {
    const i = st.ctrlOf[slot];
    if (cool > 0) cool--;
    if (i >= 0) {
      const p = st.players[i], gy = attackGoalY(p.team, st.half), b = st.ball;
      if (hold > 0) { hold--; inputFromVector(PITCH.CX + side * 3.2 - p.x, gy - p.y, hold > 0, false, inp); if (hold === 0) after = 18; return inp; }
      if (after > 0) {                                  // stick perpendicular to the shot (curl back toward the far post)
        after--; inputFromVector(-side, 0, false, false, inp);   // shots run mostly along y: pure x is the lateral stick
        return inp;
      }
      if (st.phase === 'play' && b.owner === i && !(b.flags & 2) && cool === 0) {
        const d = Math.hypot(PITCH.CX - p.x, gy - p.y);
        if (d < 16) { side = p.x < PITCH.CX ? 1 : -1; hold = 16; cool = 40; inputFromVector(PITCH.CX + side * 3.2 - p.x, gy - p.y, true, false, inp); return inp; }
        if (d < 25) { // keep dribbling in instead of shooting from range
          const r = base(st); if (r.fire && !st.restart) { r.fire = false; inputFromVector(PITCH.CX - p.x, gy - p.y, false, false, r); } return r;
        }
      }
    }
    return base(st);
  };
}

function humanProbe(levels, n) {
  const out = {};
  for (const lvl of levels) {
    const { T, teams } = loadAll({ difficulty: lvl });
    for (const [name, mk] of [['bot', makeBot], ['skilled', makeSkilledBot]]) {
      let gf = 0, ga = 0, w = 0, d = 0, l = 0, sf = 0, sa = 0;
      const curls = [];
      for (let k = 0; k < n; k++) {
        const [home, away] = pairFor(teams, k);
        const m = anatomyMatch(T, teams, { seed: 500 + k, home, away, half: 150, bot0: mk(0) });
        gf += m.score[0]; ga += m.score[1]; sf += m.shots[0]; sa += m.shots[1];
        if (m.score[0] > m.score[1]) w++; else if (m.score[0] === m.score[1]) d++; else l++;
        for (const g of m.goals) if (g.team === 0) curls.push(classify(g));
      }
      const types = {}; for (const c of curls) types[c] = (types[c] || 0) + 1;
      out[`${lvl}/${name}`] = { matches: n, gf, ga, gfPerMatch: r2(gf / n), gaPerMatch: r2(ga / n), shotsFor: r2(sf / n), shotsAgainst: r2(sa / n), wdl: `${w}-${d}-${l}`, humanGoalTypes: types };
      console.error(lvl, name, JSON.stringify(out[`${lvl}/${name}`]));
    }
  }
  return out;
}

async function main() {
  const only = (arg('--only', 'goals,human')).split(',');
  const levels = arg('--levels', 'easy,normal,hard').split(',');
  const res = {};
  if (only.includes('goals')) res.goals = goalsProbe(levels, +arg('--matches', 100));
  if (only.includes('human')) res.human = humanProbe(levels, +arg('--human', 20));
  const j = arg('--json', null);
  if (j) fs.writeFileSync(path.resolve(j), JSON.stringify(res, null, 1));
  console.log(JSON.stringify(res, null, 1));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
