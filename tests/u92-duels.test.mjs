// U92 (D-U92-1..7, src/game/duel.js): contain and the timed steal, the directed first touch, the shield, asking the
// team-mates, loose balls and blocks, the push of a side; the duel codes of skReq and the devices that send them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import { createMatch, createInput, encodeInput, decodeInput, copyInto, clone, hashState, SKREQ, skReqOk } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { encodeFull, decodeFull } from '../src/net/codec.js';
import { ASK, GD, pushOf, strengthOf, openOf, stepPush, blockShots, aimTouch, bodyMul } from '../src/game/duel.js';
import { ROLE } from '../src/game/ai/roles.js';
import { createGamepads, DEFAULT_PAD_MAP, loadPadMap } from '../src/engine/input/gamepad.js';
import { DEFAULT_BINDINGS, KEY_ACTIONS } from '../src/engine/input/index.js';

const D = loadData(), T = D.T, K = T.gameplay.duel;
const HL = 120;
const inputs = (o = {}) => Object.assign(createInput(), o);
/** Open play, human slot 0 on team 0 player 9 with the ball at (30, 50); everybody else far away. */
function scene(seed = 5) {
  const st = createMatch(matchSetup(D.teams, { seed, home: 'ENG', away: 'ITA', halfLength_s: HL, humans: [{ team: 0 }, null] })), sim = createSim(T), inp = createInput();
  for (let k = 0; k < 600 && st.phase !== 'play'; k++) { inp.fire = k % 40 === 20; sim.step(st, [inp, null]); }
  assert.equal(st.phase, 'play');
  for (const p of st.players) { p.vx = p.vy = 0; p.act = 'idle'; p.actT = 0; if (p.id % 11) { p.x = p.team ? 60 : 4; p.y = 12 + (p.id % 11) * 3; } }
  take(st, 9, 0); own(st, 9, 30, 50);
  return { st, sim };
}
function take(st, i, s) { for (const p of st.players) if (p.ctrl === s) p.ctrl = -1; st.ctrlOf[s] = i; st.players[i].ctrl = s; }
function own(st, i, x, y, face = Math.PI / 2) {
  const p = st.players[i], b = st.ball; p.x = x; p.y = y; p.vx = p.vy = 0; p.act = 'dribble'; p.actT = 1; p.face = face; p.actDir = face;
  b.owner = i; b.x = x + Math.cos(face) * 0.7; b.y = y + Math.sin(face) * 0.7; b.z = 0; b.vx = b.vy = b.vz = 0; b.flags = 0; b.lastTouch = i; b.lastTeam = p.team; st.aux.passTo = -1; st.aux.shot = 0; st.aux.noOwnT = 0;
}

test('skReq: the duel codes 57..63 round-trip beside the dribble gestures; a hole between them reads as none', () => {
  for (let q = 57; q <= 63; q++) assert.equal(decodeInput(encodeInput(inputs({ skReq: q }))).skReq, q);
  assert.deepEqual([skReqOk(50), skReqOk(56), skReqOk(64), skReqOk(-1), skReqOk(SKREQ.MAX)], [0, 0, 0, 0, SKREQ.MAX]);
});

test('contain: he closes in goal-side of the carrier, facing him, and stays there as he runs', () => {
  const { st, sim } = scene();
  take(st, 3, 0); own(st, 20, 34, 60, -Math.PI / 2);
  const me = st.players[3]; me.x = 32; me.y = 60 + (st.players[0].y > 55 ? 7 : -7); me.act = 'idle';   // 7 m goal-side of him
  const own0 = st.players[0].y;                                        // his own goal's side
  let ok = 0, n = 0;
  for (let k = 0; k < 90 && st.ball.owner === 20; k++) {
    sim.step(st, [inputs({ skReq: 57 }), null]);
    if (k < 40 || st.ball.owner !== 20) continue;
    const o = st.players[20], d = Math.hypot(o.x - me.x, o.y - me.y);
    n++; if (d < 4 && Math.abs(me.y - own0) < Math.abs(o.y - own0) + 0.5 && Math.cos(Math.atan2(st.ball.y - me.y, st.ball.x - me.x) - me.face) > 0.7) ok++;
    assert.equal(st.ctl[0].gd, GD.ON);
  }
  if (n) assert.ok(ok / n > 0.7, `${ok}/${n} ticks in place`);
  sim.step(st, [inputs(), null]);
  assert.equal(st.ctl[0].gd, GD.NONE, 'released');
});

