// U11 (owner: "several types of pitch — normal, wet, snowy… rain, wind… different weather and
// ground types; in the cup pitches and weather should be random"): match conditions
// (game/conditions.js) in the deterministic sim.
//  - per-surface ball roll distance and bounce differ as specified (through the sim's own
//    params: sim.step → syncConditions → ctx.BP);
//  - wind deflects a lofted ball deterministically, a ground ball not at all and a low drive little;
//  - normal / clear matches hash exactly as without conditions (old goldens unchanged);
//  - conditions are hashed, copied, FULL-encoded and rebuilt from a room config;
//  - cup fixtures get deterministic, plausible random conditions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData, tapeInput } from './helpers/sim-harness.mjs';
import { createSim } from '../src/game/sim.js';
import { createMatch, hashState, clone, copyInto, createInput, COND_AUX_KEYS } from '../src/game/state.js';
import { matchSetup } from '../src/game/teams.js';
import { makeBallParams, stepBall, kickBall, createContacts } from '../src/engine/physics/ball.js';
import { encodeFull, decodeFull } from '../src/net/codec.js';
import { buildMatch, PROTO } from '../src/net/room.js';
import * as C from '../src/game/conditions.js';
import { createCup, nextUserMatch } from '../src/game/cup.js';
import { CX, CY } from '../src/game/pitch.js';

const { T, teams } = loadData();

/** The sim's ball params for a match with these conditions (one sim tick syncs them). */
function simBP(cond) {
  const ctx = createSim(T);
  const st = createMatch({ seed: 3, conditions: cond });
  ctx.step(st, [null, null]);
  return { BP: ctx.BP, ctx };
}
/** Roll a ground ball from v0 m/s at (x, y) along +x until it stops; distance (m). */
function rollDist(BP, v0, x = 5, y = 20) {
  const b = { x, y, z: 0, vx: v0, vy: 0, vz: 0, spin: 0, at: { t: 1e9, dx: 0, dy: 0, kicker: -1, mult: 1 } };
  const c = createContacts(16);
  for (let i = 0; i < 120 * 30 && (b.vx > 0 || b.vy !== 0); i++) { c.n = 0; stepBall(b, BP, BP.dt, c); }
  return b.x - x;
}
/** Drop the ball from h metres; height of the first rebound apex (m). */
function bounceApex(BP, h = 3) {
  const b = { x: 20, y: 20, z: h, vx: 0, vy: 0, vz: 0, spin: 0, at: { t: 1e9, dx: 0, dy: 0, kicker: -1, mult: 1 } };
  const c = createContacts(16);
  let bounced = false, apex = 0;
  for (let i = 0; i < 120 * 6; i++) {
    c.n = 0; stepBall(b, BP, BP.dt, c);
    if (c.n) bounced = true;
    if (bounced) { if (b.z > apex) apex = b.z; if (b.vz < 0 && apex > 0) break; }
  }
  return apex;
}
/** Kick from (x0, y0) with (vx, vy, vz), fly until the first landing: [x, y] (m). */
function landing(BP, vx, vy, vz, x0 = 30, y0 = 60) {
  const b = { x: x0, y: y0, z: 0, vx: 0, vy: 0, vz: 0, spin: 0, at: { t: 1e9, dx: 0, dy: 0, kicker: -1, mult: 1 } };
  kickBall(b, vx, vy, vz, 0, -1);
  const c = createContacts(16);
  for (let i = 0; i < 120 * 8; i++) { c.n = 0; stepBall(b, BP, BP.dt, c); if (c.n || (b.z <= 0 && b.vz <= 0 && i > 2)) break; }
  return [b.x, b.y];
}

const ROLL = {}, APEX = {};
for (const s of C.SURFACES) {
  const { BP } = simBP({ surface: s, weather: 'clear' });
  ROLL[s] = rollDist(BP, 12);
  APEX[s] = bounceApex(BP);
}

