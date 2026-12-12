#!/usr/bin/env node
// keeper-dive-probe.mjs — KEEPER-DIVE round (owner: "the keeper sometimes dives in a poor
// direction; diving parallel to the goal line is often better than diving at the ball; he
// should dive to where the ball will reach the goal"). Headless, the real sim (Node).
//
//   node tools/qa/keeper-dive-probe.mjs [--n 600] [--seed 1] [--json FILE] [--quiet]
//                                       [--set gameplay.keeper.x=y ...] [--difficulty normal] [--keeping k (all shots)]
//                                       [--straight] (U11: only low shots straight at the keeper, buildStraight)
//
// Fires n deterministic shots (distance 8–30 m, any angle, 20–34 m/s, height 0.1–2.3 m at the
// line, half of them curled with spin ±1, 15 % aimed wide / over) at the CPU keeper of team 1
// (keeping drawn from 4/6/8/10). Each shot's launch velocity is solved through the real ball
// physics so it crosses the goal line at the drawn spot. Every case runs twice from the same
// state: with the keeper, and with the keeper sent off (the ball's own path: on target or not,
// where it crosses the keeper's depth line and the goal line, when, how high).
//
// Per case: dive yes/no, dive angle to the goal line (0 = parallel), lateral direction right or
// wrong vs the crossing point, lateral miss (keeper x − ball x when the ball reaches his depth
// line), outcome. "Reachable" = the crossing on his depth line is within his standing reach,
// or within diving reach + diveSpeed × min(time left after the nominal reaction, diveTime) and
// no higher than the diving catch height. "Missed reachable" = reachable, on target, conceded,
// and the keeper never got within his diving reach of the ball (position / direction failure,
// not a fingertip roll).
// Prints a summary (and writes --json rows); exit code 0.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
const { loadAll } = await imp('tools/qa/fun.mjs');
const { createMatch, NUM_PLAYERS, makeBall } = await imp('src/game/state.js');
const { createSim } = await imp('src/game/sim.js');
const { kick } = await imp('src/game/actions.js');
const { matchSetup } = await imp('src/game/teams.js');
const { stepBall } = await imp('src/engine/physics/ball.js');
const PITCH = await imp('src/game/pitch.js');

const GK = 11, KICKER = 9;   // team 1's keeper defends y = 0 in half 1; team 0's #9 shoots

function parseArgs(argv) {
  const a = { n: 600, seed: 1, json: null, quiet: false, set: [], difficulty: 'normal', keeping: 0, straight: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], v = argv[i + 1];
    if (k === '--n') { a.n = +v; i++; } else if (k === '--seed') { a.seed = +v; i++; }
    else if (k === '--json') { a.json = v; i++; } else if (k === '--quiet') a.quiet = true; else if (k === '--straight') a.straight = true;
    else if (k === '--set') { a.set.push(v); i++; } else if (k === '--keeping') { a.keeping = +v; i++; } else if (k === '--difficulty') { a.difficulty = v; i++; }
  }
  return a;
}

/** Small LCG (tooling only) → [0, 1). */
function lcg(seed) { let s = (seed >>> 0) || 1; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }

/** Deterministic shot list. */
export function buildShots(n, seed = 1) {
  const r = lcg(seed * 7919 + 13), { CX } = PITCH, hw = PITCH.GOAL.halfWidth, out = [];
  for (let k = 0; k < n; k++) {
    const d = 8 + 22 * r();
    const sxMax = Math.min(d * 0.9, 20), sx = (r() * 2 - 1) * sxMax;
    const rz = r();
    let tx = (r() * 2 - 1) * (hw - 0.35), tz = 0.1 + 2.2 * rz * rz, kind = 'on';
    const w = r();
    if (w < 0.1) { kind = 'wide'; tx = (r() < 0.5 ? -1 : 1) * (hw + 0.5 + 3 * r()); tz = 0.2 + 1.5 * r(); }
    else if (w < 0.15) { kind = 'over'; tz = 2.9 + 1.5 * r(); }
    const v = 20 + 14 * r();
    const spin = r() < 0.5 ? 0 : (r() * 2 - 1);
    const keeping = [4, 6, 8, 10][Math.floor(r() * 4)];
    out.push({ id: k, kind, from: [CX + sx, d], to: [CX + tx, 0, tz], v, spin, keeping });
  }
  return out;
}

/**
 * U11 (owner: "improve his ability to stop ground balls that come straight at him"): n low shots
 * aimed at the keeper's body. Each case is aimed (after the keeper has taken his spot, setupShot)
 * along the line shooter → keeper + off (|off| ≤ offMax_m, sideways at his depth), crossing the goal
 * line at 0.05–0.5 m (ground / skimming), 14–34 m/s, from 8–30 m at any angle. `aim` is filled in
 * by aimStraight (needs T, teams: the keeper's spot).
 */
