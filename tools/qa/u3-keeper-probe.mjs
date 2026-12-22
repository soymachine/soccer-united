#!/usr/bin/env node
// u3-keeper-probe.mjs — U3-game (owner item 7: "the keepers still dive for the ball
// strangely sometimes"). A scripted probe set run through the real sim (Node, no
// browser): shots of many placements / speeds / heights, balls going wide or over,
// slow rollers, back passes from the keeper's own defenders, crosses, square balls
// across the box. Every case is run twice from the same state: once with the CPU
// keeper, once with the keeper removed (sentOff) to learn where the ball would go
// on its own (goal = "on target").
//
//   node tools/qa/u3-keeper-probe.mjs [--out docs/tracking/rounds/U3/game/keeper-probe] [--quiet]
//                                     [--set gameplay.keeper.x=y ...] [--difficulty normal]
//
// Per case: dive yes/no (count), dive direction vs the ball, keeper outcome (goal /
// save-catch / save-parry / gathered / wide / over / still-loose) and the weird-dive
// flags:
//   wide      dived at a ball that was not going in (twin run: no goal)
//   slow      dived at a ball slower than 10 m/s at the dive (step / collect instead)
//   reachable dived although the ball's closest approach was within his standing reach, or the
//             ball was slow (< 15 m/s) and he could have walked half the gap before it arrived
//   wrongdir  dive direction more than 90° off the direction to the ball's closest approach
//   passed    dived after the ball was already level with / past him (toward the goal)
//   early     dived more than 0.6 s before the ball reached him, or with the ball > 20 m away
//   repeat    more than one dive at the same kick (a follow-up shot is a new kick)
//   own       dived at a ball last played by his own team (back pass)
//   gaveup    (U3-fix-game) backed away from a slow loose ball within 3 m of him in his box
//   roller    (U3-fix-game) conceded an on-target slow roller that came off him or that he gave up
// Writes <out>.json + <out>.md; exit code 1 if any weird dive is found.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
const { loadAll } = await imp('tools/qa/fun.mjs');
const { createMatch, clone, NUM_PLAYERS } = await imp('src/game/state.js');
const { createSim } = await imp('src/game/sim.js');
const { kick } = await imp('src/game/actions.js');
const { matchSetup } = await imp('src/game/teams.js');
const PITCH = await imp('src/game/pitch.js');

function parseArgs(argv) {
  const a = { out: 'docs/tracking/rounds/U3/game/keeper-probe', quiet: false, set: [], difficulty: 'normal' };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], v = argv[i + 1];
    if (k === '--out') { a.out = v; i++; } else if (k === '--quiet') a.quiet = true;
    else if (k === '--set') { a.set.push(v); i++; } else if (k === '--difficulty') { a.difficulty = v; i++; }
  }
  return a;
}

const TRACE = !!process.env.KP_TRACE;
const GK = 11;              // team 1's keeper defends end 0 (y = 0) in half 1
const G = 11;               // ball gravity (gameplay.ball.gravity_mps2)

/** Build the case list. Each: { id, group, kicker, from: [x, y], to: [x, y, z], v, vzOverride? } */
export function buildCases() {
  const { CX, WIDTH } = PITCH, hw = PITCH.GOAL.halfWidth, cases = [];
  let n = 0;
  const add = (group, kicker, from, to, v, extra = {}) => cases.push({ id: `${group}-${n++}`, group, kicker, from, to, v, ...extra });
  // shots on target: distance × lateral start × target across the mouth × height × speed
  for (const d of [9, 14, 20, 27]) for (const sx of [-14, 0, 12]) for (const tx of [-hw + 0.4, -1.5, 0.6, hw - 0.4]) for (const [tz, v] of [[0.2, 19], [1.0, 26], [1.9, 31]]) {
    if (Math.abs(sx) > d) continue;
    add('shot', 9, [CX + sx, d], [CX + tx, 0, tz], v);
  }
  // wide / over: 0.8–4 m outside a post, or over the bar
  for (const d of [12, 20, 28]) for (const sx of [-10, 0, 10]) for (const off of [0.8, 1.8, 3.5]) for (const side of [-1, 1]) add('wide', 9, [CX + sx, d], [CX + side * (hw + off), 0, 0.6], 24);
  for (const d of [14, 24]) for (const sx of [-6, 6]) add('over', 9, [CX + sx, d], [CX + sx * 0.2, 0, 3.4], 26);
  // slow rollers on target
  for (const d of [12, 18, 25]) for (const sx of [-8, 0, 8]) for (const v of [7, 10, 13]) add('roller', 9, [CX + sx, d], [CX + sx * 0.15, 0, 0], v, { ground: true });
  // back passes from a team-mate (team 1 defender 13) toward his keeper
  for (const d of [18, 26, 34]) for (const sx of [-12, 0, 12]) for (const v of [11, 15, 19]) add('backpass', 13, [CX + sx, d], [CX + sx * 0.1 + 1.5, 4, 0], v, { ground: true });
  // crosses from the wings into the box (penalty spot, far post) — lofted
  for (const side of [-1, 1]) for (const tgt of [[0, 11], [-6 * side, 5], [6 * side, 7]]) add('cross', 7, [CX + side * (WIDTH / 2 - 4), 14], [CX + tgt[0], tgt[1], 1.6], 20, { loft: 8 });
  // square balls across the box (not toward the goal)
  for (const y of [7, 12, 16]) for (const side of [-1, 1]) add('square', 7, [CX + side * 18, y], [CX - side * 18, y + 1, 0], 17, { ground: true });
  return cases;
}

