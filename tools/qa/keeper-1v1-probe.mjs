#!/usr/bin/env node
// keeper-1v1-probe.mjs — U11 (owner: "inside the box the keeper should be more aggressive, at
// least in the six-yard box, and claim balls by coming out toward the striker"). Headless, the
// real sim (Node). Deterministic scenario grid against the CPU keeper of team 1 (defends y = 0 in
// half 1), offside off, every other player ≥ 15 m behind the play (a clean 1-v-1):
//
//   carry    CPU striker (#9 of team 0) on the ball at d m from the goal centre, angle θ, running
//            in: the carrier AI decides (dribble / shoot)
//   human    scripted human striker: dribbles at the goal (aim ± 1.5 m), shoots a low SHOOT tap at
//            the far post once within shootAt m (or when the keeper is within 3 m), shootAt 0 =
//            never shoots (walks the ball at the keeper)
//   through  ground through ball from #8 (34 m out) to a spot in the box (y 7 / 10 / 13 m,
//            x −8 / 0 / +8 m), still rolling at 4 / 5 / 6 m/s there (v0 field / 4); a scripted human #9 starting 4 or 8 m from the spot
//            (on the passer's side) races onto it and shoots as 'human' (shootAt 10 m)
//
//   node tools/qa/keeper-1v1-probe.mjs [--json FILE] [--set gameplay.keeper.x=y ...] [--difficulty normal]
//                                      [--keeping k] [--only carry|human|through] [--seeds 3]
//
// Outcome per case (first that happens within 6 s): goal; claim (the keeper has the ball in his
// hands before any shot), save (after a shot), gkFoul (foul by the keeper; pen = a penalty),
// foul (by anyone else), out (wide / over / corner), defended (a team-1 outfielder wins it),
// none (time up). Prints per-scenario rates; exit code 0.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
const { loadAll } = await imp('tools/qa/fun.mjs');
const { createMatch, NUM_PLAYERS, inputFromVector, createInput } = await imp('src/game/state.js');
const { createSim } = await imp('src/game/sim.js');
const { kick } = await imp('src/game/actions.js');
const { matchSetup } = await imp('src/game/teams.js');
const { rollV0ForArrival } = await imp('src/game/kickplan.js');
const PITCH = await imp('src/game/pitch.js');

const GK = 11, ST = 9, PASSER = 8;

function parseArgs(argv) {
  const a = { json: null, set: [], difficulty: 'normal', keeping: 0, only: null, seeds: 3 };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], v = argv[i + 1];
    if (k === '--json') { a.json = v; i++; } else if (k === '--set') { a.set.push(v); i++; }
    else if (k === '--difficulty') { a.difficulty = v; i++; } else if (k === '--keeping') { a.keeping = +v; i++; }
    else if (k === '--only') { a.only = v; i++; } else if (k === '--seeds') { a.seeds = +v; i++; }
  }
  return a;
}

/** The scenario grid. */
export function buildCases(seeds = 3) {
  const out = [];
  let id = 0;
  for (let s = 0; s < seeds; s++) {
    for (const d of [12, 16, 20, 25]) for (const th of [-40, -20, 0, 20, 40]) out.push({ id: id++, kind: 'carry', d, th, seed: s, keeping: [5, 7, 9][s % 3] });
    for (const d of [18, 24]) for (const th of [-30, 0, 30]) for (const shootAt of [6, 10, 0]) out.push({ id: id++, kind: 'human', d, th, shootAt, seed: s, keeping: [5, 7, 9][(s + 1) % 3] });
    for (const ty of [7, 10, 13]) for (const tx of [-8, 0, 8]) for (const v0 of [16, 20, 24]) for (const rd of [4, 8]) {
      out.push({ id: id++, kind: 'through', ty, tx, v0, rd, seed: s, keeping: [5, 7, 9][(s + 2) % 3] });
    }
  }
  return out;
}