test('timed steal: in the window it nearly always comes off, outside it seldom', () => {
  const rate = (verdict) => {
    let won = 0; const N = 160;
    for (let s = 0; s < N; s++) {
      const { st, sim } = scene(1);
      st.rngState = (st.rngState + s * 7919) >>> 0;
      take(st, 3, 0); own(st, 20, 30, 50, -Math.PI / 2);
      const me = st.players[3], b = st.ball; me.x = b.x; me.y = b.y - 1.2; me.face = Math.PI / 2;
      st.ctl[0].gd = verdict; me.act = 'steal'; me.actT = 0.08; st.aux.actHit &= ~(1 << 3);
      for (let k = 0; k < 14 && st.ball.owner === 20; k++) sim.step(st, [inputs({ skReq: 57 }), null]);
      if (st.ball.owner === 3 || st.ball.lastTouch === 3) won++;
    }
    return won / N;
  };
  const good = rate(GD.GOOD), bad = rate(GD.BAD);
  assert.ok(good > 0.75, `good ${good}`); assert.ok(bad < good - 0.25, `bad ${bad} good ${good}`);
});

test('timed steal: a ball the carrier has just let go, and one won round his body, stay with the winner', () => {
  for (const [verdict, dx, mine] of [[GD.GOOD, 0.6, true], [GD.BAD, 0.6, false]]) {
    const { st, sim } = scene(1);
    take(st, 3, 0); own(st, 20, 30, 50, -Math.PI / 2);
    const me = st.players[3], b = st.ball; me.x = b.x + dx; me.y = b.y - 0.5; st.players[20].y += 4;
    b.owner = -1; b.vy = -2; st.aux.noOwnId = 20; st.aux.noOwnT = 0.5;
    st.ctl[0].gd = verdict; me.act = 'steal'; me.actT = 0.1; st.aux.actHit &= ~(1 << 3);
    sim.step(st, [inputs({ skReq: 57 }), null]);
    if (mine) assert.equal(st.ball.owner, 3, 'he picks it up in his stride');
    else assert.equal((st.aux.actHit >> 3) & 1, 0, 'a badly timed one does not');
  }
  let won = 0, kept = 0;
  for (let s = 0; s < 40; s++) {
    const { st, sim } = scene(1); st.rngState = (st.rngState + s * 7919) >>> 0;
    take(st, 3, 0); own(st, 20, 30, 50, -Math.PI / 2);
    const me = st.players[3]; me.x = 30; me.y = 50.6;                  // at his back: the ball is 1.3 m away
    st.ctl[0].gd = GD.GOOD; me.act = 'steal'; me.actT = 0.1; st.aux.actHit &= ~(1 << 3);
    for (let k = 0; k < 6 && st.ball.lastTouch === 20; k++) sim.step(st, [inputs({ skReq: 57 }), null]);
    if (st.ball.lastTouch !== 3) continue;
    won++; sim.step(st, [inputs(), null]); sim.step(st, [inputs(), null]); if (st.ball.owner === 3) kept++;
  }
  assert.ok(won > 5, `won ${won}`); assert.equal(kept, won, 'he does not lose it at once');
});

