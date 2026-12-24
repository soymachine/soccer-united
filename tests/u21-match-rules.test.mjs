// U21 / E-ENG (docs/design/MANAGER-EVENTS.md §4): per-match rules — setup.rules = { maxSubs?, backPass? }.
//  - maxSubs: subsLeft / squadCheck / applySquadChange / tactics-api subInfo use the match's own limit;
//  - backPass: a team-mate's deliberate foot kick to his keeper is played with the feet (owner, no HELD);
//    shots, headers and an opponent's ball are still caught; the CPU keeper releases it within seconds;
//  - rules absent (or empty) = the pre-U21 engine, hash for hash.
import { TRAITS } from '../src/game/traits.js';   // U83
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadData, matchSetup, ROOT } from './helpers/sim-harness.mjs';
import { createMatch, createInput, hashState, clone, copyInto, BALL_FLAGS, inputFromVector } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { attachTactics } from '../src/game/tactics.js';
import { applySquadChange, squadCheck, subsLeft, maxSubsOf, benchOf, normRules } from '../src/game/teams.js';
import { kick, bpBanned } from '../src/game/actions.js';
import { wrapApi } from '../src/game/view/tactics-api.js';
import { CX, goalLineY, defendedEnd, intoPitch } from '../src/game/pitch.js';

const readJson = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const D = loadData(); attachTactics(D.T, readJson('data/tactics.json'));
const { T, teams } = D;
const HELD = BALL_FLAGS.HELD;

// ---------------------------------------------------------------------------
// maxSubs
// ---------------------------------------------------------------------------
function subsUntilRefused(rules) {
  const setup = matchSetup(teams, { seed: 5, home: 'ENG', away: 'FRA', ...(rules ? { rules } : {}) });
  const st = createMatch(setup), team = setup.teams[0];
  st.phase = 'foul';      // a dead ball (subs only then)
  const xi = st.players.slice(1, 11).map((p) => p.num);
  const bench = benchOf(team, st.players.slice(0, 11).map((p) => p.num)).filter((p) => p.pos !== 'GK');
  let made = 0;
  for (let k = 0; k < Math.min(xi.length, bench.length); k++) {
    const ch = { kind: 'sub', out: xi[k], in: bench[k].num };
    if (!applySquadChange(T, st, 0, ch, team)) {
      assert.equal(squadCheck(T, st, 0, ch, team).why, 'limit', 'refused for the limit');
      break;
    }
    made++;
  }
  return { st, made };
}

test('U21 maxSubs: 2 / 3 per match, default = gameplay.match.maxSubs (5)', () => {
  assert.equal(T.gameplay.match.maxSubs, 5);
  for (const [rules, n] of [[{ maxSubs: 2 }, 2], [{ maxSubs: 3 }, 3], [null, 5], [{}, 5], [{ backPass: true }, 5]]) {
    const { st, made } = subsUntilRefused(rules);
    assert.equal(made, n, `rules ${JSON.stringify(rules)}`);
    assert.equal(subsLeft(T, st, 0), 0);
    assert.equal(subsLeft(T, st, 1), n, 'the other team keeps its own count');
    assert.equal(maxSubsOf(T, st), n);
  }
  // the pause screen reads the same limit (tactics-api subInfo → view/squad.js BENCH line "SUBS LEFT n")
  const api = wrapApi(T, null);
  const st = createMatch(matchSetup(teams, { seed: 5, home: 'ENG', away: 'FRA', rules: { maxSubs: 2 } }));
  assert.equal(api.subInfo(st, 0).max, 2); assert.equal(api.subInfo(st, 0).left, 2);
  const st5 = createMatch(matchSetup(teams, { seed: 5, home: 'ENG', away: 'FRA' }));
  assert.equal(api.subInfo(st5, 0).max, 5);
});

