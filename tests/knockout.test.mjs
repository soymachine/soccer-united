// Knockout matches (cup): extra time (halves 3/4 of halfLength/3, minutes 90–120) and the
// penalty shootout (phase 'shootout', aux.so*), matchResult(), the opt-in flag plumbing,
// determinism / clone / FULL keyframe, and normal matches unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import { createMatch, createInput, inputFromVector, hashState, clone, PHASES, EVENT_KINDS, KO_AUX_KEYS } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import {
  halfLength, gameMinute, matchResult, shootoutWinner, shootoutTaker, shootoutNextTeam, ET_FRACTION, SHOOTOUT_END,
} from '../src/game/rules.js';
import { defendedEnd, attackedEnd } from '../src/game/pitch.js';
import { encodeFull, decodeFull } from '../src/net/codec.js';
import { createHud } from '../src/game/hud.js';
import { createLayer } from '../src/engine/render/font.js';

const { T, teams } = loadData();
const HALF = 12;      // s per half (extra-time halves 4 s)

function newMatch(o = {}) {
  return createMatch(matchSetup(teams, { seed: 2, home: 'ENG', away: 'FRA', humans: [null, null], halfLength_s: HALF, ...o }));
}

/** Run to 'end' (or maxTicks), recording phase changes, whistles, goals and shootout kicks. */
function run(st, { sim = createSim(T), inputs = [createInput(), createInput()], maxTicks = 30000, onTick = null } = {}) {
  const log = [];
  let n = 0;
  while (st.phase !== 'end' && n < maxTicks) {
    const ev = sim.step(st, inputs); n++;
    for (const e of ev) {
      if (e.kind === 'phase' || e.kind === 'whistle' || e.kind === 'goal' || e.kind === 'shootout') log.push({ ...e, half: st.half, clock: st.clock, score: st.score.slice() });
    }
    if (onTick) onTick(st, ev);
  }
  return log;
}

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------
test('shootoutWinner: early decision in the first five, then sudden death', () => {
  assert.equal(shootoutWinner(0, 0, 0, 0), -1);
  // 3-0 after 3 kicks each: 0 + 2 left < 3 → team 0 has won
  assert.equal(shootoutWinner(3, 3, 0, 3), 0);
  // 3-0 after team 0's 3rd, team 1 has taken 2: 0 + 3 left = 3, not < 3 → open
  assert.equal(shootoutWinner(3, 3, 0, 2), -1);
  // 4-2 after 4 each: team 1 can reach 3 < 4 → won
  assert.equal(shootoutWinner(4, 4, 2, 4), 0);
  // 2-4 after 4 / 5: team 0 can reach 3 < 4 → team 1
  assert.equal(shootoutWinner(2, 4, 4, 5), 1);
  // 4-4 after 5 / 4: team 1's last kick still to come
  assert.equal(shootoutWinner(4, 5, 4, 4), -1);
  // 4-3 after 5 / 4: team 1 can still level with its 5th
  assert.equal(shootoutWinner(4, 5, 3, 4), -1);
  // 4-2 after 5 / 4: team 1 can reach 3 < 4
  assert.equal(shootoutWinner(4, 5, 2, 4), 0);
  // level after 5 each → sudden death
  assert.equal(shootoutWinner(4, 5, 4, 5), -1);
  assert.equal(shootoutWinner(5, 6, 4, 5), -1, 'sudden death: the second kicker has not kicked yet');
  assert.equal(shootoutWinner(5, 6, 4, 6), 0);
  assert.equal(shootoutWinner(5, 6, 6, 6), 1);
  assert.equal(shootoutWinner(9, 12, 9, 12), -1);
  assert.equal(shootoutWinner(9, 13, 10, 13), 1);
  // the first kicker may be team 1 (counts 5 / 6)
  assert.equal(shootoutWinner(4, 5, 5, 6), -1);
  assert.equal(shootoutWinner(5, 6, 5, 6), -1);
});

test('shootoutNextTeam alternates from the first kicker', () => {
  const a = { soFirst: 1, soN0: 0, soN1: 0 };
  assert.equal(shootoutNextTeam(a), 1);
  a.soN1 = 1; assert.equal(shootoutNextTeam(a), 0);
  a.soN0 = 1; assert.equal(shootoutNextTeam(a), 1);
});