export function buildStraight(n, seed = 1, offMax_m = 0.9) {
  const r = lcg(seed * 104729 + 7), { CX } = PITCH, out = [];
  for (let k = 0; k < n; k++) {
    const d = 8 + 22 * r(), sxMax = Math.min(d * 0.9, 16), sx = (r() * 2 - 1) * sxMax;
    const off = (r() * 2 - 1) * offMax_m, tz = 0.05 + 0.45 * r() * r(), v = 14 + 20 * r();
    const keeping = [4, 6, 8, 10][Math.floor(r() * 4)];
    out.push({ id: 5000 + k, kind: 'straight', from: [CX + sx, d], to: [CX, 0, tz], off, v, spin: 0, keeping });
  }
  return out;
}

/** Aim a buildStraight case: the goal-line point on the line shooter → (keeper + off·side-normal at his depth). */
export function aimStraight(T, teams, c) {
  const { st } = setupShot(T, teams, c, true), gk = st.players[GK];
  const sx = c.from[0], sy = c.from[1], dx = gk.x - sx, dy = gk.y - sy, l = Math.hypot(dx, dy);
  const px = gk.x + (-dy / l) * c.off, py = gk.y + (dx / l) * c.off;   // sideways of the line at his spot
  const f = sy / (sy - py);
  c.to = [sx + (px - sx) * f, 0, c.to[2]];
  c.gk = [gk.x, gk.y];
  return c;
}

/** Launch velocity (vx, vy, vz) with horizontal speed c.v and spin c.spin that crosses y = 0 at (to.x, to.z), solved on the real ball physics. */
export function solveLaunch(BP, c) {
  const b = makeBall();
  let ax = c.to[0], ang = 0, vz = 2;
  for (let it = 0; it < 30; it++) {
    ang = Math.atan2(c.to[1] - c.from[1], ax - c.from[0]);
    b.x = c.from[0]; b.y = c.from[1]; b.z = 0; b.vx = Math.cos(ang) * c.v; b.vy = Math.sin(ang) * c.v; b.vz = vz; b.spin = c.spin;
    let t = 0, px = b.x, pz = b.z, py = b.y;
    while (b.y > 0 && t < 4) { px = b.x; py = b.y; pz = b.z; stepBall(b, BP); t += BP.dt; }
    const f = py / Math.max(1e-9, py - b.y), x = px + (b.x - px) * f, z = pz + (b.z - pz) * f;
    const ex = c.to[0] - x, ez = c.to[2] - z;
    if (Math.abs(ex) < 0.02 && Math.abs(ez) < 0.02) break;
    ax += ex * 0.9;
    vz += ez / Math.max(0.2, t) * 0.9;
    if (vz < 0) vz = 0;
  }
  return [Math.cos(ang) * c.v, Math.sin(ang) * c.v, vz];
}

export function setupShot(T, teams, c, keeper) {
  const st = createMatch(matchSetup(teams, { seed: 77 + c.id, home: 'ENG', away: 'GER', halfLength_s: 600, humans: [{ team: 0 }, null] }));
  const sim = createSim(T);
  sim.step(st, [null, null]);
  st.phase = 'play'; st.phaseT = 0; st.restart = null;
  const { CX, CY } = PITCH;
  for (let i = 0; i < NUM_PLAYERS; i++) {
    const p = st.players[i];
    p.vx = 0; p.vy = 0; p.act = 'idle'; p.actT = 0;
    p.x = 4 + (i % 11) * 2; p.y = CY + 25 + (i < 11 ? 0 : 3);
  }
  const k = st.players[KICKER];
  k.x = c.from[0]; k.y = c.from[1] + 0.5; k.face = Math.atan2(c.to[1] - c.from[1], c.to[0] - c.from[0]);
  const gk = st.players[GK];
  gk.x = CX; gk.y = 2; gk.face = Math.PI / 2; gk.attr.keeping = c.keeping;
  if (!keeper) { gk.sentOff = true; gk.x = -40; gk.y = -40; }
  const old = st.ctrlOf[0]; if (old >= 0) st.players[old].ctrl = -1;
  st.ctrlOf[0] = KICKER; k.ctrl = 0;
  const b = st.ball;
  b.owner = KICKER; b.flags = 0; b.x = c.from[0]; b.y = c.from[1]; b.z = 0; b.vx = b.vy = b.vz = 0; b.spin = 0;
  st.aux.kickId = -1; st.aux.noOwnT = 0; st.aux.passTo = -1;
  // 1.2 s for the keeper to take up his spot while the shooter holds the ball
  for (let t = 0; t < 72; t++) { sim.step(st, [null, null]); b.owner = KICKER; b.x = c.from[0]; b.y = c.from[1]; k.x = c.from[0]; k.y = c.from[1] + 0.5; k.vx = 0; k.vy = 0; }
  return { st, sim };
}