/** Velocity that takes the ball from `from` to `to` (height to[2] at to's x/y) at horizontal speed v. */
function aimVel(c) {
  const dx = c.to[0] - c.from[0], dy = c.to[1] - c.from[1], d = Math.hypot(dx, dy);
  const vx = (dx / d) * c.v, vy = (dy / d) * c.v;
  if (c.ground) return [vx, vy, 0];
  if (c.loft) return [vx, vy, c.loft];
  const t = (d / c.v) * 1.04;                       // ~4 % drag slack
  return [vx, vy, Math.max(0, (c.to[2] + 0.5 * G * t * t) / t)];
}

function setup(T, teams, c, keeper) {
  const st = createMatch(matchSetup(teams, { seed: 77, home: 'ENG', away: 'GER', halfLength_s: 600, humans: [{ team: 0 }, { team: 1 }] }));
  const sim = createSim(T);
  sim.step(st, [null, null]);                        // initMatch (kick-off layout)
  st.phase = 'play'; st.phaseT = 0; st.restart = null;
  const { CX, CY } = PITCH;
  // everyone else well away from the action (they cannot reach it within the probe window)
  for (let i = 0; i < NUM_PLAYERS; i++) {
    const p = st.players[i];
    p.vx = 0; p.vy = 0; p.act = 'idle'; p.actT = 0;
    p.x = 4 + (i % 11) * 2; p.y = CY + 25 + (i < 11 ? 0 : 3);
  }
  const k = st.players[c.kicker];
  k.x = c.from[0] - 0.4 * Math.sign(c.to[0] - c.from[0] || 1) * 0; k.y = c.from[1] + 0.5; k.face = Math.atan2(c.to[1] - c.from[1], c.to[0] - c.from[0]);
  const gk = st.players[GK];
  gk.x = CX; gk.y = 2; gk.face = Math.PI / 2;
  if (!keeper) { gk.sentOff = true; gk.x = -40; gk.y = -40; }
  // the kicker is the human slot of his team (neutral input: he stands still), holding the ball
  const s = k.team;
  const old = st.ctrlOf[s]; if (old >= 0) st.players[old].ctrl = -1;
  st.ctrlOf[s] = c.kicker; k.ctrl = s;
  const o = st.ctrlOf[1 - s]; if (o >= 0) { st.players[o].ctrl = -1; st.ctrlOf[1 - s] = -1; }
  const b = st.ball;
  b.owner = c.kicker; b.flags = 0; b.x = c.from[0]; b.y = c.from[1]; b.z = 0; b.vx = b.vy = b.vz = 0; b.spin = 0;
  st.aux.kickId = -1; st.aux.noOwnT = 0; st.aux.passTo = -1;
  // let the keeper take up his position for 1 s while the kicker holds the ball
  for (let t = 0; t < 60; t++) { sim.step(st, [null, null]); b.owner = c.kicker; b.x = c.from[0]; b.y = c.from[1]; k.x = c.from[0]; k.y = c.from[1] + 0.5; k.vx = 0; k.vy = 0; }
  return { st, sim };
}