test('shootoutTaker: best shooters first, keeper last, cycling; sent-off players skipped', () => {
  const st = newMatch();
  const P = st.players;
  for (let k = 0; k < 11; k++) P[k].attr.shooting = k === 0 ? 10 : k % 5;   // keeper the best shooter: still last
  const order = [];
  for (let n = 0; n < 11; n++) order.push(shootoutTaker(st, 0, n));
  assert.equal(new Set(order).size, 11);
  assert.equal(order[10], 0, 'keeper last');
  for (let n = 1; n < 10; n++) assert.ok(P[order[n - 1]].attr.shooting >= P[order[n]].attr.shooting, 'by shooting');
  assert.equal(shootoutTaker(st, 0, 11), order[0], 'cycles');
  P[order[0]].sentOff = true;
  assert.equal(shootoutTaker(st, 0, 0), order[1]);
  assert.equal(shootoutTaker(st, 0, 10), order[1], 'cycle of 10 players');
  assert.ok(shootoutTaker(st, 1, 0) >= 11 && shootoutTaker(st, 1, 0) < 22);
});

test('extra time: half lengths and game minutes; ends in halves 3/4 as in 1/2', () => {
  const st = newMatch({ knockout: true });
  assert.equal(halfLength(st, T), HALF);
  st.half = 3; assert.equal(halfLength(st, T), HALF * ET_FRACTION);
  st.clock = 0; assert.equal(gameMinute(st, T), 90);
  st.clock = HALF * ET_FRACTION / 2; assert.equal(gameMinute(st, T), 97.5);
  st.half = 4; st.clock = 0; assert.equal(gameMinute(st, T), 105);
  st.clock = 1e3; assert.equal(gameMinute(st, T), 120);
  st.half = 5; assert.equal(gameMinute(st, T), 120);
  for (let t = 0; t < 2; t++) {
    assert.equal(defendedEnd(t, 3), defendedEnd(t, 1));
    assert.equal(defendedEnd(t, 4), defendedEnd(t, 2));
  }
  // shootout halves: the kicking team (half − 5) attacks the shootout goal
  assert.equal(attackedEnd(0, 5), SHOOTOUT_END);
  assert.equal(attackedEnd(1, 6), SHOOTOUT_END);
});

test('flag plumbing: matchSetup → setup.knockout → aux.ko (default off)', () => {
  assert.equal(matchSetup(teams, { home: 'ENG', away: 'FRA' }).knockout, undefined);
  assert.equal(matchSetup(teams, { home: 'ENG', away: 'FRA', knockout: true }).knockout, true);
  assert.equal(newMatch().aux.ko, 0);
  assert.equal(newMatch({ knockout: true }).aux.ko, 1);
  assert.ok(PHASES.includes('shootout') && PHASES.length <= 16, 'snapshot phase nibble');
  assert.ok(EVENT_KINDS.includes('shootout'));
});

test('non-knockout: knockout bookkeeping is not hashed; a level match ends after half 2', () => {
  const a = newMatch(), h0 = hashState(a);
  a.aux.soN0 = 3; a.aux.soG1 = 2; a.aux.soFirst = 1;
  assert.equal(hashState(a), h0, 'KO keys ignored when aux.ko = 0');
  const k = newMatch({ knockout: true }), hk = hashState(k);
  k.aux.soN0 = 3;
  assert.notEqual(hashState(k), hk, 'KO keys hashed when aux.ko = 1');

  const st = newMatch();
  const log = run(st);
  assert.equal(st.phase, 'end');
  assert.equal(st.half, 2);
  assert.ok(!log.some((e) => e.kind === 'shootout' || e.phase === 'shootout'));
  const r = matchResult(st);
  assert.equal(r.extraTime, false); assert.equal(r.pens, null);
  assert.equal(r.winner, st.score[0] > st.score[1] ? 0 : st.score[1] > st.score[0] ? 1 : -1);
});

