#!/usr/bin/env node
// u17-dribble.mjs — U17/R2: CPU-vs-CPU dribbling-move metrics (D-U17-R2-4) on top of the fun runner.
//
//   node tools/qa/u17-dribble.mjs [--matches 40] [--seed0 1] [--half 150] [--difficulty normal]
//                                 [--tactics auto|equilibrado] [--jobs N] [--json FILE]
//
// Per move start (a player entering act 'skill' with kind 1..5; kind 6 = a defender biting on a stepover):
//   kept    = within win_s (1.5 s) of the start no opponent owns the ball, the ball does not go out to the
//             opponents and the mover's team commits no foul (a foul won counts as kept)
//   beat    = the mover gets level with, or the ball (his team keeping it) 1 m past, the defender he took on
//             (the nearest opponent goal-side of him within 5 m at the start), toward the goal he attacks,
//             at some tick of the window (the line of that defender is broken)
//   success = kept && beat (drag-back: kept; a move with no defender goal-side within 5 m is counted apart
//             as 'unopposed'); foulsDrawn = fouls by the other team within the window
// Prints moves per match by kind, success rate (all / by kind), bites per stepover, and the fun summary
// (goals, shots, fouls, cards) of the same matches so the effect on the game is in one place.
// U18/R3: --tactics, --jobs (child processes, same totals as serial), fouls by kind (sim.foulKind:
// slide / challenge (charge or tug) / aerial / box steal) for the whole match and for the fouls drawn
// inside a move window (by kind of foul and by kind of move); tuning A-B through SU_TUNE_PATCH (fun.mjs).
import { runFunMatch, summarize, pairFor, loadAll } from './fun.mjs';
import { attackGoalY } from '../../src/game/common.js';
import { fileURLToPath } from 'node:url';

const args = { matches: 40, seed0: 1, half: 150, difficulty: 'normal', json: null, tactics: 'auto', jobs: 1, part: null };
for (let i = 2; i < process.argv.length; i++) {
  const k = process.argv[i], v = process.argv[i + 1];
  if (k === '--matches') { args.matches = +v; i++; } else if (k === '--seed0') { args.seed0 = +v; i++; }
  else if (k === '--half') { args.half = +v; i++; } else if (k === '--difficulty') { args.difficulty = v; i++; }
  else if (k === '--json') { args.json = v; i++; } else if (k === '--tactics') { args.tactics = v; i++; }
  else if (k === '--jobs') { args.jobs = +v; i++; } else if (k === '--part') { args.part = v.split(',').map(Number); i++; }
}
const KINDS = ['none', 'cut', 'knockon', 'dragback', 'stepover', 'roulette', 'bite'];
const FOULK = ['slide', 'challenge', 'aerial', 'boxSteal'];
const WIN_S = 1.5;
const newTot = () => ({ starts: new Array(7).fill(0), ok: new Array(7).fill(0), kept: new Array(7).fill(0), unopp: 0, byDrib: {},
  fouled: new Array(7).fill(0), foulK: new Array(4).fill(0), drawnK: new Array(4).fill(0) });

function runRange(a, b) {
  const { T, teams } = loadAll({ difficulty: args.difficulty });
  const tot = newTot(), list = [];
  for (let k = a; k < b; k++) {
    const [home, away] = pairFor(teams, k);
    const prevAct = new Array(22).fill('idle');
    const open = [];                                   // { team, kind, end, lost, drib }
    const onTick = (st, evs, sim) => {
      const tick = st.tick, bl = st.ball;
      for (let i = 0; i < 22; i++) {
        const p = st.players[i];
        if (p.act === 'skill' && prevAct[i] !== 'skill') {
          const kind = p.skill & 7;
          tot.starts[kind]++;
          if (kind >= 1 && kind <= 5) {
            const sgn = attackGoalY(p.team, st.half) > p.y ? 1 : -1;
            let dj = -1, bd = 25;
            for (let k2 = (1 - p.team) * 11; k2 < (1 - p.team) * 11 + 11; k2++) {
              const q = st.players[k2], dx = q.x - p.x, dy = q.y - p.y, d2 = dx * dx + dy * dy;
              if (!q.sentOff && dy * sgn > 0 && d2 < bd) { bd = d2; dj = k2; }
            }
            if (dj < 0) { tot.unopp++; tot.starts[kind]--; }
            else open.push({ i, dj, sgn, team: p.team, kind, end: tick + Math.round(WIN_S / sim.dt), lost: false, beat: false, drib: p.attr.dribbling });
          }
        }
        prevAct[i] = p.act;
      }
      for (const e of evs) if (e.kind === 'foul') tot.foulK[sim.foulKind] = (tot.foulK[sim.foulKind] ?? 0) + 1;
      for (const m of open) {
        if (m.lost) continue;
        if (bl.owner >= 0 && st.players[bl.owner].team !== m.team) m.lost = true;
        if ((st.players[m.i].y - st.players[m.dj].y) * m.sgn >= 0 || (bl.y - st.players[m.dj].y) * m.sgn >= 1) m.beat = true;
        for (const e of evs) {
          if (e.kind === 'out' && e.team !== m.team) m.lost = true;
          if (e.kind === 'foul' && st.players[e.by].team === m.team) m.lost = true;
          if (e.kind === 'foul' && st.players[e.by].team !== m.team && !m.fouled) { m.fouled = true; tot.fouled[m.kind]++; tot.drawnK[sim.foulKind]++; }
        }
      }
      for (let j = open.length - 1; j >= 0; j--) {
        const m = open[j];
        if (tick >= m.end || m.lost) {
          const ok = !m.lost && (m.beat || m.kind === 3);   // a drag-back is an escape: kept = success
          if (!m.lost) tot.kept[m.kind]++;
          if (ok) tot.ok[m.kind]++;
          const d = (tot.byDrib[m.drib] ??= [0, 0]); d[0]++; if (ok) d[1]++;
          open.splice(j, 1);
        }
      }
    };
    const m = runFunMatch(T, teams, { seed: args.seed0 + k, home, away, halfLength_s: args.half,
      tactics: args.tactics === 'equilibrado' ? [null, null] : 'auto', difficulty: args.difficulty, onTick });
    list.push({ ...m, dead: m.dead, foulStop: m.foulStop });
  }
  return { tot, list };
}

