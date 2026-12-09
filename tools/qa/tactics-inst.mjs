#!/usr/bin/env node
// tactics-inst.mjs — U6 (D-U6-game-3): measure what each per-player instruction does.
//
//   node tools/qa/tactics-inst.mjs [--n 12] [--half 120] [--only FB.overlap,ST.behind] [--json] [--seed0 1]
//
// CPU vs CPU on pairFor() teams (LARGE pitch). The tested side (home in even matches, away in odd
// ones) plays 4-2-3-1 with the default tactic; the instruction goes to every slot of its group;
// the base is the same seeds with no instruction. Per-slot metrics for the instructed slots:
//   depthIn   mean distance from own goal line while the team has the ball (m)
//   depthOut  same, out of possession
//   behind    share of in-possession time beyond the opponents' last outfield defender (%)
//   wide      mean |x − centre| in possession (m)
//   ballOut   mean distance to the ball out of possession (m)
//   markOut   mean distance to the nearest opponent out of possession (m)
//   ahead     share of in-possession time ≥ 8 m goal-side of the ball (runs beyond the ball) (%)
//   fwdRun    share of in-possession time running at the goal (forward speed > 3.5 m/s) (%)
//   recv      kicks aimed at these slots per match (kick event .to, U6)
//   closeOut  share of out-of-possession time within 5 m of the opposing ball carrier (pressing, %) — U6-fix
//   relIn     depthIn minus our deepest outfield man's depth (height above our own back line, m) — U6-fix
//   tightOut  share of out-of-possession time within 3 m of an opponent off the ball (man-marking, %) — U6-fix
//   (U6-fix: press / mark orders are judged on closeOut / tightOut; ballOut / markOut are mean distances that
//    follow the territory — a NO PRESS side defends ~10 m deeper, so the ball is nearer all its men)
// Expected direction per instruction: EXPECT below (the test checks the signs on a small run).

import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadAll, pairFor, runFunMatch } from './fun.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
const PITCH = await imp('src/game/pitch.js');
const { ownGoalY } = await imp('src/game/common.js');
const TAC = await imp('src/game/tactics.js');

export const FORM = '4-2-3-1';
/** instruction → [metric, sign] it must move (vs base). */
export const EXPECT = {
  'GK.sweeper': ['depthOut', +1], 'GK.line': ['depthOut', -1],
  'CB.stepout': ['ballOut', -1], 'CB.cover': ['depthOut', -1],
  'FB.overlap': ['depthIn', +1], 'FB.stayback': ['relIn', -1], 'FB.inverted': ['wide', -1],
  'CM.b2b': ['fwdRun', +1], 'CM.hold': ['depthIn', -1], 'CM.late': ['ahead', +1],
  'AM.behind': ['ahead', +1], 'AM.between': ['fwdRun', -1], 'AM.wide': ['wide', +1],
  'W.hug': ['wide', +1], 'W.inside': ['wide', -1],
  'ST.behind': ['ahead', +1], 'ST.deep': ['depthIn', -1], 'ST.target': ['depthIn', -1],
  'CM.press': ['closeOut', +1], 'CM.nopress': ['closeOut', -1],
  'CM.tight': ['tightOut', +1], 'CB.zonal': ['tightOut', -1],
};

/** { group, byte } for 'FB.overlap' / 'CM.press' / 'CM.tight' / 'CB.zonal' / 'CM.nopress'. */
export function instByte(T, id) {
  const [g, o] = id.split('.');
  const J = T.tactics.instructions;
  const mv = J.groups[g].move.findIndex((x) => x.id === o);
  if (mv >= 0) return { group: g, byte: TAC.encodeInst({ move: mv + 1 }) };
  if (o === 'press') return { group: g, byte: TAC.encodeInst({ press: 1 }) };
  if (o === 'nopress') return { group: g, byte: TAC.encodeInst({ press: 2 }) };
  if (o === 'tight') return { group: g, byte: TAC.encodeInst({ mark: 1 }) };
  if (o === 'zonal') return { group: g, byte: TAC.encodeInst({ mark: 2 }) };
  throw new Error(`unknown instruction ${id}`);
}

function zero() { return { inN: 0, depthIn: 0, behind: 0, wide: 0, fwdRun: 0, outN: 0, depthOut: 0, ballOut: 0, markOut: 0, recv: 0, games: 0, ahead: 0, closeOut: 0, tightOut: 0, relIn: 0 }; }