test('U11 surfaces: roll distance and bounce per surface (through the sim params)', () => {
  console.log('roll 12 m/s (m):', Object.fromEntries(Object.entries(ROLL).map(([k, v]) => [k, +v.toFixed(2)])));
  console.log('bounce apex from 3 m (m):', Object.fromEntries(Object.entries(APEX).map(([k, v]) => [k, +v.toFixed(3)])));
  // wet: the ball skids further, lower bounce
  assert.ok(ROLL.wet > ROLL.normal * 1.25, `wet roll ${ROLL.wet} vs ${ROLL.normal}`);
  assert.ok(APEX.wet < APEX.normal * 0.8, 'wet bounces lower');
  // snow: slows much faster, low bounce
  assert.ok(ROLL.snow < ROLL.normal * 0.7, `snow roll ${ROLL.snow}`);
  assert.ok(APEX.snow < APEX.normal * 0.6, 'snow bounces low');
  // dry / hard: rolls faster, bounces higher
  assert.ok(ROLL.hard > ROLL.normal * 1.1, `dry roll ${ROLL.hard}`);
  assert.ok(APEX.hard > APEX.normal * 1.3, 'dry bounces higher');
  // muddy: slow, dead bounce; the mud patches stop the ball sooner still
  assert.ok(ROLL.muddy < ROLL.normal * 0.75 && APEX.muddy < APEX.normal * 0.5);
  const { BP } = simBP({ surface: 'muddy' });
  const inMud = rollDist(BP, 12, CX - 4, CY), outMud = rollDist(BP, 12, 3, CY - 25);
  console.log(`muddy: roll in the centre patch ${inMud.toFixed(2)} m, outside ${outMud.toFixed(2)} m`);
  assert.ok(inMud < outMud * 0.75, 'the centre mud patch stops the ball');
});

test('U11 surfaces: player grip (mover params) on wet / snow / mud', () => {
  const run = (cond) => {
    const ctx = createSim(T), st = createMatch({ seed: 3, conditions: cond });
    ctx.step(st, [null, null]);
    return { top: ctx.MP[5].topSpeed, accel: ctx.MP[5].accel };
  };
  const n = run(null), w = run({ surface: 'wet' }), s = run({ surface: 'snow' }), m = run({ surface: 'muddy' });
  assert.ok(w.accel < n.accel && s.accel < w.accel && m.accel < n.accel);
  assert.ok(s.top < n.top && m.top < n.top);
  assert.equal(run({ surface: 'hard' }).accel, n.accel);
});

test('U11 wind: lofted ball drifts deterministically, ground ball unaffected, low drive little', () => {
  const calm = simBP(null).BP;
  // a 16 m/s eastward gale (level 3, dir 0 = +x) blowing across a ball kicked down the pitch (+y)
  const windy = simBP({ surface: 'normal', weather: 'wind', windDir: 0, windStr: 3 }).BP;
  assert.equal(windy.windX, C.WIND_LEVELS[3]); assert.equal(windy.windY, 0);
  const lobC = landing(calm, 0, 14, 12), lobW = landing(windy, 0, 14, 12);
  const driveC = landing(calm, 0, 26, 2.5), driveW = landing(windy, 0, 26, 2.5);
  const lobDx = lobW[0] - lobC[0], driveDx = driveW[0] - driveC[0];
  console.log(`wind level 3 across: lofted pass drifts ${lobDx.toFixed(2)} m, low drive ${driveDx.toFixed(2)} m`);
  assert.ok(lobDx > 2.5, `lofted drift ${lobDx}`);
  assert.ok(driveDx < lobDx * 0.15, `drive drift ${driveDx}`);
  // ground ball: no drift at all
  const g0 = { x: 30, y: 60, z: 0, vx: 0, vy: 14, vz: 0, spin: 0, at: { t: 1e9, dx: 0, dy: 0, kicker: -1, mult: 1 } };
  const g1 = { ...g0, at: { ...g0.at } }, c = createContacts(16);
  for (let i = 0; i < 240; i++) { c.n = 0; stepBall(g0, calm, calm.dt, c); c.n = 0; stepBall(g1, windy, windy.dt, c); }
  assert.equal(g1.x, g0.x); assert.equal(g1.y, g0.y);
  // headwind / tailwind: a lofted ball into a level-3 headwind falls short
  const head = simBP({ weather: 'wind', windDir: 12, windStr: 3 }).BP;   // dir 12 = −y (N)
  const lobH = landing(head, 0, 14, 12);
  assert.ok(lobH[1] < lobC[1] - 2, 'headwind shortens the lob');
  // deterministic: same inputs → bit-identical landing
  assert.deepEqual(landing(windy, 0, 14, 12), lobW);
});