/** A match with the play frozen: team 1's keeper at his spot, everybody else far from the play. */
function setup(T, teams, c) {
  const st = createMatch(matchSetup(teams, { seed: 101 + c.id * 7 + c.seed, home: 'ENG', away: 'GER', halfLength_s: 600, humans: [c.kind !== 'carry' ? { team: 0 } : null, null], offside: false }));
  const sim = createSim(T);
  sim.step(st, [null, null]);
  st.phase = 'play'; st.phaseT = 0; st.restart = null;
  const { CX } = PITCH;
  // the striker's start
  let sx, sy;
  if (c.kind === 'through') { sx = CX + c.tx * 0.8; sy = c.ty + c.rd; }
  else { const a = (c.th * Math.PI) / 180; sx = CX + Math.sin(a) * c.d; sy = Math.cos(a) * c.d; }
  for (let i = 0; i < NUM_PLAYERS; i++) {
    const p = st.players[i];
    p.vx = 0; p.vy = 0; p.act = 'idle'; p.actT = 0; p.ctrl = -1;
    // everybody 18–40 m behind the striker (the defenders a little nearer than the attackers)
    p.x = CX - 20 + (i % 11) * 4; p.y = (c.kind === 'through' ? 36 : sy) + (i < 11 ? 30 : 18) + (i % 3) * 3;
  }
  st.ctrlOf[0] = -1; st.ctrlOf[1] = -1;
  const k = st.players[ST]; k.x = sx; k.y = sy + 0.4; k.face = -Math.PI / 2;
  const gk = st.players[GK]; gk.x = CX; gk.y = 3; gk.face = Math.PI / 2;
  if (c.keeping) gk.attr.keeping = c.keeping;
  const b = st.ball;
  b.flags = 0; b.z = 0; b.vx = b.vy = b.vz = 0; b.spin = 0;
  if (c.kind === 'through') {
    const ps = st.players[PASSER];
    ps.x = CX + c.tx * 0.3; ps.y = 34; b.owner = PASSER; b.x = ps.x; b.y = ps.y - 0.5;
  } else { b.owner = ST; b.x = sx; b.y = sy; }
  if (c.kind !== 'carry') { st.ctrlOf[0] = ST; k.ctrl = 0; }
  st.aux.kickId = -1; st.aux.noOwnT = 0; st.aux.passTo = -1;
  // 1 s for the keeper to take his spot while the play is frozen
  const own = b.owner, o = st.players[own], ox = o.x, oy = o.y;
  for (let t = 0; t < 60; t++) {
    sim.step(st, [null, null]);
    o.x = ox; o.y = oy; o.vx = 0; o.vy = 0; o.act = 'idle'; b.owner = own; b.flags = 0; b.x = ox; b.y = oy - 0.5; b.z = 0; b.vx = b.vy = b.vz = 0;
    k.x = sx; k.y = sy + 0.4; k.vx = 0; k.vy = 0;
    if (c.kind !== 'carry') { st.ctrlOf[0] = ST; k.ctrl = 0; }
  }
  return { st, sim };
}

