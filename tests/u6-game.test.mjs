// U6/U6-game (owner round 6, game side): receiver control at the kick (D-U6-game-1/2),
// per-player instructions (D-U6-game-3), swaps / substitutions (D-U6-game-4), ball options
// (D-U6-game-5), the room wire (D-U6-game-6) and the Wikipedia / CSV team import (D-U6-game-7).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadData, makeBot, matchSetup, ROOT } from './helpers/sim-harness.mjs';
import { createMatch, createInput, hashState, clone, inputFromVector, BALL_AUX_KEYS } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { attachTactics, makeTacRec, encodeTac, encodeInst, decodeInst, validateInst, instGroupOf, instLabel, defaultInsts, applyTacticChange } from '../src/game/tactics.js';
import { applySquadChange, squadCheck, subsLeft, subbedOff, lineupSwap, lineupSub, benchOf, startingLineup } from '../src/game/teams.js';
import { normalizeBallOpts, BALL_OPTS, isDefaultBall } from '../src/game/tuning.js';
import { encodeFull, decodeFull, fullTick, MSG } from '../src/net/codec.js';
import { createLoopback } from '../src/net/loopback.js';
import { wireLoopback } from '../src/net/sync.js';
import { buildMatch, checkSquadMsg, checkPick } from '../src/net/room.js';
import { ballTable } from '../tools/qa/tactics-ball.mjs';
import {
  importFromWikitext, parseWikitext, wikitextOf, parseWikiRef, wikiApiUrl, validateTeam, normalizeTeam, teamToCsv, teamFromCsv,
  teamFromPaste, packTeam, unpackTeam, mergeTeams, loadCustomTeams, saveCustomTeams, CUSTOM_KEY, ATTRS,
} from '../src/game/teamimport/index.js';

const readJson = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const TJ = readJson('data/tactics.json'), FORMS = readJson('data/formations.json');
function data() { const D = loadData(); attachTactics(D.T, TJ); return D; }
const { T, teams } = data();
const UP = -Math.PI / 2;

// ---------------------------------------------------------------------------
// item 3: the receiver is the user's from the kick; no AI return pass
// ---------------------------------------------------------------------------
function live(seed = 3) {
  const st = createMatch(matchSetup(teams, { seed, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null] })), sim = createSim(T);
  for (let k = 0; k < 2000 && st.phase !== 'play'; k++) sim.step(st, [null, null]);
  assert.equal(st.phase, 'play');
  return { st, sim };
}
function put(p, x, y, face = 0) { p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.face = face; p.act = 'idle'; p.actT = 0; }
function give(st, i) {
  const p = st.players[i], b = st.ball;
  b.owner = i; b.flags = 0; b.x = p.x + Math.cos(p.face) * 0.4; b.y = p.y + Math.sin(p.face) * 0.4; // lint-allow: test setup
  b.z = 0; b.vx = 0; b.vy = 0; b.vz = 0; b.lastTouch = i; b.lastTeam = p.team;
  st.aux.kickId = -1; st.aux.noOwnT = 0;
  if (p.ctrl < 0) { st.players[st.ctrlOf[0]].ctrl = -1; st.ctrlOf[0] = i; p.ctrl = 0; }
}
function clear(st, team, y0) { for (let k = 1; k < 11; k++) put(st.players[team * 11 + k], 2 + k * 0.8, y0); }

/** Scripted pass from i (34,70) to mate at (mx,my); returns { kick, ctrlAtKick, ownerAfter, returned }. */
function scripted(kind, mx, my, seed = 3, idleAfter = 150) {
  const { st, sim } = live(seed);
  clear(st, 1, 5);
  for (let k = 1; k < 11; k++) if (k !== 7) put(st.players[k], 66 - k * 0.8, 100);   // own team out of the way
  const i = 9, mate = 7;
  put(st.players[i], 34, 70, UP); put(st.players[mate], mx, my); give(st, i);
  const inp = [createInput(), null];
  const fireTicks = kind === 'strong' ? 24 : 3;
  let kick = null, ctrlAtKick = -1, returned = false, mateKicks = 0, ownerAfter = -1;
  for (let t = 0; t < 45 + idleAfter; t++) {
    const before = kick;
    if (!kick) {
      if (kind === 'lob') inputFromVector(mx - 34, my - 70, false, t < 2, inp[0]);
      else if (kind === 'chip') inputFromVector(0, 1, t < 3, false, inp[0]);          // back + tap (backFireChip on)
      else inputFromVector(mx - 34, my - 70, t < fireTicks, false, inp[0]);
    } else inputFromVector(0, 0, false, false, inp[0]);                               // hands off: neutral stick, no buttons
    for (const e of sim.step(st, inp)) {
      if (e.kind !== 'kick') continue;
      if (!kick && e.by === i) { kick = { ...e }; ctrlAtKick = st.ctrlOf[0]; }
      else if (kick && e.by === mate) { mateKicks++; if (e.to === i) returned = true; }
    }
    if (kick && before && st.ball.owner === i) returned = true;
    if (kick && st.ball.owner === mate) ownerAfter = mate;
  }
  return { kick, ctrlAtKick, ownerAfter, returned, mateKicks, ctrlEnd: st.ctrlOf[0] };
}

