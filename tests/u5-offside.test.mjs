// U5-game: offside law (docs/design/tactics.md §4.1, D-U5-design-4) — positions frozen at the
// kick (actions.offsideSnapshot / kick), decided at the next touch (rules.offsideCheck).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { matchSetup } from '../src/game/teams.js';
import { createMatch } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { offsideSnapshot, kick } from '../src/game/actions.js';
import { offsideCheck } from '../src/game/rules.js';
import { attackGoalY } from '../src/game/common.js';
import { LENGTH, CX } from '../src/game/pitch.js';

const D = loadData();
const TOL = D.T.gameplay.offside.tolerance_m;

/** A play-phase match with every player placed: team 0 attacks `dir`, depth d = metres from team 0's own goal. */
function scene(opts = {}) {
  const st = createMatch(matchSetup(D.teams, { seed: 3, home: 'ENG', away: 'FRA', offside: opts.offside ?? true }));
  st.phase = 'play';
  const up = attackGoalY(0, st.half) > LENGTH / 2;
  const Y = (d) => (up ? d : LENGTH - d);
  // defenders (team 1): keeper on his line, a back line at depth 100, the rest deeper in midfield
  st.players.forEach((p, i) => {
    p.vx = p.vy = 0; p.act = 'idle';
    if (i === 11) { p.x = CX; p.y = Y(LENGTH - 1); }
    else if (i > 11) { p.x = 8 + (i - 12) * 7; p.y = Y(i < 16 ? 100 : 80); }
    else if (i === 0) { p.x = CX; p.y = Y(1); }
    else { p.x = 6 + i * 7; p.y = Y(60); }
  });
  st.ball.x = CX; st.ball.y = Y(70); st.ball.z = 0.11; st.ball.owner = 5; st.ball.lastTouch = 5; st.ball.lastTeam = 0;
  st.players[5].y = Y(70);
  const sim = createSim(D.T);
  sim.offHit = -1; sim.events.length = 0;
  return { st, sim, Y };
}

test('snapshot: beyond the second-last defender, in the opponents\' half and beyond the ball → frozen offside', () => {
  const { st, Y } = scene();
  st.players[9].y = Y(104);                     // 4 m beyond the back line (100)
  st.players[10].y = Y(100 + TOL * 0.5);        // level within the tolerance: onside
  const mask = offsideSnapshot(st, 5, TOL);
  assert.equal(mask, 1 << 9);
  assert.equal(st.aux.offTeam, 0); assert.equal(st.aux.offBy, 5);
});

test('snapshot: own half, behind the ball, and the kicker himself are never offside', () => {
  const { st, Y } = scene();
  st.ball.y = Y(110); st.players[5].y = Y(110);
  st.players[9].y = Y(105);                     // beyond the line but behind the ball → onside
  st.players[5].y = Y(112);                     // the kicker, beyond everybody
  assert.equal(offsideSnapshot(st, 5, TOL), 0);
  const s2 = scene();
  for (let i = 12; i < 22; i++) s2.st.players[i].y = s2.Y(40);   // whole defence deep in team 0's half
  s2.st.ball.y = s2.Y(30); s2.st.players[9].y = s2.Y(50);         // attacker in his own half beyond them all
  assert.equal(offsideSnapshot(s2.st, 5, TOL), 0);
});

test('snapshot: throw-ins, goal kicks and corners are exempt (mask cleared)', () => {
  for (const ph of ['throw', 'goalkick', 'corner']) {
    const { st, Y } = scene();
    st.players[9].y = Y(110);
    st.aux.offMask = 3;
    st.phase = ph;
    assert.equal(offsideSnapshot(st, 5, TOL), 0, ph);
    assert.equal(st.aux.offMask, 0, ph);
  }
});

test('check: the frozen team-mate plays the ball → offside, indirect free kick to the defenders at his spot', () => {
  const { st, sim, Y } = scene();
  st.players[9].y = Y(104);
  offsideSnapshot(st, 5, TOL);
  st.ball.lastTouch = 9; st.ball.owner = 9;
  const y9 = st.players[9].y;
  assert.equal(offsideCheck(sim, st), true);
  assert.equal(st.aux.offs0, 1);
  assert.equal(st.aux.offMask, 0);
  const ev = sim.events.find((e) => e.kind === 'offside');
  assert.ok(ev && ev.by === 9 && ev.team === 0);
  assert.ok(sim.events.some((e) => e.kind === 'whistle' && e.why === 'offside'));
  assert.equal(st.phase, 'freekick');
  assert.equal(st.restart.team, 1);
  assert.ok(Math.abs(ev.y - y9) < 1e-9, 'the event marks his spot');
});

