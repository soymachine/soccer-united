// MatchState / InputFrame / Event contract (SYNTHESIS §4.3).
import test from 'node:test';
import { CX, CY } from '../src/game/pitch.js';
import assert from 'node:assert/strict';
import * as S from '../src/game/state.js';
import teamsJson from '../data/teams.json' with { type: 'json' };

const PLAYER_KEYS = ['id', 'team', 'num', 'role', 'x', 'y', 'vx', 'vy', 'face', 'act', 'actT', 'actDir', 'stamina', 'card', 'sentOff', 'ctrl', 'spr', 'skill', 'skCd', 'attr'];   // U10: + spr (sprint energy); U16/R1: + skill, skCd (dribbling move)

test('createMatch returns exactly the §4.3 shape', () => {
  const s = S.createMatch({ seed: 7 });
  // §4.3 keys + the S6 bookkeeping (form, ctl, aux; B2/S6a-sim)
  assert.deepEqual(Object.keys(s).sort(), ['aux', 'ball', 'clock', 'ctl', 'ctrlOf', 'form', 'half', 'phase', 'phaseT', 'players', 'referee', 'restart', 'rngState', 'score', 'tick', 'tac', 'duty', 'inst', 'zones'].sort());   // U66: + zones;   // U5: + tac, duty; U6: + inst
  assert.deepEqual(Object.keys(s.aux), [...S.AUX_KEYS, 'pitch', ...S.KO_AUX_KEYS, ...S.COND_AUX_KEYS, ...S.RULE_AUX_KEYS]);   // U21: per-match rules (hashed only when set)   // U11: match conditions after the knockout keys (hashed only when set)   // knockout keys after pitch (hashed only when aux.ko)   // U2: aux.pitch rides along, not hashed / not in AUX_KEYS (D-U2-game-1) assert.deepEqual(Object.keys(s.ctl[0]), [...S.CTL_KEYS]);
  assert.equal(s.tick, 0); assert.equal(s.phase, 'kickoff'); assert.equal(s.half, 1);
  assert.deepEqual(s.score, [0, 0]); assert.equal(s.rngState, 7);
  assert.deepEqual(Object.keys(s.ball).sort(), ['at', 'flags', 'lastTeam', 'lastTouch', 'owner', 'spin', 'vx', 'vy', 'vz', 'x', 'y', 'z'].sort());
  assert.deepEqual(Object.keys(s.ball.at).sort(), ['dx', 'dy', 'kicker', 'mult', 't']);
  assert.deepEqual(Object.keys(s.restart).sort(), ['kind', 'takerId', 'team', 'x', 'y']);
  assert.equal(s.players.length, 22);
  s.players.forEach((p, i) => {
    assert.deepEqual(Object.keys(p).sort(), PLAYER_KEYS.slice().sort());
    assert.equal(p.id, i); assert.equal(p.team, i < 11 ? 0 : 1);
    assert.ok(S.ROLES.includes(p.role)); assert.ok(S.ACTS.includes(p.act));
    assert.deepEqual(Object.keys(p.attr).sort(), S.ATTRS.slice().sort());   // U5: 10 attributes
  });
  assert.equal(s.players[0].role, 'GK'); assert.equal(s.players[11].role, 'GK');
  assert.equal(s.ctrlOf.length, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(s)), s, 'JSON round-trip');
});

test('kick-off layout: own halves, 9.15 m rule, taker at the ball', () => {
  const s = S.createMatch({ seed: 1, kickoffTeam: 1 });
  for (const p of s.players) {
    const own = p.team === 0 ? p.y >= CY : p.y <= CY; // team 0 defends the bottom goal in half 1
    assert.ok(own, `player ${p.id} in own half (${p.x}, ${p.y})`);
    if (p.team === 0) assert.ok(Math.hypot(p.x - CX, p.y - CY) >= 9.15, `defender ${p.id} outside the circle`);
  }
  const taker = s.players[s.restart.takerId];
  assert.equal(taker.team, 1);
  assert.ok(Math.hypot(taker.x - s.ball.x, taker.y - s.ball.y) < 1);
});

test('createMatch takes numbers, roles and attributes from teams.json', () => {
  const [a, b] = teamsJson.teams;
  const s = S.createMatch({ seed: 1, teams: [a, b], humans: [{ team: 0 }, { team: 1 }] });
  const gkA = a.players.find((p) => p.starter && p.pos === 'GK');
  assert.equal(s.players[0].num, gkA.num); assert.equal(s.players[0].attr.keeping, gkA.keeping);
  assert.equal(s.players[11].role, 'GK');
  assert.equal(s.players[s.ctrlOf[0]].ctrl, 0); assert.equal(s.players[s.ctrlOf[1]].ctrl, 1);
  assert.equal(s.players[s.ctrlOf[1]].team, 1);
});

test('clone is deep and independent; copyInto reuses objects', () => {
  const s = S.createMatch({ seed: 3 });
  const c = S.clone(s);
  assert.deepEqual(c, s);
  c.players[4].x += 1; c.ball.at.t = 0; c.score[0] = 2;
  assert.notEqual(s.players[4].x, c.players[4].x); assert.equal(s.ball.at.t, S.AT_NEVER); assert.equal(s.score[0], 0);
  const dst = S.clone(s);
  const keepP = dst.players[5], keepBall = dst.ball;
  s.players[5].x = 12.5; s.restart = null;
  S.copyInto(dst, s);
  assert.deepEqual(dst, s);
  assert.equal(dst.players[5], keepP); assert.equal(dst.ball, keepBall);
});