// ---------------------------------------------------------------------------
// A full knockout match (all CPU, 12 s halves; seed 2 is 0-0 (U89; 1 before) after 120')
// ---------------------------------------------------------------------------
test('knockout match level after 90: extra time, then a shootout to a winner', () => {
  const st = newMatch({ knockout: true });
  const halves = [], clockAtWhistle = [], minutes = [];
  let goals = 0;
  const log = run(st, {
    onTick(s, ev) {
      if (!halves.includes(s.half)) halves.push(s.half);
      for (const e of ev) {
        if (e.kind === 'goal') goals++;
        if (e.kind === 'whistle' && (e.why === 'half' || e.why === 'end') && !(s.half >= 5 && s.phase === 'end')) { clockAtWhistle.push([s.half, s.clock]); minutes.push(gameMinute(s, T)); }
      }
    },
  });
  assert.equal(st.phase, 'end');
  assert.equal(st.score[0], st.score[1], 'level after 120 (this seed)');
  assert.equal(goals, st.score[0] + st.score[1], 'shootout goals are not in state.score');
  // halves 1..4 then the shootout halves 5/6
  assert.deepEqual(halves.slice(0, 4), [1, 2, 3, 4]);
  assert.ok(halves.every((h) => h <= 6));
  const breaks = log.filter((e) => e.kind === 'phase' && e.phase === 'halftime').map((e) => e.half);
  assert.deepEqual(breaks, [1, 2, 3]);
  // extra-time halves last HALF/3 (a half ends at the first open-play tick after the time)
  for (const [h, c] of clockAtWhistle) {
    const L = h >= 3 ? HALF * ET_FRACTION : HALF;      // (the end-of-extra-time whistle reports half 5/6)
    assert.ok(c >= L - 1e-9 && c < L + 3, `half ${h} ended at ${c} (length ${L})`);
  }
  assert.deepEqual(minutes.map(Math.round), [45, 90, 105, 120]);
  // the shootout
  const kicks = log.filter((e) => e.kind === 'shootout');
  const a = st.aux;
  assert.equal(kicks.length, a.soN0 + a.soN1);
  assert.ok(kicks.length >= 6, `${kicks.length} kicks`);
  assert.equal(kicks[0].team, a.soFirst);
  for (let i = 1; i < kicks.length; i++) assert.equal(kicks[i].team, 1 - kicks[i - 1].team, 'alternating');
  assert.equal(kicks.filter((e) => e.team === 0 && e.result === 'goal').length, a.soG0);
  assert.equal(kicks.filter((e) => e.team === 1 && e.result === 'goal').length, a.soG1);
  assert.ok(Math.abs(a.soN0 - a.soN1) <= 1);
  // decided exactly when the decision rule says so, not before
  let g = [0, 0], n = [0, 0];
  for (let i = 0; i < kicks.length; i++) {
    n[kicks[i].team]++; if (kicks[i].result === 'goal') g[kicks[i].team]++;
    const w = shootoutWinner(g[0], n[0], g[1], n[1]);
    if (i < kicks.length - 1) assert.equal(w, -1, `decided early at kick ${i}`); else assert.ok(w >= 0);
  }
  // the kick log bits (newest in bit 0)
  const bits0 = kicks.filter((e) => e.team === 0).reduce((b, e) => b * 2 + (e.result === 'goal' ? 1 : 0), 0);
  assert.equal(a.soBits0, bits0);
  const r = matchResult(st);
  assert.equal(r.extraTime, true);
  assert.deepEqual(r.pens, [a.soG0, a.soG1]);
  assert.equal(r.winner, a.soG0 > a.soG1 ? 0 : 1);
  assert.notEqual(a.soG0, a.soG1);
});

test('knockout match with a winner after 90 has no extra time', () => {
  // the first seed from 2 whose match is decided in 90' (seed 2 was until the U8 merge changed the play)
  let st;
  // KEEPER-DIVE: 0-0 is the norm at HALF=12; the dive change moved the first decided seed from 23 to 51
  // U11: the reception reach change moved it again (first decided seed 8 → 71 in the U11 tree); search to 150
  // U54: the CPU turbo / loose-ball hand-over left seeds 2–149 all drawn at HALF=12; search to 600
  for (let seed = 1; seed < 600; seed++) { st = newMatch({ knockout: true, seed }); run(st); if (st.half === 2) break; }
  assert.equal(st.phase, 'end');
  assert.notEqual(st.score[0], st.score[1], 'a seed with a winner in 90');
  assert.equal(st.half, 2);
  const r = matchResult(st);
  assert.equal(r.extraTime, false); assert.equal(r.pens, null);
  assert.equal(r.winner, st.score[0] > st.score[1] ? 0 : 1);
});