/** Run one case → { outcome, pen, shot, tClaim, gkMaxOut }. */
export function runCase(T, teams, c) {
  const { st, sim } = setup(T, teams, c);
  const b = st.ball, gk = st.players[GK], k = st.players[ST];
  const { CX } = PITCH, hw = PITCH.GOAL.halfWidth;
  if (c.kind === 'through') {
    // v0 so that the ball still rolls at c.v0 / 4 m/s at the spot (a weighted through ball)
    const dx = CX + c.tx - b.x, dy = c.ty - b.y, l = Math.hypot(dx, dy);
    const v = rollV0ForArrival(sim.BP, l, c.v0 / 4) / sim.BP.speedMul;
    kick(sim, st, PASSER, (dx / l) * v, (dy / l) * v, 0, 'pass', -1);
    st.aux.passTo = ST; b.at.t = 1e9;
    // the striker starts his run toward the spot
    const ex = CX + c.tx - k.x, ey = c.ty - k.y, el = Math.hypot(ex, ey);
    k.vx = (ex / el) * 6; k.vy = (ey / el) * 6;
  }
  const inp = [createInput(), null];
  const r = { outcome: 'none', pen: 0, shot: 0, t: 0, gkMaxOut: 0, firstTouch: null };
  let shootT = -1, aimSide = (c.kind === 'through' ? c.tx : c.th) >= 0 ? -1 : 1;
  for (let t = 0; t < 360; t++) {
    let frame = null;
    if (c.kind !== 'carry') {
      const has = b.owner === ST;
      const gd = Math.hypot(gk.x - k.x, gk.y - k.y), dg = Math.hypot(CX - k.x, k.y);
      frame = inp[0];
      if (shootT >= 0) {
        shootT++;
        inputFromVector(CX + aimSide * (hw - 1.2) - k.x, -k.y, false, false, frame, shootT < 4);
        if (shootT > 6) shootT = -2;
      } else if (has && shootT === -1 && (c.shootAt ?? 10) > 0 && (dg <= (c.shootAt ?? 10) || gd < 3)) {
        shootT = 0; inputFromVector(CX + aimSide * (hw - 1.2) - k.x, -k.y, false, false, frame, true);
      } else if (c.kind === 'through' && !has) {
        // the race: lead pursuit of the ball (aim at where it will be when he gets there, at ~9 m/s)
        let tx = b.x, ty = b.y;
        for (let it = 0; it < 3; it++) { const tt = Math.hypot(tx - k.x, ty - k.y) / 9; tx = b.x + b.vx * tt * 0.8; ty = b.y + b.vy * tt * 0.8; }
        inputFromVector(tx - k.x, ty - k.y, false, false, frame);
      } else inputFromVector(CX + (c.th > 0 ? 1.5 : c.th < 0 ? -1.5 : 0) - k.x, -k.y, false, false, frame);
      if (st.ctrlOf[0] !== ST && st.ctrlOf[0] >= 0) { st.players[st.ctrlOf[0]].ctrl = -1; st.ctrlOf[0] = ST; k.ctrl = 0; }
    }
    const evs = sim.step(st, [frame, null]);
    if (process.env.KP_TRACE) console.error(`t${t + 1} gk ${gk.x.toFixed(2)},${gk.y.toFixed(2)} ${gk.act} | st ${k.x.toFixed(2)},${k.y.toFixed(2)} ${k.act} | ball ${b.x.toFixed(2)},${b.y.toFixed(2)},${b.z.toFixed(2)} v${Math.hypot(b.vx, b.vy).toFixed(1)} o${b.owner} | ${evs.map((e) => e.kind + (e.type ? ':' + e.type : '')).join(',')}`);
    const out = gk.y; if (out > r.gkMaxOut) r.gkMaxOut = out;
    for (const e of evs) {
      if (e.kind === 'kick' && e.team === 0 && e.type !== 'pass') r.shot = 1;
      if (e.kind === 'goal') { r.outcome = e.team === 0 ? 'goal' : 'own'; }
      else if (e.kind === 'foul') { r.outcome = e.by === GK ? 'gkFoul' : 'foul'; r.pen = e.penalty ? 1 : 0; }
      else if (e.kind === 'out') r.outcome = 'out';
    }
    if (c.kind === 'through' && r.firstTouch == null && b.owner >= 0 && b.owner !== PASSER) r.firstTouch = b.owner === GK ? 'gk' : b.owner === ST ? 'st' : 'other';
    if (r.outcome !== 'none') { r.t = (t + 1) / 60; break; }
    if (b.owner === GK) { r.outcome = r.shot ? 'save' : 'claim'; r.t = (t + 1) / 60; break; }
    if (b.owner >= 12) { r.outcome = 'defended'; r.t = (t + 1) / 60; break; }
  }
  return r;
}

export function summarize(rows) {
  const by = {};
  for (const r of rows) (by[r.kind] ??= []).push(r);
  by.all = rows;
  const out = {};
  for (const [k, a] of Object.entries(by)) {
    const n = a.length, f = (o) => +(a.filter((r) => r.outcome === o).length / n).toFixed(3);
    out[k] = { n, goal: f('goal'), claim: f('claim'), save: f('save'), gkFoul: f('gkFoul'), pen: +(a.filter((r) => r.pen).length / n).toFixed(3),
      foul: f('foul'), out: f('out'), defended: f('defended'), none: f('none'), shot: +(a.filter((r) => r.shot).length / n).toFixed(3),
      gkMaxOut_m: +(a.reduce((s, r) => s + r.gkMaxOut, 0) / n).toFixed(2) };
    if (k === 'through') out[k].gkFirst = +(a.filter((r) => r.firstTouch === 'gk').length / n).toFixed(3);
  }
  return out;
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const { T, teams } = loadAll({ difficulty: a.difficulty });
  for (const kv of a.set) {
    const eq = kv.indexOf('='), keys = kv.slice(0, eq).split('.');
    let o = T; for (const q of keys.slice(0, -1)) o = o[q];
    o[keys.at(-1)] = JSON.parse(kv.slice(eq + 1));
  }
  const rows = [];
  for (const c of buildCases(a.seeds)) {
    if (a.only && c.kind !== a.only) continue;
    if (a.keeping) c.keeping = a.keeping;
    rows.push({ ...c, ...runCase(T, teams, c) });
  }
  const s = summarize(rows);
  if (a.json) { fs.mkdirSync(path.dirname(path.resolve(a.json)), { recursive: true }); fs.writeFileSync(a.json, JSON.stringify({ args: a, summary: s, rows }, null, 1)); }
  console.log(JSON.stringify(s, null, 1));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