export function runShot(T, teams, c, keeper, vel, yLine0 = null) {
  const { st, sim } = setupShot(T, teams, c, keeper);
  const b = st.ball, gk = st.players[GK];
  b.x = c.from[0]; b.y = c.from[1];
  kick(sim, st, KICKER, vel[0], vel[1], vel[2], 'shot', 1);
  b.vx = vel[0]; b.vy = vel[1]; b.vz = vel[2]; b.spin = c.spin; b.at.t = 1e9;   // exact solved launch, no aftertouch
  st.players[KICKER].ctrl = -1; st.ctrlOf[0] = -1;
  const r = { gk0: [gk.x, gk.y], dive: null, outcome: 'loose', lineX: null, lineZ: null, lineT: null, goalX: null, goalZ: null, goalT: null, missAtLine: null, minD: 1e9 };
  const yLine = yLine0 ?? gk.y;
  let prevAct = gk.act;
  for (let t = 0; t < 180; t++) {
    const bx0 = b.x, by0 = b.y, bz0 = b.z, gx0 = gk.x;
    const evs = sim.step(st, [null, null]);
    if (keeper && process.env.KP_TRACE) console.error(`t${t + 1} gk ${gk.x.toFixed(2)},${gk.y.toFixed(2)} ${gk.act} dir${(gk.actDir * 57.3).toFixed(0)} v${Math.hypot(gk.vx, gk.vy).toFixed(1)} | ball ${b.x.toFixed(2)},${b.y.toFixed(2)},${b.z.toFixed(2)} v${Math.hypot(b.vx, b.vy).toFixed(1)} | ${evs.map((e) => e.kind).join(',')}`);
    if (keeper && gk.act === 'dive' && prevAct !== 'dive') r.dive = { t: (t + 1) / 60, dir: gk.actDir, x: gx0, y: gk.y, bx: bx0, by: by0, bz: bz0 };
    prevAct = gk.act;
    if (keeper && b.z < 2.0) { const d = Math.hypot(b.x - gk.x, b.y - gk.y); if (d < r.minD) r.minD = d; }
    const t1 = (t + 1) / 60;
    if (by0 > yLine && b.y <= yLine && r.lineX == null) {
      const f = (by0 - yLine) / (by0 - b.y);
      r.lineX = bx0 + (b.x - bx0) * f; r.lineZ = bz0 + (b.z - bz0) * f; r.lineT = t1;
      if (keeper) r.missAtLine = Math.abs(gk.x - r.lineX);
    }
    if (by0 > 0 && b.y <= 0 && r.goalX == null) { const f = by0 / (by0 - b.y); r.goalX = bx0 + (b.x - bx0) * f; r.goalZ = bz0 + (b.z - bz0) * f; r.goalT = t1; }
    for (const e of evs) {
      if (e.kind === 'goal') r.outcome = 'goal';
      else if (e.kind === 'save' && r.outcome === 'loose') r.outcome = e.catch ? 'catch' : 'parry';
      else if (e.kind === 'out' && r.outcome === 'loose') { r.outcome = 'out'; if (r.goalX == null) { r.goalX = b.x; r.goalZ = b.z; r.goalT = t1; } }
    }
    if (r.outcome === 'goal' || r.outcome === 'out' || r.outcome === 'catch') break;
    if (r.outcome === 'parry' && t > 100) break;
    if (b.owner === GK && r.outcome === 'loose') { r.outcome = 'gathered'; break; }
  }
  if (r.outcome === 'parry') r.outcome = 'save';
  return r;
}