test('determinism: same seed → same knockout match; clone and FULL keyframe mid-shootout continue identically', () => {
  const a = newMatch({ knockout: true }), b = newMatch({ knockout: true });
  run(a); run(b);
  assert.equal(hashState(a), hashState(b));
  // stop in the shootout, clone / FULL round trip, continue each with a fresh sim
  const c = newMatch({ knockout: true }), sim = createSim(T), inp = [createInput(), createInput()];
  while (!(c.half >= 5 && c.aux.soN0 + c.aux.soN1 === 3 && c.phase === 'penalty')) sim.step(c, inp);
  const d = clone(c);
  const e = decodeFull(encodeFull(c), createMatch({}));
  assert.equal(hashState(d), hashState(c));
  assert.equal(hashState(e), hashState(c));
  for (const k of KO_AUX_KEYS) assert.equal(e.aux[k], c.aux[k], k);
  run(c, { sim }); run(d); run(e);
  assert.equal(hashState(c), hashState(a));
  assert.equal(hashState(d), hashState(a));
  assert.equal(hashState(e), hashState(a));
});

// ---------------------------------------------------------------------------
// Forced states: sudden death; a human taker / keeper
// ---------------------------------------------------------------------------
/** A knockout match fast-forwarded to the last tick of extra time, level. */
function lateExtraTime(o = {}) {
  const st = newMatch({ knockout: true, ...o }), sim = createSim(T), inp = [createInput(), createInput()];
  while (!(st.phase === 'play' && st.phaseT > 0.5)) sim.step(st, inp);
  st.half = 4; st.score[0] = 1; st.score[1] = 1; st.clock = halfLength(st, T) + 20; st.aux.addM = 1;   // U75: the added time is over too
  return { st, sim };
}

test('a level score at the end of extra time goes straight to the shootout', () => {
  const { st, sim } = lateExtraTime();
  const log = run(st, { sim, maxTicks: 4, onTick: () => {} });
  assert.equal(st.phase, 'shootout');
  assert.ok(st.half === 5 || st.half === 6);
  assert.ok(log.some((e) => e.kind === 'whistle' && e.why === 'end'));
  assert.deepEqual(matchResult(st), { score: [1, 1], extraTime: true, pens: [0, 0], winner: -1 });
});

test('sudden death: from 5-5 kicks go on in pairs until one side leads after equal kicks', () => {
  const { st, sim } = lateExtraTime({ seed: 3 });
  run(st, { sim, maxTicks: 4 });
  assert.equal(st.phase, 'shootout');
  const a = st.aux;
  a.soN0 = 5; a.soN1 = 5; a.soG0 = 4; a.soG1 = 4; a.soBits0 = 0b11011; a.soBits1 = 0b11110;
  const log = run(st, { sim });
  assert.equal(st.phase, 'end');
  assert.equal(a.soN0, a.soN1, 'decided after equal kicks');
  assert.ok(a.soN0 >= 6);
  assert.equal(Math.abs(a.soG0 - a.soG1), 1);
  const kicks = log.filter((e) => e.kind === 'shootout');
  assert.equal(kicks.length, a.soN0 + a.soN1 - 10);
  assert.deepEqual(st.score, [1, 1]);
  assert.equal(matchResult(st).winner, a.soG0 > a.soG1 ? 0 : 1);
});