test('receiving: the stick across the pass just before it comes picks the touch, it does not take him off the ball', () => {
  const run = (aim) => {
    const { st, sim } = scene(4), aim0 = K.touch.aim_s, up = 1, A = up * Math.PI / 2; K.touch.aim_s = aim;
    try {
      const me = st.players[10]; me.x = 30; me.y = 66; me.face = -A;
      own(st, 9, 30, 50, A); let got = false;
      for (let k = 0; k < 70 && !got; k++) { const i = inputs(k === 2 ? { fire: true, mag: 3, ang: 64 } : k < 4 ? { mag: 3, ang: 64 } : k > 16 ? { mag: 3, ang: 0 } : {}); sim.step(st, [i, null]); got = st.ball.owner === 10; }
      return got;
    } finally { K.touch.aim_s = aim0; }
  };
  assert.equal(run(K.touch.aim_s), true, 'he takes it'); assert.equal(run(0), false, 'without the help he runs away from it');
});

test('the window: open just after he receives it and when he turns, shut when he stands on it', () => {
  const { st, sim } = scene(), o = st.players[20];
  own(st, 20, 30, 50); o.actT = 0.1; assert.equal(openOf(sim, st), 1);
  o.actT = 2; assert.equal(openOf(sim, st), 0);
  o.vy = 6; o.actDir = o.face + 2; assert.equal(openOf(sim, st), 1);
});

test('first touch: a star is away where the stick points, a poor player loses a hard ball', () => {
  const run = (att, seed) => {
    const { st, sim } = scene(1), p = st.players[9], b = st.ball;
    st.rngState = (st.rngState + seed * 7919) >>> 0; p.attr.dribbling = p.attr.vision = att;
    sim.stickMag[0] = 1; sim.stickAng[0] = 0; st.ctl[0].lockK = -2; b.lastTouch = 8;
    aimTouch(sim, st, 9, 20, 0, -1);
    return { kept: b.owner === 9, v: Math.hypot(p.vx, p.vy), x: p.vx };
  };
  let star = 0, poor = 0, v = 0; const N = 120;
  for (let s = 0; s < N; s++) { const a = run(10, s), c = run(3, s); if (a.kept) { star++; v += a.x; } if (c.kept) poor++; }
  assert.ok(star / N > 0.9, `star ${star}`); assert.ok(poor / N < 0.6, `poor ${poor}`); assert.ok(v / star > 5, 'he comes away at pace');
});

test('first touch: with the stick free, or guarding, the ball is stopped as before', () => {
  const { st, sim } = scene(); sim.stickMag[0] = 0;
  const h = hashState(st); aimTouch(sim, st, 9, 20, 0, -1); assert.equal(hashState(st), h);
  sim.stickMag[0] = 1; st.ctl[0].gd = GD.ON; const h2 = hashState(st); aimTouch(sim, st, 9, 20, 0, -1); assert.equal(hashState(st), h2);
});

test('shield: strength holds a man off behind him, not in front, and wears off', () => {
  const { st, sim } = scene(), o = st.players[9], q = st.players[20], c = st.ctl[0];
  q.x = o.x; q.y = o.y - 0.9; c.gd = GD.ON; c.gdT = 0;
  const set = (p, v) => { p.attr.heading = p.attr.tackling = p.attr.endurance = v; };
  set(o, 9); set(q, 5); assert.equal(strengthOf(o), 9); const strong = bodyMul(sim, st, o, q);
  set(o, 4); set(q, 8); const weak = bodyMul(sim, st, o, q);
  assert.ok(strong < weak && weak < 1, `${strong} ${weak}`);
  c.gdT = K.shield.hold_s + 1; assert.ok(bodyMul(sim, st, o, q) > weak, 'tiring');
  q.y = o.y + 0.9; assert.equal(bodyMul(sim, st, o, q), 1, 'in front');
  // his back turns to the opponent and he slows down
  q.x = 28; q.y = 50; c.gdT = 0;
  for (let k = 0; k < 20 && st.ball.owner === 9; k++) sim.step(st, [inputs({ skReq: 57 }), null]);
  if (st.ball.owner === 9) assert.ok(Math.cos(Math.atan2(q.y - o.y, q.x - o.x) - o.face) < 0, 'his back to him');
});