test('U11 normal / clear: hash identical to a match without conditions; conditions are hashed', () => {
  const base = createMatch({ seed: 9 }), norm = createMatch({ seed: 9, conditions: { surface: 'normal', weather: 'clear', windStr: 0 } });
  assert.equal(hashState(norm), hashState(base));
  for (const k of COND_AUX_KEYS) assert.equal(norm.aux[k], 0);
  const wet = createMatch({ seed: 9, conditions: { surface: 'wet', weather: 'rain' } });
  const cloudy = createMatch({ seed: 9, conditions: { weather: 'overcast' } });
  assert.notEqual(hashState(wet), hashState(base));
  assert.notEqual(hashState(cloudy), hashState(base), 'weather alone is hashed');
  // a whole simulated half-minute on the default pitch: same hash with or without the (default) key
  const { T: T2 } = loadData();
  const run = (cond) => {
    const s = matchSetup(teams, { home: 'ENG', away: 'FRA', seed: 11, humans: [null, null], halfLength_s: 60 });
    if (cond) s.conditions = cond;
    const st = createMatch(s), ctx = createSim(T2);
    for (let i = 0; i < 1800; i++) ctx.step(st, [null, null]);
    return hashState(st) >>> 0;
  };
  const h0 = run(null);
  assert.equal(run({ surface: 'normal', weather: 'clear' }), h0);
  const hw = run({ surface: 'wet', weather: 'rain', windDir: 3, windStr: 1 });
  assert.notEqual(hw, h0, 'a wet, windy match plays differently');
  assert.equal(run({ surface: 'wet', weather: 'rain', windDir: 3, windStr: 1 }), hw, 'and deterministically');
  console.log(`1800-tick ENG-FRA seed 11: default ${h0}, wet+rain+breeze ${hw}`);
});

test('U11 conditions: copy, clone, FULL keyframe round trip, room config', () => {
  const cond = { surface: 'snow', weather: 'snow', windDir: 5, windStr: 2 };
  const st = createMatch({ seed: 4, conditions: cond });
  const w = C.windVector(5, 2);
  assert.deepEqual([st.aux.surf, st.aux.wthr, st.aux.windX, st.aux.windY], [2, 4, w[0], w[1]]);
  assert.equal(hashState(clone(st)), hashState(st));
  const d = createMatch({ seed: 4 }); copyInto(d, st);
  assert.equal(hashState(d), hashState(st));
  const back = decodeFull(encodeFull(st), createMatch({ seed: 4 }));
  assert.equal(hashState(back), hashState(st));
  // the FULL keyframe of a default match is unchanged in size (no conditions tail) and decodes to 0s
  const plain = createMatch({ seed: 4 });
  const into = decodeFull(encodeFull(plain), clone(st));
  for (const k of COND_AUX_KEYS) assert.equal(into.aux[k], 0);
  assert.equal(encodeFull(st).length - encodeFull(plain).length, 1 + 8 * COND_AUX_KEYS.length);
  // room: the host's config builds the same match on both sides (PROTO 5: + config.cond)
  assert.ok(PROTO >= 5);
  const config = { home: 'GER', away: 'ITA', seed: 77, halfLength_s: 60, pitchScale: 1.5, cond: C.normalizeConditions(cond) };
  const a = buildMatch({ T, teams }, config), b = buildMatch({ T, teams }, JSON.parse(JSON.stringify(config)));
  assert.equal(hashState(a.state), hashState(b.state));
  assert.equal(a.state.aux.surf, 2);
  assert.deepEqual(C.condOfAux(a.state.aux), C.normalizeConditions(cond));
});