export function analyse(T, c, w, n) {
  const K = T.gameplay.keeper, lv = T.ai.level;
  const attrR = K.reachAttrBase + K.reachAttrPerPoint * c.keeping;
  const Rs = K.bodyReach_m * attrR, Rd = (K.bodyReach_m + (K.diveBodyExtra_m ?? 0.2)) * attrR;
  const vDive = K.diveSpeed_mps * (K.diveAttrBase + K.diveAttrPerPoint * c.keeping);
  const react = lv.keeperReaction_s * (1.3 - 0.06 * c.keeping) * K.reactionMul;
  const onTarget = n.outcome === 'goal';
  const lx = n.lineX ?? n.goalX, lz = n.lineZ ?? n.goalZ, lt = n.lineT ?? n.goalT;
  const dx = lx != null ? Math.abs(lx - w.gk0[0]) : 99;
  const tAvail = lt != null ? Math.max(0, lt - react) : 0;
  const standReach = dx <= Rs && lz != null && lz <= K.jumpCatchZ_m - 0.6;
  const diveReach = dx <= Rd + vDive * Math.min(tAvail, K.diveTime_s) && lz != null && lz <= 1.9;
  const reachable = onTarget && (standReach || diveReach);
  const row = { id: c.id, kind: c.kind, d: +c.from[1].toFixed(1), sx: +(c.from[0] - PITCH.CX).toFixed(1), v: +c.v.toFixed(1), spin: +c.spin.toFixed(2), keeping: c.keeping,
    onTarget, reachable, outcome: w.outcome, conceded: w.outcome === 'goal', dived: !!w.dive, lineDx: +dx.toFixed(2), lineZ: lz != null ? +lz.toFixed(2) : null, lineT: lt,
    missAtLine: w.missAtLine != null ? +w.missAtLine.toFixed(2) : null };
  if (w.dive) {
    const a = w.dive.dir, ca = Math.cos(a), sa = Math.sin(a);
    row.diveToLine_deg = +(Math.atan2(Math.abs(sa), Math.abs(ca)) * 180 / Math.PI).toFixed(0);
    row.diveForward = sa > 0;    // toward the pitch (+y: team 1 defends y = 0)
    const need = (lx ?? w.dive.x) - w.dive.x;
    row.wrongSide = Math.abs(need) > 0.6 && Math.sign(need) !== Math.sign(ca);
  }
  row.missedReachable = reachable && row.conceded && w.minD > Rd + 0.15;
  return row;
}

export function summarize(rows) {
  const on = rows.filter((r) => r.onTarget), reach = on.filter((r) => r.reachable), unreach = on.filter((r) => !r.reachable);
  const dives = rows.filter((r) => r.dived);
  const sv = (a) => +(a.filter((r) => !r.conceded).length / Math.max(1, a.length)).toFixed(3);
  const mean = (a, k) => +(a.reduce((s, r) => s + r[k], 0) / Math.max(1, a.length)).toFixed(2);
  const corner = on.filter((r) => r.lineDx > 3.2);
  const straight = on.filter((r) => r.lineDx < 0.8);
  return {
    shots: rows.length, onTarget: on.length, saveOnTarget: sv(on), reachable: reach.length, saveReachable: sv(reach), saveUnreachable: sv(unreach),
    saveCorner: sv(corner), cornerN: corner.length, saveLow: sv(on.filter((r) => r.lineZ <= 1.9)), saveHigh: sv(on.filter((r) => r.lineZ > 1.9)), highN: on.filter((r) => r.lineZ > 1.9).length, missedReachable: reach.filter((r) => r.missedReachable).length,
    dives: dives.length, diveAngleToLine_deg: mean(dives, 'diveToLine_deg'), divesOver30deg: dives.filter((r) => r.diveToLine_deg > 30).length,
    divesForward: dives.filter((r) => r.diveForward && r.diveToLine_deg > 15).length, wrongSide: dives.filter((r) => r.wrongSide).length,
    meanMissAtLine_m: mean(on.filter((r) => r.missAtLine != null), 'missAtLine'),
    straightN: straight.length, straightDived: straight.filter((r) => r.dived).length,
    wideOverN: rows.filter((r) => !r.onTarget && r.kind !== 'on').length, wideOverDived: rows.filter((r) => !r.onTarget && r.kind !== 'on' && r.dived).length,
    byKeeping: Object.fromEntries([4, 6, 8, 10].map((k) => [k, sv(on.filter((r) => r.keeping === k))])),
  };
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const { T, teams } = loadAll({ difficulty: a.difficulty });
  for (const kv of a.set) {
    const eq = kv.indexOf('='), keys = kv.slice(0, eq).split('.');
    let o = T; for (const q of keys.slice(0, -1)) o = o[q];
    o[keys.at(-1)] = JSON.parse(kv.slice(eq + 1));
  }
  const BP = createSim(T).BP;
  const rows = [];
  for (const c of (a.straight ? buildStraight(a.n, a.seed) : buildShots(a.n, a.seed))) {
    if (a.keeping) c.keeping = a.keeping;
    if (a.straight) aimStraight(T, teams, c);
    const vel = solveLaunch(BP, c);
    const w = runShot(T, teams, c, true, vel), n = runShot(T, teams, c, false, vel, w.gk0[1]);
    rows.push(analyse(T, c, w, n));
  }
  const s = summarize(rows);
  if (a.json) { fs.mkdirSync(path.dirname(path.resolve(a.json)), { recursive: true }); fs.writeFileSync(a.json, JSON.stringify({ args: a, summary: s, rows }, null, 1)); }
  console.log(JSON.stringify(s, null, 1));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