test('U21 rules: normalised in matchSetup, carried by clone / copyInto, absent when empty', () => {
  assert.equal(normRules(null), null); assert.equal(normRules({}), null); assert.equal(normRules({ backPass: false, maxSubs: 0 }), null);
  assert.deepEqual(normRules({ maxSubs: 3.0, backPass: true, x: 1 }), { maxSubs: 3, backPass: true });
  assert.equal('rules' in matchSetup(teams, { home: 'ENG', away: 'FRA', rules: {} }), false);
  const s = matchSetup(teams, { home: 'ENG', away: 'FRA', rules: { maxSubs: 2, backPass: true } });
  assert.deepEqual(s.rules, { maxSubs: 2, backPass: true });
  const st = createMatch(s);
  assert.equal(st.aux.rSubs, 2); assert.equal(st.aux.bpRule, 1);
  const c = clone(st); assert.equal(c.aux.rSubs, 2); assert.equal(c.aux.bpRule, 1);
  const d = createMatch(matchSetup(teams, { home: 'ENG', away: 'FRA' })); copyInto(d, st);
  assert.equal(d.aux.rSubs, 2); assert.equal(d.aux.bpRule, 1); assert.equal(hashState(d), hashState(st));
  // a rule is part of the state hash (online / replay checks), only when set
  assert.notEqual(hashState(createMatch(s)), hashState(createMatch(matchSetup(teams, { home: 'ENG', away: 'FRA' }))));
});