for (const [kind, mx, my, type] of [['tap', 35, 55, 'pass'], ['tap', 44, 52, 'pass'], ['strong', 34, 45, 'pass'], ['lob', 36, 50, 'lob'], ['chip', 34, 52, 'chip']]) {
  test(`human ${kind} pass to (${mx},${my}): control on the receiver in the kick tick, kick.to set, no return pass`, () => {
    const C = T.gameplay.controls, chip0 = C.backFireChip;
    if (kind === 'chip') C.backFireChip = true;
    try {
      const r = scripted(kind, mx, my);
      assert.ok(r.kick, 'a kick');
      assert.equal(r.kick.type, type);
      assert.equal(r.kick.to, 7, 'kick event names the receiver');
      assert.equal(r.ctrlAtKick, 7, 'control moved to the receiver in the kick tick');
      assert.equal(r.returned, false, 'the receiver never gives the ball back by himself');
      assert.equal(r.mateKicks, 0, 'a human-controlled receiver does not kick on his own');
      assert.equal(r.ctrlEnd, 7);
    } finally { C.backFireChip = chip0; }
  });
}

test('every human kick with a receiver hands control over in that tick (bots, both slots, 2 × 5400 ticks)', (t) => {
  const byType = {};
  let n = 0, bad = 0;
  for (const seed of [11, 12]) {
    const st = createMatch(matchSetup(teams, { seed, home: 'BRA', away: 'GER', humans: [{ team: 0 }, { team: 1 }], halfLength_s: 90 }));
    const sim = createSim(T), b0 = makeBot(0), b1 = makeBot(1);
    for (let k = 0; k < 5400 && st.phase !== 'end'; k++) {
      const ctrlBefore = [st.ctrlOf[0], st.ctrlOf[1]];
      for (const e of sim.step(st, [b0(st), b1(st)])) {
        if (e.kind !== 'kick' || e.to === undefined || e.to < 0) continue;
        const slot = ctrlBefore.indexOf(e.by);
        if (slot < 0 || st.players[e.to].team !== st.players[e.by].team) continue;
        n++; byType[e.type] = (byType[e.type] ?? 0) + 1;
        if (st.ctrlOf[slot] !== e.to) bad++;
      }
    }
  }
  t.diagnostic(`human kicks with a receiver: ${n} ${JSON.stringify(byType)}; not handed over: ${bad}`);
  assert.ok(n >= 20, `enough human passes (${n})`);
  assert.equal(bad, 0);
});

test('CPU passes keep the U5 behaviour: kick.to set, no control change for CPU teams', () => {
  const st = createMatch(matchSetup(teams, { seed: 4, home: 'ESP', away: 'ITA', humans: [null, null], halfLength_s: 60 }));
  const sim = createSim(T);
  let to = 0;
  for (let k = 0; k < 3000; k++) for (const e of sim.step(st, [null, null])) if (e.kind === 'kick' && e.to >= 0) to++;
  assert.ok(to > 10);
  assert.deepEqual([st.ctrlOf[0], st.ctrlOf[1]], [-1, -1]);
});

// ---------------------------------------------------------------------------
// item 2: per-player instructions
// ---------------------------------------------------------------------------
test('instructions: encode / decode / validate / labels, state + hash + FULL carry them', () => {
  for (const o of [{ move: 3, press: 2, mark: 1 }, { move: 0, press: 1, mark: 2 }, { move: 7, press: 3, mark: 3 }]) assert.deepEqual(decodeInst(encodeInst(o)), o);
  const form = '4-2-3-1';
  const groups = Array.from({ length: 11 }, (_, k) => instGroupOf(T, form, k));
  assert.deepEqual(groups, ['GK', 'FB', 'CB', 'CB', 'FB', 'CM', 'CM', 'W', 'AM', 'W', 'ST']);
  const inst = defaultInsts(); inst[1] = encodeInst({ move: 1 }); inst[8] = encodeInst({ move: 1, press: 1, mark: 1 });
  assert.ok(validateInst(T, form, inst));
  assert.equal(instLabel(T, form, 1, inst[1]), 'OVERLAP');
  assert.equal(instLabel(T, form, 8, inst[8]), 'RUN IN BEHIND · PRESS · TIGHT');
  assert.equal(validateInst(T, form, inst.slice(0, 10)), false);
  assert.equal(validateInst(T, form, Object.assign(defaultInsts(), { 0: encodeInst({ move: 3 }) })), false, 'GK has 2 move options');
  const mk = (insts) => createMatch(matchSetup(teams, { seed: 5, home: 'ENG', away: 'FRA', formations: [form, null], insts }));
  const a = mk([inst, null]), b = mk(null);
  assert.deepEqual(a.inst[0], inst);
  assert.notEqual(hashState(a), hashState(b), 'instructions are part of the hash');
  const back = decodeFull(encodeFull(a), clone(b));
  assert.deepEqual(back.inst[0], inst); assert.equal(hashState(back), hashState(a));
  // a formation change resets the instructions (groups follow the slots)
  applyTacticChange(T, a, 0, { form: '4-4-2' });
  assert.deepEqual(a.inst[0], defaultInsts());
});