/** One match: metrics of team t's slots in `slots` (raw sums). */
export function measure(T, teams, o, t, slots) {
  const S = zero();
  let poss = -1;
  S.games = 1;
  runFunMatch(T, teams, {
    ...o,
    onTick: (st, evs) => {
      for (const e of evs) if (e.kind === 'kick' && e.to >= t * 11 && e.to < t * 11 + 11 && slots.includes(e.to - t * 11)) S.recv++;
      const b = st.ball, ps = st.players, half = st.half;
      if (st.phase !== 'play') return;
      if (b.owner >= 0) poss = ps[b.owner].team;
      if (poss < 0) return;
      const L = PITCH.LENGTH, own = ownGoalY(t, half) === 0;
      const depth = (y) => (own ? y : L - y);
      // opponents' last outfield defender (depth seen from team t)
      let last = 0;
      for (let j = (1 - t) * 11 + 1; j < (1 - t) * 11 + 11; j++) if (!ps[j].sentOff) last = Math.max(last, depth(ps[j].y));
      let line0 = 1e9;   // U6-fix: our deepest outfield man (the back line), for relIn
      for (let j = t * 11 + 1; j < t * 11 + 11; j++) if (!ps[j].sentOff) line0 = Math.min(line0, depth(ps[j].y));
      for (const k of slots) {
        const p = ps[t * 11 + k];
        if (p.sentOff) continue;
        const d = depth(p.y);
        if (poss === t) {
          S.inN++; S.depthIn += d; S.relIn += d - line0; S.wide += Math.abs(p.x - PITCH.CX); if (d > last && d > L / 2) S.behind++;
          if ((own ? p.vy : -p.vy) > 3.5) S.fwdRun++;
          if (d - depth(b.y) >= 8) S.ahead++;
        }
        else {
          S.outN++; S.depthOut += d; S.ballOut += Math.hypot(p.x - b.x, p.y - b.y);
          let m = 1e9, m2 = 1e9;
          for (let j = (1 - t) * 11; j < (1 - t) * 11 + 11; j++) {
            const q = ps[j]; if (q.sentOff) continue;
            const d2 = Math.hypot(q.x - p.x, q.y - p.y);
            m = Math.min(m, d2); if (j !== b.owner) m2 = Math.min(m2, d2);
          }
          S.markOut += m;
          if (b.owner >= 0 && ps[b.owner].team !== t && Math.hypot(ps[b.owner].x - p.x, ps[b.owner].y - p.y) < 5) S.closeOut++;
          if (m2 < 3) S.tightOut++;
        }
      }
    },
  });
  return S;
}

const fin = (S) => ({ depthIn: S.depthIn / S.inN, depthOut: S.depthOut / S.outN, behind: (100 * S.behind) / S.inN, wide: S.wide / S.inN, fwdRun: (100 * S.fwdRun) / S.inN, ahead: (100 * S.ahead) / S.inN,
  ballOut: S.ballOut / S.outN, markOut: S.markOut / S.outN, recv: S.recv / S.games,
  closeOut: (100 * S.closeOut) / S.outN, tightOut: (100 * S.tightOut) / S.outN, relIn: S.relIn / S.inN });
const add = (a, b) => { for (const k in b) a[k] += b[k]; return a; };

/** Compare instruction `id` with the base over n matches. → { id, base, inst, delta, metric, sign, ok }. */
export function probe(T, teams, id, { n = 12, half = 120, seed0 = 1 } = {}) {
  const { group, byte } = instByte(T, id);
  const slots = [];
  for (let k = 0; k < 11; k++) if (TAC.instGroupOf(T, FORM, k) === group) slots.push(k);
  const B = zero(), I = zero();
  for (let m = 0; m < n; m++) {
    const [home, away] = pairFor(teams, m), t = m % 2;
    const formations = t === 0 ? [FORM, null] : [null, FORM];
    const base = { seed: seed0 + m, home, away, halfLength_s: half, tactics: [null, null], formations };
    const ins = [null, null]; ins[t] = Array.from({ length: 11 }, (_, k) => (slots.includes(k) ? byte : 0));
    add(B, measure(T, teams, base, t, slots));
    add(I, measure(T, teams, { ...base, insts: ins }, t, slots));
  }
  const b = fin(B), i = fin(I), delta = {};
  for (const k in b) delta[k] = i[k] - b[k];
  const [metric, sign] = EXPECT[id] ?? [null, 0];
  return { id, slots, base: b, inst: i, delta, metric, sign, ok: metric ? Math.sign(delta[metric]) === sign : null };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const a = process.argv.slice(2), get = (k, d) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : d; };
  const { T, teams } = loadAll();
  const ids = get('only', null)?.split(',') ?? Object.keys(EXPECT);
  const o = { n: +get('n', 12), half: +get('half', 120), seed0: +get('seed0', 1) };
  const rows = [];
  for (const id of ids) {
    const r = probe(T, teams, id, o);
    rows.push(r);
    if (!a.includes('--json')) {
      const f = (x) => x.toFixed(2);
      console.log(`${id.padEnd(12)} ${r.metric.padEnd(8)} base ${f(r.base[r.metric]).padStart(6)} → ${f(r.inst[r.metric]).padStart(6)}  Δ ${(r.delta[r.metric] >= 0 ? '+' : '') + f(r.delta[r.metric])}  ${r.ok ? 'OK' : 'WRONG WAY'}` +
        `   [depthIn ${f(r.delta.depthIn)} relIn ${f(r.delta.relIn)} depthOut ${f(r.delta.depthOut)} behind ${f(r.delta.behind)} wide ${f(r.delta.wide)} fwdRun ${f(r.delta.fwdRun)} ahead ${f(r.delta.ahead)} ballOut ${f(r.delta.ballOut)} markOut ${f(r.delta.markOut)} close ${f(r.delta.closeOut)} tight ${f(r.delta.tightOut)} recv ${f(r.delta.recv)}]`);
    }
  }
  if (a.includes('--json')) console.log(JSON.stringify(rows, null, 1));
  else console.log(`${rows.filter((r) => r.ok).length}/${rows.length} in the expected direction (n=${o.n}, half ${o.half} s)`);
}