test('quantize is idempotent and lands on the codec grid', () => {
  const s = S.createMatch({ seed: 9 });
  s.ball.x = 33.123456; s.ball.vx = -12.3456789; s.players[3].face = 1.2345; s.ball.spin = 0.333;
  S.quantize(s);
  const h = S.hashState(s), copy = S.clone(s);
  S.quantize(s);
  assert.deepEqual(s, copy); assert.equal(S.hashState(s), h);
  const enc = Math.round((s.ball.x + S.Q.POS_OFFSET) * S.Q.POS);
  assert.equal(enc / S.Q.POS - S.Q.POS_OFFSET, s.ball.x, 'pos round-trips the u16 codec exactly');
  assert.equal(Math.round(s.ball.vx * S.Q.VEL) / S.Q.VEL, s.ball.vx);
  for (const p of s.players) assert.ok(p.face > -Math.PI - 1e-12 && p.face <= Math.PI + 1e-12);
});

test('hashState: pure, order-sensitive, detects small changes', () => {
  const s = S.createMatch({ seed: 11 });
  const h = S.hashState(s);
  assert.equal(S.hashState(s), h, 'does not mutate');
  const t = S.clone(s); t.players[21].y += 1 / 128; assert.notEqual(S.hashState(t), h);
  const u = S.clone(s); u.rngState ^= 1; assert.notEqual(S.hashState(u), h);
  const w = S.clone(s); w.phase = 'play'; assert.notEqual(S.hashState(w), h);
  const r = S.clone(s); r.restart = null; assert.notEqual(S.hashState(r), h);
  assert.ok(Number.isInteger(h) && h >= 0 && h < 2 ** 32);
});

test('InputFrame codec: 3 bytes (U10, was 2), round-trip, vector helpers', () => {
  for (let ang = 0; ang < 256; ang += 7) for (let mag = 0; mag < 16; mag++) for (const fire of [false, true]) for (const fire2 of [false, true]) for (const shoot of [false, true]) for (const thru of [false, true]) for (const sprint of [false, true]) for (const keeper of [false, true]) {
    const skReq = (ang + mag) % (S.SKREQ.MAX + 1);   // U56: right-stick request in byte 2 bits 2..7
    const inp = { ang, mag, fire, fire2, shoot, thru, sprint, keeper, skReq };   // U7: + SHOOT (bit 2); U9: + THRU (bit 3); U10: + SPRINT (byte 2 bit 0); U11: + KEEPER (byte 2 bit 1)
    const b = S.encodeInput(inp);
    assert.equal(b.length, 3);
    assert.deepEqual(S.decodeInput(b), inp);
  }
  const right = S.inputFromVector(1, 0), down = S.inputFromVector(0, 1), left = S.inputFromVector(-1, 0), up = S.inputFromVector(0, -1);
  assert.deepEqual([right.ang, down.ang, left.ang, up.ang], [0, 64, 128, 192]);
  assert.equal(right.mag, 15); assert.equal(S.inputFromVector(0, 0).mag, 0);
  const v = S.inputVector({ ang: 32, mag: 15 });
  assert.ok(Math.abs(v[0] - Math.SQRT1_2) < 1e-12 && Math.abs(v[1] - Math.SQRT1_2) < 1e-12);
});

test('makeEvent shape', () => {
  const e = S.makeEvent(120, 'kick', { player: 9, power: 0.5 });
  assert.deepEqual(e, { t: 120, kind: 'kick', player: 9, power: 0.5 });
  assert.ok(S.EVENT_KINDS.includes('goal') && S.EVENT_KINDS.length === 20);   // U75: + advantage, added, injury   // + shootout (knockout)   // + net, deflect (B2/S6a), offside, tactic (U5), sub (U6)
});

test('copyInto (B2-fix-game): a played match copies exactly, restart null ↔ object reuses one object', async () => {
  const { loadData, matchSetup } = await import('./helpers/sim-harness.mjs');
  const { createSim } = await import('../src/game/sim.js');
  const D = loadData();
  const st = S.createMatch(matchSetup(D.teams, { seed: 5, home: 'ENG', away: 'FRA', humans: [null, null] })), sim = createSim(D.T);
  for (let i = 0; i < 2500; i++) sim.step(st, [null, null]);
  const c = S.clone(st);
  assert.deepEqual(c, JSON.parse(JSON.stringify(st)));
  const d = S.clone(st), keepR = { kind: 'throw', team: 1, x: 0, y: 40, takerId: 15 };
  d.restart = keepR;
  const src = S.clone(st); src.restart = null;
  S.copyInto(d, src); assert.equal(d.restart, null);
  src.restart = { kind: 'corner', team: 0, x: 68, y: 110, takerId: 7 };
  S.copyInto(d, src);
  assert.equal(d.restart, keepR, 'the parked restart object is reused');
  assert.deepEqual(d.restart, src.restart);
  assert.equal(S.hashState(d), S.hashState(src));
});