test('instructions move their metric the expected way (tools/qa/tactics-inst.mjs, small run)', async (t) => {
  const { probe } = await import('../tools/qa/tactics-inst.mjs');
  const { loadAll } = await import('../tools/qa/fun.mjs');
  const L = loadAll();
  // the four largest effects of the n = 16 run (docs/tracking/CHANGELOG U6/U6-game); small runs are noisy for the rest
  for (const id of ['FB.overlap', 'FB.inverted', 'W.hug', 'GK.line']) {
    const r = probe(L.T, L.teams, id, { n: 4, half: 90 });
    t.diagnostic(`${id}: ${r.metric} ${r.base[r.metric].toFixed(2)} → ${r.inst[r.metric].toFixed(2)}`);
    assert.ok(r.ok, `${id} moves ${r.metric} the expected way`);
  }
});

// ---------------------------------------------------------------------------
// item 1: line-up edits, swaps and substitutions
// ---------------------------------------------------------------------------
test('pre-match line-up helpers', () => {
  const team = teams.teams[0], l = startingLineup(team, '4-4-2', T);
  assert.equal(l.length, 11);
  assert.deepEqual(lineupSwap(l, 1, 2).slice(0, 3), [l[0], l[2], l[1]]);
  const bench = benchOf(team, l);
  assert.equal(bench.length, team.players.length - 11);
  const l2 = lineupSub(l, 9, bench[bench.length - 1].num);
  assert.equal(l2[9], bench[bench.length - 1].num); assert.ok(!l2.includes(l[9]));
  const l3 = lineupSub(l, 9, l[10]);           // a starter into another slot = swap
  assert.equal(l3[9], l[10]); assert.equal(l3[10], l[9]);
});

function midMatch(seed = 21) {
  const setup = matchSetup(teams, { seed, home: 'NED', away: 'ITA', humans: [{ team: 0 }, null], halfLength_s: 120 });
  const st = createMatch(setup), sim = createSim(T), bot = makeBot(0);
  for (let k = 0; k < 1500; k++) sim.step(st, [bot(st), null]);
  return { setup, st, sim, bot };
}