function merge(parts) {
  const tot = newTot(), list = [];
  for (const p of parts) {
    for (const key of ['starts', 'ok', 'kept', 'fouled', 'foulK', 'drawnK']) p.tot[key].forEach((v, i) => { tot[key][i] += v ?? 0; });
    tot.unopp += p.tot.unopp;
    for (const [d, v] of Object.entries(p.tot.byDrib)) { const t = (tot.byDrib[d] ??= [0, 0]); t[0] += v[0]; t[1] += v[1]; }
    list.push(...p.list);
  }
  return { tot, list };
}

let res;
if (args.part) { process.stdout.write(JSON.stringify(runRange(args.part[0], args.part[1]))); process.exit(0); }
if (args.jobs > 1) {
  const { spawn } = await import('node:child_process');
  const n = args.matches, per = Math.ceil(n / args.jobs), rest = process.argv.slice(2).filter((x, i, a) => x !== '--jobs' && a[i - 1] !== '--jobs');
  const ranges = [];
  for (let a = 0; a < n; a += per) ranges.push([a, Math.min(n, a + per)]);
  const parts = await Promise.all(ranges.map(([a, b]) => new Promise((ok, ko) => {
    const ch = spawn(process.execPath, [fileURLToPath(import.meta.url), ...rest, '--part', `${a},${b}`], { stdio: ['ignore', 'pipe', 'inherit'] });
    let buf = ''; ch.stdout.on('data', (d) => { buf += d; });
    ch.on('close', (code) => (code === 0 ? ok(JSON.parse(buf)) : ko(new Error(`part ${a},${b} exit ${code}`))));
  })));
  res = merge(parts);
} else res = runRange(0, args.matches);
const { tot, list } = res;
const s = summarize(list);
const n = args.matches, moves = tot.starts.slice(1, 6).reduce((a, b) => a + b, 0), ok = tot.ok.slice(1, 6).reduce((a, b) => a + b, 0);
const out = {
  matches: n, difficulty: args.difficulty, seed0: args.seed0, tactics: args.tactics,
  movesPerMatch: +(moves / n).toFixed(2),
  byKind: Object.fromEntries(KINDS.slice(1, 6).map((nm, i) => [nm, { perMatch: +(tot.starts[i + 1] / n).toFixed(2), success: tot.starts[i + 1] ? +(tot.ok[i + 1] / tot.starts[i + 1]).toFixed(3) : null, kept: tot.starts[i + 1] ? +(tot.kept[i + 1] / tot.starts[i + 1]).toFixed(3) : null, foulsDrawn: +(tot.fouled[i + 1] / n).toFixed(2) }])),
  success: moves ? +(ok / moves).toFixed(3) : null,
  kept: moves ? +(tot.kept.slice(1, 6).reduce((a, b) => a + b, 0) / moves).toFixed(3) : null,
  unopposedPerMatch: +(tot.unopp / n).toFixed(2),
  foulsDrawnPerMatch: +(tot.fouled.reduce((a, b) => a + b, 0) / n).toFixed(2),
  foulsDrawnByKind: Object.fromEntries(FOULK.map((nm, i) => [nm, +(tot.drawnK[i] / n).toFixed(2)])),
  foulsByKind: Object.fromEntries(FOULK.map((nm, i) => [nm, +(tot.foulK[i] / n).toFixed(2)])),
  bitesPerStepover: tot.starts[4] ? +(tot.starts[6] / tot.starts[4]).toFixed(2) : null,
  successByDribbling: Object.fromEntries(Object.entries(tot.byDrib).sort((a, b) => a[0] - b[0]).map(([d, v]) => [d, `${v[1]}/${v[0]}`])),
  fun: { goals: s.goalsPerMatch ?? s.goals, shots: s.shotsPerMatch ?? s.shots, fouls: s.foulsPerMatch ?? s.fouls, yellows: s.yellowsPerMatch ?? s.yellows, reds: s.redsPerMatch ?? s.reds, pass: s.passCompletion ?? s.passComp, saveRate: s.saveRate, secondsPerShot: s.secondsPerShot },
};
console.log(JSON.stringify(out, null, 1));
if (args.json) (await import('node:fs')).writeFileSync(args.json, JSON.stringify(out, null, 1) + '\n');
