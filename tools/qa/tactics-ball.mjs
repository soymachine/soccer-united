#!/usr/bin/env node
// tactics-ball.mjs — U6 (D-U6-game-5) ball feel table: the numbers the owner asked about
// ("the ball should go a bit faster, as if it had less mass or came down faster").
//
//   node tools/qa/tactics-ball.mjs [--set gameplay.ball.gravity_mps2=11 ...] [--opts speed=1.1,gravity=1.2] [--json FILE]
//
// Pure physics (engine/physics/ball.js stepBall at 120 Hz) with the same kick scaling as
// actions.kick (speedMul; free lofted kicks vz ≥ loftVz × loftK), kick speeds from the tuning:
//   pass20   human tap pass to a mate 20 m away (kicks.pass.human v0 = v0Base + v0PerM·20): time to 20 m, speed there
//   strong30 full-power strong pass (kicks.strongPass): time to 30 m
//   shot20   full-power shot (kicks.shot, shooting 7): mean speed over 20 m, time to 20 m
//   lob      human B lob at power 0.5 (kicks.lob): hang time to the first bounce, carry
//   long     CPU long ball vz (kicks.long.vz) — aimed with the live gravity: hang time
//   punt     keeper punt (kicks.punt): hang time, carry
//   roll15   a ground ball at 15 m/s: roll distance and time to rest
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const { makeTuning, set } = await imp('src/game/tuning.js');
const { makeBallParams, kickBall, stepBall } = await imp('src/engine/physics/ball.js');

/** The ball table for tuning T and ball options o (null = defaults). */
export function ballTable(T, o = null) {
  const P = makeBallParams(T, {}, o), K = T.gameplay.kicks;
  const lerp2 = (a, t) => a[0] + (a[1] - a[0]) * t;
  const fly = (vx, vz, until) => {
    // actions.kick scaling
    let m = P.speedMul; if (vz >= P.loftVz) { vz *= P.loftK; m *= P.loftK; }
    const b = { x: 0, y: 0, z: 0, vx: vx * m, vy: 0, vz, spin: 0, at: { t: 1e9, dx: 0, dy: 0, kicker: -1, mult: 1 }, flags: 0 };
    kickBall(b, b.vx, 0, b.vz, 1, -1);
    let t = 0, bounce = -1, bx = 0;
    for (let n = 0; n < 120 * 20; n++) {
      const pz = b.z, pvz = b.vz;
      stepBall(b, P);
      t += P.dt;
      if (bounce < 0 && pvz < 0 && b.z <= 0 && pz > 0) { bounce = t; bx = b.x; }
      if (until(b, t)) break;
    }
    return { b, t, bounce, bx };
  };
  const at = (d) => (b) => b.x >= d;
  const r = {};
  const v20 = K.pass.human.v0Base_mps + K.pass.human.v0PerM * 20;
  { const f = fly(Math.min(v20, K.pass.human.v0Max_mps), 0, at(20)); r.pass20 = { kick_mps: +(v20 * P.speedMul).toFixed(1), t_s: +f.t.toFixed(2), arrive_mps: +Math.hypot(f.b.vx, f.b.vy).toFixed(1) }; }
  { const f = fly(K.strongPass.vxy_mps[1], K.strongPass.vz_mps[1], at(30)); r.strong30 = { t_s: +f.t.toFixed(2), arrive_mps: +Math.hypot(f.b.vx, f.b.vy).toFixed(1) }; }
  { const S = K.shot, v = S.vxy_mps[1] * (S.attrBase + S.attrPerPoint * 7); const f = fly(v, S.vz_mps[1], at(20)); r.shot20 = { kick_mps: +(v * P.speedMul).toFixed(1), t_s: +f.t.toFixed(3), mean_mps: +(20 / f.t).toFixed(1), z20_m: +f.b.z.toFixed(2) }; }
  { const f = fly(lerp2(K.lob.vxy_mps, 0.5), lerp2(K.lob.vz_mps, 0.5), (b, t) => t > 6); r.lob = { hang_s: +f.bounce.toFixed(2), carry_m: +f.bx.toFixed(1) }; }
  { const tL = (2 * K.long.vz_mps * P.aimVzK) / P.g; r.long = { hang_s: +tL.toFixed(2), apex_m: +((K.long.vz_mps * P.aimVzK) ** 2 / (2 * P.g)).toFixed(1) }; }
  { const f = fly(K.punt.v_mps, K.punt.vz_mps, (b, t) => t > 8); r.punt = { hang_s: +f.bounce.toFixed(2), carry_m: +f.bx.toFixed(1) }; }
  { const b = { x: 0, y: 0, z: 0, vx: 15, vy: 0, vz: 0, spin: 0, at: { t: 1e9, dx: 0, dy: 0, kicker: -1, mult: 1 }, flags: 0 };
    let t = 0; for (let n = 0; n < 120 * 30 && Math.hypot(b.vx, b.vy) > 0.05; n++) { stepBall(b, P); t += P.dt; }
    r.roll15 = { dist_m: +b.x.toFixed(1), t_s: +t.toFixed(1) }; }
  return r;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const raw = {};
  for (const n of ['render', 'gameplay', 'ai', 'camera', 'anim']) raw[n] = readJson(`data/tuning/${n}.json`);
  const T = makeTuning(raw);
  for (let i = 2; i < process.argv.length; i++) if (process.argv[i] === '--set') { const [k, v] = process.argv[++i].split('='); set(T, k, JSON.parse(v)); }
  const oi = process.argv.indexOf('--opts');
  const o = oi > 0 ? Object.fromEntries(process.argv[oi + 1].split(',').map((kv) => { const [k, v] = kv.split('='); return [k, +v]; })) : null;
  const r = ballTable(T, o);
  const ji = process.argv.indexOf('--json');
  if (ji > 0) fs.writeFileSync(process.argv[ji + 1], JSON.stringify(r, null, 1));
  console.log(JSON.stringify(r));
}