test('swap and substitution: rules, limits, events, determinism', () => {
  const { setup, st, sim, bot } = midMatch();
  const team = setup.teams[0], on = st.players.slice(0, 11).map((p) => p.num);
  const bench = team.players.filter((p) => !on.includes(p.num));
  // swap
  const a = st.players[5], b = st.players[8], ax = a.x, an = a.num, bn = b.num, ctrl = st.ctrlOf[0];
  const ctrlNum = st.players[ctrl].num;
  const ev = applySquadChange(T, st, 0, { kind: 'swap', a: an, b: bn });
  assert.deepEqual({ kind: ev.kind, type: ev.type, team: ev.team, out: ev.out, in: ev.in }, { kind: 'sub', type: 'swap', team: 0, out: an, in: bn });
  assert.equal(st.players[8].num, an); assert.equal(st.players[8].x, ax, 'he keeps his spot');
  assert.equal(st.players[st.ctrlOf[0]].num, ctrlNum, 'the controlled man stays controlled');
  assert.equal(st.players[st.ctrlOf[0]].ctrl, 0);
  // substitution: at a dead ball only (U6-fix, D-U6-fix-game-3)
  const out = st.players[9].num, inn = bench[0].num, phase0 = st.phase;
  st.phase = 'play';
  assert.equal(squadCheck(T, st, 0, { kind: 'sub', out, in: inn }, team).why, 'phase', 'no sub with the ball in play');
  assert.ok(squadCheck(T, st, 0, { kind: 'swap', a: st.players[3].num, b: st.players[4].num }, team).ok, 'a swap is fine in play');
  const gkNum = st.players[0].num, outfield = bench.find((p) => p.pos !== 'GK').num;
  assert.equal(squadCheck(T, st, 0, { kind: 'swap', a: gkNum, b: st.players[4].num }, team).why, 'keeper', 'no outfielder into the keeper slot');
  st.phase = 'foul';     // a dead ball
  assert.equal(squadCheck(T, st, 0, { kind: 'sub', out: gkNum, in: outfield }, team).why, 'keeper');
  assert.deepEqual(squadCheck(T, st, 0, { kind: 'sub', out, in: inn }, team), { ok: true, why: '' });
  applySquadChange(T, st, 0, { kind: 'sub', out, in: inn }, team);
  assert.equal(st.players[9].num, inn); assert.equal(st.players[9].stamina, 1);
  assert.equal(subsLeft(T, st, 0), 4); assert.deepEqual(subbedOff(st, 0), [out]);
  assert.equal(squadCheck(T, st, 0, { kind: 'sub', out: inn, in: out }, team).why, 'reentry');
  assert.equal(squadCheck(T, st, 0, { kind: 'sub', out: st.players[3].num, in: st.players[4].num }, team).why, 'onpitch');
  assert.equal(squadCheck(T, st, 0, { kind: 'sub', out: 77, in: bench[1].num }, team).why, 'unknown');
  assert.equal(squadCheck(T, st, 0, { kind: 'swap', a: an, b: an }).why, 'same');
  for (let k = 1; k <= 4; k++) assert.ok(applySquadChange(T, st, 0, { kind: 'sub', out: st.players[k].num, in: bench[k].num }, team), `sub ${k + 1}`);
  assert.equal(subsLeft(T, st, 0), 0);
  const extra = { ...team, players: [...team.players, { ...team.players[team.players.length - 1], num: 40 }] };
  assert.equal(squadCheck(T, st, 0, { kind: 'sub', out: st.players[6].num, in: 40 }, extra).why, 'limit');
  assert.ok(squadCheck(T, st, 0, { kind: 'swap', a: st.players[6].num, b: st.players[7].num }).ok, 'swaps are unlimited');
  assert.equal(subbedOff(st, 0).length, 5);
  st.players[6].sentOff = true;
  assert.equal(squadCheck(T, st, 0, { kind: 'swap', a: st.players[6].num, b: st.players[7].num }).why, 'sentoff');
  st.players[6].sentOff = false;
  st.phase = phase0;
  // determinism: the same change on a copy at the same tick → the same future
  const c = clone(st), sim2 = createSim(T), bot2 = makeBot(0);
  for (let k = 0; k < 900; k++) { sim.step(st, [bot(st), null]); sim2.step(c, [bot2(c), null]); }
  assert.equal(hashState(st), hashState(c));
  // FULL carries subs / subOff
  const back = decodeFull(encodeFull(st), clone(createMatch(setup)));
  assert.equal(hashState(back), hashState(st));
  assert.deepEqual(subbedOff(back, 0), subbedOff(st, 0));
});

test('squad changes are refused at full time; checkSquadMsg validates the wire form', () => {
  const { st } = midMatch(22);
  st.phase = 'end';
  assert.equal(squadCheck(T, st, 0, { kind: 'swap', a: st.players[1].num, b: st.players[2].num }).why, 'phase');
  assert.deepEqual(checkSquadMsg({ kind: 'sub', out: 9, in: 14, junk: 1 }), { kind: 'sub', out: 9, in: 14 });
  assert.equal(checkSquadMsg({ kind: 'sub', out: 0, in: 14 }), null);
  assert.equal(checkSquadMsg({ kind: 'swap', a: 2, b: '3' }), null);
  assert.equal(checkSquadMsg({ kind: 'x' }), null);
});

/** Host + guest over the lossy loopback; `act(hs, host, k)` may change the host state (then a FULL is sent). */
function loop(setup, ticks, act, seed = 3) {
  const hs = createMatch(setup);
  const link = createLoopback({ latencyMs: 60, jitterMs: 15, loss: 0.05, seed });
  const { host, guest } = wireLoopback(link, { T, state: hs, sim: createSim(T) }, { T, state: createMatch(setup), sim: createSim(T), now: () => link.now });
  const scratch = createMatch(setup), recv = link.b.onmessage, hh = new Map(), pre = new Map();
  const r = { checks: 0, bad: 0, maxFull: 0 };
  link.b.onmessage = (ch, d) => {
    if (typeof d !== 'string' && d[0] === MSG.FULL) {
      r.maxFull = Math.max(r.maxFull, d.length);
      const h = hh.get(fullTick(d)); if (h !== undefined) { r.checks++; const g = hashState(decodeFull(d, scratch)); if (g !== h && g !== pre.get(fullTick(d))) r.bad++; }   // the change tick's routine FULL predates the change
    }
    recv(ch, d);
  };
  const hb = makeBot(0), gb = makeBot(1), idle = createInput();
  let t = 0;
  for (let k = 0; k < ticks; k++) {
    t += 1000 / 60; link.advance(t);
    if (act) { const h0 = hh.get(hs.tick); if (act(hs, k)) { pre.set(hs.tick, h0); hh.set(hs.tick, hashState(hs)); host.sendKeyframe(); } }
    host.tick(hb(hs), t);
    hh.set(hs.tick, hashState(hs));
    link.advance(t);
    guest.frame(t, guest.started ? gb(guest.view) : idle);
  }
  r.host = hs; r.guest = guest;
  return r;
}