test('check: an onside team-mate or a deliberate touch by an opponent ends the phase (no offence)', () => {
  const a = scene();
  a.st.players[9].y = a.Y(104);
  offsideSnapshot(a.st, 5, TOL);
  a.st.ball.lastTouch = 7;                                   // onside mate receives
  assert.equal(offsideCheck(a.sim, a.st), false);
  assert.equal(a.st.aux.offMask, 0);
  const b = scene();
  b.st.players[9].y = b.Y(104);
  offsideSnapshot(b.st, 5, TOL);
  b.st.ball.lastTouch = 13;                                  // defender plays it
  assert.equal(offsideCheck(b.sim, b.st), false);
  assert.equal(b.st.aux.offMask, 0);
  b.st.ball.lastTouch = 9;                                   // later touch by the formerly frozen attacker: fine
  assert.equal(offsideCheck(b.sim, b.st), false);
  assert.equal(b.st.aux.offs0, 0);
});

test('check: a save or a deflection by a defender does not reset the phase', () => {
  for (const kind of ['save', 'deflect']) {
    const { st, sim, Y } = scene();
    st.players[9].y = Y(104);
    offsideSnapshot(st, 5, TOL);
    const who = kind === 'save' ? 11 : 13;
    st.ball.lastTouch = who;
    sim.events.push(kind === 'save' ? { t: st.tick, kind: 'save', gk: who } : { t: st.tick, kind: 'deflect', player: who });
    assert.equal(offsideCheck(sim, st), false, kind);
    assert.notEqual(st.aux.offMask, 0, kind);
    assert.equal(st.aux.offBy, who, kind);
    sim.events.length = 0;
    st.ball.lastTouch = 9;                                   // the rebound reaches the frozen attacker
    assert.equal(offsideCheck(sim, st), true, kind);
  }
});

test('kick: a frozen team-mate\'s own kick (first-time header) is the offence (ctx.offHit), no new snapshot', () => {
  const { st, sim, Y } = scene();
  st.players[9].y = Y(104);
  offsideSnapshot(st, 5, TOL);
  const m = st.aux.offMask;
  st.ball.owner = -1;
  kick(sim, st, 9, 0, 3, 2, 'header', 0.5);
  assert.equal(sim.offHit, 9);
  assert.equal(st.aux.offMask, m);
  assert.equal(offsideCheck(sim, st), true);
});

test('kick: with the law off (setup.offside false) nothing is frozen', () => {
  const { st, sim, Y } = scene({ offside: false });
  assert.equal(st.aux.offRule, 0);
  st.players[9].y = Y(104);
  kick(sim, st, 5, 0, 10, 0, 'pass', 0.5);
  assert.equal(st.aux.offMask, 0);
});

test('kick: a normal pass snapshots, the next kick by an onside player re-snapshots', () => {
  const { st, sim, Y } = scene();
  st.players[9].y = Y(104);
  kick(sim, st, 5, 0, 10, 0, 'pass', 0.5);
  assert.equal(st.aux.offMask, 1 << 9);
  st.players[9].y = Y(90);                                    // he came back
  kick(sim, st, 7, 0, 10, 0, 'pass', 0.5);
  assert.equal(st.aux.offMask, 0);
  assert.equal(sim.offHit, -1);
});

test('full matches: offside on gives some offsides, off gives none; both deterministic', async () => {
  const { loadAll, runFunMatch } = await import('../tools/qa/fun.mjs');
  const L = loadAll();
  const run = (off, seed) => runFunMatch(L.T, L.teams, { seed, home: 'BRA', away: 'ENG', halfLength_s: 150, offside: off, tactics: [null, null] });
  let on = 0;
  // U26: seeds 7-12 (the U26 braking receiver left seeds 1-6 of BRA-ENG with none; seeds 8, 10, 11 have one each;
  // over 40 fun pairs offsides rose 0.85 -> 1.48 per match)
  for (let s = 15; s <= 20; s++) {   // U75: the advantage rule changed the matches: 7-12 have none now, 15-20 four (40 seeds: 14)
    const a = run(true, s), b = run(true, s);
    assert.deepEqual([a.score, a.offsides, a.ticks], [b.score, b.offsides, b.ticks], 'deterministic');
    on += a.offsides;
    assert.equal(run(false, s).offsides, 0);
  }
  assert.ok(on >= 1, `offsides in 6 matches with the law on: ${on}`);
});