test('U21 rules absent / empty: the pre-U21 engine, hash for hash (pinned from the U20 code)', () => {
  // full CPU match, BRA v ENG seed 100, 90 s halves, automatic tactics: final hash recorded with the
  // code before U21 (E-ENG cost note), and the same with rules: {} (no rule set)
  // U22 (D-U22-A1/B1) changed the CPU match on purpose: with its two sim knobs back at the pre-U22 values
  // (dribble.firstTouch off, thruPass.ahead_m [3, 22]) the pin is unchanged; the shipped values are pinned too
  // U25 (throwIn.toMate, the R0 academy throw fix), U26 (ai.roles.receive.brake, P3) and U27 (ai.carrier.shotErr, P6) U54 (ai.roles.turbo, D-U54-2) and U55 (box-edge line, pin / follow / gapRun / dummy, throughShort; D-U55-*) are such knobs too: off in the pre-U22 pin
  const G = T.gameplay, ft0 = G.dribble.firstTouch.enabled, ah0 = G.kicks.thruPass.ahead_m, tm0 = G.kicks.throwIn.toMate, rb0 = T.ai.roles.receive.brake, se0 = T.ai.carrier.shotErr, tb0 = T.ai.roles.turbo, R = T.ai.roles;
  const u55 = JSON.stringify([T.ai.formations.boxFloor_m, R.pin, R.follow, R.gapRun, R.dummy, T.ai.utility.throughShort]);
  // U57 (ball-out run-on, +35 % power, ground-pass cushion, free-kick set-up) are such knobs too: off in the pin
  const K = G.kicks, SPc = T.ai.setPieces;
  const u57 = JSON.stringify([G.match.outRun_s, G.match.fkSetupWait_s, K.shot.powerMul, K.header.powerMul, K.thruPass.powerMul, K.loftPass.freeKickMul, G.dribble.trapGround_mps, SPc.fkMark ?? null, SPc.fkBox ?? null, SPc.fkZone ?? null]);
  // U58 (foul run-on foulSeq.runOn_s, last-man red cards.lastMan_m, CPU kick-off to a mate ai.setPieces.kickoffToMate) too
  const u58 = JSON.stringify([G.foulSeq.runOn_s, G.cards.lastMan_m, SPc.kickoffToMate]);
  const u58off = () => { G.foulSeq.runOn_s = 0; G.cards.lastMan_m = 0; SPc.kickoffToMate = false; };
  const u58back = () => { [G.foulSeq.runOn_s, G.cards.lastMan_m, SPc.kickoffToMate] = JSON.parse(u58); };
  // U72 (slides that knock the ball away) too
  const Tk = G.tackle, KK = K.tackleKnock, u72 = JSON.stringify([KK.v_mps, KK.vz_mps, Tk.knockNoOwn_s, Tk.ballReach_m, Tk.spill_mps, Tk.spillVz_mps, Tk.victimMul]);
  const u72off = () => { KK.v_mps = [8, 12]; KK.vz_mps = [0, 1]; Tk.knockNoOwn_s = 0.3; Tk.ballReach_m = 0; Tk.spill_mps = 3; Tk.spillVz_mps = 0; Tk.victimMul = 1; };
  const u72back = () => { [KK.v_mps, KK.vz_mps, Tk.knockNoOwn_s, Tk.ballReach_m, Tk.spill_mps, Tk.spillVz_mps, Tk.victimMul] = JSON.parse(u72); };
  // U73 (IQ + offside, 4-man walls, free kick shot; the line distance only above pitchScale 1.5) too
  const M = G.match, OV = G.simulation.overlay, u73 = [T.ai.offside.iq, M.wallSizes, M.wallMin, K.fkShot, SPc.fkLoft, SPc.freeKickShoot_m];
  const u73set = (a) => { [T.ai.offside.iq, M.wallSizes, M.wallMin, K.fkShot, SPc.fkLoft, SPc.freeKickShoot_m] = a; };
  // U73 / U74 (the keeper: leaps, dives along the ground, quicker) too
  const Kp = G.keeper, u74 = [Kp.reflexSaveP, Kp.leapZ_m, Kp.diveSpeed_mps, Kp.lowReach_m, Kp.lowEdgeMul, T.ai.keeper.lowSet_m];
  const u74set = (a) => { [Kp.reflexSaveP, Kp.leapZ_m, Kp.diveSpeed_mps, Kp.lowReach_m, Kp.lowEdgeMul, T.ai.keeper.lowSet_m] = a; };
  const live = G.live;   // U75: advantage, added time, injuries: off in the pin
  const u73off = () => { G.live = null; u73set([null, OV.gameplay.match.wallSizes, 0, null, null, 28]); u74set([0.4, null, 8.8, 0, 0.75, 0]); };
  const u57off = () => { G.match.outRun_s = 0; G.match.fkSetupWait_s = 0; K.shot.powerMul = 1; K.header.powerMul = 1; K.thruPass.powerMul = 1; K.loftPass.freeKickMul = 1; G.dribble.trapGround_mps = 0; SPc.fkMark = undefined; SPc.fkBox = null; SPc.fkZone = null; };
  const u57back = () => { [G.match.outRun_s, G.match.fkSetupWait_s, K.shot.powerMul, K.header.powerMul, K.thruPass.powerMul, K.loftPass.freeKickMul, G.dribble.trapGround_mps, SPc.fkMark, SPc.fkBox, SPc.fkZone] = JSON.parse(u57); if (SPc.fkMark === null) SPc.fkMark = undefined; };
  // U89 (pace, shot power, wall pass, next move, shot sense, passing, trapping) too
  const U = T.ai.utility, C = T.ai.carrier, P = G.player, D = G.dribble;
  const F89 = [[P, 'topSpeed_mps', 11.05], [P, 'speedAttrBase', 0.85], [P, 'speedAttrPerPoint', 0.03], [P, 'withBallMul', 0.92], [P, 'accel_mps2', 36.4], [P, 'decel_mps2', 54.6], [K.shot, 'attrBase', 0.8], [K.shot, 'attrPerPoint', 0.04], [K.shot, 'still', null],
    [K.pass, 'v0Base_mps', 13], [K.pass, 'v0Max_mps', 26], [D, 'trapRelSpeedByAttr_mps', [10, 17]], [D, 'trapLongByAttr_mps', null], [R, 'combo', null], [U, 'next', null], [U, 'vMax', 0.45], [U, 'valueRange_m', 52],
    [U, 'throughPerS', 0.35], [U, 'throughBonus', 0.03], [C, 'shotSense', null], [C, 'passErr', null],
    [G, 'duel', null], [R, 'second', null],   // U92 (duels, loose balls, push) too
    [K.shot, 'top', null]]   // U96 (the hardest shots held back) too
   .map((q) => [...q, q[0][q[1]]]);
  const u89off = () => { for (const q of F89) q[0][q[1]] = q[2]; }, u89back = () => { for (const q of F89) q[0][q[1]] = q[3]; };
  const AR = T.tactics.autoRules, style0 = AR.style;   // U83: the pins are the engine without stars and own styles
  const play = (extra) => {
    AR.style = undefined;
    const st = createMatch(matchSetup(teams, { seed: 100, home: 'BRA', away: 'ENG', halfLength_s: 90, humans: [null, null], T, auto: [true, true], cpuPlan: false, ...extra }));   // U67: no CPU drawings, the U66 hashes hold
    for (const p of st.players) for (const k of Object.keys(p.attr)) if (p.attr[k] > 10) p.attr[k] = Math.round(10 * (p.attr[k] - TRAITS.find((q) => q.key === k).add)) / 10;   // U83: no stars in the pin
    const sim = createSim(T);
    for (let n = 0; n < 60 * 400 && st.phase !== 'end'; n++) sim.step(st, [null, null]);
    assert.equal(st.phase, 'end');
    AR.style = style0;
    return st;
  };
  for (const extra of [{}, { rules: {} }, { rules: { maxSubs: 0, backPass: false } }]) {
    try {
      G.dribble.firstTouch.enabled = false; G.kicks.thruPass.ahead_m = [3, 22]; G.kicks.throwIn.toMate = null; T.ai.roles.receive.brake = false; T.ai.carrier.shotErr = null; T.ai.roles.turbo = null;
      T.ai.formations.boxFloor_m = 0; R.pin = undefined; R.follow = undefined; R.gapRun = undefined; R.dummy = undefined; T.ai.utility.throughShort = undefined;
      u57off(); u58off(); u72off(); u73off(); u89off();
      const st = play(extra);
      assert.deepEqual(st.score, [1, 0]);   // U66: goal, keepers (was 0-0, 723762398); U65: goal ×1.2 and ratings with one decimal (was [0, 1], 2622139361)
      assert.equal(hashState(st), 3042710440, JSON.stringify(extra));
    } finally { G.dribble.firstTouch.enabled = ft0; G.kicks.thruPass.ahead_m = ah0; G.kicks.throwIn.toMate = tm0; T.ai.roles.receive.brake = rb0; T.ai.carrier.shotErr = se0; T.ai.roles.turbo = tb0;
      [T.ai.formations.boxFloor_m, R.pin, R.follow, R.gapRun, R.dummy, T.ai.utility.throughShort] = JSON.parse(u55); u57back(); u58back(); u72back(); u73set(u73); u74set(u74); G.live = live; u89back(); }
    const st = play(extra);
    assert.deepEqual(st.score, [1, 1]);   // U96 (was 1-0, 991366421); U92 (was 0-0, 2774032826); U75: advantage, added time, injuries (was 0-0, 3494455580); U73: IQ and offside, walls (was 0-2, 463737263); U66: goal, keepers, loft assist (was 1-2, 2581971658); U65 goal, tenths: was 0-0; U58 foul run-on / last-man red / kick-off to a mate: was 1-0; U57 run-on / power / cushion / free-kick set-up: was 0-1; U55 low block + its attack: was 0-0; U54 CPU turbo: was 0-1; U27 CPU strike error (ai.carrier.shotErr): was 0-0
    assert.equal(hashState(st), 2909150801, `U22 + U25 + U26 + U27 + U54 + U55 + U57 + U58 + U72 ${JSON.stringify(extra)}`);   // U89 (more goals), was 1107904300 at 0-0; U78 (D-U78-1: handball, indirect free kicks), was 4216451640; U72 (D-U72-2), was 451354811; U65 (D-U65-1, 2), was 141740712; U58 (D-U58-1..3), was 3856102076; U57 (D-U57-*), was 2528535627; U55 low block + its attack (D-U55-*), was 3955155204; U54 CPU turbo (D-U54-2), was 4180694251; U27 CPU strike error, was 2237975688; U26 braking receiver, was 2565690641; U25 throwIn.toMate (R0 throw fix), was 1428595346
  }
});