test('online: mid-match substitution + swap (host-authoritative FULL), custom ball, instructions → 0 hash mismatches', (t) => {
  const inst = defaultInsts(); inst[1] = encodeInst({ move: 2 });
  const setup = matchSetup(teams, { seed: 31, home: 'POR', away: 'MEX', humans: [{ team: 0 }, { team: 1 }], halfLength_s: 150,
    insts: [inst, null], ball: normalizeBallOpts({ speed: 1.2, gravity: 1.3 }) });
  let ev = null;
  const team1 = setup.teams[1];
  const r = loop(setup, 4200, (hs, k) => {
    if (k >= 1800 && !ev && hs.phase !== 'play') { const out = hs.players[20].num; const inn = team1.players.find((p) => !hs.players.slice(11).some((q) => q.num === p.num)).num; ev = applySquadChange(T, hs, 1, { kind: 'sub', out, in: inn }, team1); return true; }
    if (k === 2400) return !!applySquadChange(T, hs, 0, { kind: 'swap', a: hs.players[2].num, b: hs.players[3].num });
    return false;
  });
  t.diagnostic(`keyframes ${r.checks} (${r.bad} bad), FULL max ${r.maxFull} B`);
  assert.ok(ev); assert.ok(r.checks > 40); assert.equal(r.bad, 0);
  assert.ok(r.maxFull < 4096);
  const v = r.guest.view;
  assert.equal(v.players[20].num, ev.in, 'the guest sees the substitute');
  assert.equal(v.aux.subs1, 1);
  assert.equal(v.aux.bpSpeed, 1.2); assert.equal(v.aux.bpGrav, 1.3);
  assert.deepEqual(v.inst[0], inst);
});

// ---------------------------------------------------------------------------
// item 5: ball options
// ---------------------------------------------------------------------------
test('ball options: normalize, ranges, state aux, sim uses them, every option moves its number', () => {
  assert.ok(isDefaultBall(normalizeBallOpts(null)));
  const o = normalizeBallOpts({ speed: 9, gravity: 0.123, drag: -1, curl: 'x' });
  assert.equal(o.speed, BALL_OPTS.find((d) => d.key === 'speed').max); assert.equal(o.drag, 0); assert.equal(o.curl, 1);
  const base = ballTable(T), at = (opts) => ballTable(T, opts);
  assert.ok(at({ speed: 1.3 }).pass20.t_s < base.pass20.t_s, 'faster ball: pass arrives sooner');
  assert.ok(at({ gravity: 1.5 }).lob.hang_s < base.lob.hang_s, 'heavier ball: lob comes down sooner');
  assert.ok(at({ drag: 2 }).shot20.mean_mps < base.shot20.mean_mps, 'more air drag: slower shot');
  assert.ok(at({ friction: 1.6 }).roll15.dist_m < base.roll15.dist_m, 'more friction: shorter roll');
  // the match state carries the options (hashed, FULL), and the sim plays them
  const mk = (ball) => createMatch(matchSetup(teams, { seed: 8, home: 'ENG', away: 'FRA', humans: [null, null], ball }));
  const a = mk({ speed: 1.4 }), b = mk(null);
  assert.equal(a.aux.bpSpeed, 1.4); for (const k of BALL_AUX_KEYS) assert.equal(b.aux[k], 1);
  assert.notEqual(hashState(a), hashState(b));
  const sa = createSim(T), sb = createSim(T);
  for (let k = 0; k < 1200; k++) { sa.step(a, [null, null]); sb.step(b, [null, null]); }
  assert.notEqual(hashState(a), hashState(b), 'a different ball plays differently');
  const back = decodeFull(encodeFull(a), clone(b));
  assert.equal(hashState(back), hashState(a));
  // a guest decoding the FULL into a default-ball state continues identically
  const s2 = createSim(T);
  for (let k = 0; k < 600; k++) { sa.step(a, [null, null]); s2.step(back, [null, null]); }
  assert.equal(hashState(back), hashState(a));
});