/** Run one case; returns the trace summary. */
export function runCase(T, teams, c, keeper) {
  const { st, sim } = setup(T, teams, c, keeper);
  const b = st.ball, gk = st.players[GK];
  b.x = c.from[0]; b.y = c.from[1];
  const [vx, vy, vz] = aimVel(c);
  kick(sim, st, c.kicker, vx, vy, vz, c.group === 'shot' || c.group === 'wide' || c.group === 'over' || c.group === 'roller' ? 'shot' : 'pass', 1);
  st.players[c.kicker].ctrl = -1; st.ctrlOf[st.players[c.kicker].team] = -1;   // no human after the kick
  const r = { dives: [], outcome: 'loose', minOff: 1e9, crossX: null, crossZ: null, keeping: gk.attr.keeping, touched: false, gaveUp: 0 };
  let prevAct = gk.act;
  for (let t = 0; t < 150; t++) {
    // ball and keeper BEFORE the step (the keeper decides on these; the dive moves him in the same tick)
    const bx0 = b.x, by0 = b.y, bz0 = b.z, bvx = b.vx, bvy = b.vy, sp = Math.hypot(b.vx, b.vy), gx = gk.x, gy = gk.y, lt = b.lastTeam, kick0 = st.tick - Math.round(st.aux.kickT * 60);
    const evs = sim.step(st, [null, null]);
    if (TRACE) console.error(`t${t} gk ${gk.x.toFixed(2)},${gk.y.toFixed(2)} ${gk.act} v${Math.hypot(gk.vx, gk.vy).toFixed(1)} | ball ${b.x.toFixed(2)},${b.y.toFixed(2)},${b.z.toFixed(2)} v${Math.hypot(b.vx, b.vy).toFixed(1)} own${b.owner} lt${b.lastTouch} no${st.aux.noOwnId}:${st.aux.noOwnT.toFixed(2)} sh${st.aux.shot} | ${evs.map((e) => e.kind).join(',')}`);
    if (keeper && gk.act === 'dive' && prevAct !== 'dive') {
      // ball closest approach to the keeper along its path (ground projection)
      const ux = bvx / (sp || 1), uy = bvy / (sp || 1);
      const s = (gx - bx0) * ux + (gy - by0) * uy;
      const cx = bx0 + ux * s, cy = by0 + uy * s;
      const tArr = s / Math.max(sp, 0.1);
      const dirBall = Math.atan2(cy - gy, cx - gx);
      let dA = Math.abs(gk.actDir - dirBall); if (dA > Math.PI) dA = 2 * Math.PI - dA;
      r.dives.push({ tick: t, kick: kick0, ballV: +sp.toFixed(1), ballD: +Math.hypot(bx0 - gx, by0 - gy).toFixed(1), off: +Math.hypot(cx - gx, cy - gy).toFixed(2), tArr: +tArr.toFixed(2),
        passed: s < -0.3, dirErr_deg: +(dA * 180 / Math.PI).toFixed(0), dir_deg: +(gk.actDir * 180 / Math.PI).toFixed(0), lastTeam: lt });
    }
    prevAct = gk.act;
    // U3-fix-game: did he touch it, and did he ever back away from a slow loose ball in his box?
    if (b.lastTouch === GK) r.touched = true;
    if (keeper && b.owner < 0 && b.z < 0.5 && Math.hypot(b.vx, b.vy) < 8 && PITCH.objInPenaltyBox(b, 0) && gk.act !== 'dive' && gk.act !== 'down') {
      const dx = b.x - gk.x, dy = b.y - gk.y, d = Math.hypot(dx, dy);
      if (d < 3 && (gk.vx * dx + gk.vy * dy) / Math.max(d, 1e-6) < -1) r.gaveUp = (r.gaveUp ?? 0) + 1;
    }
    for (const e of evs) {
      if (e.kind === 'goal') r.outcome = 'goal';
      else if (e.kind === 'save') r.outcome = e.catch ? 'catch' : 'parry';
      else if (e.kind === 'out') r.outcome = e.type === 'corner' ? 'corner' : 'out';
    }
    if (by0 > 0 && b.y <= 0 && r.crossX == null) { const f = by0 / (by0 - b.y); r.crossX = +(bx0 + (b.x - bx0) * f).toFixed(2); r.crossZ = +(bz0 + (b.z - bz0) * f).toFixed(2); }
    if (r.outcome !== 'loose' && r.outcome !== 'parry') break;
    if (b.owner === GK && r.outcome === 'loose') { r.outcome = 'gathered'; break; }
    if (b.owner >= 0 && b.owner !== GK && st.players[b.owner].team === 1 && r.outcome === 'loose') { r.outcome = 'mate'; break; }
  }
  return r;
}

export const WEIRD = ['wide', 'slow', 'reachable', 'wrongdir', 'passed', 'early', 'repeat', 'own', 'gaveup', 'roller'];