test('asks: a run goes to a mate who makes it, support to a near one, and without the ball a second man goes in', () => {
  const { st, sim } = scene();
  st.players[10].x = 40; st.players[10].y = 52; st.players[7].x = 18; st.players[7].y = 48;
  sim.step(st, [inputs({ skReq: SKREQ.BITS | SKREQ.ASK_RUN }), null]);
  assert.equal(st.ctl[0].ask, ASK.RUN); const j = st.ctl[0].askId;
  sim.step(st, [inputs(), null]);
  assert.equal(sim.aiw.role[j], ROLE.RUN); assert.equal(sim.aiw.call[j], 1);
  sim.step(st, [inputs({ skReq: SKREQ.BITS | SKREQ.ASK_NEAR }), null]); sim.step(st, [inputs(), null]);
  assert.equal(st.ctl[0].ask, ASK.NEAR); assert.equal(sim.aiw.role[st.ctl[0].askId], ROLE.OFFER);
  for (let k = 0; k < 60 * (K.asks.near_s + 1); k++) { own(st, 9, 30, 50); sim.step(st, [inputs(), null]); }
  assert.equal(st.ctl[0].ask, ASK.NONE, 'it runs out');
});

test('asks: guarding, support means a second man on the carrier', () => {
  const { st, sim } = scene();
  own(st, 20, 30, 56, -Math.PI / 2); st.players[9].act = 'idle';
  sim.step(st, [inputs({ skReq: 57 | SKREQ.ASK_NEAR }), null]);
  assert.equal(st.ctl[0].ask, ASK.PRESS);
  own(st, 20, 30, 56, -Math.PI / 2); sim.step(st, [inputs({ skReq: 57 }), null]);
  assert.ok([ROLE.DOUBLE, ROLE.CHASE, ROLE.PRESS].includes(sim.aiw.role[st.ctl[0].askId]));
});

test('loose balls: a defender beside a shot gets a leg to some, and the ball stays in play', () => {
  let n = 0; const N = 300;
  for (let s = 0; s < N; s++) {
    const { st, sim } = N && scene(1), b = st.ball, q = st.players[14];
    st.rngState = (st.rngState + s * 7919) >>> 0; q.x = 30.8; q.y = 60; b.owner = -1; b.x = 30; b.y = 59.9; b.z = 0.3; b.vx = 0; b.vy = 24; st.aux.shot = 1; st.aux.kickT = 0.3;
    blockShots(sim, st);
    if (b.lastTouch === 14) { n++; assert.ok(Math.hypot(b.vx, b.vy) < 13 && st.aux.shot === 0); }
  }
  assert.ok(n / N > 0.2 && n / N < 0.7, `${n}/${N}`);
});

test('push: goals and being behind near the end give it, it fades and stays small', () => {
  const { st, sim } = scene();
  assert.equal(pushOf(T, st, 0, HL), 0);
  st.aux.mom = -0.6; assert.ok(pushOf(T, st, 1, HL) >= 0.6); assert.equal(pushOf(T, st, 0, HL), 0);
  sim.events.length = 0; for (let k = 0; k < 60 * 20; k++) stepPush(sim, st);
  assert.ok(st.aux.mom > -0.3 && st.aux.mom < 0, `fading ${st.aux.mom}`);
  sim.events.push({ kind: 'goal', team: 0 }); stepPush(sim, st); sim.events.length = 0; assert.ok(st.aux.mom > 0.2, 'a goal turns it');
  st.aux.mom = 0; st.half = 2; st.clock = HL * 0.98; st.score[0] = 0; st.score[1] = 1;
  assert.ok(pushOf(T, st, 0, HL) > 0.7); assert.equal(pushOf(T, st, 1, HL), 0);
  assert.ok(K.push.speed <= 0.05 && K.push.steal <= 0.2, 'subtle');
});

