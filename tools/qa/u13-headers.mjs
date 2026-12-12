#!/usr/bin/env node
// u13-headers.mjs — header / diving-header / roll counts in headless AI-vs-AI matches (U13).
//
//   node tools/qa/u13-headers.mjs [--matches 12] [--seed0 1] [--half 150] [--json FILE]
//
// Uses tools/qa/fun.mjs runFunMatch (the real sim, both sides CPU, auto tactics) and counts per match:
//   header acts started ('header', U13 'divehead'), header / volley contacts (kick events of type
//   'header' / 'volley', split by the act of the kicker: standing header vs diving header), crosses
//   (kick type 'cross') and the share of crosses followed by a header / volley contact within 3 s,
//   lungeActs = 'header' acts started at > 3 m/s (the pre-U13 lunge header), crossToHeadAtk = by the crossing team;
//   goals whose last kick was a header (header goals), fouls and U13 'roll' falls.
// The probe resolves the repo it runs in from its own path, so a copy of this file in another
// checkout (e.g. a `git archive` of the previous round) measures that checkout ("before").
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { loadAll, runFunMatch, pairFor } = await import(pathToFileURL(path.join(ROOT, 'tools/qa/fun.mjs')).href);
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const N = +opt('matches', 12), SEED0 = +opt('seed0', 1), HALF = +opt('half', 150);
const { T, teams } = loadAll();
const tot = { matches: 0, goals: 0, headerActs: 0, diveActs: 0, headerHits: 0, diveHits: 0, volleys: 0, crosses: 0, crossToHead: 0,
  headerGoals: 0, diveGoals: 0, fouls: 0, rolls: 0, shots: 0, lungeActs: 0, crossToHeadAtk: 0, diveFrom: {} };
for (let k = 0; k < N; k++) {
  const [home, away] = pairFor(teams, k);
  const prevAct = new Array(22).fill('idle');
  let lastKickType = '', lastKickDive = false, crossT = -1, crossTeam = -1;
  const m = runFunMatch(T, teams, {
    seed: SEED0 + k, home, away, halfLength_s: HALF,
    onTick(st, evs) {
      for (let i = 0; i < 22; i++) {
        const a = st.players[i].act;
        if (a !== prevAct[i]) {
          if (a === 'header') { tot.headerActs++; const p = st.players[i]; if (p.vx * p.vx + p.vy * p.vy > 9) tot.lungeActs++; }
          else if (a === 'divehead') { tot.diveActs++; const key = `${lastKickType}:${st.ball.lastTeam === st.players[i].team ? 'own' : 'opp'}`; tot.diveFrom[key] = (tot.diveFrom[key] || 0) + 1; }
          else if (a === 'roll') tot.rolls++;
          prevAct[i] = a;
        }
      }
      for (const e of evs) {
        if (e.kind === 'kick') {
          lastKickType = e.type;
          const dive = st.players[e.by] && (st.players[e.by].act === 'divehead');
          lastKickDive = dive;
          if (e.type === 'header') { if (dive) tot.diveHits++; else tot.headerHits++; }
          if (e.type === 'volley') tot.volleys++;
          if ((e.type === 'header' || e.type === 'volley') && crossT >= 0 && st.tick - crossT <= 180) { tot.crossToHead++; if (e.team === crossTeam) tot.crossToHeadAtk++; crossT = -1; }
          if (e.type === 'cross') { tot.crosses++; crossT = st.tick; crossTeam = e.team; }
        } else if (e.kind === 'goal') {
          if (lastKickType === 'header') { tot.headerGoals++; if (lastKickDive) tot.diveGoals++; }
        } else if (e.kind === 'foul') tot.fouls++;
      }
    },
  });
  tot.matches++; tot.goals += m.goals; tot.shots += m.shots[0] + m.shots[1];
}
const per = (v) => +(v / tot.matches).toFixed(2);
const out = { root: ROOT, matches: tot.matches, half_s: HALF, perMatch: Object.fromEntries(Object.entries(tot).filter(([k]) => k !== 'matches' && k !== 'diveFrom').map(([k, v]) => [k, per(v)])),
  headerConnect: +((tot.headerHits + tot.diveHits) / Math.max(1, tot.headerActs + tot.diveActs)).toFixed(3),
  diveConnect: +(tot.diveHits / Math.max(1, tot.diveActs)).toFixed(3),
  crossToHeadRate: +(tot.crossToHead / Math.max(1, tot.crosses)).toFixed(3), totals: tot };
console.log(JSON.stringify(out, null, 1));
const jf = opt('json', '');
if (jf) fs.writeFileSync(jf, JSON.stringify(out, null, 1));