export function classify(T, c, withK, noK) {
  const K = T.gameplay.keeper, onTarget = noK.outcome === 'goal';
  const reach = K.bodyReach_m * (K.reachAttrBase + K.reachAttrPerPoint * withK.keeping);   // his standing reach (actions.keeperSaves)
  const f = {};
  if (new Set(withK.dives.map((d) => d.kick)).size < withK.dives.length) f.repeat = 1;   // two dives at the same kick (a new shot at the rebound may be dived at again)
  for (const d of withK.dives) {
    if (!onTarget) f.wide = 1;
    if (d.ballV < 10) f.slow = 1;
    // standing reach (keeping 5: × 1.0), or a slow ball (< 15 m/s) he could walk half-way across to
    const walk = K.moveSpeed_mps * Math.max(0, d.tArr - 0.1);
    if ((d.off < reach && !(K.leapZ_m > 0 && c.to[2] > K.jumpCatchZ_m - 0.6)) || (d.ballV < 15 && d.off - reach < walk * 0.5)) f.reachable = 1;   // U73: a ball over his hands is leapt at
    if (d.dirErr_deg > 90) f.wrongdir = 1;
    if (d.passed) f.passed = 1;
    if (d.tArr > 0.6 || d.ballD > 20) f.early = 1;
    if (d.lastTeam === 1) f.own = 1;
  }
  // U3-fix-game (regression critic): failures that are not dives
  //   gaveup  backed away (> 1 m/s) from a slow (< 8 m/s) loose ball within 3 m of him in his box for ≥ 3 ticks
  //   roller  conceded a slow on-target roller he had touched (it came off his body) or gave up
  if ((withK.gaveUp ?? 0) >= 3) f.gaveup = 1;
  if (c.group === 'roller' && onTarget && withK.outcome === 'goal' && (withK.touched || f.gaveup)) f.roller = 1;
  return f;
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const { T, teams } = loadAll({ difficulty: a.difficulty });
  for (const kv of a.set) {
    const eq = kv.indexOf('='), keys = kv.slice(0, eq).split('.');
    let o = T; for (const q of keys.slice(0, -1)) o = o[q];
    o[keys.at(-1)] = JSON.parse(kv.slice(eq + 1));
  }
  const cases = buildCases(), rows = [];
  const tot = { cases: 0, dives: 0, weirdCases: 0, byFlag: Object.fromEntries(WEIRD.map((k) => [k, 0])), byGroup: {} };
  for (const c of cases) {
    const withK = runCase(T, teams, c, true), noK = runCase(T, teams, c, false);
    const f = classify(T, c, withK, noK);
    const weird = Object.keys(f);
    const row = { id: c.id, group: c.group, from: c.from.map((v) => +v.toFixed(1)), to: c.to.map((v) => +v.toFixed(1)), v: c.v,
      onTarget: noK.outcome === 'goal', dives: withK.dives.length, dive: withK.dives[0] ?? null, outcome: withK.outcome, weird };
    rows.push(row);
    const g = (tot.byGroup[c.group] ??= { cases: 0, dives: 0, weird: 0, onTarget: 0, goals: 0 });
    g.cases++; g.dives += row.dives ? 1 : 0; g.weird += weird.length ? 1 : 0; g.onTarget += row.onTarget ? 1 : 0; g.goals += row.outcome === 'goal' ? 1 : 0;
    tot.cases++; tot.dives += row.dives ? 1 : 0; if (weird.length) tot.weirdCases++;
    for (const k of weird) tot.byFlag[k]++;
    if (!a.quiet && weird.length) console.error(`${c.id} ${c.group} on=${row.onTarget} dives=${row.dives} ${JSON.stringify(row.dive)} → ${row.outcome} WEIRD ${weird.join(',')}`);
  }
  const shotsOn = rows.filter((r) => (r.group === 'shot' || r.group === 'roller') && r.onTarget);
  tot.onTargetSaveRate = +(shotsOn.filter((r) => r.outcome !== 'goal').length / Math.max(1, shotsOn.length)).toFixed(3);
  const out = path.resolve(ROOT, a.out);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out + '.json', JSON.stringify({ args: a, summary: tot, rows }, null, 1));
  const L = [`# Keeper probe (U3-game, owner item 7)`, '', `\`node tools/qa/u3-keeper-probe.mjs ${process.argv.slice(2).join(' ')}\` — ${tot.cases} cases, ${tot.dives} with a dive, **${tot.weirdCases} weird**. On-target save rate (shots + rollers) ${tot.onTargetSaveRate}.`, '',
    '| group | cases | on target | dived | goals | weird |', '|---|---|---|---|---|---|'];
  for (const [k, g] of Object.entries(tot.byGroup)) L.push(`| ${k} | ${g.cases} | ${g.onTarget} | ${g.dives} | ${g.goals} | ${g.weird} |`);
  L.push('', '| flag | cases |', '|---|---|');
  for (const k of WEIRD) L.push(`| ${k} | ${tot.byFlag[k]} |`);
  L.push('', '## Weird cases', '', '| id | from | to | v | on target | dive (ballV, ballD, off, tArr, dirErr) | outcome | flags |', '|---|---|---|---|---|---|---|---|');
  for (const r of rows) if (r.weird.length) L.push(`| ${r.id} | ${r.from} | ${r.to} | ${r.v} | ${r.onTarget} | ${r.dive ? [r.dive.ballV, r.dive.ballD, r.dive.off, r.dive.tArr, r.dive.dirErr_deg].join(', ') : '-'} | ${r.outcome} | ${r.weird.join(', ')} |`);
  fs.writeFileSync(out + '.md', L.join('\n') + '\n');
  console.log(JSON.stringify(tot, null, 1));
  if (tot.weirdCases) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