// ---------------------------------------------------------------------------
// item 4: Wikipedia / CSV / paste import
// ---------------------------------------------------------------------------
const FIX = path.join(ROOT, 'tests/fixtures/wiki');
const fx = (f) => fs.readFileSync(path.join(FIX, f), 'utf8');

test('wiki refs and API url', () => {
  assert.deepEqual(parseWikiRef('https://es.wikipedia.org/wiki/Selecci%C3%B3n_de_f%C3%BAtbol_de_Espa%C3%B1a'), { lang: 'es', title: 'Selección de fútbol de España' });
  assert.deepEqual(parseWikiRef('en:1986 FIFA World Cup squads'), { lang: 'en', title: '1986 FIFA World Cup squads' });
  assert.deepEqual(parseWikiRef('https://en.m.wikipedia.org/wiki/Spain_national_football_team#Players'), { lang: 'en', title: 'Spain national football team' });
  assert.equal(parseWikiRef(''), null);
  assert.match(wikiApiUrl({ lang: 'es', title: 'Selección de fútbol de España' }), /^https:\/\/es\.wikipedia\.org\/w\/api\.php\?action=parse&page=Selecci%C3%B3n_de_f%C3%BAtbol_de_Espa%C3%B1a&prop=wikitext/);
});

// U6-fix (D-U6-fix-game-5): the fixtures carry invented names (tools/teams/scramble-fixture.mjs), not real people
const CASES = [
  { f: 'en-1986-fifa-world-cup-squads.json', title: '1986 FIFA World Cup squads', squads: 4, squad: 'Argentina', n: 22, coach: 'Nilo Faraquí', has: ['Belo Vorñeztes', 10, 'MF'], year: 1986 },
  { f: 'en-1998-fifa-world-cup-squads.json', title: '1998 FIFA World Cup squads', squads: 4, squad: 'France', n: 22, coach: 'Palmo Vordomi', has: ['Yago Zañezpe', 10, 'MF'], year: 1998 },
  { f: 'en-spain-national-football-team.json', title: 'Spain national football team', squads: 2, squad: 0, n: 28, has: ['Belo Siñez', 23, 'GK'], name: 'Spain' },
  { f: 'es-copa-mundial-1986-espana.synthetic.wikitext', title: 'Anexo:Equipos participantes en la Copa Mundial de Fútbol de 1986', squads: 2, squad: 'España', n: 22, coach: 'Nilo Lamonsko', has: ['Ilan Zanope', 1, 'GK'], year: 1986, birth: ['Ilan Zanope', 1961] },
  { f: 'es-seleccion-espana.synthetic.wikitext', title: 'Selección de fútbol de España', squads: 1, squad: 0, n: 28, coach: 'Quino Quídalfa', has: ['Belo Siñez', 23, 'GK'], name: 'España' },
];
for (const c of CASES) {
  test(`wiki parser: ${c.f}`, (t) => {
    const parsed = parseWikitext(wikitextOf(fx(c.f)), { title: c.title });
    assert.equal(parsed.squads.length, c.squads);
    const k = typeof c.squad === 'number' ? c.squad : parsed.squads.findIndex((s) => s.heading === c.squad);
    const sq = parsed.squads[k];
    assert.ok(sq, 'squad found');
    assert.equal(sq.players.length, c.n);
    if (c.coach) assert.equal(sq.coach, c.coach);
    const p = sq.players.find((q) => q.name === c.has[0]);
    assert.ok(p, `${c.has[0]} listed`); assert.equal(p.num, c.has[1]); assert.equal(p.pos, c.has[2]);
    assert.ok(sq.players.every((q) => ['GK', 'DF', 'MF', 'FW'].includes(q.pos)));
    if (c.birth) assert.equal(sq.players.find((q) => q.name === c.birth[0]).birth.y, c.birth[1]);
    const r = importFromWikitext(fx(c.f), { title: c.title, squad: c.squad, formations: FORMS, teamsJson: teams });
    const v = validateTeam(r.team, { formations: FORMS });
    t.diagnostic(`${r.team.code} ${r.team.name} ${r.team.formation} tier ${r.team.tier}, ${r.team.players.length} players; warnings ${r.warnings.length}`);
    assert.ok(v.ok, v.errors.join('; '));
    if (c.year) assert.equal(r.team.year, c.year);
    if (c.name) assert.ok(r.team.name.startsWith(c.name));
    assert.match(r.team.code, /^[A-Z][A-Z0-9]{2}$/); assert.match(r.team.code, /\d/, 'custom codes carry a digit');
    assert.ok(!teams.teams.some((x) => x.code === r.team.code));
    assert.deepEqual(importFromWikitext(fx(c.f), { title: c.title, squad: c.squad, formations: FORMS, teamsJson: teams }).team, r.team, 'deterministic');
  });
}

