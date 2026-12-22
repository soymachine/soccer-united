// U71: the roulette keyed from the owner's video: right sole, then left sole on the drawn ball; the ball stops, comes back, goes out; the sim untouched.
import './helpers/legacy-profile.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRig, createPose, fk, rotFromFrame, J } from '../src/engine/anim/skeleton.js';
import { rouletteLead, rouletteWeight } from '../src/game/view/skill-ball.js';

const rd = (f) => JSON.parse(fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'));
const clip = rd('data/anim/skill_roulette.json'), S = rd('data/tuning/gameplay.json').skill.roulette, rig = createRig(rd('data/tuning/anim.json')), RP = 0.14 * 1.3, N = clip.frames.length;
const smooth = (x) => x * x * (3 - 2 * x), at = (k) => (k + 0.5) / N, head = (x) => (360 * smooth(x) - S.drift_deg) * Math.PI / 180;
const pose = (k) => { const p = createPose(); fk(rig, rotFromFrame(clip.frames[k]), clip.frames[k].root, p); return p.P; };

test('drawn ball: joins the sim ball at both ends, comes back under him while he turns, goes out again', () => {
  assert.equal(rouletteWeight(0), 0); assert.equal(rouletteWeight(1), 0); assert.equal(rouletteWeight(0.5), 1);
  assert.ok(rouletteLead(0.17) > 0.5 && rouletteLead(0.5) < -0.2 && rouletteLead(0.83) > 0.3);
  for (let i = 0; i < 100; i++) assert.ok(Math.abs(rouletteLead((i + 1) / 100) - rouletteLead(i / 100)) < 0.08, `jump at ${i}`);
});

test('soles: the right foot is on the ball for the first drag, the left one for the second, the other foot on the grass', () => {
  const over = (k, s) => { const P = pose(k), x = at(k), L = rouletteLead(x) / RP, h = head(x), a = J[`an${s}`] * 3, t = J[`toe${s}`] * 3;
    return { d: Math.hypot((P[a] + P[t]) / 2 - L * Math.sin(h), (P[a + 1] + P[t + 1]) / 2 - L * Math.cos(h)), z: P[a + 2] }; };
  for (const [k, on, off] of [[1, 'R', 'L'], [2, 'R', null], [4, 'L', 'R'], [5, 'L', 'R']]) {
    const o = over(k, on); assert.ok(o.d < 0.9 && o.z > 1.8, `k${k} ${on} sole ${o.d.toFixed(2)} rp off, z ${o.z.toFixed(2)}`);
    if (off) assert.ok(over(k, off).z < 1.3, `k${k} ${off} planted`);
  }
});

test('the pivot foot stays on its spot of the pitch while he turns on it (k3-k6)', () => {
  const pos = [3, 4, 5, 6].map((k) => { const P = pose(k), x = at(k), h = head(x), a = J.anR * 3, tr = S.side_m / RP * ((1 - S.exit) * smooth(x) + S.exit * x * x);
    return [tr + P[a + 1] * Math.cos(h) + P[a] * Math.sin(h), P[a + 1] * Math.sin(h) - P[a] * Math.cos(h)]; });
  for (const p of pos) assert.ok(Math.hypot(p[0] - pos[0][0], p[1] - pos[0][1]) < 0.3, JSON.stringify(pos));
});