test('the new state survives the copy, the hash and the FULL message; an unused one costs nothing', () => {
  const { st } = scene(), h0 = hashState(st);
  Object.assign(st.ctl[0], { gd: GD.ON, gdT: 1.25, prevAsk: 4, ask: ASK.NEAR, askT: 0.5, askId: 7 }); st.aux.mom = 0.4;
  const h = hashState(st); assert.notEqual(h, h0);
  assert.equal(hashState(clone(st)), h);
  const into = scene(9).st; copyInto(into, st); assert.equal(hashState(into), h);
  const back = scene(9).st; decodeFull(encodeFull(st), back); assert.equal(hashState(back), h);
});

test('two peers with the same inputs stay in step while everything here is used', () => {
  const a = scene(3).st, b = clone(a), A = createSim(T), B = createSim(T);
  let used = 0;
  for (let k = 0; k < 2400; k++) {
    const inp = inputs({ mag: (k >> 4) & 3, ang: (k >> 5) & 255, skReq: (k % 90) < 50 ? 57 : k % 90 === 60 ? 58 : k % 90 === 75 ? 60 : 0, shoot: k % 37 === 0, fire: k % 101 === 0 });
    A.step(a, [inp, null]); B.step(b, [inp, null]); if (a.ctl[0].gd || a.ctl[0].ask) used++;
    if (k % 200 === 0) assert.equal(hashState(a), hashState(b), `tick ${k}`);
  }
  assert.equal(hashState(a), hashState(b)); assert.ok(used > 300);
});

test('SIMULATION keeps its calibration: the CPU side of the round is off there', () => {
  const o = T.gameplay.simulation.overlay;
  assert.equal(o.gameplay.duel.loose.enabled, false); assert.equal(o.gameplay.duel.push.enabled, false); assert.ok(o.gameplay.duel.touch.cpuSkill > 10);
  assert.equal(o.gameplay.duel.shield.cpuPerPoint, 0); assert.equal(o.ai.roles.second, null);
});

test('keys: guard and the asks have their own, nobody shares one', () => {
  const used = DEFAULT_BINDINGS.flatMap((p) => KEY_ACTIONS.flatMap((a) => p[a]));
  assert.equal(new Set(used).size, used.length); for (const a of ['guard', 'askRun', 'askNear']) assert.ok(KEY_ACTIONS.includes(a));
});

test('pad: LT alone guards, LT + RT together take the keeper, LT held before or after RT still guards, LB / RB ask', () => {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), pad = { connected: true, axes: [0, 0, 0, 0], buttons };
  const keep = globalThis.window; let on; globalThis.window = { addEventListener: (n, f) => { if (n === 'gamepadconnected') on = f; } };
  try {
    const gp = createGamepads({ getGamepads: () => [pad] }, () => 1); on();
    const go = (ks, n = 1) => { buttons.forEach((b, k) => { b.pressed = ks.includes(k); b.value = b.pressed ? 1 : 0; }); for (let k = 0; k < n; k++) gp.poll(null); return gp.state(0); };
    go([]); let p = go([6], 3); assert.deepEqual([p.guard, p.keeper], [true, false]);
    go([]); p = go([6, 7], 2); assert.deepEqual([p.guard, p.keeper], [false, true]);
    go([]); go([6], 30); p = go([6, 7], 5); assert.deepEqual([p.guard, p.keeper, p.sprint], [true, false, true]);
    go([]); go([7], 30); p = go([6, 7], 5); assert.deepEqual([p.guard, p.keeper], [true, false]);
    p = go([4]); assert.deepEqual([p.askRun, p.askNear, p.sw], [true, false, true]); p = go([5]); assert.equal(p.askNear, true);
  } finally { globalThis.window = keep; }
  const old = { ...DEFAULT_PAD_MAP, thru: [6] }; delete old.guard;
  assert.deepEqual(loadPadMap({ getItem: () => JSON.stringify(old) }).guard, [], 'a saved map keeps its LT');
});