test('stat estimation sanity on the 1986 + 1998 fixture squads (8 teams)', (t) => {
  const pos = { GK: [], DF: [], MF: [], FW: [] };
  let capsHi = 0, capsLo = 0, nHi = 0, nLo = 0, teamsN = 0;
  const mean = (p) => ATTRS.filter((k) => k !== 'keeping').reduce((a, k) => a + p[k], 0) / 9;
  for (const [f, title] of [['en-1986-fifa-world-cup-squads.json', '1986 FIFA World Cup squads'], ['en-1998-fifa-world-cup-squads.json', '1998 FIFA World Cup squads']]) {
    const n = parseWikitext(wikitextOf(fx(f))).squads.length;
    for (let k = 0; k < n; k++) {
      const { team } = importFromWikitext(fx(f), { title, squad: k, formations: FORMS });
      assert.ok(validateTeam(team, { formations: FORMS }).ok, `${team.name}`);
      teamsN++;
      for (const p of team.players) {
        for (const a of ATTRS) assert.ok(Math.abs(10 * p[a] - Math.round(10 * p[a])) < 1e-9 && p[a] >= 1 && p[a] <= 10, `${p.name} ${a}`);
        pos[p.pos].push(p);
      }
      const sorted = team.players.filter((p) => p.pos !== 'GK' && p.caps !== undefined).sort((a, b) => b.caps - a.caps);
      const q = Math.floor(sorted.length / 4);
      for (const p of sorted.slice(0, q)) { capsHi += mean(p); nHi++; }
      for (const p of sorted.slice(-q)) { capsLo += mean(p); nLo++; }
    }
  }
  const avg = (arr, k) => arr.reduce((a, p) => a + p[k], 0) / arr.length;
  const line = (k) => `${k} GK ${avg(pos.GK, k).toFixed(1)} DF ${avg(pos.DF, k).toFixed(1)} MF ${avg(pos.MF, k).toFixed(1)} FW ${avg(pos.FW, k).toFixed(1)}`;
  t.diagnostic(`${teamsN} teams; ${line('keeping')}; ${line('shooting')}; ${line('tackling')}; ${line('passing')}; top-caps quartile ${(capsHi / nHi).toFixed(2)} vs bottom ${(capsLo / nLo).toFixed(2)}`);
  assert.equal(teamsN, 8);
  assert.ok(avg(pos.GK, 'keeping') >= 6 && avg(pos.DF, 'keeping') === 1);
  assert.ok(avg(pos.FW, 'shooting') > avg(pos.MF, 'shooting') && avg(pos.MF, 'shooting') > avg(pos.DF, 'shooting'));
  assert.ok(avg(pos.DF, 'tackling') > avg(pos.FW, 'tackling') + 2);
  assert.ok(avg(pos.MF, 'passing') > avg(pos.FW, 'passing'));
  assert.ok(capsHi / nHi > capsLo / nLo + 0.5, 'more caps → better player');
  // the attribute spread looks like the shipped teams' (no runaway 10s)
  const all = [...pos.DF, ...pos.MF, ...pos.FW], tens = all.filter((p) => ATTRS.some((k) => p[k] === 10)).length;
  assert.ok(tens / all.length < 0.25, `players with a 10: ${(100 * tens / all.length).toFixed(1)} %`);
});