// ---------------------------------------------------------------------------
// back pass (scripted)
// ---------------------------------------------------------------------------
function put(p, x, y, face = 0) { p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.face = face; p.act = 'idle'; p.actT = 0; }
/** A live match (open play) with everybody but the keeper of team 0 and the kicker moved far upfield. */
function scene(rules, kickerTeam = 0, humans = [null, null], seed = 3) {
  const st = createMatch(matchSetup(teams, { seed, home: 'ENG', away: 'FRA', humans, ...(rules ? { rules } : {}) })), sim = createSim(T);
  for (let k = 0; k < 2000 && st.phase !== 'play'; k++) sim.step(st, [null, null]);
  assert.equal(st.phase, 'play');
  const end = defendedEnd(0, st.half), gy = goalLineY(end), into = intoPitch(end);
  const far = gy + into * 90;
  for (let i = 1; i < 22; i++) if (i !== 11) put(st.players[i], 8 + (i % 11) * 6, far + (i < 11 ? 0 : 4));
  put(st.players[11], CX, goalLineY(1 - end) - into * 1);            // the other keeper in his goal
  put(st.players[0], CX, gy + into * 4, into > 0 ? Math.PI / 2 : -Math.PI / 2);
  const ki = kickerTeam === 0 ? 5 : 16, kp = st.players[ki];
  put(kp, CX + 2, gy + into * 16, into > 0 ? -Math.PI / 2 : Math.PI / 2);
  const b = st.ball;
  b.owner = ki; b.flags = 0; b.x = kp.x; b.y = kp.y - into * 0.5; b.z = 0; b.vx = b.vy = b.vz = 0; b.lastTouch = ki; b.lastTeam = kp.team;
  st.aux.kickId = -1; st.aux.noOwnT = 0; st.aux.shot = 0;
  return { st, sim, ki, gy, into };
}
/** Kick from ki toward the keeper (speed v, loft vz, kick type), then step until the keeper has it (or `ticks`). */
function backPass(o, type, v = 11, vz = 0, ticks = 240) {
  const { st, sim, ki } = o, b = st.ball, k = st.players[0];
  sim.events.length = 0;
  const dx = k.x - b.x, dy = k.y - b.y, d = Math.hypot(dx, dy);
  kick(sim, st, ki, (dx / d) * v, (dy / d) * v, vz, type, -1);
  put(st.players[ki], 4, o.gy + o.into * 60);      // the kicker leaves (no chase of his own slow ball)
  const r = { banned: bpBanned(st, 0), owned: false, held: false, everHeld: false, tGot: -1, released: -1, kickType: null };
  for (let n = 0; n < ticks; n++) {
    const ev = sim.step(st, [null, null]);
    if (b.owner === 0 && !r.owned) { r.owned = true; r.held = !!(b.flags & HELD); r.tGot = n; }
    if (b.owner === 0 && (b.flags & HELD)) r.everHeld = true;
    if (r.owned && r.released < 0) for (const e of ev) if (e.kind === 'kick' && e.by === 0) { r.released = n - r.tGot; r.kickType = e.type; }
    if (r.released >= 0 || st.phase !== 'play') break;
  }
  return r;
}