test('a human takes his team\'s kicks and keeps goal (stick right at the kick → dive right)', () => {
  const { st, sim } = lateExtraTime({ humans: [{ team: 0 }, null] });
  const inputs = [inputFromVector(1, 0), createInput()];
  let defended = 0, dived = 0, took = 0;
  run(st, {
    sim, inputs,
    onTick(s, ev) {
      if (s.half < 5) return;
      const k = s.half - 5;
      if (s.phase === 'penalty') {
        if (k === 0) assert.equal(s.ctrlOf[0], s.restart.takerId, 'human takes team 0 kicks');
        else assert.equal(s.ctrlOf[0], 0, 'human keeps goal');
      }
      for (const e of ev) {
        if (e.kind === 'kick' && e.type === 'penalty') {
          if (k === 0) took++;
          else { defended++; if (s.players[0].act === 'dive' && s.players[0].vx > 0) dived++; }
        }
      }
    },
  });
  assert.equal(st.phase, 'end');
  assert.ok(took >= 3 && defended >= 3, `${took} / ${defended}`);
  assert.equal(dived, defended, 'the human keeper dived right at every kick');
});

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------
test('HUD: EXTRA TIME at the break, 90+ minutes, PENALTIES panel and the winner', () => {
  const setup = matchSetup(teams, { seed: 2, home: 'ENG', away: 'FRA', humans: [null, null], halfLength_s: HALF, knockout: true });
  const st = createMatch(setup), hud = createHud({ T, setup }), sim = createSim(T), inp = [createInput(), createInput()];
  const captions = new Set(), mins = new Set();
  let drewPanel = false;
  while (st.phase !== 'end') {
    const ev = sim.step(st, inp); hud.update(st, ev);
    if (hud._s.caption) captions.add(hud._s.caption.text);
    if (st.half >= 3 && st.half <= 4 && st.phase === 'play') mins.add(hud.minuteOf(st));
    if (st.half >= 5 && st.phase === 'shootout' && !drewPanel && st.aux.soN0 + st.aux.soN1 > 0) {
      const L = createLayer(320, 256);
      hud.draw(L, { state: st, prev: null, alpha: 1, camPx: [0, 0], markers: false });
      let ink = 0; for (let y = 17; y < 46; y++) for (let x = 100; x < 220; x++) if (L.px[y * 320 + x]) ink++;
      assert.ok(ink > 200, `shootout panel drawn (${ink} px)`);
      drewPanel = true;
    }
  }
  hud.update(st, []);
  assert.ok(captions.has('EXTRA TIME'));
  assert.ok(captions.has('PENALTIES'));
  assert.ok([...captions].some((c) => c === 'GOAL!' || c === 'SAVED!' || c === 'MISSED!'));
  const r = matchResult(st);
  assert.ok(captions.has(`${hud.codes[r.winner]} WIN ${r.pens[0]}-${r.pens[1]}`));
  assert.ok(Math.min(...mins) >= 91 && Math.max(...mins) <= 120, [...mins].join(','));
  assert.ok(drewPanel);
  const L = createLayer(320, 256);
  hud.drawCard(L, 'full', st, 0);       // with the shootout line; must not throw
});

test('U65: the second leg of a tie: level counts both legs and away goals; the winner is the one on aggregate', () => {
  const at90 = (score, firstLeg) => {
    const st = newMatch({ knockout: true, firstLeg }), log = run(st, { onTick: (s) => { if (s.half <= 2) { s.score[0] = score[0]; s.score[1] = score[1]; } } });
    return { st, et: log.some((e) => e.half >= 3), r: matchResult(st) };
  };
  const a = at90([1, 0], [0, 3]); assert.equal(a.et, false); assert.equal(a.r.winner, 1, 'won the night, out on aggregate');
  const b = at90([1, 0], [1, 2]); assert.equal(b.et, false); assert.equal(b.r.winner, 0, '2-2, away goals');
  const c = at90([1, 1], [2, 2]); assert.equal(c.et, false); assert.equal(c.r.winner, 0, '3-3: the home side scored two away');
  const d = at90([1, 0], [0, 1]); assert.equal(d.et, true, 'level in everything'); assert.ok(d.r.winner >= 0);
  // carried by clone and by the hash; nothing at all in a match without a first leg
  const st = newMatch({ knockout: true, firstLeg: [1, 2] }), k = clone(st); assert.equal(k.aux.leg1, 2); assert.equal(hashState(k), hashState(st));
  k.aux.leg1 = 3; assert.notEqual(hashState(k), hashState(st)); assert.ok(!('leg' in newMatch({ knockout: true }).aux) && !('leg' in newMatch({ firstLeg: [1, 2] }).aux));
});