test('CSV and pack round trips; normalizeTeam sanitizes hostile data; paste import', () => {
  const { team } = importFromWikitext(fx('en-1986-fifa-world-cup-squads.json'), { title: '1986 FIFA World Cup squads', squad: 'Brazil', formations: FORMS, teamsJson: teams });
  assert.deepEqual(packTeam(teamFromCsv(teamToCsv(team))), packTeam(team));
  const w = JSON.stringify(packTeam(team));
  assert.deepEqual(packTeam(unpackTeam(JSON.parse(w))), packTeam(team));
  assert.ok(w.length < 2600, `packed ${w.length} B`);
  // hostile / broken
  const bad = JSON.parse(JSON.stringify(team));
  bad.name = '<img src=x onerror=alert(1)>' + 'x'.repeat(200); bad.code = 'lower'; bad.formation = '9-0-1';
  bad.players[0].speed = 99; bad.players[1].num = bad.players[2].num; bad.players[3].look = { skin: 'z', hairStyle: 'mohawk' };
  bad.kits.home.shirt = 'javascript:'; bad.players.push({ junk: true }, null, 'x');
  const n = normalizeTeam(bad, { formations: FORMS });
  assert.ok(n && validateTeam(n, { formations: FORMS }).ok, JSON.stringify(validateTeam(n, { formations: FORMS }).errors));
  assert.ok(!/[<>]/.test(n.name) && n.name.length <= 32);
  assert.equal(n.players[0].speed, 10); assert.equal(new Set(n.players.map((p) => p.num)).size, n.players.length);
  assert.equal(n.players[3].look.hairStyle, 'short'); assert.match(n.kits.home.shirt, /^#[0-9A-F]{6}$/);
  assert.equal(normalizeTeam({ players: [{ name: 'A', pos: 'GK' }] }), null, 'cannot field 11');
  assert.equal(unpackTeam({ v: 2 }), null);
  // a pasted squad table (invented names; e.g. copied by hand from a stats site)
  const paste = ['#\tPlayer\tPosition\tMarket value',
    ...['Goalkeeper', 'Goalkeeper', 'Centre-Back', 'Centre-Back', 'Centre-Back', 'Left-Back', 'Right-Back', 'Defensive Midfield', 'Central Midfield', 'Central Midfield', 'Attacking Midfield', 'Left Winger', 'Right Winger', 'Centre-Forward', 'Centre-Forward', 'Portero', 'Delantero centro']
      .map((pos, k) => `${k + 1}\tInvented Player${String.fromCharCode(65 + k)}\t${pos}\t€${(k * 7 % 60) + 5}.00m`)].join('\n');
  const pt = teamFromPaste(paste, { name: 'Paste FC', formations: FORMS });
  assert.ok(pt && validateTeam(pt, { formations: FORMS }).ok);
  assert.equal(pt.players.length, 17); assert.equal(pt.players.filter((p) => p.pos === 'GK').length, 3);
  // storage helpers + merge (a custom team with a shipped code replaces it)
  const mem = new Map(), S = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  saveCustomTeams(S, [team, pt]);
  assert.ok(mem.has(CUSTOM_KEY));
  assert.deepEqual(loadCustomTeams(S, { formations: FORMS }).map((x) => x.code), [team.code, pt.code]);
  const merged = mergeTeams(teams, [team, { ...pt, code: 'BRA' }]);
  assert.equal(merged.teams.length, teams.teams.length + 1);
  assert.equal(merged.teams.find((x) => x.code === 'BRA').name, 'Paste FC');
  assert.equal(teams.teams.find((x) => x.code === 'BRA').name, 'Brazil', 'shipped list untouched');
});

test('custom teams play: vs CPU offline, and through the room setup (both peers build the same match)', (t) => {
  const imp = (f, title, squad) => importFromWikitext(fx(f), { title, squad, formations: FORMS, teamsJson: teams }).team;
  const arg = imp('en-1986-fifa-world-cup-squads.json', '1986 FIFA World Cup squads', 'Argentina');
  const fra = imp('en-1998-fifa-world-cup-squads.json', '1998 FIFA World Cup squads', 'France');
  const merged = mergeTeams(teams, [arg, fra]);
  const st = createMatch(matchSetup(merged, { seed: 2, home: arg.code, away: fra.code, humans: [{ team: 0 }, null], halfLength_s: 30, T, auto: [false, true] }));
  assert.equal(st.players[0].num, arg.players.find((p) => p.starter && p.pos === 'GK').num);
  const sim = createSim(T), bot = makeBot(0);
  let goals = 0;
  while (st.phase !== 'end') for (const e of sim.step(st, [bot(st), null])) if (e.kind === 'goal') goals++;
  t.diagnostic(`custom vs custom 2×30 s: ${st.score.join('-')}`);
  // room wire: the host's config (JSON, as sent) → identical matches on both sides
  const config = { home: arg.code, away: fra.code, seed: 77, offside: true, custom: [packTeam(arg), packTeam(fra)], ball: normalizeBallOpts({ speed: 1.1 }) };
  const wire = JSON.stringify({ t: 'setup', config, token: 'x'.repeat(16), tune: 123456789, rejoin: false });
  const plainWire = JSON.stringify({ t: 'setup', config: { ...config, custom: undefined, ball: undefined }, token: 'x'.repeat(16), tune: 123456789, rejoin: false });
  t.diagnostic(`setup message ${wire.length} B with two custom teams (${wire.length - plainWire.length} B for the teams + ball), was ${plainWire.length} B`);
  assert.ok(wire.length < 8192);
  const H = buildMatch({ T, teams }, config), G = buildMatch({ T, teams }, JSON.parse(wire).config);
  assert.equal(hashState(H.state), hashState(G.state));
  assert.equal(H.setup.teams[0].code, arg.code); assert.equal(G.setup.teams[1].name, fra.name);
  assert.equal(H.state.aux.bpSpeed, 1.1);
  // a guest pick carrying its own custom team is accepted and normalized
  const pick = checkPick(T, { tac: encodeTac(makeTacRec(T, 'equilibrado')), custom: packTeam(fra) }, '4-4-2');
  assert.ok(pick); assert.equal(pick.custom.code, fra.code);
});