test('U21 back pass: a team-mate\'s foot pass is played with the feet, then released', () => {
  for (const type of ['pass', 'clear', 'lob']) {
    const r = backPass(scene({ backPass: true }), type, type === 'lob' ? 9 : 11, type === 'lob' ? 2 : 0, 420);
    assert.ok(r.banned, `${type}: banned at the kick`);
    assert.ok(r.owned, `${type}: the keeper gets it`);
    assert.equal(r.held, false, `${type}: not in his hands`);
    assert.equal(r.everHeld, false, `${type}: never HELD`);
    assert.ok(r.released >= 0 && r.released <= 60 * (T.gameplay.keeper.bpMax_s + 0.5), `${type}: released within bpMax_s (${r.released} ticks, ${r.kickType})`);
    assert.ok(r.kickType === 'pass' || r.kickType === 'clear', r.kickType);
  }
});

test('U21 back pass: headers, shots, an opponent\'s ball and the rule off are still caught', () => {
  const cases = [
    [{ backPass: true }, 0, 'header', 7, 0],     // a team-mate's header (allowed)
    [{ backPass: true }, 0, 'shot', 5, 0],       // a (slow) shot: not a deliberate pass
    [{ backPass: true }, 1, 'pass', 5, 0],       // the opponents' ball
    [null, 0, 'pass', 11, 0],                    // rule off: as before
    [{ maxSubs: 3 }, 0, 'pass', 11, 0],
  ];
  for (const [rules, kt, type, v, vz] of cases) {
    const r = backPass(scene(rules, kt), type, v, vz);
    assert.equal(r.banned, false, `${type} ${kt}: not banned`);
    assert.ok(r.owned && r.held, `${JSON.stringify(rules)} ${type} team ${kt}: caught (HELD)`);
  }
});