test('U11 conditions: normalize, implied surfaces, options, labels', () => {
  assert.equal(C.normalizeConditions({ surface: 'normal', weather: 'rain' }).surface, 'wet');
  assert.equal(C.normalizeConditions({ surface: 'hard', weather: 'storm' }).surface, 'wet');
  assert.equal(C.normalizeConditions({ surface: 'muddy', weather: 'rain' }).surface, 'muddy');
  assert.equal(C.normalizeConditions({ surface: 'hard', weather: 'snow' }).surface, 'snow');
  assert.deepEqual(C.normalizeConditions({ surface: 'lava', weather: 'meteors', windStr: 9, windDir: 3 }), { surface: 'normal', weather: 'clear', windDir: 3, windStr: 3 });
  assert.ok(C.isDefaultConditions(null) && !C.isDefaultConditions({ weather: 'overcast' }));
  assert.equal(C.condLabel(null), '');
  assert.equal(C.condLabel({ surface: 'wet', weather: 'storm', windDir: 14, windStr: 3 }), 'STORM - WET PITCH - GALE NE');
  // options: fixed choices kept, RANDOM varies with the seed, deterministic
  assert.deepEqual(C.conditionsFromOptions('hard', 'clear', 1), { surface: 'hard', weather: 'clear', windDir: 0, windStr: 0 });
  assert.ok(C.conditionsFromOptions('normal', 'wind', 3).windStr >= 2);
  const r = new Set();
  for (let s = 1; s <= 60; s++) { const c = C.conditionsFromOptions('random', 'random', s); r.add(`${c.surface}/${c.weather}`); assert.deepEqual(C.conditionsFromOptions('random', 'random', s), c); }
  assert.ok(r.size >= 8, `random variety ${r.size}`);
  for (let s = 1; s <= 30; s++) assert.equal(C.conditionsFromOptions('snow', 'random', s).surface, 'snow');
  for (let s = 1; s <= 30; s++) assert.equal(C.conditionsFromOptions('random', 'rain', s).weather, 'rain');
  // wind vectors on the 1/64 grid, 16 directions
  for (let k = 0; k < 16; k++) for (let s = 0; s < 4; s++) {
    const [x, y] = C.windVector(k, s);
    assert.equal(x * 64, Math.round(x * 64)); assert.equal(y * 64, Math.round(y * 64));
    if (s) assert.deepEqual(C.condOfAux({ surf: 0, wthr: 5, windX: x, windY: y }), { surface: 'normal', weather: 'wind', windDir: k, windStr: s });
  }
});

test('U11 cup: deterministic random conditions per fixture, plausible combos, in nextUserMatch', () => {
  const a = createCup({ teams, userCode: 'ESP', seed: 1234 }), b = createCup({ teams, userCode: 'ESP', seed: 1234 });
  const ma = nextUserMatch(a), mb = nextUserMatch(b);
  assert.deepEqual(ma.cond, mb.cond);
  assert.deepEqual(ma.cond, C.cupConditions(1234, ma.id));
  const seen = new Map();
  for (let s = 1; s <= 200; s++) {
    const c = C.cupConditions(s, 'G1A0');
    assert.deepEqual(C.normalizeConditions(c), c);
    assert.ok(C.COMBOS.some(([su, we]) => su === c.surface && we === c.weather), `combo ${c.surface}/${c.weather}`);
    if (c.weather === 'snow') assert.equal(c.surface, 'snow');
    if (c.weather === 'rain' || c.weather === 'storm') assert.ok(c.surface === 'wet' || c.surface === 'muddy');
    seen.set(`${c.surface}/${c.weather}`, (seen.get(`${c.surface}/${c.weather}`) || 0) + 1);
  }
  assert.ok(seen.size >= 10, `variety ${seen.size}`);
  assert.ok((seen.get('normal/clear') || 0) < 80, 'not mostly the default');
  // different fixtures of one cup differ
  const ids = ['G1A0', 'G1A1', 'G2A0', 'R16-0', 'QF-0', 'SF-0', 'F-0'].map((id) => JSON.stringify(C.cupConditions(99, id)));
  assert.ok(new Set(ids).size >= 4);
});

test('U11 determinism: a windy snow match replays bit-identically (tape)', () => {
  const run = () => {
    const s = matchSetup(teams, { home: 'BRA', away: 'ARG', seed: 5, humans: [{ team: 0 }, null], halfLength_s: 60 });
    s.conditions = { surface: 'snow', weather: 'snow', windDir: 9, windStr: 2 };
    const st = createMatch(s), sim = createSim(T), inp = [createInput(), null], out = [];
    for (let t = 0; t < 900; t++) { tapeInput(0, t, inp[0]); sim.step(st, inp); if (t % 100 === 99) out.push(hashState(st) >>> 0); }
    return out;
  };
  const a = run(), b = run();
  assert.deepEqual(a, b);
});