test('U21 back pass: an opponent\'s touch on the way lifts the ban', () => {
  const o = scene({ backPass: true }), { st, sim } = o;
  kick(sim, st, o.ki, 0, o.into * 9, 0, 'pass', -1);
  assert.ok(bpBanned(st, 0));
  st.ball.lastTouch = 14; st.ball.lastTeam = 1;   // a deflection off an opponent (sim playerContacts)
  assert.equal(bpBanned(st, 0), false);
  st.ball.lastTouch = 3; st.ball.lastTeam = 0;    // … or off another team-mate
  assert.equal(bpBanned(st, 0), false);
  st.ball.lastTouch = 0;                          // the keeper's own touch keeps a live ban
  st.ball.lastTouch = o.ki; assert.ok(bpBanned(st, 0));
  kick(sim, st, 0, 0, -o.into * 20, 5, 'clear', -1);   // the keeper's own kick ends it
  assert.equal(bpBanned(st, 0), false);
});

test('U21 back pass: a human single-player keeper plays it with the outfield controls', () => {
  const o = scene({ backPass: true }, 0, [{ team: 0, solo: true, player: 0 }, null]), { st, sim } = o, b = st.ball;
  const dx = st.players[0].x - b.x, dy = st.players[0].y - b.y, d = Math.hypot(dx, dy);
  kick(sim, st, o.ki, (dx / d) * 11, (dy / d) * 11, 0, 'pass', -1);
  put(st.players[o.ki], 4, o.gy + o.into * 60);
  const idle = createInput(), inp = [idle, null];
  let got = -1, kicked = null, held = false;
  for (let n = 0; n < 400 && !kicked; n++) {
    // once he has it: FIRE pressed for a few ticks, stick upfield (a ground pass)
    if (got >= 0 && n - got > 20) inp[0] = inputFromVector(0, -o.into, n - got < 24, false, createInput());
    const ev = sim.step(st, inp);
    if (b.owner === 0 && got < 0) got = n;
    if (b.owner === 0 && (b.flags & HELD)) held = true;
    for (const e of ev) if (e.kind === 'kick' && e.by === 0) kicked = e;
  }
  assert.ok(got >= 0, 'the human keeper gets the ball');
  assert.equal(held, false, 'never in his hands');
  assert.ok(kicked, 'FIRE plays it'); assert.equal(kicked.type, 'pass');
});
